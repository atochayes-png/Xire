-- ============================================================================
-- XIRE — FASE 4: CEREBRO GEMINI CAMALEÓNICO, ADUANA AUTÓNOMA DE LEADS Y
-- ADJUNTOS PÚBLICOS DE PROSPECTOS / TALLERES
-- ============================================================================
-- Script 100% idempotente. Ejecutar en el SQL Editor de Supabase.

-- ----------------------------------------------------------------------------
-- 1. POLÍTICA SEGURA DE SUBIDA PÚBLICA EN `xire-media` SOLO PARA `/adjuntos/`
-- ----------------------------------------------------------------------------
-- Permite que clientes en `/negocio/[slug]` suban su INE, comprobante o foto
-- de falla únicamente dentro de `<empresa_id>/adjuntos/...` para empresas activas.

drop policy if exists "xire_media_public_adjuntos_insert" on storage.objects;
create policy "xire_media_public_adjuntos_insert"
  on storage.objects
  for insert
  to anon, authenticated
  with check (
    bucket_id = 'xire-media'
    and (storage.foldername(name))[2] = 'adjuntos'
    and exists (
      select 1
      from public.empresas e
      where e.id::text = (storage.foldername(name))[1]
        and e.activa = true
    )
  );

-- ----------------------------------------------------------------------------
-- 2. RPC `registrar_o_actualizar_prospecto_chat` PARA ADUANA AUTÓNOMA (IA)
-- ----------------------------------------------------------------------------
-- Permite al chat público registrar un prospecto o promoverlo de `sala_espera`
-- a `calificado` y adjuntar documentos sin exponer `SELECT`/`UPDATE` directo a `anon`.

create or replace function public.registrar_o_actualizar_prospecto_chat(
  p_empresa_id uuid,
  p_prospecto_id uuid default null,
  p_nombre text default null,
  p_telefono text default null,
  p_interes_especifico text default null,
  p_estado_calificacion text default 'sala_espera',
  p_documentos_adjuntos jsonb default null,
  p_datos_calificados jsonb default null,
  p_cita_agendada_at timestamptz default null,
  p_notas text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_estado text;
  v_tel text;
  v_id uuid;
begin
  if p_empresa_id is null then
    return jsonb_build_object('ok', false, 'error', 'empresa_id es obligatorio.');
  end if;

  if not exists (
    select 1 from public.empresas e where e.id = p_empresa_id and e.activa = true
  ) then
    return jsonb_build_object('ok', false, 'error', 'Empresa no disponible.');
  end if;

  v_estado := lower(trim(coalesce(p_estado_calificacion, 'sala_espera')));
  if v_estado not in ('calificado', 'sala_espera', 'archivado') then
    v_estado := 'sala_espera';
  end if;

  v_tel := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  if length(v_tel) > 10 then
    v_tel := right(v_tel, 10);
  end if;

  if p_prospecto_id is not null and exists (
    select 1
    from public.prospectos pr
    where pr.id = p_prospecto_id
      and pr.empresa_id = p_empresa_id
      and pr.origen in ('chat_ia', 'tienda_publica')
  ) then
    update public.prospectos
    set
      nombre = coalesce(nullif(trim(p_nombre), ''), nombre),
      telefono = case when v_tel <> '' then v_tel else telefono end,
      interes_especifico = coalesce(nullif(trim(p_interes_especifico), ''), interes_especifico),
      estado_calificacion = case
        when p_estado_calificacion is not null then v_estado
        else estado_calificacion
      end,
      documentos_adjuntos = coalesce(p_documentos_adjuntos, documentos_adjuntos),
      datos_calificados = case
        when p_datos_calificados is not null then coalesce(datos_calificados, '{}'::jsonb) || p_datos_calificados
        else datos_calificados
      end,
      cita_agendada_at = coalesce(p_cita_agendada_at, cita_agendada_at),
      notas = coalesce(nullif(trim(p_notas), ''), notas),
      updated_at = now()
    where id = p_prospecto_id
      and empresa_id = p_empresa_id
    returning id into v_id;

    return jsonb_build_object(
      'ok', true,
      'id', v_id,
      'estado_calificacion', v_estado
    );
  end if;

  insert into public.prospectos (
    empresa_id,
    nombre,
    telefono,
    interes_especifico,
    estado_calificacion,
    documentos_adjuntos,
    datos_calificados,
    cita_agendada_at,
    origen,
    notas
  )
  values (
    p_empresa_id,
    coalesce(nullif(trim(p_nombre), ''), 'Prospecto Chat IA'),
    v_tel,
    coalesce(trim(p_interes_especifico), ''),
    v_estado,
    coalesce(p_documentos_adjuntos, '[]'::jsonb),
    coalesce(p_datos_calificados, '{}'::jsonb),
    p_cita_agendada_at,
    'chat_ia',
    coalesce(trim(p_notas), '')
  )
  returning id into v_id;

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'estado_calificacion', v_estado
  );
end;
$$;

revoke all on function public.registrar_o_actualizar_prospecto_chat(
  uuid, uuid, text, text, text, text, jsonb, jsonb, timestamptz, text
) from public;
grant execute on function public.registrar_o_actualizar_prospecto_chat(
  uuid, uuid, text, text, text, text, jsonb, jsonb, timestamptz, text
) to anon, authenticated;
