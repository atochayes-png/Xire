-- Ejecutar en el SQL Editor de Supabase para crear el usuario MASTER inicial.
-- Teléfono de acceso: 9993351889 (formato auth: 529993351889)

with nuevo_usuario as (
  insert into auth.users (
    instance_id, id, aud, role, phone, encrypted_password,
    phone_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  values (
    '00000000-0000-0000-0000-000000000000',
    uuid_generate_v4(),
    'authenticated',
    'authenticated',
    '529993351889',
    crypt('XIRE1889', gen_salt('bf')),
    now(),
    '{"provider":"phone","providers":["phone"]}',
    '{}',
    now(),
    now()
  )
  returning id
)
insert into public.perfiles_usuarios (id, empresa_id, nombre, celular, rol, debe_cambiar_password)
select id, null, 'Master XIRE', '9993351889', 'master', false
from nuevo_usuario;
