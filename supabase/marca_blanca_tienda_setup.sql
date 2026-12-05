-- Ejecutar en el SQL Editor de Supabase para habilitar:
-- 1. Columnas de Marca Blanca, fotos de catálogo y detalles de orden web.
-- 2. Bucket público `xire-media` y políticas de almacenamiento por empresa_id.
-- 3. Políticas RLS públicas (anon/authenticated) para `/negocio/[slug]`.

-- ============================================================================
-- 1. ALINEACIÓN IDEMPOTENTE DE COLUMNAS
-- ============================================================================

alter table public.empresas
  add column if not exists identidad_visual jsonb not null default '{}'::jsonb;

alter table public.catalogo_items
  add column if not exists imagen_url text;

alter table public.ordenes
  add column if not exists subtotal numeric(12, 2) not null default 0,
  add column if not exists detalles_json jsonb not null default '{}'::jsonb;

-- ============================================================================
-- 2. BUCKET DE MEDIOS `xire-media` Y POLÍTICAS EN storage.objects
-- ============================================================================

insert into storage.buckets (id, name, public)
values ('xire-media', 'xire-media', true)
on conflict (id) do update
  set public = true;

drop policy if exists "xire_media_public_read" on storage.objects;
create policy "xire_media_public_read"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'xire-media');

drop policy if exists "xire_media_tenant_insert" on storage.objects;
create policy "xire_media_tenant_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'xire-media'
    and (storage.foldername(name))[1] = public.current_user_empresa_id()::text
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

drop policy if exists "xire_media_tenant_update" on storage.objects;
create policy "xire_media_tenant_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'xire-media'
    and (storage.foldername(name))[1] = public.current_user_empresa_id()::text
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  )
  with check (
    bucket_id = 'xire-media'
    and (storage.foldername(name))[1] = public.current_user_empresa_id()::text
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

drop policy if exists "xire_media_tenant_delete" on storage.objects;
create policy "xire_media_tenant_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'xire-media'
    and (storage.foldername(name))[1] = public.current_user_empresa_id()::text
    and public.current_user_rol() in ('dueno', 'admin', 'operativo')
  );

-- ============================================================================
-- 3. POLÍTICAS RLS PÚBLICAS PARA TIENDA `/negocio/[slug]`
-- ============================================================================

grant usage on schema public to anon;
grant select on public.empresas to anon;
grant select on public.catalogo_items to anon;
grant insert on public.ordenes to anon;

-- Lectura pública de empresas activas por slug
drop policy if exists "empresas_select_public_activa" on public.empresas;
create policy "empresas_select_public_activa"
  on public.empresas
  for select
  to anon, authenticated
  using (activa = true);

-- Lectura pública de productos activos pertenecientes a empresas activas
drop policy if exists "catalogo_select_public_activo" on public.catalogo_items;
create policy "catalogo_select_public_activo"
  on public.catalogo_items
  for select
  to anon, authenticated
  using (
    activo = true
    and exists (
      select 1
      from public.empresas e
      where e.id = catalogo_items.empresa_id
        and e.activa = true
    )
  );

-- Inserción pública de órdenes pendientes desde la tienda digital `/negocio/[slug]`
-- Nota: el cliente público inserta sin RETURNING (.select()) para no exponer órdenes de terceros.
drop policy if exists "ordenes_insert_public_tienda" on public.ordenes;
create policy "ordenes_insert_public_tienda"
  on public.ordenes
  for insert
  to anon, authenticated
  with check (
    estado::text = 'pendiente'
    and estatus_pago::text = 'pendiente'
    and creado_por is null
    and metodo_pago in ('efectivo', 'transferencia')
    and coalesce(subtotal, 0) >= 0
    and coalesce(total, 0) >= 0
    and exists (
      select 1
      from public.empresas e
      where e.id = ordenes.empresa_id
        and e.activa = true
    )
  );
