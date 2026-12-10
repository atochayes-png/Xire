import type { CatalogoItem, Json, ProductoVariante } from '@/types/database';
import { supabase } from '@/lib/supabase';

const CATALOGO_PAGE_SIZE = 1000;

/**
 * Carga todo el catálogo de una empresa paginando en bloques de 1,000 filas
 * para soportar catálogos con más de 2,000 SKUs sin truncamiento de PostgREST.
 */
export async function fetchAllCatalogoItems(
  empresaId: string,
  options?: { onlyActive?: boolean; orderByCategoria?: boolean }
): Promise<{ data: CatalogoItem[]; error: string | null }> {
  const onlyActive = options?.onlyActive ?? false;
  const orderByCategoria = options?.orderByCategoria ?? false;
  const allRows: CatalogoItem[] = [];
  let offset = 0;

  while (true) {
    let query = supabase
      .from('catalogo_items')
      .select('*')
      .eq('empresa_id', empresaId);

    if (onlyActive) {
      query = query.eq('activo', true);
    }
    if (orderByCategoria) {
      query = query.order('categoria', { ascending: true });
    }
    query = query
      .order('nombre', { ascending: true })
      .range(offset, offset + CATALOGO_PAGE_SIZE - 1);

    const { data, error } = await query;
    if (error) {
      return { data: allRows, error: error.message };
    }
    if (!data || data.length === 0) {
      break;
    }
    allRows.push(...data);
    if (data.length < CATALOGO_PAGE_SIZE) {
      break;
    }
    offset += CATALOGO_PAGE_SIZE;
  }

  return { data: allRows, error: null };
}

function leerObjetoJsonSeguro(
  raw: Json | null | undefined
): Record<string, unknown> | null {
  if (raw == null) return null;
  let source: unknown = raw;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return null;
    try {
      source = JSON.parse(trimmed) as unknown;
    } catch {
      return null;
    }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return null;
  }
  return source as Record<string, unknown>;
}

/**
 * Extrae de forma segura el arreglo de variantes desde `catalogo_items.atributos_extra`.
 * Tolera `null`, `undefined`, JSON stringificado o estructuras incompletas.
 */
export function parseVariantesCatalogo(
  atributosExtra: Json | null | undefined
): ProductoVariante[] {
  const obj = leerObjetoJsonSeguro(atributosExtra);
  if (!obj) return [];

  const rawVariantes = obj.variantes;
  if (!Array.isArray(rawVariantes)) return [];

  const result: ProductoVariante[] = [];
  for (const entry of rawVariantes) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const etiqueta = typeof rec.etiqueta === 'string' ? rec.etiqueta.trim() : '';
    const precio = Number(rec.precio);
    if (!etiqueta || !Number.isFinite(precio) || precio < 0) continue;
    result.push({
      etiqueta,
      precio: Math.round(precio * 100) / 100,
    });
  }
  return result;
}

/**
 * Construye el objeto `atributos_extra` preservando otros atributos existentes.
 */
export function buildAtributosExtraConVariantes(
  existing: Json | null | undefined,
  variantes: ProductoVariante[]
): Json {
  const base: Record<string, Json | undefined> = {};
  const parsed = leerObjetoJsonSeguro(existing);
  if (parsed) {
    for (const [k, v] of Object.entries(parsed)) {
      if (k !== 'variantes' && v !== undefined) {
        base[k] = v as Json;
      }
    }
  }

  const cleanVariantes = variantes
    .map((v) => ({
      etiqueta: v.etiqueta.trim(),
      precio: Math.round(Number(v.precio) * 100) / 100,
    }))
    .filter(
      (v) => v.etiqueta.length > 0 && Number.isFinite(v.precio) && v.precio >= 0
    );

  if (cleanVariantes.length > 0) {
    base.variantes = cleanVariantes as unknown as Json;
  }

  return base as Json;
}

export function isControlarInventarioItem(
  item: Pick<CatalogoItem, 'controlar_stock' | 'controlar_inventario'>
): boolean {
  return Boolean(item.controlar_inventario ?? item.controlar_stock);
}

export function getStockMinimoItem(
  item: Pick<CatalogoItem, 'stock_minimo'>
): number {
  const n = Number(item.stock_minimo);
  return Number.isFinite(n) && n >= 0 ? n : 3;
}

export function getUnidadMedidaItem(
  item: Pick<CatalogoItem, 'unidad_medida' | 'unidad'>
): string {
  const u =
    typeof item.unidad === 'string' && item.unidad.trim()
      ? item.unidad.trim()
      : typeof item.unidad_medida === 'string'
        ? item.unidad_medida.trim()
        : '';
  return u || 'piezas';
}

export function getPrecioYVariantesItem(
  item: Pick<CatalogoItem, 'precio' | 'atributos_extra'>
): {
  precioBase: number;
  tieneVariantes: boolean;
  variantes: ProductoVariante[];
} {
  const variantes = parseVariantesCatalogo(item.atributos_extra);
  if (variantes.length === 0) {
    return {
      precioBase: Number(item.precio) || 0,
      tieneVariantes: false,
      variantes: [],
    };
  }
  const minPrecio = variantes.reduce(
    (min, v) => (v.precio < min ? v.precio : min),
    variantes[0].precio
  );
  return {
    precioBase: minPrecio,
    tieneVariantes: true,
    variantes,
  };
}
