-- ============================================================================
-- XIRE — FASE 1: CIMIENTO CAMALEÓNICO DE 5 GIROS MAESTROS, INTERRUPTORES
-- OPERATIVOS Y MEDIOS DE PAGO DIGITALES (LEY DE ECONOMÍA DIGITAL MÉXICO)
-- ============================================================================
-- Script 100% idempotente. Ejecutar en el SQL Editor de Supabase.
-- Tabla objetivo: public.empresas (tabla principal de comercios en XIRE).

-- ----------------------------------------------------------------------------
-- 1. COLUMNAS IDEMPOTENTES EN public.empresas
-- ----------------------------------------------------------------------------

alter table public.empresas
  add column if not exists giro_maestro text not null default 'comercio',
  add column if not exists modulos_activos jsonb not null default '{}'::jsonb,
  add column if not exists requisitos_calificacion text not null default '',
  add column if not exists medios_pago_digitales jsonb not null default
    '{"efectivo": true, "transferencia_spei": true, "tarjeta": false, "billetera_digital": false, "detalle_cuenta": ""}'::jsonb;

-- Normaliza nulos previos si alguna columna existía sin NOT NULL
update public.empresas
set
  giro_maestro = coalesce(nullif(trim(giro_maestro), ''), 'comercio'),
  modulos_activos = coalesce(modulos_activos, '{}'::jsonb),
  requisitos_calificacion = coalesce(requisitos_calificacion, ''),
  medios_pago_digitales = coalesce(
    medios_pago_digitales,
    '{"efectivo": true, "transferencia_spei": true, "tarjeta": false, "billetera_digital": false, "detalle_cuenta": ""}'::jsonb
  )
where
  giro_maestro is null
  or trim(giro_maestro) = ''
  or modulos_activos is null
  or requisitos_calificacion is null
  or medios_pago_digitales is null;

-- Restricción de valores permitidos para giro_maestro
alter table public.empresas
  drop constraint if exists empresas_giro_maestro_check;

alter table public.empresas
  add constraint empresas_giro_maestro_check
  check (
    giro_maestro in (
      'gastronomia',
      'comercio',
      'citas',
      'talleres',
      'captacion'
    )
  );

create index if not exists empresas_giro_maestro_idx
  on public.empresas (giro_maestro);

-- ----------------------------------------------------------------------------
-- 2. MIGRACIÓN SEGURA DE GIROS EXISTENTES SIN PÉRDIDA DE DATOS
-- ----------------------------------------------------------------------------
-- Mapea `empresas.giro` (texto legado) hacia uno de los 5 `giro_maestro` y
-- precarga `modulos_activos` respetando `bloques_activos.agenda_citas` y
-- `entrenamiento_asistente.tiene_envio`.
-- Solo inicializa empresas cuyo `modulos_activos` esté vacío ('{}'::jsonb),
-- de modo que re-ejecutar el script no sobrescribe ajustes manuales del dueño.

with clasificacion as (
  select
    e.id,
    case
      when translate(lower(coalesce(e.giro, '')), 'áéíóúüñ', 'aeiouun') ~
        '(gastronom|alimento|comida|bebida|restaur|taquer|pizz|cafe|cafeter|cocina|fonda|repost|panad|pastel|sushi|hamburg|antoj|marisc|helad|loncher|bar)'
        then 'gastronomia'
      when translate(lower(coalesce(e.giro, '')), 'áéíóúüñ', 'aeiouun') ~
        '(taller|mecan|celular|modist|lavand|carpint|repar|manten|sastr|herrer|electron)'
        then 'talleres'
      when translate(lower(coalesce(e.giro, '')), 'áéíóúüñ', 'aeiouun') ~
        '(inmobil|bienes raic|real estate|seminuev|lote de aut|venta de aut|agencia de aut|concesionar|salon de event|eventos|credit|b2b|captacion|hipotec|asegur|construct)'
        then 'captacion'
      when translate(lower(coalesce(e.giro, '')), 'áéíóúüñ', 'aeiouun') ~
        '(cita|salud|belleza|barber|estetic|medic|dent|odont|psicolog|spa|clinic|consult|veterin|masaje|gym)'
        then 'citas'
      else 'comercio'
    end as giro_mapeado,
    lower(coalesce(e.bloques_activos->>'agenda_citas', 'false')) = 'true' as legacy_agenda,
    lower(coalesce(e.identidad_visual->'entrenamiento_asistente'->>'tiene_envio', 'false')) = 'true' as legacy_envio
  from public.empresas e
  where e.modulos_activos is null or e.modulos_activos = '{}'::jsonb
)
update public.empresas e
set
  giro_maestro = c.giro_mapeado,
  modulos_activos = (
    case c.giro_mapeado
      when 'gastronomia' then jsonb_build_object(
        'mesas_meseros', false,
        'cocina_comandas', true,
        'delivery_envios', true,
        'pedidos_anticipados', false,
        'control_inventario', false,
        'venta_granel', false,
        'agenda_citas', c.legacy_agenda,
        'multiples_especialistas', false,
        'ordenes_trabajo', false,
        'filtro_leads_documentos', false
      )
      when 'citas' then jsonb_build_object(
        'mesas_meseros', false,
        'cocina_comandas', false,
        'delivery_envios', c.legacy_envio,
        'pedidos_anticipados', false,
        'control_inventario', false,
        'venta_granel', false,
        'agenda_citas', true,
        'multiples_especialistas', false,
        'ordenes_trabajo', false,
        'filtro_leads_documentos', false
      )
      when 'talleres' then jsonb_build_object(
        'mesas_meseros', false,
        'cocina_comandas', false,
        'delivery_envios', c.legacy_envio,
        'pedidos_anticipados', true,
        'control_inventario', false,
        'venta_granel', false,
        'agenda_citas', c.legacy_agenda,
        'multiples_especialistas', false,
        'ordenes_trabajo', true,
        'filtro_leads_documentos', false
      )
      when 'captacion' then jsonb_build_object(
        'mesas_meseros', false,
        'cocina_comandas', false,
        'delivery_envios', false,
        'pedidos_anticipados', false,
        'control_inventario', false,
        'venta_granel', false,
        'agenda_citas', true,
        'multiples_especialistas', false,
        'ordenes_trabajo', false,
        'filtro_leads_documentos', true
      )
      else jsonb_build_object(
        'mesas_meseros', false,
        'cocina_comandas', false,
        'delivery_envios', c.legacy_envio,
        'pedidos_anticipados', false,
        'control_inventario', true,
        'venta_granel', false,
        'agenda_citas', c.legacy_agenda,
        'multiples_especialistas', false,
        'ordenes_trabajo', false,
        'filtro_leads_documentos', false
      )
    end
  ),
  medios_pago_digitales =
    '{"efectivo": true, "transferencia_spei": true, "tarjeta": false, "billetera_digital": false, "detalle_cuenta": ""}'::jsonb
    || coalesce(e.medios_pago_digitales, '{}'::jsonb)
from clasificacion c
where e.id = c.id;
