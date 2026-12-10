import * as XLSX from 'xlsx';
import type { GiroMaestro, TipoCatalogoItem } from '@/types/database';

export const UNIVERSAL_CATALOG_HEADERS = [
  'Categoria',
  'Subcategoria',
  'Nombre',
  'Codigo_SKU',
  'Precio',
  'Unidad',
  'Stock_Actual',
  'Stock_Minimo',
  'Descripcion_IA',
  'Sugerencia_Upsell',
  'Disponible',
  'Imagen_URL',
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
  subcategoria: string;
  nombre: string;
  codigo_sku: string;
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
  imagen_url: string;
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
      categoria: 'Pizzas',
      subcategoria: 'Grande (14") · Masa Tradicional',
      nombre: 'Pizza Pepperoni Artesanal',
      codigo_sku: 'PIZ-PEP-GDE',
      precio: 249,
      tipo: 'producto',
      unidad: 'pieza',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Base de masa fermentada 24h, salsa pomodoro italiana, queso mozzarella 100% y pepperoni curado.',
      sugerencia_upsell: 'Dedos de queso mozzarella (6 pzas) o refresco 1.5L',
      disponible: true,
      imagen_url: '',
    },
    {
      categoria: 'Tacos y Antojitos',
      subcategoria: 'Orden 5 piezas',
      nombre: 'Orden de Tacos al Pastor',
      codigo_sku: 'TAC-PAS-05',
      precio: 110,
      tipo: 'producto',
      unidad: 'orden',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Carne de cerdo marinada en adobo de achiote y chile guajillo, piña asada, cilantro, cebolla y 3 salsas.',
      sugerencia_upsell: 'Agua de Horchata Artesanal 1L',
      disponible: true,
      imagen_url: '',
    },
    {
      categoria: 'Bebidas',
      subcategoria: '1 Litro · Fría',
      nombre: 'Agua de Horchata Artesanal',
      codigo_sku: 'BEB-HOR-1L',
      precio: 45,
      tipo: 'producto',
      unidad: 'litro',
      stock_actual: 18,
      stock_minimo: 5,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Preparada al día con arroz remojado, canela de Ceilán, leche evaporada y toque de vainilla natural.',
      sugerencia_upsell: 'Flan Napolitano Casero',
      disponible: true,
      imagen_url: '',
    },
  ],
  comercio: [
    {
      categoria: 'Caballero',
      subcategoria: '100ml · 50%',
      nombre: 'Esencia Inspiración Sauvage Elixir',
      codigo_sku: 'CAB-100-50-SAUV',
      precio: 390,
      tipo: 'producto',
      unidad: 'pieza',
      stock_actual: 20,
      stock_minimo: 4,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Notas de salida: toronja, cardamomo y canela; corazón de lavanda; fondo de sándalo, ámbar y pachulí. Concentración al 50%, fijación 10-12h.',
      sugerencia_upsell: 'Atomizador recargable de viaje 10 ml',
      disponible: true,
      imagen_url: '',
    },
    {
      categoria: 'Dama',
      subcategoria: '60ml · 33%',
      nombre: 'Esencia Inspiración Vainilla Ámbar',
      codigo_sku: 'DAM-60-33-VAIN',
      precio: 240,
      tipo: 'producto',
      unidad: 'pieza',
      stock_actual: 25,
      stock_minimo: 5,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Familia olfativa oriental dulce: vainilla de Madagascar, flor de azahar, ámbar cálido y almizcle blanco. Ideal para uso diario.',
      sugerencia_upsell: 'Crema corporal hidratante sin aroma 250 ml',
      disponible: true,
      imagen_url: '',
    },
    {
      categoria: 'Limpieza a Granel',
      subcategoria: 'Ropa de Color · Concentrado',
      nombre: 'Detergente Líquido Biodegradable 1L',
      codigo_sku: 'LIM-DET-1L',
      precio: 32,
      tipo: 'producto',
      unidad: 'litro',
      stock_actual: 80,
      stock_minimo: 15,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Tensioactivos biodegradables sin fosfatos ni cloro; rinde hasta 20 cargas protegiendo fibras y colores.',
      sugerencia_upsell: 'Suavizante textil aroma algodón 1 litro',
      disponible: true,
      imagen_url: '',
    },
  ],
  citas: [
    {
      categoria: 'Barbería',
      subcategoria: 'Cabello + Barba · 45 min',
      nombre: 'Corte Clásico + Perfilado de Barba',
      codigo_sku: 'BAR-COR-45',
      precio: 280,
      tipo: 'servicio',
      unidad: 'sesión',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 45,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Incluye diagnóstico capilar, lavado, corte a tijera o máquina, ritual de toalla caliente con aceite esencial y bálsamo hidratante.',
      sugerencia_upsell: 'Cera mate fijación fuerte 100g',
      disponible: true,
      imagen_url: '',
    },
    {
      categoria: 'Estética y Spa',
      subcategoria: 'Facial Profundo · 60 min',
      nombre: 'Limpieza Facial Ultrasónica',
      codigo_sku: 'SPA-FAC-60',
      precio: 650,
      tipo: 'servicio',
      unidad: 'sesión',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 60,
      anticipo_sugerido: 200,
      descripcion_ia:
        'Doble limpieza enzimática, espátula ultrasónica, extracción suave, mascarilla calmante de centella asiática y protector solar FPS 50.',
      sugerencia_upsell: 'Suero facial de ácido hialurónico 30 ml',
      disponible: true,
      imagen_url: '',
    },
    {
      categoria: 'Cuidado Capilar',
      subcategoria: '500 ml · Uso Diario',
      nombre: 'Shampoo Anticaída Romero y Biotina',
      codigo_sku: 'CAP-SHA-500',
      precio: 220,
      tipo: 'producto',
      unidad: 'pieza',
      stock_actual: 14,
      stock_minimo: 4,
      duracion_min: 0,
      anticipo_sugerido: 0,
      descripcion_ia:
        'Fórmula libre de sulfatos con extracto natural de romero, biotina y pantenol para fortalecer el folículo capilar.',
      sugerencia_upsell: 'Tónico capilar nocturno fortificante',
      disponible: true,
      imagen_url: '',
    },
  ],
  talleres: [
    {
      categoria: 'Reparación Celulares',
      subcategoria: 'iPhone Serie 13/14 · OLED',
      nombre: 'Cambio de Pantalla Original OLED',
      codigo_sku: 'REP-IPH-OLED',
      precio: 1850,
      tipo: 'servicio',
      unidad: 'servicio',
      stock_actual: 4,
      stock_minimo: 1,
      duracion_min: 90,
      anticipo_sugerido: 500,
      descripcion_ia:
        'Display OLED con True Tone, calibración de brillo y sello contra polvo; incluye garantía de 90 días por defecto de fábrica.',
      sugerencia_upsell: 'Mica de cristal templado 9H con instalación',
      disponible: true,
      imagen_url: '',
    },
    {
      categoria: 'Servicio Mecánico',
      subcategoria: '4 Cilindros · Sintético',
      nombre: 'Afinación Mayor Completa',
      codigo_sku: 'MEC-AFI-4C',
      precio: 1650,
      tipo: 'paquete',
      unidad: 'servicio',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 120,
      anticipo_sugerido: 400,
      descripcion_ia:
        'Aceite 5W-30 sintético (4L), filtro de aceite, filtro de aire, 4 bujías de iridio, limpieza de cuerpo de aceleración y escaneo OBD2.',
      sugerencia_upsell: 'Lavado de inyectores por ultrasonido',
      disponible: true,
      imagen_url: '',
    },
    {
      categoria: 'Refacciones',
      subcategoria: 'Alta Capacidad · Certificada',
      nombre: 'Batería Interna Litio-Ion',
      codigo_sku: 'REF-BAT-01',
      precio: 680,
      tipo: 'producto',
      unidad: 'pieza',
      stock_actual: 10,
      stock_minimo: 3,
      duracion_min: 30,
      anticipo_sugerido: 200,
      descripcion_ia:
        'Celda nueva con 0 ciclos de carga, chip regulador de voltaje y adhesivo térmico de fábrica.',
      sugerencia_upsell: 'Cable USB-C carga rápida trenzado 1.5m',
      disponible: true,
      imagen_url: '',
    },
  ],
  captacion: [
    {
      categoria: 'Departamentos',
      subcategoria: 'Torre Norte · 2 Recámaras',
      nombre: 'Departamento Vista Jardín 85m²',
      codigo_sku: 'INM-DEP-TN2',
      precio: 2450000,
      tipo: 'propiedad',
      unidad: 'propiedad',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 45,
      anticipo_sugerido: 20000,
      descripcion_ia:
        '85 m² habitables, 2 recámaras con clóset, 2 baños completos, cocina equipada con cubierta de granito, 2 cajones de estacionamiento y seguridad 24/7.',
      sugerencia_upsell: 'Visita guiada privada + corrida financiera personalizada',
      disponible: true,
      imagen_url: '',
    },
    {
      categoria: 'Autos Seminuevos',
      subcategoria: 'SUV · Automática 2022',
      nombre: 'SUV Touring 2.0L Piel',
      codigo_sku: 'AUT-SUV-2022',
      precio: 395000,
      tipo: 'propiedad',
      unidad: 'unidad',
      stock_actual: 1,
      stock_minimo: 0,
      duracion_min: 45,
      anticipo_sugerido: 10000,
      descripcion_ia:
        '38,000 km comprobables, único dueño, factura original, servicios de agencia sellados, cámara 360° y vestiduras en piel.',
      sugerencia_upsell: 'Prueba de manejo y simulación de crédito automotriz',
      disponible: true,
      imagen_url: '',
    },
    {
      categoria: 'Eventos y Salones',
      subcategoria: 'Hasta 120 Personas',
      nombre: 'Renta Salón Jardín Completo',
      codigo_sku: 'EVE-SAL-120',
      precio: 28000,
      tipo: 'paquete',
      unidad: 'evento',
      stock_actual: null,
      stock_minimo: 0,
      duracion_min: 60,
      anticipo_sugerido: 5000,
      descripcion_ia:
        '6 horas de evento, mobiliario Tiffany, mantelería a elegir, audio básico con micrófono, planta de luz y estacionamiento privado.',
      sugerencia_upsell: 'Mesa de dulces y decoración floral personalizada',
      disponible: true,
      imagen_url: '',
    },
  ],
};

const INSTRUCCIONES_FILAS: [string, string, string][] = [
  [
    'IMPORTANTE',
    'Solo Categoria, Nombre y Precio son obligatorias.',
    'Subcategoria, Codigo_SKU e Imagen_URL son opcionales: si las dejas vacías o no existen en tu archivo, la carga funciona sin problemas.',
  ],
  [
    'Categoria *',
    'Nivel 1: Agrupación principal del catálogo (Obligatoria).',
    'Ej. Caballero, Dama, Pizzas, Bebidas, Barbería, Refacciones.',
  ],
  [
    'Subcategoria',
    'Nivel 2: Subdivisión dentro de la categoría (Opcional).',
    'Ej. 100ml · 50%, Grande · Masa Tradicional, iPhone Serie 13. Déjala vacía si tu negocio usa solo 1 nivel.',
  ],
  [
    'Nombre *',
    'Nivel 3: Nombre del SKU atómico visible en POS, tienda y chat IA (Obligatoria).',
    'Cada presentación con precio distinto debe ir en su propia fila (1 fila = 1 SKU atómico).',
  ],
  [
    'Codigo_SKU',
    'Código de barras o clave corta interna para búsqueda rápida (Opcional).',
    'Ej. CAB-100-50-SAUV, PIZ-PEP-GDE, 7501000123456.',
  ],
  [
    'Precio *',
    'Precio de venta único al público en MXN (Obligatoria).',
    'Escribe UN solo número por celda (ej. 249 o $1,250.00). No escribas múltiples precios separados por coma.',
  ],
  [
    'Unidad',
    'Unidad de venta o medida (Opcional, por defecto: pieza).',
    'Ej. pieza, orden, litro, kg, sesión, servicio.',
  ],
  [
    'Stock_Actual',
    'Existencia física actual en inventario (Opcional).',
    'Déjalo vacío si el artículo NO lleva control de stock (ej. servicios o platillos al momento).',
  ],
  [
    'Stock_Minimo',
    'Nivel mínimo para alertas de resurtido (Opcional, por defecto: 0).',
    'Ej. 5 (cuando Stock_Actual baje a 5 o menos, XIRE enviará alerta).',
  ],
  [
    'Descripcion_IA',
    'Ingredientes, notas olfativas o ficha técnica para que Gemini asesore mejor (Opcional).',
    'Ej. Notas de salida, ingredientes exactos, especificaciones, garantía o compatibilidad.',
  ],
  [
    'Sugerencia_Upsell',
    'Complemento recomendado para venta cruzada (Opcional).',
    'Ej. "Atomizador recargable 10 ml", "Refresco 1.5L", "Mica templada 9H".',
  ],
  [
    'Disponible',
    'Indica si está activo para venta en POS, tienda y chat IA (Opcional, por defecto: SI).',
    'Escribe SI / NO (también acepta TRUE / FALSE).',
  ],
  [
    'Imagen_URL',
    'URL pública de la fotografía del producto (Opcional).',
    'Ej. https://... (si la dejas vacía, se mostrará un icono limpio de categoría).',
  ],
];

export function getEjemplosPorGiro(giro: GiroMaestro): PlantillaEjemploRow[] {
  return EJEMPLOS_POR_GIRO[giro] ?? EJEMPLOS_POR_GIRO.comercio;
}

function rowToExportCells(row: PlantillaEjemploRow): (string | number)[] {
  return [
    row.categoria,
    row.subcategoria,
    row.nombre,
    row.codigo_sku,
    row.precio,
    row.unidad,
    row.stock_actual === null ? '' : row.stock_actual,
    row.stock_minimo,
    row.descripcion_ia,
    row.sugerencia_upsell,
    row.disponible ? 'SI' : 'NO',
    row.imagen_url,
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
    { wch: 20 }, // Categoria
    { wch: 26 }, // Subcategoria
    { wch: 34 }, // Nombre
    { wch: 18 }, // Codigo_SKU
    { wch: 12 }, // Precio
    { wch: 12 }, // Unidad
    { wch: 14 }, // Stock_Actual
    { wch: 14 }, // Stock_Minimo
    { wch: 52 }, // Descripcion_IA
    { wch: 32 }, // Sugerencia_Upsell
    { wch: 12 }, // Disponible
    { wch: 30 }, // Imagen_URL
  ];

  const aoaInstrucciones: string[][] = [
    ['Columna', 'Descripción', 'Cómo llenarla / Ejemplos'],
    ...INSTRUCCIONES_FILAS,
  ];
  const wsInstrucciones = XLSX.utils.aoa_to_sheet(aoaInstrucciones);
  wsInstrucciones['!cols'] = [{ wch: 22 }, { wch: 52 }, { wch: 68 }];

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
  subcategoria: [
    'subcategoria',
    'sub_categoria',
    'presentacion',
    'subgrupo',
    'concentracion',
    'tamano',
    'variante',
  ],
  nombre: ['nombre', 'producto', 'servicio', 'articulo', 'titulo', 'platillo'],
  codigo_sku: [
    'codigo_sku',
    'sku',
    'codigo',
    'codigo_barras',
    'barcode',
    'clave',
    'clave_sku',
  ],
  precio: ['precio', 'precio_venta', 'precio_unitario', 'tarifa', 'valor'],
  tipo: ['tipo', 'clase'],
  unidad: ['unidad', 'unidad_medida', 'u_m'],
  stock_actual: ['stock_actual', 'stock', 'existencias', 'inventario'],
  stock_minimo: ['stock_minimo', 'minimo', 'alerta_stock'],
  duracion_min: ['duracion_min', 'duracion', 'minutos', 'tiempo_min'],
  anticipo_sugerido: ['anticipo_sugerido', 'anticipo', 'apartado'],
  descripcion_ia: ['descripcion_ia', 'descripcion', 'notas', 'detalles'],
  sugerencia_upsell: [
    'sugerencia_upsell',
    'upsell',
    'complemento',
    'recomendacion',
  ],
  disponible: ['disponible', 'activo', 'estatus', 'habilitado'],
  imagen_url: [
    'imagen_url',
    'imagen',
    'foto',
    'foto_url',
    'url_imagen',
    'img',
  ],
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

export interface ParsePrecioUnicoResult {
  precio: number | null;
  motivoError?: 'multiples_precios' | 'invalido';
}

/**
 * Parsea un único valor numérico limpio para `Precio`.
 * Rechaza explícitamente celdas con múltiples precios separados por coma u otros separadores
 * (ej. "150, 250", "$100,$200", "150.00,250.00", "120 / 180").
 * Tolera separadores de miles válidos como "$1,250.00" o "2,450,000".
 */
export function parsearPrecioUnico(value: unknown): ParsePrecioUnicoResult {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      return { precio: null, motivoError: 'invalido' };
    }
    return { precio: Math.round(value * 100) / 100 };
  }
  if (typeof value !== 'string') {
    return { precio: null, motivoError: 'invalido' };
  }

  const rawTrimmed = value.trim();
  if (!rawTrimmed) {
    return { precio: null, motivoError: 'invalido' };
  }

  const dollarCount = (rawTrimmed.match(/\$/g) ?? []).length;
  if (dollarCount > 1) {
    return { precio: null, motivoError: 'multiples_precios' };
  }

  const withoutCurrency = rawTrimmed
    .replace(/mxn/gi, '')
    .replace(/\$/g, '')
    .trim();

  if (!withoutCurrency) {
    return { precio: null, motivoError: 'invalido' };
  }

  // Detecta separadores explícitos entre múltiples precios (comas con espacios, /, ;, |, guion entre montos)
  if (
    /,\s+|\s+,/.test(withoutCurrency) ||
    /\d\.\d+\s*,/.test(withoutCurrency) ||
    /\d[\d.,]*\s*[/|;\r\n]\s*\d/.test(withoutCurrency) ||
    /\d[\d.,]*\s+[-–]\s+\d/.test(withoutCurrency)
  ) {
    return { precio: null, motivoError: 'multiples_precios' };
  }

  const compact = withoutCurrency.replace(/\s+/g, '');
  if (compact.includes(',')) {
    // Únicamente acepta comas si cumplen exactamente el formato estándar de miles (ej. 1,250 o 2,450,000.50)
    const isValidThousands = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(compact);
    if (!isValidThousands) {
      return { precio: null, motivoError: 'multiples_precios' };
    }
  }

  const cleanedNumber = compact.replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(cleanedNumber)) {
    return { precio: null, motivoError: 'invalido' };
  }

  const parsed = Number(cleanedNumber);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { precio: null, motivoError: 'invalido' };
  }

  return { precio: Math.round(parsed * 100) / 100 };
}

export function limpiarNumeroMoneda(value: unknown): number | null {
  return parsearPrecioUnico(value).precio;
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
    if (
      !t ||
      t === '-' ||
      t === '—' ||
      t === 'null' ||
      t === 'n/a' ||
      t === 'na'
    ) {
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

export function buildCatalogoUpsertKey(
  categoria: string,
  nombre: string,
  subcategoria = ''
): string {
  return `${categoria.trim().toLowerCase()}||${subcategoria.trim().toLowerCase()}||${nombre.trim().toLowerCase()}`;
}

export const MSG_MULTIPLES_PRECIOS =
  'Múltiples precios en celda (usa 1 fila por SKU)';

export function revalidarDraftRow(
  row: UniversalCatalogDraftRow
): UniversalCatalogDraftRow {
  const dynamicErrors = new Set([
    'Falta Categoría',
    'Falta Nombre',
    'Precio inválido o vacío',
    MSG_MULTIPLES_PRECIOS,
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

  const precioRes = parsearPrecioUnico(row.precioRaw);
  const precioValido = precioRes.precio !== null;
  if (!precioValido) {
    advertencias.push(
      precioRes.motivoError === 'multiples_precios'
        ? MSG_MULTIPLES_PRECIOS
        : 'Precio inválido o vacío'
    );
  }

  return {
    ...row,
    precio: precioRes.precio ?? 0,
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
    const key = buildCatalogoUpsertKey(r.categoria, r.nombre, r.subcategoria);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return rows.map((r) => {
    const cleanWarnings = r.advertencias.filter(
      (w) => !w.startsWith('Duplicado en archivo')
    );
    if (r.esValida) {
      const key = buildCatalogoUpsertKey(r.categoria, r.nombre, r.subcategoria);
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
    const subcategoriaRaw = leerValorColumna(rawRow, 'subcategoria');
    const nombreRaw = leerValorColumna(rawRow, 'nombre');
    const skuRaw = leerValorColumna(rawRow, 'codigo_sku');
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
    const imagenRaw = leerValorColumna(rawRow, 'imagen_url');

    const categoria = String(categoriaRaw ?? '').trim();
    const subcategoria = String(subcategoriaRaw ?? '').trim();
    const nombre = String(nombreRaw ?? '').trim();
    const codigoSku = String(skuRaw ?? '').trim();
    const precioStr = String(precioCell ?? '').trim();
    const precioRes = parsearPrecioUnico(precioCell);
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
    const imagenUrl = String(imagenRaw ?? '').trim();

    const advertencias: string[] = [];
    if (!categoria) advertencias.push('Falta Categoría');
    if (!nombre) advertencias.push('Falta Nombre');
    if (precioRes.precio === null) {
      advertencias.push(
        precioRes.motivoError === 'multiples_precios'
          ? MSG_MULTIPLES_PRECIOS
          : 'Precio inválido o vacío'
      );
    }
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
      subcategoria,
      nombre,
      codigo_sku: codigoSku,
      precio: precioRes.precio ?? 0,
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
      imagen_url: imagenUrl,
      esValida: Boolean(categoria && nombre && precioRes.precio !== null),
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
