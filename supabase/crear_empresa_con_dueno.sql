-- Ejecutar en el SQL Editor de Supabase para habilitar el alta "llave en mano"
-- de empresas y sus dueños desde el Panel Master sin cerrar la sesión actual.

create or replace function public.crear_empresa_con_dueno(
  p_nombre_empresa text,
  p_slug text,
  p_giro text,
  p_datos_fiscales jsonb,
  p_bloques_activos jsonb,
  p_nombre_dueno text,
  p_celular_dueno text,
  p_password_temporal text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_nombre_empresa text;
  v_slug text;
  v_giro text;
  v_nombre_dueno text;
  v_celular text;
  v_auth_phone text;
  v_password text;
  v_empresa_id uuid;
  v_dueno_id uuid;
begin
  if auth.uid() is null then
    raise exception 'No autorizado: sesión requerida.';
  end if;

  if not exists (
    select 1
    from public.perfiles_usuarios
    where id = auth.uid()
      and rol = 'master'
      and coalesce(activo, true) = true
  ) then
    raise exception 'No autorizado: solo el usuario master puede registrar empresas.';
  end if;

  v_nombre_empresa := trim(coalesce(p_nombre_empresa, ''));
  v_slug := lower(trim(coalesce(p_slug, '')));
  v_giro := trim(coalesce(p_giro, ''));
  v_nombre_dueno := trim(coalesce(p_nombre_dueno, ''));
  v_celular := regexp_replace(coalesce(p_celular_dueno, ''), '\D', '', 'g');
  v_password := trim(coalesce(p_password_temporal, ''));

  if v_nombre_empresa = '' or v_slug = '' or v_giro = '' then
    raise exception 'Nombre comercial, slug y giro del negocio son obligatorios.';
  end if;

  if v_nombre_dueno = '' then
    raise exception 'El nombre completo del dueño es obligatorio.';
  end if;

  if length(v_celular) <> 10 then
    raise exception 'El celular del dueño debe tener exactamente 10 dígitos numéricos.';
  end if;

  if length(v_password) < 6 then
    raise exception 'La contraseña temporal debe tener al menos 6 caracteres.';
  end if;

  if exists (
    select 1 from public.empresas where slug = v_slug
  ) then
    raise exception 'El slug "%" ya está registrado en otra empresa.', v_slug;
  end if;

  if exists (
    select 1 from public.perfiles_usuarios where celular = v_celular
  ) then
    raise exception 'El celular % ya existe en perfiles_usuarios.', v_celular;
  end if;

  v_auth_phone := '52' || v_celular;

  if exists (
    select 1 from auth.users where phone = v_auth_phone
  ) then
    raise exception 'El celular % ya tiene una cuenta de acceso en auth.users.', v_celular;
  end if;

  insert into public.empresas (
    nombre,
    slug,
    giro,
    datos_fiscales,
    bloques_activos,
    activa
  )
  values (
    v_nombre_empresa,
    v_slug,
    v_giro,
    coalesce(p_datos_fiscales, '{}'::jsonb),
    coalesce(p_bloques_activos, '{}'::jsonb),
    true
  )
  returning id into v_empresa_id;

  v_dueno_id := gen_random_uuid();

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
    v_dueno_id,
    'authenticated',
    'authenticated',
    v_auth_phone,
    crypt(v_password, gen_salt('bf')),
    now(),
    '{"provider":"phone","providers":["phone"]}'::jsonb,
    jsonb_build_object('nombre', v_nombre_dueno),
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
    v_dueno_id,
    v_empresa_id,
    v_nombre_dueno,
    v_celular,
    'dueno',
    true,
    true
  );

  return jsonb_build_object(
    'empresa_id', v_empresa_id,
    'dueno_id', v_dueno_id,
    'slug', v_slug
  );
end;
$$;

revoke all on function public.crear_empresa_con_dueno(text, text, text, jsonb, jsonb, text, text, text) from public;
grant execute on function public.crear_empresa_con_dueno(text, text, text, jsonb, jsonb, text, text, text) to authenticated;
