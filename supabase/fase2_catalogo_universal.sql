-- ============================================================================
-- XIRE — FASE 2: CATÁLOGO UNIVERSAL DE 12 COLUMNAS E ÍNDICE UPSERT
-- ============================================================================
-- Script 100% idempotente. Ejecutar en el SQL Editor de Supabase.
-- Tabla objetivo: public.catalogo_items (tabla principal de artículos/servicios).

-- ----------------------------------------------------------------------------
-- 1. COLUMNAS UNIVERSALES (IDEMPOTENTE)
-- ----------------------------------------------------------------------------

alter table public.catalogo_items
  add column if not exists categoria text default 'General',
  add column if not exists nombre text,
  add column if not exists precio numeric(12,2) not null default 0,
  add column if not exists tipo text not null default 'producto',
  add column if not exists unidad text not null default 'pieza',
  add column if not exists stock_actual numeric(12,2),
  add column if not exists stock_minimo numeric(12,2) not null default 0,
  add column if not exists duracion_min integer not null default 30,
  add column if not exists anticipo_sugerido numeric(12,2) not null default 0,
  add column if not exists descripcion_ia text not null default '',
  add column if not exists sugerencia_upsell text not null default '',
  add column if not exists disponible boolean not null default true;

-- ----------------------------------------------------------------------------
-- 2. NORMALIZACIÓN DE TIPOS, NULOS Y DEFAULTS PARA COMPATIBILIDAD
-- ----------------------------------------------------------------------------

-- Asegura que `categoria` nunca sea NULL ni vacía antes de imponer NOT NULL
update public.catalogo_items
set categoria = 'General'
where categoria is null or trim(categoria) = '';

alter table public.catalogo_items
  alter column categoria set default 'General',
  alter column categoria set not null;

-- Asegura que `nombre` no sea NULL
update public.catalogo_items
set nombre = 'Artículo sin nombre'
where nombre is null or trim(nombre) = '';

alter table public.catalogo_items
  alter column nombre set not null;

-- Asegura `precio` numeric(12,2) not null default 0
update public.catalogo_items
set precio = 0
where precio is null;

alter table public.catalogo_items
  alter column precio type numeric(12,2) using coalesce(precio, 0)::numeric(12,2),
  alter column precio set default 0,
  alter column precio set not null;

-- `stock_actual` debe permitir NULL (ej. servicios o platillos al momento sin control de stock)
alter table public.catalogo_items
  alter column stock_actual type numeric(12,2) using stock_actual::numeric(12,2),
  alter column stock_actual drop not null,
  alter column stock_actual set default null;

-- `stock_minimo` numeric(12,2) default 0
update public.catalogo_items
set stock_minimo = 0
where stock_minimo is null;

alter table public.catalogo_items
  alter column stock_minimo type numeric(12,2) using coalesce(stock_minimo, 0)::numeric(12,2),
  alter column stock_minimo set default 0;

-- Sincroniza valores legados hacia las columnas universales sin sobrescribir datos previos
update public.catalogo_items
set
  tipo = case
    when lower(trim(coalesce(tipo, ''))) in ('producto', 'servicio', 'paquete', 'propiedad')
      then lower(trim(tipo))
    else 'producto'
  end,
  unidad = coalesce(
    nullif(trim(unidad), ''),
    nullif(trim(unidad_medida), ''),
    'pieza'
  ),
  descripcion_ia = case
    when coalesce(trim(descripcion_ia), '') = '' and coalesce(trim(descripcion), '') <> ''
      then trim(descripcion)
    else coalesce(descripcion_ia, '')
  end,
  sugerencia_upsell = coalesce(sugerencia_upsell, ''),
  duracion_min = coalesce(duracion_min, 30),
  anticipo_sugerido = coalesce(anticipo_sugerido, 0),
  disponible = coalesce(disponible, activo, true);

-- Restricción de valores válidos para `tipo`
alter table public.catalogo_items
  drop constraint if exists catalogo_items_tipo_check;

alter table public.catalogo_items
  add constraint catalogo_items_tipo_check
  check (tipo in ('producto', 'servicio', 'paquete', 'propiedad'));

-- ----------------------------------------------------------------------------
-- 3. DESDUPLICACIÓN SEGURA E ÍNDICE ÚNICO COMPUESTO PARA UPSERT
-- ----------------------------------------------------------------------------
-- Si ya existían artículos repetidos con la misma (empresa_id, categoria, nombre),
-- renombra únicamente los duplicados conservando todas las filas y referencias.

with duplicados as (
  select
    id,
    row_number() over (
      partition by empresa_id, lower(trim(categoria)), lower(trim(nombre))
      order by coalesce(updated_at, created_at) desc nulls last, id asc
    ) as rn
  from public.catalogo_items
)
update public.catalogo_items c
set nombre = trim(c.nombre) || ' (' || d.rn || ')'
from duplicados d
where c.id = d.id
  and d.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalogo_empresa_cat_nombre
  ON public.catalogo_items (empresa_id, lower(trim(categoria)), lower(trim(nombre)));
