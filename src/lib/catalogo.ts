import * as XLSX from 'xlsx';
import type { CatalogoItem, Json, ProductoVariante } from '@/types/database';

export interface CatalogoImportDraftRow {
  uid: string;
  nombre: string;
  categoria: string;
  precio: number;
  descripcion: string;
  costo_insumo: number;
  stock_actual: number;
  controlar_stock: boolean;
  variantes: ProductoVariante[];
}

function crearUid(prefix = 'imp'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function leerObjetoJsonSeguro(raw: Json | null | undefined): Record<string, unknown> | null {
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
    .filter((v) => v.etiqueta.length > 0 && Number.isFinite(v.precio) && v.precio >= 0);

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
  item: Pick<CatalogoItem, 'unidad_medida'>
): string {
  const u = typeof item.unidad_medida === 'string' ? item.unidad_medida.trim() : '';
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

function parseNumeroPrecio(raw: string): number | null {
  const cleaned = raw.replace(/\$/g, '').replace(/,/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

function normalizarHeaderColumna(key: string): string {
  return key
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function leerColumnaExacta(
  row: Record<string, unknown>,
  columna: string
): unknown {
  for (const [rawKey, value] of Object.entries(row)) {
    if (normalizarHeaderColumna(rawKey) === columna) {
      return value;
    }
  }
  return undefined;
}

function parseNumeroCelda(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0
      ? Math.round(value * 100) / 100
      : fallback;
  }
  if (typeof value === 'string') {
    const parsed = parseNumeroPrecio(value);
    return parsed !== null ? parsed : fallback;
  }
  return fallback;
}

export const PLANTILLA_CATALOGO_COLUMNAS = [
  'nombre',
  'categoria',
  'precio',
  'costo_insumo',
  'stock_actual',
  'descripcion',
] as const;

const PLANTILLA_EJEMPLOS: [string, string, number, number, number | string, string][] = [
  ['Aceite Vegetal 1L', 'Abarrotes', 42.5, 31, 24, 'Botella de 1 litro'],
  ['Cloro Concentrado 2L', 'Limpieza', 35, 19.5, 40, 'Desinfectante multiusos'],
  ['Bujía Iridium NGK', 'Refaccionaria', 185, 110, 12, 'Compatible con motor 4 cilindros'],
];

/**
 * Lee archivos `.xlsx`, `.xls` o `.csv` 100% en cliente usando SheetJS (`xlsx`),
 * mapeando únicamente las columnas oficiales de XIRE:
 * `nombre`, `categoria`, `precio`, `costo_insumo`, `stock_actual`, `descripcion`.
 */
export async function parsearArchivoCatalogo(
  file: File,
  defaultCategoria = 'General',
  defaultPrecio = 0
): Promise<{ rows: CatalogoImportDraftRow[]; skipped: number }> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { rows: [], skipped: 0 };
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
  });

  const catFallback = defaultCategoria.trim() || 'General';
  const precioFallback =
    Number.isFinite(defaultPrecio) && defaultPrecio >= 0
      ? Math.round(defaultPrecio * 100) / 100
      : 0;

  const rows: CatalogoImportDraftRow[] = [];
  let skipped = 0;

  for (const rawRow of rawRows) {
    const nombreRaw = leerColumnaExacta(rawRow, 'nombre');
    const nombre = String(nombreRaw ?? '').trim();
    if (!nombre) {
      skipped += 1;
      continue;
    }

    const categoriaRaw = leerColumnaExacta(rawRow, 'categoria');
    const precioRaw = leerColumnaExacta(rawRow, 'precio');
    const costoRaw = leerColumnaExacta(rawRow, 'costo_insumo');
    const stockRaw = leerColumnaExacta(rawRow, 'stock_actual');
    const descripcionRaw = leerColumnaExacta(rawRow, 'descripcion');

    const precioHasValue =
      precioRaw !== undefined && String(precioRaw).trim() !== '';
    const precio = precioHasValue
      ? parseNumeroCelda(precioRaw, precioFallback)
      : precioFallback;

    const categoria = String(categoriaRaw ?? '').trim() || catFallback;
    const descripcion = String(descripcionRaw ?? '').trim();
    const costoInsumo = parseNumeroCelda(costoRaw, 0);

    const stockHasValue =
      stockRaw !== undefined && String(stockRaw).trim() !== '';
    const stockActual = Math.max(0, Math.floor(parseNumeroCelda(stockRaw, 0)));

    rows.push({
      uid: crearUid('xls'),
      nombre,
      categoria,
      precio,
      descripcion,
      costo_insumo: costoInsumo,
      stock_actual: stockActual,
      controlar_stock: stockHasValue,
      variantes: [],
    });
  }

  return { rows, skipped };
}

export function descargarPlantillaCatalogoXLSX(): void {
  const aoa: (string | number)[][] = [
    [...PLANTILLA_CATALOGO_COLUMNAS],
    ...PLANTILLA_EJEMPLOS,
  ];
  const worksheet = XLSX.utils.aoa_to_sheet(aoa);
  worksheet['!cols'] = [
    { wch: 26 },
    { wch: 16 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 36 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Catalogo_XIRE');
  XLSX.writeFile(workbook, 'plantilla_oficial_xire.xlsx');
}

export function descargarPlantillaCatalogoCSV(): void {
  const headers = [...PLANTILLA_CATALOGO_COLUMNAS];
  const sampleRows = PLANTILLA_EJEMPLOS.map((row) => row.map((cell) => String(cell)));

  const escapeCsv = (cell: string) => {
    if (/[",\n]/.test(cell)) {
      return `"${cell.replace(/"/g, '""')}"`;
    }
    return cell;
  };

  const csvContent = [headers, ...sampleRows]
    .map((row) => row.map(escapeCsv).join(','))
    .join('\r\n');

  const blob = new Blob(['\uFEFF' + csvContent], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'plantilla_oficial_xire.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
