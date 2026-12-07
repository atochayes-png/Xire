-- ============================================================================
-- XIRE — FASE 3: OPERACIÓN MUTANTE, ÓRDENES DE TALLER, CITAS CON DURACIÓN Y
-- ADUANA DE PROSPECTOS CALIFICADOS
-- ============================================================================
-- Script 100% idempotente. Ejecutar en el SQL Editor de Supabase.

-- ----------------------------------------------------------------------------
-- 1. EXTENSIÓN DE `public.ordenes` PARA TALLERES Y ANTICIPOS
-- ----------------------------------------------------------------------------

alter table public.ordenes
  add column if not exists anticipo_pagado numeric(12, 2) not null default 0,
  add column if not exists saldo_pendiente numeric(12, 2) not null default 0,
  add column if not exists detalle_recepcion text not null default '';

update public.ordenes
set
  anticipo_pagado = coalesce(anticipo_pagado, 0),
  saldo_pendiente = coalesce(
    saldo_pendiente,
    case
      when estatus_pago = 'pagado' then 0
      else greatest(0, coalesce(total, 0) - coalesce(anticipo_pagado, 0))
    end
  ),
  detalle_recepcion = coalesce(detalle_recepcion, '')
where
  anticipo_pagado is null
  or saldo_pendiente is null
  or detalle_recepcion is null;

-- ----------------------------------------------------------------------------
-- 2. EXTENSIÓN DE `public.citas` PARA DURACIÓN Y MÚLTIPLES ESPECIALISTAS
-- ----------------------------------------------------------------------------

alter table public.citas
  add column if not exists duracion_min integer not null default 30,
  add column if not exists especialista_id uuid references public.perfiles_usuarios(id) on delete set null,
  add column if not exists especialista_nombre text;

update public.citas
set duracion_min = 30
where duracion_min is null or duracion_min <= 0;

create index if not exists citas_empresa_especialista_fecha_idx
  on public.citas (empresa_id, especialista_id, fecha, hora);

-- Permite múltiples citas a la misma hora cuando corresponden a distintos especialistas
drop index if exists public.citas_empresa_fecha_hora_activa_idx;
create unique index if not exists citas_empresa_fecha_hora_esp_activa_idx
  on public.citas (
    empresa_id,
    fecha,
    hora,
    coalesce(especialista_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  where estado <> 'cancelada';

-- ----------------------------------------------------------------------------
-- 3. TABLA `public.prospectos` PARA GIRO CAPTACIÓN Y ADUANA DE LEADS
-- ----------------------------------------------------------------------------

create table if not exists public.prospectos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  nombre text not null default '',
  telefono text not null default '',
  interes_especifico text not null default '',
  estado_calificacion text not null default 'sala_espera',
  documentos_adjuntos jsonb not null default '[]'::jsonb,
  datos_calificados jsonb not null default '{}'::jsonb,
  cita_agendada_at timestamptz,
  asesor_id uuid references public.perfiles_usuarios(id) on delete set null,
  origen text not null default 'panel',
  notas text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Asegura columnas si la tabla `prospectos` ya existía previamente
alter table public.prospectos
  add column if not exists empresa_id uuid references public.empresas(id) on delete cascade,
  add column if not exists nombre text not null default '',
  add column if not exists telefono text not null default '',
  add column if not exists interes_especifico text not null default '',
  add column if not exists estado_calificacion text not null default 'sala_espera',
  add column if not exists documentos_adjuntos jsonb not null default '[]'::jsonb,
  add column if not exists datos_calificados jsonb not null default '{}'::jsonb,
  add column if not exists cita_agendada_at timestamptz,
  add column if not exists asesor_id uuid references public.perfiles_usuarios(id) on delete set null,
  add column if not exists origen text not null default 'panel',
  add column if not exists notas text not null default '',
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

update public.prospectos
set
  nombre = coalesce(nombre, ''),
  telefono = coalesce(telefono, ''),
  interes_especifico = coalesce(interes_especifico, ''),
  estado_calificacion = case
    when estado_calificacion in ('calificado', 'sala_espera', 'archivado')
      then estado_calificacion
    else 'sala_espera'
  end,
  documentos_adjuntos = coalesce(documentos_adjuntos, '[]'::jsonb),
  datos_calificados = coalesce(datos_calificados, '{}'::jsonb),
  origen = case
    when origen in ('panel', 'chat_ia', 'tienda_publica') then origen
    else 'panel'
  end,
  notas = coalesce(notas, '');

alter table public.prospectos
  drop constraint if exists prospectos_estado_calificacion_check;
alter table public.prospectos
  add constraint prospectos_estado_calificacion_check
  check (estado_calificacion in ('calificado', 'sala_espera', 'archivado'));

alter table public.prospectos
  drop constraint if exists prospectos_origen_check;
alter table public.prospectos
  add constraint prospectos_origen_check
  check (origen in ('panel', 'chat_ia', 'tienda_publica'));

create index if not exists prospectos_empresa_estado_idx
  on public.prospectos (empresa_id, estado_calificacion, created_at desc);

-- ----------------------------------------------------------------------------
-- 4. RLS MULTI-TENANT Y PERMISOS PARA `public.prospectos`
-- ----------------------------------------------------------------------------

alter table public.prospectos enable row level security;

grant select, insert, update, delete on public.prospectos to authenticated;
grant insert on public.prospectos to anon;

drop policy if exists "prospectos_select_tenant" on public.prospectos;
create policy "prospectos_select_tenant"
  on public.prospectos
  for select
  to authenticated
  using (empresa_id = public.current_user_empresa_id());

drop policy if exists "prospectos_insert_tenant" on public.prospectos;
create policy "prospectos_insert_tenant"
  on public.prospectos
  for insert
  to authenticated
  with check (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

drop policy if exists "prospectos_update_tenant" on public.prospectos;
create policy "prospectos_update_tenant"
  on public.prospectos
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

drop policy if exists "prospectos_delete_tenant" on public.prospectos;
create policy "prospectos_delete_tenant"
  on public.prospectos
  for delete
  to authenticated
  using (
    empresa_id = public.current_user_empresa_id()
    and public.current_user_rol() in ('dueno', 'admin')
  );

-- Captura pública desde chat/tienda hacia empresas activas
drop policy if exists "prospectos_insert_public_chat" on public.prospectos;
create policy "prospectos_insert_public_chat"
  on public.prospectos
  for insert
  to anon, authenticated
  with check (
    origen in ('chat_ia', 'tienda_publica')
    and exists (
      select 1
      from public.empresas e
      where e.id = prospectos.empresa_id
        and e.activa = true
    )
  );

-- ----------------------------------------------------------------------------
-- 5. REALTIME PARA `public.prospectos`
-- ----------------------------------------------------------------------------

do $$
begin
  if to_regclass('public.prospectos') is not null then
    alter publication supabase_realtime add table public.prospectos;
  end if;
exception
  when duplicate_object then null;
  when others then null;
end $$;
