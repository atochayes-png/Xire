-- Ejecutar en el SQL Editor de Supabase para habilitar el módulo de Agenda / Citas:
-- 1. Crea la tabla `public.citas` con índice único para evitar traslapes activos por fecha/hora.
-- 2. Configura RLS multi-tenant para el Panel Operativo y acceso público seguro para `/negocio/[slug]`.
-- 3. Crea la función RPC `get_horas_ocupadas_publicas` para consultar solo horas ocupadas sin exponer datos de clientes.

-- ============================================================================
-- 1. TABLA `public.citas`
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
    origen in ('panel', 'tienda_publica')
  ),
  constraint citas_hora_formato_check check (
    hora ~ '^([01][0-9]|2[0-3]):(00|30)$'
  )
);

create index if not exists citas_empresa_fecha_idx
  on public.citas (empresa_id, fecha, hora);

create unique index if not exists citas_empresa_fecha_hora_activa_idx
  on public.citas (empresa_id, fecha, hora)
  where estado <> 'cancelada';

-- ============================================================================
-- 2. FUNCIÓN RPC PÚBLICA PARA HORARIOS OCUPADOS (SIN EXPONER DATOS PERSONALES)
-- ============================================================================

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
-- 3. POLÍTICAS RLS EN `public.citas`
-- ============================================================================

alter table public.citas enable row level security;

grant select, insert, update, delete on public.citas to authenticated;
grant insert on public.citas to anon;

-- Panel operativo: lectura por empresa
drop policy if exists "citas_select_tenant" on public.citas;
create policy "citas_select_tenant"
  on public.citas
  for select
  to authenticated
  using (empresa_id = public.current_user_empresa_id());

-- Panel operativo: alta por dueño, admin u operativo
drop policy if exists "citas_insert_tenant" on public.citas;
create policy "citas_insert_tenant"
  on public.citas
  for insert
  to authenticated
  with check (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

-- Panel operativo: actualización de estado/datos por dueño, admin u operativo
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

-- Panel operativo: eliminación por dueño o admin
drop policy if exists "citas_delete_tenant" on public.citas;
create policy "citas_delete_tenant"
  on public.citas
  for delete
  to authenticated
  using (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin')
  );

-- Tienda pública `/negocio/[slug]`: inserción de citas pendientes cuando el bloque está activo
-- Nota: el cliente público inserta sin RETURNING (.select()) para no exponer citas de terceros.
drop policy if exists "citas_insert_public_tienda" on public.citas;
create policy "citas_insert_public_tienda"
  on public.citas
  for insert
  to anon, authenticated
  with check (
    estado = 'pendiente'
    and origen = 'tienda_publica'
    and creado_por is null
    and exists (
      select 1
      from public.empresas e
      where e.id = citas.empresa_id
        and e.activa = true
        and coalesce((e.bloques_activos ->> 'agenda_citas')::boolean, false) = true
    )
  );
