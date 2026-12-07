import * as XLSX from 'xlsx';
import type { GiroMaestro, TipoCatalogoItem } from '@/types/database';

export const UNIVERSAL_CATALOG_HEADERS = [
  'Categoria',
  'Nombre',
  'Precio',
  'Tipo',
  'Unidad',
  'Stock_Actual',
  'Stock_Minimo',
  'Duracion_Min',
  'Anticipo_Sugerido',
  'Descripcion_IA',
  'Sugerencia_Upsell',
  'Disponible',
] as const;

export type UniversalCatalogHeader = (typeof UNIVERSAL_CATALOG_HEADERS)[number];

export const TIPOS_CATALOGO_VALIDOS: readonly TipoCatalogoItem[] = [
  'producto',
  'servicio',
  'paquete',
  'propiedad',
];

export interface PlantillaEjemploRow {
  categoria: string;
  nombre: string;
  precio: number;
  tipo: TipoCatalogoItem;
  unidad: string;
  stock_actual: number | null;
  stock_minimo: number;
  duracion_min: number;
  anticipo_sugerido: number;
  descripcion_ia: string;
  sugerencia_upsell: string;
  disponible: boolean;
}

export interface UniversalCatalogDraftRow extends PlantillaEjemploRow {
  uid: string;
  filaOrigen: number;
  precioRaw: string;
  esValida: boolean;
  advertencias: string[];
}

export interface ParseUniversalCatalogResult {
  rows: UniversalCatalogDraftRow[];
  validCount: number;
  warningCount: number;
  hojaLeida: string;
}

const EJEMPLOS_POR_GIRO: Record<GiroMaestro, PlantillaEjemploRow[]> = {
  gastronomia: [
    {
      categoria: 'Tacos y Antojitos',
      nombre: 'Orden de Tacos al Pastor (5 pzas)',
      precio: 110,
      tipo: 'producto',
      unidad: 'orden',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Carne al pastor marinada con achiote, piña asada, cilantro, cebolla y salsas de la casa.',
      sugerencia_upsell: 'Agua de Horchata Artesanal 1L',
      disponible: true,
    },
    {
      categoria: 'Bebidas',
      nombre: 'Agua de Horchata Artesanal',
      precio: 45,
      tipo: 'producto',
      unidad: 'litro',
      stock_actual: 18,
      stock_minimo: 5,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Preparada al día con arroz, canela y toque de vainilla natural.',
      sugerencia_upsell: 'Flan Napolitano Casero',
      disponible: true,
    },
    {
      categoria: 'Repostería sobre pedido',
      nombre: 'Pastel Tres Leches 20 Personas',
      precio: 680,
      tipo: 'paquete',
      unidad: 'pieza',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 0,
      anticipo_sugerido: 300,
      descripcion_ia:
        'Bizcocho esponjoso bañado en tres leches con fruta fresca de temporada. Pedido con 48h.',
      sugerencia_upsell: 'Velas mágicas y letrero personalizado',
      disponible: true,
    },
  ],
  comercio: [
    {
      categoria: 'Perfumería',
      nombre: 'Esencia Inspiración Vainilla Ámbar',
      precio: 240,
      tipo: 'producto',
      unidad: '60 ml',
      stock_actual: 25,
      stock_minimo: 5,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Aroma dulce cálido con notas de vainilla de Madagascar, ámbar y sándalo. Alta fijación.',
      sugerencia_upsell: 'Atomizador recargable de bolsillo 10 ml',
      disponible: true,
    },
    {
      categoria: 'Limpieza a Granel',
      nombre: 'Detergente Líquido Biodegradable',
      precio: 32,
      tipo: 'producto',
      unidad: 'litro',
      stock_actual: 80,
      stock_minimo: 15,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Fórmula concentrada para ropa de color, aroma floral fresco sin fosfatos.',
      sugerencia_upsell: 'Suavizante textil 1 litro',
      disponible: true,
    },
    {
      categoria: 'Abarrotes',
      nombre: 'Aceite Vegetal Comestible 1L',
      precio: 44,
      tipo: 'producto',
      unidad: 'pieza',
      stock_actual: 36,
      stock_minimo: 8,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Botella de 1 litro ideal para cocina diaria y fritura ligera.',
      sugerencia_upsell: 'Arroz súper extra 1 kg',
      disponible: true,
    },
  ],
  citas: [
    {
      categoria: 'Barbería',
      nombre: 'Corte Clásico + Perfilado de Barba',
      precio: 280,
      tipo: 'servicio',
      unidad: 'sesión',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 45,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Incluye lavado capilar, corte a tijera o máquina, toalla caliente y bálsamo hidratante.',
      sugerencia_upsell: 'Cera mate fijación fuerte 100g',
      disponible: true,
    },
    {
      categoria: 'Estética y Spa',
      nombre: 'Limpieza Facial Profunda',
      precio: 650,
      tipo: 'servicio',
      unidad: 'sesión',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 60,
      anticipo_sugerido: 200,
      descripcion_ia:
        'Exfoliación ultrasónica, extracción suave, mascarilla calmante y protector solar.',
      sugerencia_upsell: 'Suero facial de ácido hialurónico',
      disponible: true,
    },
    {
      categoria: 'Cuidado Capilar',
      nombre: 'Shampoo Anticaída Romero 500 ml',
      precio: 220,
      tipo: 'producto',
      unidad: 'pieza',
      stock_actual: 14,
      stock_minimo: 4,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Auxiliar para fortalecer el folículo capilar con extracto natural de romero y biotina.',
      sugerencia_upsell: 'Tónico capilar nocturno',
      disponible: true,
    },
  ],
  talleres: [
    {
      categoria: 'Reparación Celulares',
      nombre: 'Cambio de Pantalla Original OLED',
      precio: 1850,
      tipo: 'servicio',
      unidad: 'servicio',
      stock_actual: 4,
      stock_minimo: 1,
      duracion_min: 90,
      anticipo_sugerido: 500,
      descripcion_ia:
        'Instalación profesional con garantía de 90 días en tacto y brillo. Tiempo estimado 90 min.',
      sugerencia_upsell: 'Mica de cristal templado 9H',
      disponible: true,
    },
    {
      categoria: 'Servicio Mecánico',
      nombre: 'Afinación Mayor 4 Cilindros',
      precio: 1650,
      tipo: 'paquete',
      unidad: 'servicio',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 120,
      anticipo_sugerido: 400,
      descripcion_ia:
        'Incluye aceite sintético, filtro de aceite, filtro de aire, bujías y escaneo electrónico.',
      sugerencia_upsell: 'Lavado de inyectores por ultrasonido',
      disponible: true,
    },
    {
      categoria: 'Refacciones',
      nombre: 'Batería Interna Alta Capacidad',
      precio: 680,
      tipo: 'producto',
      unidad: 'pieza',
      stock_actual: 10,
      stock_minimo: 3,
      duracion_min: 30,
      anticipo_sugerido: 200,
      descripcion_ia:
        'Batería nueva certificada con ciclos en cero y sello adhesivo de fábrica.',
      sugerencia_upsell: 'Cable USB-C carga rápida',
      disponible: true,
    },
  ],
  captacion: [
    {
      categoria: 'Departamentos',
      nombre: 'Departamento Torre Norte 2 Recámaras',
      precio: 2450000,
      tipo: 'propiedad',
      unidad: 'propiedad',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 45,
      anticipo_sugerido: 20000,
      descripcion_ia:
        '85 m2, 2 recámaras, 2 baños, balcón, 2 cajones de estacionamiento, seguridad 24/7 y roof garden.',
      sugerencia_upsell: 'Visita guiada privada + corrida financiera',
      disponible: true,
    },
    {
      categoria: 'Autos Seminuevos',
      nombre: 'SUV Touring 2022 Automática',
      precio: 395000,
      tipo: 'propiedad',
      unidad: 'unidad',
      stock_actual: 1,
      stock_minimo: 0,
      duracion_min: 45,
      anticipo_sugerido: 10000,
      descripcion_ia:
        '38,000 km, único dueño, factura original, servicios de agencia, cámara 360 y vestiduras en piel.',
      sugerencia_upsell: 'Prueba de manejo y cotización de crédito',
      disponible: true,
    },
    {
      categoria: 'Eventos y Salones',
      nombre: 'Renta Salón Jardín Hasta 120 Personas',
      precio: 28000,
      tipo: 'paquete',
      unidad: 'evento',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 60,
      anticipo_sugerido: 5000,
      descripcion_ia:
        'Incluye mobiliario, mantelería, sonido básico, 6 horas de evento y estacionamiento privado.',
      sugerencia_upsell: 'Mesa de dulces y decoración floral',
      disponible: true,
    },
  ],
};

const INSTRUCCIONES_FILAS: [string, string, string][] = [
  [
    'IMPORTANTE',
    'Solo las columnas Categoria, Nombre y Precio son obligatorias.',
    'Las demás columnas son opcionales; si las dejas vacías, XIRE usará valores seguros por defecto.',
  ],
  [
    'Categoria *',
    'Agrupación principal del artículo o servicio (Obligatoria).',
    'Ej. Bebidas, Perfumería, Barbería, Refacciones, Departamentos.',
  ],
  [
    'Nombre *',
    'Nombre comercial visible en tu tienda, POS y chat IA (Obligatoria).',
    'Si vuelves a subir tu Excel con la misma Categoria y Nombre, se actualizará sin duplicarse.',
  ],
  [
    'Precio *',
    'Precio de venta al público en MXN (Obligatoria).',
    'Acepta números limpios o con signo/comas (ej. 250 o $1,250.00).',
  ],
  [
    'Tipo',
    'Naturaleza del ítem (Opcional, por defecto: producto).',
    'Valores válidos: producto, servicio, paquete o propiedad.',
  ],
  [
    'Unidad',
    'Unidad de cobro o presentación (Opcional, por defecto: pieza).',
    'Ej. pieza, orden, litro, 60 ml, sesión, servicio, evento, propiedad.',
  ],
  [
    'Stock_Actual',
    'Existencia actual en inventario (Opcional).',
    'Déjalo vacío si el ítem NO lleva control de stock (ej. servicios, platillos al momento o inmuebles).',
  ],
  [
    'Stock_Minimo',
    'Nivel mínimo para alertas de inventario bajo (Opcional, por defecto: 0).',
    'Ej. 5 (cuando Stock_Actual baje a 5 o menos, XIRE enviará alerta).',
  ],
  [
    'Duracion_Min',
    'Minutos que bloquea en agenda cuando Tipo = servicio (Opcional, por defecto: 30).',
    'Ej. 45 o 60 para citas/talleres; 0 para productos de mostrador.',
  ],
  [
    'Anticipo_Sugerido',
    'Monto sugerido de apartado en MXN (Opcional, por defecto: 0).',
    'Útil para pasteles sobre pedido, talleres, eventos o propiedades.',
  ],
  [
    'Descripcion_IA',
    'Notas clave para que Gemini recomiende y cotice mejor (Opcional).',
    'Describe aroma, sabor, ingredientes, garantía, beneficios o características.',
  ],
  [
    'Sugerencia_Upsell',
    'Producto o complemento sugerido para elevar el ticket (Opcional).',
    'Ej. "Atomizador de bolsillo", "Papas a la francesa", "Mica templada".',
  ],
  [
    'Disponible',
    'Indica si está activo para venta (Opcional, por defecto: SI).',
    'Escribe SI / NO (también acepta TRUE / FALSE).',
  ],
];

export function getEjemplosPorGiro(giro: GiroMaestro): PlantillaEjemploRow[] {
  return EJEMPLOS_POR_GIRO[giro] ?? EJEMPLOS_POR_GIRO.comercio;
}

function rowToExportCells(row: PlantillaEjemploRow): (string | number)[] {
  return [
    row.categoria,
    row.nombre,
    row.precio,
    row.tipo,
    row.unidad,
    row.stock_actual === null ? '' : row.stock_actual,
    row.stock_minimo,
    row.duracion_min,
    row.anticipo_sugerido,
    row.descripcion_ia,
    row.sugerencia_upsell,
    row.disponible ? 'SI' : 'NO',
  ];
}

export function descargarPlantillaCatalogoXLSX(giro: GiroMaestro): void {
  const ejemplos = getEjemplosPorGiro(giro);
  const aoaCatalogo: (string | number)[][] = [
    [...UNIVERSAL_CATALOG_HEADERS],
    ...ejemplos.map(rowToExportCells),
  ];

  const wsCatalogo = XLSX.utils.aoa_to_sheet(aoaCatalogo);
  wsCatalogo['!cols'] = [
    { wch: 22 }, // Categoria
    { wch: 34 }, // Nombre
    { wch: 12 }, // Precio
    { wch: 12 }, // Tipo
    { wch: 13 }, // Unidad
    { wch: 14 }, // Stock_Actual
    { wch: 14 }, // Stock_Minimo
    { wch: 14 }, // Duracion_Min
    { wch: 18 }, // Anticipo_Sugerido
    { wch: 48 }, // Descripcion_IA
    { wch: 30 }, // Sugerencia_Upsell
    { wch: 12 }, // Disponible
  ];

  const aoaInstrucciones: string[][] = [
    ['Columna', 'Descripción', 'Cómo llenarla / Ejemplos'],
    ...INSTRUCCIONES_FILAS,
  ];
  const wsInstrucciones = XLSX.utils.aoa_to_sheet(aoaInstrucciones);
  wsInstrucciones['!cols'] = [{ wch: 22 }, { wch: 48 }, { wch: 64 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, wsCatalogo, 'Catalogo');
  XLSX.utils.book_append_sheet(workbook, wsInstrucciones, 'Instrucciones');
  XLSX.writeFile(workbook, 'Plantilla_Catalogo_XIRE.xlsx');
}

export function descargarPlantillaCatalogoCSV(giro: GiroMaestro): void {
  const ejemplos = getEjemplosPorGiro(giro);
  const escapeCsv = (cell: string) => {
    if (/[",\r\n]/.test(cell)) {
      return `"${cell.replace(/"/g, '""')}"`;
    }
    return cell;
  };

  const rows = [
    [...UNIVERSAL_CATALOG_HEADERS],
    ...ejemplos.map((r) => rowToExportCells(r).map((c) => String(c))),
  ];

  const csvContent = rows
    .map((row) => row.map(escapeCsv).join(','))
    .join('\r\n');

  const blob = new Blob(['\uFEFF' + csvContent], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Plantilla_Catalogo_XIRE.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function normalizarHeaderColumna(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const HEADER_ALIASES: Record<string, string[]> = {
  categoria: ['categoria', 'rubro', 'linea', 'grupo'],
  nombre: ['nombre', 'producto', 'servicio', 'articulo', 'titulo', 'platillo'],
  precio: ['precio', 'precio_venta', 'precio_unitario', 'tarifa', 'valor'],
  tipo: ['tipo', 'clase'],
  unidad: ['unidad', 'unidad_medida', 'presentacion'],
  stock_actual: ['stock_actual', 'stock', 'existencias', 'inventario'],
  stock_minimo: ['stock_minimo', 'minimo', 'alerta_stock'],
  duracion_min: ['duracion_min', 'duracion', 'minutos', 'tiempo_min'],
  anticipo_sugerido: ['anticipo_sugerido', 'anticipo', 'apartado'],
  descripcion_ia: ['descripcion_ia', 'descripcion', 'notas', 'detalles'],
  sugerencia_upsell: ['sugerencia_upsell', 'upsell', 'complemento', 'recomendacion'],
  disponible: ['disponible', 'activo', 'estatus', 'habilitado'],
};

function leerValorColumna(
  row: Record<string, unknown>,
  campo: keyof typeof HEADER_ALIASES
): unknown {
  const aliases = HEADER_ALIASES[campo];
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

export function limpiarNumeroMoneda(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.round(value * 100) / 100;
  }
  if (typeof value !== 'string') return null;

  const cleaned = value
    .replace(/mxn/gi, '')
    .replace(/\$/g, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '')
    .trim();

  if (!cleaned) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100) / 100;
}

function parseStockNullable(value: unknown): {
  stock: number | null;
  invalido: boolean;
} {
  if (value === undefined || value === null) {
    return { stock: null, invalido: false };
  }
  if (typeof value === 'string') {
    const t = value.trim().toLowerCase();
    if (!t || t === '-' || t === '—' || t === 'null' || t === 'n/a' || t === 'na') {
      return { stock: null, invalido: false };
    }
  }
  const num = limpiarNumeroMoneda(value);
  if (num === null) {
    return { stock: null, invalido: true };
  }
  return { stock: num, invalido: false };
}

function parseTipoCatalogo(value: unknown): {
  tipo: TipoCatalogoItem;
  ajustado: boolean;
} {
  const raw = normalizarHeaderColumna(String(value ?? ''));
  if (!raw) {
    return { tipo: 'producto', ajustado: false };
  }
  if (
    raw === 'producto' ||
    raw === 'servicio' ||
    raw === 'paquete' ||
    raw === 'propiedad'
  ) {
    return { tipo: raw, ajustado: false };
  }
  return { tipo: 'producto', ajustado: true };
}

function parseDisponible(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const clean = normalizarHeaderColumna(String(value ?? ''));
  if (!clean) return true;
  if (
    clean === 'no' ||
    clean === 'false' ||
    clean === '0' ||
    clean === 'inactivo' ||
    clean === 'agotado'
  ) {
    return false;
  }
  return true;
}

export function buildCatalogoUpsertKey(categoria: string, nombre: string): string {
  return `${categoria.trim().toLowerCase()}||${nombre.trim().toLowerCase()}`;
}

export function revalidarDraftRow(
  row: UniversalCatalogDraftRow
): UniversalCatalogDraftRow {
  const dynamicErrors = new Set([
    'Falta Categoría',
    'Falta Nombre',
    'Precio inválido o vacío',
  ]);
  const preservedSoftWarnings = row.advertencias.filter(
    (w) => !dynamicErrors.has(w) && !w.startsWith('Duplicado en archivo')
  );

  const advertencias: string[] = [];
  const categoriaLimpia = row.categoria.trim();
  const nombreLimpio = row.nombre.trim();

  if (!categoriaLimpia) {
    advertencias.push('Falta Categoría');
  }
  if (!nombreLimpio) {
    advertencias.push('Falta Nombre');
  }

  const precioLimpio = limpiarNumeroMoneda(row.precioRaw);
  const precioValido = precioLimpio !== null;
  if (!precioValido) {
    advertencias.push('Precio inválido o vacío');
  }

  return {
    ...row,
    precio: precioLimpio ?? 0,
    esValida: Boolean(categoriaLimpia && nombreLimpio && precioValido),
    advertencias: [...advertencias, ...preservedSoftWarnings],
  };
}

function marcarDuplicadosEnLote(
  rows: UniversalCatalogDraftRow[]
): UniversalCatalogDraftRow[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    if (!r.esValida) continue;
    const key = buildCatalogoUpsertKey(r.categoria, r.nombre);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return rows.map((r) => {
    const cleanWarnings = r.advertencias.filter(
      (w) => !w.startsWith('Duplicado en archivo')
    );
    if (r.esValida) {
      const key = buildCatalogoUpsertKey(r.categoria, r.nombre);
      if ((counts.get(key) ?? 0) > 1) {
        cleanWarnings.push(
          'Duplicado en archivo (se aplicará la última aparición)'
        );
      }
    }
    return {
      ...r,
      advertencias: cleanWarnings,
    };
  });
}

export function resumirDraftRows(rows: UniversalCatalogDraftRow[]): {
  validCount: number;
  warningCount: number;
  rows: UniversalCatalogDraftRow[];
} {
  const normalized = marcarDuplicadosEnLote(rows.map(revalidarDraftRow));
  let validCount = 0;
  let warningCount = 0;
  for (const row of normalized) {
    if (row.esValida) {
      validCount += 1;
    }
    if (!row.esValida || row.advertencias.length > 0) {
      warningCount += 1;
    }
  }
  return { validCount, warningCount, rows: normalized };
}

export async function parsearArchivoCatalogoUniversal(
  file: File
): Promise<ParseUniversalCatalogResult> {
  const isCsv = file.name.toLowerCase().endsWith('.csv');
  const workbook = isCsv
    ? XLSX.read(await file.text(), { type: 'string' })
    : XLSX.read(await file.arrayBuffer(), { type: 'array' });

  const sheetCatalogo =
    workbook.SheetNames.find(
      (name) => normalizarHeaderColumna(name) === 'catalogo'
    ) ?? workbook.SheetNames[0];

  if (!sheetCatalogo) {
    return { rows: [], validCount: 0, warningCount: 0, hojaLeida: '' };
  }

  const sheet = workbook.Sheets[sheetCatalogo];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
  });

  const parsed: UniversalCatalogDraftRow[] = [];

  rawRows.forEach((rawRow, idx) => {
    const hasAnyValue = Object.values(rawRow).some(
      (val) => String(val ?? '').trim() !== ''
    );
    if (!hasAnyValue) return;

    const categoriaRaw = leerValorColumna(rawRow, 'categoria');
    const nombreRaw = leerValorColumna(rawRow, 'nombre');
    const precioCell = leerValorColumna(rawRow, 'precio');
    const tipoRaw = leerValorColumna(rawRow, 'tipo');
    const unidadRaw = leerValorColumna(rawRow, 'unidad');
    const stockActualRaw = leerValorColumna(rawRow, 'stock_actual');
    const stockMinimoRaw = leerValorColumna(rawRow, 'stock_minimo');
    const duracionRaw = leerValorColumna(rawRow, 'duracion_min');
    const anticipoRaw = leerValorColumna(rawRow, 'anticipo_sugerido');
    const descripcionRaw = leerValorColumna(rawRow, 'descripcion_ia');
    const upsellRaw = leerValorColumna(rawRow, 'sugerencia_upsell');
    const disponibleRaw = leerValorColumna(rawRow, 'disponible');

    const categoria = String(categoriaRaw ?? '').trim();
    const nombre = String(nombreRaw ?? '').trim();
    const precioStr = String(precioCell ?? '').trim();
    const precioParsed = limpiarNumeroMoneda(precioCell);
    const { tipo, ajustado: tipoAjustado } = parseTipoCatalogo(tipoRaw);
    const unidad = String(unidadRaw ?? '').trim() || 'pieza';
    const { stock: stockActual, invalido: stockInvalido } =
      parseStockNullable(stockActualRaw);
    const stockMinimo = limpiarNumeroMoneda(stockMinimoRaw) ?? 0;
    const duracionParsed = limpiarNumeroMoneda(duracionRaw);
    const duracionMin =
      duracionParsed !== null ? Math.max(0, Math.round(duracionParsed)) : 30;
    const anticipoSugerido = limpiarNumeroMoneda(anticipoRaw) ?? 0;
    const descripcionIa = String(descripcionRaw ?? '').trim();
    const sugerenciaUpsell = String(upsellRaw ?? '').trim();
    const disponible = parseDisponible(disponibleRaw);

    const advertencias: string[] = [];
    if (!categoria) advertencias.push('Falta Categoría');
    if (!nombre) advertencias.push('Falta Nombre');
    if (precioParsed === null) advertencias.push('Precio inválido o vacío');
    if (tipoAjustado) {
      advertencias.push('Tipo no reconocido (se usará producto)');
    }
    if (stockInvalido) {
      advertencias.push('Stock_Actual no numérico (se dejará sin control)');
    }

    parsed.push({
      uid: `imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      filaOrigen: idx + 2,
      categoria,
      nombre,
      precio: precioParsed ?? 0,
      precioRaw: precioStr,
      tipo,
      unidad,
      stock_actual: stockActual,
      stock_minimo: stockMinimo,
      duracion_min: duracionMin,
      anticipo_sugerido: anticipoSugerido,
      descripcion_ia: descripcionIa,
      sugerencia_upsell: sugerenciaUpsell,
      disponible,
      esValida: Boolean(categoria && nombre && precioParsed !== null),
      advertencias,
    });
  });

  const resumen = resumirDraftRows(parsed);
  return {
    rows: resumen.rows,
    validCount: resumen.validCount,
    warningCount: resumen.warningCount,
    hojaLeida: sheetCatalogo,
  };
}
