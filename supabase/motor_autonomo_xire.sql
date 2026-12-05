-- Ejecutar en el SQL Editor de Supabase para habilitar el Motor Autónomo de XIRE:
-- 1. Columnas de inventario granular en `catalogo_items` y enrutamiento multi-estación en `ordenes`.
-- 2. Tabla `alertas_inventario` con políticas RLS multi-tenant.
-- 3. RPC `registrar_orden_y_descontar_stock` (inserta orden, descuenta stock y dispara alertas).
-- 4. RPCs `get_citas_ocupadas_semana` y `registrar_cita_autonoma` para agenda IA.
-- 5. Habilita Supabase Realtime para `ordenes`, `alertas_inventario` y `catalogo_items`.

-- ============================================================================
-- 1. EXTENSIONES DE COLUMNAS (IDEMPOTENTE)
-- ============================================================================

alter table public.catalogo_items
  add column if not exists controlar_inventario boolean not null default false,
  add column if not exists stock_actual numeric not null default 0,
  add column if not exists stock_minimo numeric not null default 3,
  add column if not exists unidad_medida text not null default 'piezas';

-- Asegura que `stock_actual` acepte decimales (litros, kg, etc.) si antes era integer
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'catalogo_items'
      and column_name = 'stock_actual'
      and data_type in ('integer', 'smallint', 'bigint')
  ) then
    alter table public.catalogo_items
      alter column stock_actual type numeric using coalesce(stock_actual, 0)::numeric;
  end if;
end $$;

-- Sincroniza registros previos que usaban `controlar_stock`
update public.catalogo_items
set controlar_inventario = true
where coalesce(controlar_stock, false) = true
  and controlar_inventario = false;

alter table public.ordenes
  add column if not exists origen text not null default 'tienda',
  add column if not exists tipo_entrega text not null default 'mostrador',
  add column if not exists estado_estacion text not null default 'nuevo',
  add column if not exists direccion_entrega text,
  add column if not exists hora_programada text,
  add column if not exists metodo_pago text;

-- Sincroniza `estado_estacion` para órdenes existentes según su `estado` previo
update public.ordenes
set estado_estacion = case estado::text
  when 'en_preparacion' then 'en_preparacion'
  when 'listo' then 'listo_entrega'
  when 'entregado' then 'entregado'
  else 'nuevo'
end
where estado_estacion = 'nuevo'
  and estado::text <> 'pendiente';

alter table public.ordenes
  drop constraint if exists ordenes_origen_check;
alter table public.ordenes
  add constraint ordenes_origen_check
  check (origen in ('chat_ia', 'tienda', 'pos'));

alter table public.ordenes
  drop constraint if exists ordenes_tipo_entrega_check;
alter table public.ordenes
  add constraint ordenes_tipo_entrega_check
  check (tipo_entrega in ('mostrador', 'delivery', 'cita'));

alter table public.ordenes
  drop constraint if exists ordenes_estado_estacion_check;
alter table public.ordenes
  add constraint ordenes_estado_estacion_check
  check (
    estado_estacion in (
      'nuevo',
      'en_preparacion',
      'listo_entrega',
      'en_camino',
      'entregado',
      'cancelado'
    )
  );

-- ============================================================================
-- 1B. TABLA `public.citas` (CREACIÓN IDEMPOTENTE PREVIA A POLÍTICAS Y RPCs)
-- ============================================================================

create table if not exists public.citas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  folio text not null,
  fecha date not null,
  hora text not null,
  cliente_nombre text not null,
  cliente_celular text not null,
  servicio_id uuid references public.catalogo_items(id) on delete set null,
  servicio_nombre text,
  estado text not null default 'pendiente',
  notas text,
  origen text not null default 'panel',
  creado_por uuid references public.perfiles_usuarios(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint citas_estado_check check (
    estado in ('pendiente', 'confirmada', 'completada', 'cancelada')
  ),
  constraint citas_origen_check check (
    origen in ('panel', 'tienda_publica', 'chat_ia')
  ),
  constraint citas_hora_formato_check check (
    hora ~ '^([01][0-9]|2[0-3]):(00|30)$'
  )
);

-- Asegura que `citas_origen_check` permita 'chat_ia' si la tabla ya existía antes
alter table public.citas drop constraint if exists citas_origen_check;
alter table public.citas
  add constraint citas_origen_check
  check (origen in ('panel', 'tienda_publica', 'chat_ia'));

create index if not exists citas_empresa_fecha_idx
  on public.citas (empresa_id, fecha, hora);

create unique index if not exists citas_empresa_fecha_hora_activa_idx
  on public.citas (empresa_id, fecha, hora)
  where estado <> 'cancelada';

alter table public.citas enable row level security;

grant select, insert, update, delete on public.citas to authenticated;
grant insert on public.citas to anon;

drop policy if exists "citas_select_tenant" on public.citas;
create policy "citas_select_tenant"
  on public.citas
  for select
  to authenticated
  using (empresa_id = public.current_user_empresa_id());

drop policy if exists "citas_insert_tenant" on public.citas;
create policy "citas_insert_tenant"
  on public.citas
  for insert
  to authenticated
  with check (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

drop policy if exists "citas_update_tenant" on public.citas;
create policy "citas_update_tenant"
  on public.citas
  for update
  to authenticated
  using (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  )
  with check (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

drop policy if exists "citas_delete_tenant" on public.citas;
create policy "citas_delete_tenant"
  on public.citas
  for delete
  to authenticated
  using (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin')
  );

drop policy if exists "citas_insert_public_tienda" on public.citas;
create policy "citas_insert_public_tienda"
  on public.citas
  for insert
  to anon, authenticated
  with check (
    estado = 'pendiente'
    and origen in ('tienda_publica', 'chat_ia')
    and creado_por is null
    and exists (
      select 1
      from public.empresas e
      where e.id = citas.empresa_id
        and e.activa = true
    )
  );

create or replace function public.get_horas_ocupadas_publicas(
  p_empresa_id uuid,
  p_fecha date
)
returns table (hora text)
language sql
stable
security definer
set search_path = public
as $$
  select c.hora
  from public.citas c
  inner join public.empresas e on e.id = c.empresa_id
  where c.empresa_id = p_empresa_id
    and c.fecha = p_fecha
    and c.estado <> 'cancelada'
    and e.activa = true;
$$;

revoke all on function public.get_horas_ocupadas_publicas(uuid, date) from public;
grant execute on function public.get_horas_ocupadas_publicas(uuid, date) to anon, authenticated;

-- ============================================================================
-- 2. TABLA `public.alertas_inventario` Y POLÍTICAS RLS MULTI-TENANT
-- ============================================================================

create table if not exists public.alertas_inventario (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid references public.empresas(id) on delete cascade,
  item_id uuid references public.catalogo_items(id) on delete cascade,
  mensaje text not null,
  stock_restante numeric not null,
  leida boolean not null default false,
  created_at timestamptz default now()
);

create index if not exists alertas_inventario_empresa_leida_idx
  on public.alertas_inventario (empresa_id, leida, created_at desc);

alter table public.alertas_inventario enable row level security;

grant select, insert, update, delete on public.alertas_inventario to authenticated;

drop policy if exists "alertas_select_tenant" on public.alertas_inventario;
create policy "alertas_select_tenant"
  on public.alertas_inventario
  for select
  to authenticated
  using (empresa_id = public.current_user_empresa_id());

drop policy if exists "alertas_insert_tenant" on public.alertas_inventario;
create policy "alertas_insert_tenant"
  on public.alertas_inventario
  for insert
  to authenticated
  with check (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

drop policy if exists "alertas_update_tenant" on public.alertas_inventario;
create policy "alertas_update_tenant"
  on public.alertas_inventario
  for update
  to authenticated
  using (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  )
  with check (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

drop policy if exists "alertas_delete_tenant" on public.alertas_inventario;
create policy "alertas_delete_tenant"
  on public.alertas_inventario
  for delete
  to authenticated
  using (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin')
  );

-- ============================================================================
-- 3. RPC `registrar_orden_y_descontar_stock`
-- ============================================================================

create or replace function public.registrar_orden_y_descontar_stock(
  p_empresa_id uuid,
  p_cliente_nombre text default null,
  p_cliente_celular text default null,
  p_origen text default 'tienda',
  p_tipo_entrega text default 'mostrador',
  p_direccion_entrega text default null,
  p_hora_programada text default null,
  p_metodo_pago text default 'efectivo',
  p_estatus_pago text default 'pendiente',
  p_items jsonb default '[]'::jsonb,
  p_subtotal numeric default 0,
  p_total numeric default 0,
  p_notas text default null,
  p_folio_ticket text default null,
  p_detalles_json jsonb default '{}'::jsonb,
  p_creado_por uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_origen text;
  v_tipo_entrega text;
  v_metodo_pago text;
  v_estatus_pago text;
  v_folio text;
  v_orden_id uuid;
  v_creado_por uuid;
  v_subtotal numeric(12, 2);
  v_total numeric(12, 2);
  v_items_norm jsonb := '[]'::jsonb;
  v_entry jsonb;
  v_item_id_text text;
  v_item_uuid uuid;
  v_item_nombre text;
  v_item_nombre_base text;
  v_qty numeric;
  v_price numeric;
  v_line_subtotal numeric;
  v_computed_total numeric := 0;
  v_cat_item record;
  v_nuevo_stock numeric;
  v_stock_min numeric;
  v_unidad text;
  v_alerta_msg text;
  v_alertas_count int := 0;
begin
  if p_empresa_id is null then
    raise exception 'empresa_id es obligatorio.';
  end if;

  if not exists (
    select 1
    from public.empresas e
    where e.id = p_empresa_id
      and e.activa = true
  ) then
    raise exception 'La empresa no existe o no está activa.';
  end if;

  v_origen := lower(trim(coalesce(p_origen, 'tienda')));
  if v_origen not in ('chat_ia', 'tienda', 'pos') then
    v_origen := 'tienda';
  end if;

  if v_origen = 'pos' then
    if auth.uid() is null then
      raise exception 'Sesión requerida para registrar órdenes POS.';
    end if;
    if public.current_user_empresa_id() is distinct from p_empresa_id
       or public.current_user_rol() not in ('dueno', 'admin', 'operativo') then
      raise exception 'No autorizado para registrar órdenes POS en esta empresa.';
    end if;
    v_creado_por := coalesce(p_creado_por, auth.uid());
  else
    v_creado_por := null;
  end if;

  v_tipo_entrega := lower(trim(coalesce(p_tipo_entrega, 'mostrador')));
  if v_tipo_entrega not in ('mostrador', 'delivery', 'cita') then
    v_tipo_entrega := 'mostrador';
  end if;

  v_metodo_pago := lower(trim(coalesce(p_metodo_pago, 'efectivo')));
  if v_metodo_pago like '%transfer%' or v_metodo_pago like '%spei%' then
    v_metodo_pago := 'transferencia';
  elsif v_metodo_pago like '%tarj%' then
    v_metodo_pago := 'tarjeta';
  else
    v_metodo_pago := 'efectivo';
  end if;

  v_estatus_pago := lower(trim(coalesce(p_estatus_pago, 'pendiente')));
  if v_estatus_pago not in ('pagado', 'pendiente', 'anticipo') then
    v_estatus_pago := 'pendiente';
  end if;
  if v_origen <> 'pos' then
    v_estatus_pago := 'pendiente';
  end if;

  v_folio := nullif(trim(coalesce(p_folio_ticket, '')), '');
  if v_folio is null then
    v_folio := 'ORD-' || to_char(now(), 'YYMMDD') || '-' || lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');
  end if;

  -- Normaliza items y calcula respaldo de total
  for v_entry in
    select value
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_item_id_text := trim(coalesce(v_entry->>'item_id', v_entry->>'id', ''));
    v_item_nombre := trim(coalesce(v_entry->>'nombre', 'Producto'));
    v_item_nombre_base := trim(split_part(v_item_nombre, '(', 1));
    v_qty := greatest(0, coalesce(nullif(v_entry->>'cantidad', '')::numeric, 1));
    v_price := greatest(0, coalesce(nullif(v_entry->>'precio', '')::numeric, 0));

    v_cat_item := null;
    v_item_uuid := null;
    if v_item_id_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_item_uuid := v_item_id_text::uuid;
      select id, nombre, precio, controlar_inventario, controlar_stock, stock_actual, stock_minimo, unidad_medida
      into v_cat_item
      from public.catalogo_items
      where id = v_item_uuid
        and empresa_id = p_empresa_id
      for update;
    end if;

    if v_cat_item is null and v_item_nombre <> '' then
      select id, nombre, precio, controlar_inventario, controlar_stock, stock_actual, stock_minimo, unidad_medida
      into v_cat_item
      from public.catalogo_items
      where empresa_id = p_empresa_id
        and (
          lower(trim(nombre)) = lower(v_item_nombre)
          or (v_item_nombre_base <> '' and lower(trim(nombre)) = lower(v_item_nombre_base))
        )
      order by activo desc, created_at asc
      limit 1
      for update;
    end if;

    if v_cat_item is not null then
      v_item_uuid := v_cat_item.id;
      if v_price <= 0 then
        v_price := coalesce(v_cat_item.precio, 0);
      end if;
    end if;

    v_line_subtotal := round(
      coalesce(nullif(v_entry->>'subtotal', '')::numeric, v_price * v_qty),
      2
    );
    v_computed_total := v_computed_total + v_line_subtotal;

    v_items_norm := v_items_norm || jsonb_build_array(
      jsonb_build_object(
        'item_id', coalesce(v_item_uuid::text, v_item_id_text),
        'nombre', v_item_nombre,
        'precio', v_price,
        'cantidad', v_qty,
        'subtotal', v_line_subtotal
      )
    );

    -- Descuento de inventario y alerta por stock mínimo
    if v_cat_item is not null
       and (coalesce(v_cat_item.controlar_inventario, false) or coalesce(v_cat_item.controlar_stock, false))
       and v_qty > 0 then
      v_nuevo_stock := greatest(0, coalesce(v_cat_item.stock_actual, 0) - v_qty);

      update public.catalogo_items
      set stock_actual = v_nuevo_stock
      where id = v_cat_item.id;

      v_stock_min := coalesce(v_cat_item.stock_minimo, 3);
      if v_nuevo_stock <= v_stock_min then
        v_unidad := coalesce(nullif(trim(v_cat_item.unidad_medida), ''), 'piezas');
        if v_nuevo_stock <= 0 then
          v_alerta_msg := '⚠️ Sin existencias de ' || v_cat_item.nombre || ' (0 ' || v_unidad || ')';
        else
          v_alerta_msg := '⚠️ Solo quedan ' || trim(to_char(v_nuevo_stock, 'FM999999990.##')) || ' ' || v_unidad || ' de ' || v_cat_item.nombre;
        end if;

        insert into public.alertas_inventario (
          empresa_id,
          item_id,
          mensaje,
          stock_restante,
          leida
        )
        values (
          p_empresa_id,
          v_cat_item.id,
          v_alerta_msg,
          v_nuevo_stock,
          false
        );

        v_alertas_count := v_alertas_count + 1;
      end if;
    end if;
  end loop;

  v_total := round(
    case when coalesce(p_total, 0) > 0 then p_total else v_computed_total end,
    2
  );
  v_subtotal := round(
    case when coalesce(p_subtotal, 0) > 0 then p_subtotal else v_total end,
    2
  );

  insert into public.ordenes (
    empresa_id,
    folio_ticket,
    estado,
    estado_estacion,
    origen,
    tipo_entrega,
    direccion_entrega,
    hora_programada,
    cliente_nombre,
    cliente_celular,
    metodo_pago,
    estatus_pago,
    items,
    detalles_json,
    subtotal,
    total,
    notas,
    creado_por
  )
  values (
    p_empresa_id,
    v_folio,
    'pendiente',
    'nuevo',
    v_origen,
    v_tipo_entrega,
    nullif(trim(coalesce(p_direccion_entrega, '')), ''),
    nullif(trim(coalesce(p_hora_programada, '')), ''),
    nullif(trim(coalesce(p_cliente_nombre, '')), ''),
    nullif(regexp_replace(coalesce(p_cliente_celular, ''), '\D', '', 'g'), ''),
    v_metodo_pago,
    v_estatus_pago,
    v_items_norm,
    coalesce(p_detalles_json, '{}'::jsonb) || jsonb_build_object(
      'origen', v_origen,
      'tipo_entrega', v_tipo_entrega,
      'direccion_entrega', nullif(trim(coalesce(p_direccion_entrega, '')), ''),
      'hora_programada', nullif(trim(coalesce(p_hora_programada, '')), '')
    ),
    v_subtotal,
    v_total,
    nullif(trim(coalesce(p_notas, '')), ''),
    v_creado_por
  )
  returning id into v_orden_id;

  return jsonb_build_object(
    'ok', true,
    'orden_id', v_orden_id,
    'folio_ticket', v_folio,
    'subtotal', v_subtotal,
    'total', v_total,
    'estado_estacion', 'nuevo',
    'origen', v_origen,
    'tipo_entrega', v_tipo_entrega,
    'alertas_generadas', v_alertas_count
  );
end;
$$;

revoke all on function public.registrar_orden_y_descontar_stock(
  uuid, text, text, text, text, text, text, text, text, jsonb, numeric, numeric, text, text, jsonb, uuid
) from public;
grant execute on function public.registrar_orden_y_descontar_stock(
  uuid, text, text, text, text, text, text, text, text, jsonb, numeric, numeric, text, text, jsonb, uuid
) to anon, authenticated;

-- ============================================================================
-- 4. RPCs PÚBLICAS PARA AGENDA INTELIGENTE Y RESERVA AUTÓNOMA DESDE CHAT IA
-- ============================================================================

create or replace function public.get_citas_ocupadas_semana(
  p_empresa_id uuid,
  p_fecha_inicio date default current_date,
  p_dias int default 7
)
returns table (fecha date, hora text)
language sql
stable
security definer
set search_path = public
as $$
  select c.fecha, c.hora
  from public.citas c
  inner join public.empresas e on e.id = c.empresa_id
  where c.empresa_id = p_empresa_id
    and c.fecha >= coalesce(p_fecha_inicio, current_date)
    and c.fecha <= coalesce(p_fecha_inicio, current_date) + greatest(1, least(coalesce(p_dias, 7), 14))
    and c.estado <> 'cancelada'
    and e.activa = true
  order by c.fecha asc, c.hora asc;
$$;

revoke all on function public.get_citas_ocupadas_semana(uuid, date, int) from public;
grant execute on function public.get_citas_ocupadas_semana(uuid, date, int) to anon, authenticated;

create or replace function public.registrar_cita_autonoma(
  p_empresa_id uuid,
  p_fecha date,
  p_hora text,
  p_cliente_nombre text,
  p_cliente_celular text default '0000000000',
  p_servicio_id uuid default null,
  p_servicio_nombre text default null,
  p_notas text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_folio text;
  v_hora text;
  v_celular text;
  v_cita_id uuid;
begin
  if p_empresa_id is null or p_fecha is null then
    return jsonb_build_object('ok', false, 'error', 'Empresa y fecha son obligatorias.');
  end if;

  if not exists (
    select 1 from public.empresas e where e.id = p_empresa_id and e.activa = true
  ) then
    return jsonb_build_object('ok', false, 'error', 'Negocio no disponible.');
  end if;

  v_hora := trim(coalesce(p_hora, ''));
  if v_hora !~ '^([01][0-9]|2[0-3]):(00|30)$' then
    return jsonb_build_object('ok', false, 'error', 'Formato de hora inválido (use HH:00 o HH:30).');
  end if;

  if exists (
    select 1
    from public.citas c
    where c.empresa_id = p_empresa_id
      and c.fecha = p_fecha
      and c.hora = v_hora
      and c.estado <> 'cancelada'
  ) then
    return jsonb_build_object(
      'ok', false,
      'conflicto', true,
      'error', 'Ese horario ya está ocupado. Elige otro horario disponible.'
    );
  end if;

  v_celular := regexp_replace(coalesce(p_cliente_celular, ''), '\D', '', 'g');
  if length(v_celular) < 10 then
    v_celular := '0000000000';
  else
    v_celular := right(v_celular, 10);
  end if;

  v_folio := 'CIT-' || to_char(now(), 'YYMMDD') || '-' || lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');

  insert into public.citas (
    empresa_id,
    folio,
    fecha,
    hora,
    cliente_nombre,
    cliente_celular,
    servicio_id,
    servicio_nombre,
    estado,
    notas,
    origen,
    creado_por
  )
  values (
    p_empresa_id,
    v_folio,
    p_fecha,
    v_hora,
    coalesce(nullif(trim(p_cliente_nombre), ''), 'Cliente Chat IA'),
    v_celular,
    p_servicio_id,
    coalesce(nullif(trim(p_servicio_nombre), ''), 'Cita general'),
    'pendiente',
    nullif(trim(coalesce(p_notas, '')), ''),
    'chat_ia',
    null
  )
  returning id into v_cita_id;

  return jsonb_build_object(
    'ok', true,
    'id', v_cita_id,
    'folio', v_folio,
    'fecha', p_fecha::text,
    'hora', v_hora
  );
exception
  when unique_violation then
    return jsonb_build_object(
      'ok', false,
      'conflicto', true,
      'error', 'Ese horario acaba de ser reservado. Por favor elige otro.'
    );
end;
$$;

revoke all on function public.registrar_cita_autonoma(uuid, date, text, text, text, uuid, text, text) from public;
grant execute on function public.registrar_cita_autonoma(uuid, date, text, text, text, uuid, text, text) to anon, authenticated;

-- ============================================================================
-- 5. SUPABASE REALTIME EN ÓRDENES, ALERTAS Y CATÁLOGO
-- ============================================================================

do $$
begin
  alter publication supabase_realtime add table public.ordenes;
exception
  when duplicate_object then null;
  when others then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.alertas_inventario;
exception
  when duplicate_object then null;
  when others then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.catalogo_items;
exception
  when duplicate_object then null;
  when others then null;
end $$;

do $$
begin
  if to_regclass('public.citas') is not null then
    alter publication supabase_realtime add table public.citas;
  end if;
exception
  when duplicate_object then null;
  when others then null;
end $$;
