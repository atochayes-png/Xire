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

function limpiarMarkdownBasico(text: string): string {
  return text
    .replace(/^\*+([^*]+)\*+$/, '$1')
    .replace(/^_+([^_]+)_+$/, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumeroPrecio(raw: string): number | null {
  const cleaned = raw.replace(/\$/g, '').replace(/,/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

/**
 * Analizador inteligente 100% en cliente para listas pegadas de WhatsApp, Word o PDF.
 */
export function parsearTextoCatalogo(
  texto: string,
  defaultCategoria = 'General',
  defaultPrecio = 0
): CatalogoImportDraftRow[] {
  const catFallback = defaultCategoria.trim() || 'General';
  const precioFallback =
    Number.isFinite(defaultPrecio) && defaultPrecio >= 0
      ? Math.round(defaultPrecio * 100) / 100
      : 0;

  const lines = texto.replace(/\r\n?/g, '\n').split('\n');
  const rows: CatalogoImportDraftRow[] = [];

  for (const rawLine of lines) {
    let line = rawLine.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\u00A0/g, ' ').trim();
    if (!line) continue;

    // Ignorar separadores decorativos o encabezados Markdown
    if (/^[-=_*~.#•\s]+$/.test(line)) continue;
    if (/^#{1,6}\s+/.test(line)) continue;
    if (/^(?:===|---|\*\*\*).*(?:===|---|\*\*\*)$/.test(line)) continue;

    // Quitar viñetas o numeraciones iniciales (ej. "1. ", "2) ", "- ", "• ", "✅ ")
    line = line
      .replace(/^(?:\d{1,3}[.)]|[-*•▪▸►✅✔🔹🔸📌🔥⭐]+)\s+/u, '')
      .trim();

    if (!line) continue;

    // Ignorar numeraciones solas (ej. "12", "1.")
    if (/^\d+(?:[.,]\d+)?\.?$/.test(line)) continue;

    // Ignorar encabezados comunes sin producto (ej. "MENÚ:", "PIZZAS:", "Nombre | Precio")
    if (/^(?:men[uú]|cat[aá]logo|lista\s+de\s+precios|precios)\s*:?$/i.test(line)) {
      continue;
    }
    if (
      /^(?:nombre|producto|servicio|art[ií]culo)\s*[\t|,;-]\s*(?:precio|categor[ií]a|descripci[oó]n)/i.test(
        line
      )
    ) {
      continue;
    }
    if (line.endsWith(':') && !line.includes('$') && !/\d/.test(line)) {
      continue;
    }

    let precioDetectado: number | null = null;
    let working = line;

    // 1) Precio explícito con "$" al final (ej. "Pizza Pepperoni Grande $189", "Corte - $150.00")
    const dollarEndMatch = working.match(
      /(?:\s*[-|–—:]\s*|\s+)\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:mxn|pesos|mn|c\/u)?\s*$/i
    );
    if (dollarEndMatch && dollarEndMatch.index !== undefined) {
      const parsed = parseNumeroPrecio(dollarEndMatch[1]);
      if (parsed !== null) {
        precioDetectado = parsed;
        working = working.slice(0, dollarEndMatch.index).trim();
      }
    }

    // 2) Precio con "$" en cualquier parte si no estaba al final
    if (precioDetectado === null) {
      const dollarInlineMatch = working.match(
        /(?:^|\s)\$\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?:\s*(?:mxn|pesos|mn|c\/u))?(?=\s|$|[|\-–—])/i
      );
      if (dollarInlineMatch && dollarInlineMatch.index !== undefined) {
        const parsed = parseNumeroPrecio(dollarInlineMatch[1]);
        if (parsed !== null) {
          precioDetectado = parsed;
          const before = working.slice(0, dollarInlineMatch.index).trim();
          const after = working
            .slice(dollarInlineMatch.index + dollarInlineMatch[0].length)
            .trim();
          working = [before, after].filter(Boolean).join(' ').trim();
        }
      }
    }

    // 3) Número suelto al final de la línea (ej. "Pizza Pepperoni Grande 189" o "Corte - 150")
    if (precioDetectado === null) {
      const trailingNumMatch = working.match(
        /(?:\s*[-|–—:]\s*|\s+)(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:mxn|pesos|mn|c\/u)?\s*$/i
      );
      if (trailingNumMatch && trailingNumMatch.index !== undefined) {
        const beforeToken = working.slice(0, trailingNumMatch.index).trim();
        // Evitar falsos positivos como "No. 5", "N° 5", "Channel 5" si hay "No." antes
        const isNumeroOrden = /(?:no\.?|n[°º]|#)\s*$/i.test(beforeToken);
        if (!isNumeroOrden && beforeToken.length > 0) {
          const parsed = parseNumeroPrecio(trailingNumMatch[1]);
          if (parsed !== null) {
            precioDetectado = parsed;
            working = beforeToken;
          }
        }
      }
    }

    // Limpiar separadores residuales al final
    working = working.replace(/[\s|\-–—:]+$/g, '').trim();
    if (!working) continue;

    // Separar descripción/notas tras "|", " - ", " — ", " – " o ":"
    let nombre = working;
    let descripcion = '';

    const sepMatch = working.match(/\s*\|\s*|\s+[-–—]\s+|\s*:\s+/);
    if (sepMatch && sepMatch.index !== undefined) {
      const left = working.slice(0, sepMatch.index).trim();
      const right = working.slice(sepMatch.index + sepMatch[0].length).trim();
      if (left) {
        nombre = left;
        descripcion = right.replace(/\s*\|\s*/g, ' · ').trim();
      }
    }

    nombre = limpiarMarkdownBasico(nombre);
    descripcion = limpiarMarkdownBasico(descripcion);

    if (!nombre) continue;

    rows.push({
      uid: crearUid('txt'),
      nombre,
      categoria: catFallback,
      precio: precioDetectado !== null ? precioDetectado : precioFallback,
      descripcion,
      costo_insumo: 0,
      stock_actual: 0,
      controlar_stock: false,
      variantes: [],
    });
  }

  return rows;
}

function normalizarHeaderColumna(key: string): string {
  return key
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function leerCampoFlexible(
  row: Record<string, unknown>,
  aliases: string[]
): unknown {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    for (const [rawKey, value] of entries) {
      if (normalizarHeaderColumna(rawKey) === alias) {
        return value;
      }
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

/**
 * Lee archivos `.xlsx`, `.xls` o `.csv` 100% en cliente usando SheetJS (`xlsx`).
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
    const nombreRaw = leerCampoFlexible(rawRow, [
      'nombre',
      'producto',
      'servicio',
      'item',
      'articulo',
      'titulo',
      'name',
      'product',
    ]);
    const nombre = String(nombreRaw ?? '').trim();
    if (!nombre) {
      skipped += 1;
      continue;
    }

    const precioRaw = leerCampoFlexible(rawRow, [
      'precio',
      'precio_venta',
      'precio_unitario',
      'pvp',
      'valor',
      'price',
    ]);
    const categoriaRaw = leerCampoFlexible(rawRow, [
      'categoria',
      'grupo',
      'linea',
      'departamento',
      'category',
    ]);
    const descripcionRaw = leerCampoFlexible(rawRow, [
      'descripcion',
      'notas',
      'detalle',
      'detalles',
      'description',
      'notes',
    ]);
    const costoRaw = leerCampoFlexible(rawRow, [
      'costo_insumo',
      'costo',
      'costo_unitario',
      'cost',
      'inversion',
    ]);
    const stockRaw = leerCampoFlexible(rawRow, [
      'stock_actual',
      'stock',
      'existencia',
      'existencias',
      'inventario',
      'cantidad',
      'qty',
    ]);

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
      controlar_stock: stockHasValue && stockActual >= 0 && String(stockRaw).trim() !== '',
      variantes: [],
    });
  }

  return { rows, skipped };
}

export function descargarPlantillaCatalogoCSV(): void {
  const headers = [
    'nombre',
    'categoria',
    'precio',
    'descripcion',
    'costo_insumo',
    'stock_actual',
  ];
  const sampleRows = [
    ['Pizza Pepperoni Grande', 'Pizzas', '189', 'Queso mozzarella y pepperoni artesanal', '72', ''],
    ['212 VIP', 'Dama', '119', 'Notas florales y vainilla · Inspiración', '45', '15'],
    ['Corte de dama', 'Servicios', '150', 'Incluye lavado y secado', '20', ''],
  ];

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
  link.download = 'plantilla_catalogo_xire.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
