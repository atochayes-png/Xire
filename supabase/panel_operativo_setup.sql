-- Ejecutar en el SQL Editor de Supabase para habilitar el Panel Operativo de XIRE 2.0:
-- 1. Asegura las columnas operativas necesarias en empresas, catalogo_items, ordenes y movimientos_financieros.
-- 2. Configura funciones auxiliares sin recursión y políticas RLS multi-tenant por empresa_id.
-- 3. Crea el RPC crear_empleado_empresa para dar de alta empleados sin cerrar la sesión del dueño.

-- ============================================================================
-- 1. ALINEACIÓN IDEMPOTENTE DE COLUMNAS
-- ============================================================================

alter table public.empresas
  add column if not exists datos_cobro jsonb not null default '{}'::jsonb;

alter table public.catalogo_items
  add column if not exists categoria text,
  add column if not exists precio numeric(12, 2) not null default 0,
  add column if not exists costo_insumo numeric(12, 2) not null default 0,
  add column if not exists controlar_stock boolean not null default false,
  add column if not exists stock_actual integer not null default 0,
  add column if not exists activo boolean not null default true;

alter table public.ordenes
  add column if not exists folio_ticket text,
  add column if not exists estado text not null default 'pendiente',
  add column if not exists cliente_nombre text,
  add column if not exists cliente_celular text,
  add column if not exists metodo_pago text not null default 'efectivo',
  add column if not exists estatus_pago text not null default 'pendiente',
  add column if not exists items jsonb not null default '[]'::jsonb,
  add column if not exists total numeric(12, 2) not null default 0,
  add column if not exists notas text,
  add column if not exists creado_por uuid references public.perfiles_usuarios(id);

alter table public.movimientos_financieros
  add column if not exists orden_id uuid references public.ordenes(id) on delete set null,
  add column if not exists tipo text,
  add column if not exists categoria_contable text,
  add column if not exists concepto text,
  add column if not exists monto numeric(12, 2) not null default 0,
  add column if not exists metodo text not null default 'efectivo',
  add column if not exists es_deducible boolean not null default false,
  add column if not exists registrado_por uuid references public.perfiles_usuarios(id),
  add column if not exists fecha_movimiento timestamptz not null default now();

-- ============================================================================
-- 2. FUNCIONES AUXILIARES PARA RLS SIN RECURSIÓN EN perfiles_usuarios
-- ============================================================================

create or replace function public.current_user_empresa_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select empresa_id
  from public.perfiles_usuarios
  where id = auth.uid()
    and coalesce(activo, true) = true
  limit 1;
$$;

create or replace function public.current_user_rol()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select rol::text
  from public.perfiles_usuarios
  where id = auth.uid()
    and coalesce(activo, true) = true
  limit 1;
$$;

revoke all on function public.current_user_empresa_id() from public;
grant execute on function public.current_user_empresa_id() to authenticated;

revoke all on function public.current_user_rol() from public;
grant execute on function public.current_user_rol() to authenticated;

-- ============================================================================
-- 3. POLÍTICAS RLS MULTI-TENANT (FILTRADAS POR empresa_id)
-- ============================================================================

alter table public.empresas enable row level security;
alter table public.perfiles_usuarios enable row level security;
alter table public.catalogo_items enable row level security;
alter table public.ordenes enable row level security;
alter table public.movimientos_financieros enable row level security;

-- EMPRESAS
drop policy if exists "empresas_select_tenant_or_master" on public.empresas;
create policy "empresas_select_tenant_or_master"
  on public.empresas
  for select
  to authenticated
  using (
    id = public.current_user_empresa_id()
    or public.current_user_rol() = 'master'
  );

drop policy if exists "empresas_update_dueno_or_master" on public.empresas;
create policy "empresas_update_dueno_or_master"
  on public.empresas
  for update
  to authenticated
  using (
    (id = public.current_user_empresa_id() and public.current_user_rol() = 'dueno')
    or public.current_user_rol() = 'master'
  )
  with check (
    (id = public.current_user_empresa_id() and public.current_user_rol() = 'dueno')
    or public.current_user_rol() = 'master'
  );

-- PERFILES_USUARIOS
drop policy if exists "perfiles_select_own_tenant_or_master" on public.perfiles_usuarios;
create policy "perfiles_select_own_tenant_or_master"
  on public.perfiles_usuarios
  for select
  to authenticated
  using (
    id = auth.uid()
    or empresa_id = public.current_user_empresa_id()
    or public.current_user_rol() = 'master'
  );

drop policy if exists "perfiles_update_own_or_dueno_or_master" on public.perfiles_usuarios;
create policy "perfiles_update_own_or_dueno_or_master"
  on public.perfiles_usuarios
  for update
  to authenticated
  using (
    id = auth.uid()
    or (
      empresa_id = public.current_user_empresa_id()
      and public.current_user_rol() = 'dueno'
    )
    or public.current_user_rol() = 'master'
  )
  with check (
    id = auth.uid()
    or (
      empresa_id = public.current_user_empresa_id()
      and public.current_user_rol() = 'dueno'
      and rol::text in ('admin', 'operativo', 'contador', 'dueno')
    )
    or public.current_user_rol() = 'master'
  );

-- CATALOGO_ITEMS
drop policy if exists "catalogo_select_tenant" on public.catalogo_items;
create policy "catalogo_select_tenant"
  on public.catalogo_items
  for select
  to authenticated
  using (empresa_id = public.current_user_empresa_id());

drop policy if exists "catalogo_insert_tenant" on public.catalogo_items;
create policy "catalogo_insert_tenant"
  on public.catalogo_items
  for insert
  to authenticated
  with check (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

drop policy if exists "catalogo_update_tenant" on public.catalogo_items;
create policy "catalogo_update_tenant"
  on public.catalogo_items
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

drop policy if exists "catalogo_delete_tenant" on public.catalogo_items;
create policy "catalogo_delete_tenant"
  on public.catalogo_items
  for delete
  to authenticated
  using (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin')
  );

-- ORDENES
drop policy if exists "ordenes_select_tenant" on public.ordenes;
create policy "ordenes_select_tenant"
  on public.ordenes
  for select
  to authenticated
  using (empresa_id = public.current_user_empresa_id());

drop policy if exists "ordenes_insert_tenant" on public.ordenes;
create policy "ordenes_insert_tenant"
  on public.ordenes
  for insert
  to authenticated
  with check (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

drop policy if exists "ordenes_update_tenant" on public.ordenes;
create policy "ordenes_update_tenant"
  on public.ordenes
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

drop policy if exists "ordenes_delete_tenant" on public.ordenes;
create policy "ordenes_delete_tenant"
  on public.ordenes
  for delete
  to authenticated
  using (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin')
  );

-- MOVIMIENTOS_FINANCIEROS
drop policy if exists "movimientos_select_tenant" on public.movimientos_financieros;
create policy "movimientos_select_tenant"
  on public.movimientos_financieros
  for select
  to authenticated
  using (empresa_id = public.current_user_empresa_id());

drop policy if exists "movimientos_insert_tenant" on public.movimientos_financieros;
create policy "movimientos_insert_tenant"
  on public.movimientos_financieros
  for insert
  to authenticated
  with check (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo', 'contador')
  );

drop policy if exists "movimientos_update_tenant" on public.movimientos_financieros;
create policy "movimientos_update_tenant"
  on public.movimientos_financieros
  for update
  to authenticated
  using (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'contador')
  )
  with check (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'contador')
  );

drop policy if exists "movimientos_delete_tenant" on public.movimientos_financieros;
create policy "movimientos_delete_tenant"
  on public.movimientos_financieros
  for delete
  to authenticated
  using (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'contador')
  );

-- ============================================================================
-- 4. RPC crear_empleado_empresa (ALTA DE EMPLEADOS SIN CERRAR SESIÓN DEL DUEÑO)
-- ============================================================================

create or replace function public.crear_empleado_empresa(
  p_nombre text,
  p_celular text,
  p_rol text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_caller_empresa_id uuid;
  v_caller_rol text;
  v_nombre text;
  v_celular text;
  v_rol text;
  v_rol_typed public.perfiles_usuarios.rol%TYPE;
  v_auth_phone text;
  v_password text;
  v_empleado_id uuid;
begin
  if auth.uid() is null then
    raise exception 'No autorizado: sesión requerida.';
  end if;

  select empresa_id, rol::text
  into v_caller_empresa_id, v_caller_rol
  from public.perfiles_usuarios
  where id = auth.uid()
    and coalesce(activo, true) = true
  limit 1;

  if v_caller_rol is distinct from 'dueno' or v_caller_empresa_id is null then
    raise exception 'No autorizado: solo el dueño de la empresa puede dar de alta empleados.';
  end if;

  v_nombre := trim(coalesce(p_nombre, ''));
  v_celular := regexp_replace(coalesce(p_celular, ''), '\D', '', 'g');
  v_rol := lower(trim(coalesce(p_rol, '')));

  if v_nombre = '' then
    raise exception 'El nombre del empleado es obligatorio.';
  end if;

  if length(v_celular) <> 10 then
    raise exception 'El celular debe tener exactamente 10 dígitos numéricos.';
  end if;

  if v_rol not in ('admin', 'operativo', 'contador') then
    raise exception 'Rol inválido. Debe ser admin, operativo o contador.';
  end if;

  v_rol_typed := v_rol;

  if exists (
    select 1 from public.perfiles_usuarios where celular = v_celular
  ) then
    raise exception 'El celular % ya está registrado en otro usuario.', v_celular;
  end if;

  v_auth_phone := '52' || v_celular;

  if exists (
    select 1 from auth.users where phone = v_auth_phone
  ) then
    raise exception 'El celular % ya tiene una cuenta de acceso en auth.users.', v_celular;
  end if;

  v_password := 'XIRE' || right(v_celular, 4);
  v_empleado_id := gen_random_uuid();

  insert into auth.users (
    instance_id,
    id,
    aud,
    role,
    phone,
    encrypted_password,
    phone_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at
  )
  values (
    '00000000-0000-0000-0000-000000000000',
    v_empleado_id,
    'authenticated',
    'authenticated',
    v_auth_phone,
    crypt(v_password, gen_salt('bf')),
    now(),
    '{"provider":"phone","providers":["phone"]}'::jsonb,
    jsonb_build_object('nombre', v_nombre, 'empresa_id', v_caller_empresa_id),
    now(),
    now()
  );

  insert into public.perfiles_usuarios (
    id,
    empresa_id,
    nombre,
    celular,
    rol,
    debe_cambiar_password,
    activo
  )
  values (
    v_empleado_id,
    v_caller_empresa_id,
    v_nombre,
    v_celular,
    v_rol_typed,
    true,
    true
  );

  return jsonb_build_object(
    'empleado_id', v_empleado_id,
    'empresa_id', v_caller_empresa_id,
    'celular', v_celular,
    'rol', v_rol,
    'password_temporal', v_password
  );
end;
$$;

revoke all on function public.crear_empleado_empresa(text, text, text) from public;
grant execute on function public.crear_empleado_empresa(text, text, text) to authenticated;
