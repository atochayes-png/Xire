-- ============================================================================
-- XIRE — MIGRACIÓN IDEMPOTENTE: CATÁLOGO UNIVERSAL JERÁRQUICO
-- (Categoría -> Subcategoría -> SKU Atómico)
-- ============================================================================
-- Seguro para ejecutar múltiples veces en Supabase SQL Editor o vía CLI.

-- 1. Columnas jerárquicas y de SKU en `public.catalogo_items`
ALTER TABLE public.catalogo_items
  ADD COLUMN IF NOT EXISTS subcategoria TEXT,
  ADD COLUMN IF NOT EXISTS codigo_sku TEXT,
  ADD COLUMN IF NOT EXISTS imagen_url TEXT,
  ADD COLUMN IF NOT EXISTS unidad TEXT NOT NULL DEFAULT 'pieza',
  ADD COLUMN IF NOT EXISTS stock_actual NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS stock_minimo NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS descripcion_ia TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sugerencia_upsell TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS disponible BOOLEAN NOT NULL DEFAULT true;

-- Normaliza cadenas vacías en columnas opcionales a NULL para mantener limpieza
UPDATE public.catalogo_items
SET subcategoria = NULL
WHERE subcategoria IS NOT NULL AND trim(subcategoria) = '';

UPDATE public.catalogo_items
SET codigo_sku = NULL
WHERE codigo_sku IS NOT NULL AND trim(codigo_sku) = '';

-- 2. Índices compuestos para filtrado rápido por empresa, categoría, subcategoría y SKU
CREATE INDEX IF NOT EXISTS idx_catalogo_cat_sub
  ON public.catalogo_items (empresa_id, categoria, subcategoria);

CREATE INDEX IF NOT EXISTS idx_catalogo_sku
  ON public.catalogo_items (empresa_id, codigo_sku)
  WHERE codigo_sku IS NOT NULL AND trim(codigo_sku) <> '';

-- 3. Actualiza índice único para permitir el mismo nombre en distintas subcategorías (SKUs atómicos)
WITH duplicados AS (
  SELECT
    id,
    row_number() OVER (
      PARTITION BY
        empresa_id,
        lower(trim(coalesce(categoria, 'General'))),
        lower(trim(coalesce(subcategoria, ''))),
        lower(trim(nombre))
      ORDER BY coalesce(updated_at, created_at) DESC NULLS LAST, id ASC
    ) AS rn
  FROM public.catalogo_items
)
UPDATE public.catalogo_items c
SET nombre = trim(c.nombre) || ' (' || d.rn || ')'
FROM duplicados d
WHERE c.id = d.id
  AND d.rn > 1;

DROP INDEX IF EXISTS public.idx_catalogo_empresa_cat_nombre;

CREATE UNIQUE INDEX IF NOT EXISTS idx_catalogo_empresa_cat_sub_nombre
  ON public.catalogo_items (
    empresa_id,
    lower(trim(coalesce(categoria, 'General'))),
    lower(trim(coalesce(subcategoria, ''))),
    lower(trim(nombre))
  );
