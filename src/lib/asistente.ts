import type {
  MediosPagoDigitales,
  ModulosActivos,
} from '@/config/girosConfig';
import {
  buildLocationMapsHref,
  DEFAULT_ASISTENTE_NOMBRE,
  type DatosCobroParsed,
  type IdentidadVisualParsed,
} from '@/lib/branding';
import {
  getPrecioYVariantesItem,
  getUnidadMedidaItem,
  isControlarInventarioItem,
} from '@/lib/catalogo';
import { fechaLocalHoyInput, formatearMonedaMXN } from '@/lib/format';
import {
  generarTextoResumenHorarios,
  obtenerEstadoHorarioEnVivo,
  type EstadoHorarioEnVivo,
} from '@/lib/horarios';
import type {
  CatalogoItem,
  CatalogoVisualItem,
  DocumentoProspecto,
  GiroMaestro,
  HorarioDiaConfig,
  TonoAsistente,
} from '@/types/database';

export type AsistenteChipId =
  | 'horarios'
  | 'envios'
  | 'ubicacion'
  | 'pagos'
  | 'catalogos'
  | 'agendar'
  | 'requisitos'
  | 'diagnostico';

export interface AsistenteQuickChip {
  id: AsistenteChipId;
  label: string;
  query: string;
}

export const ASISTENTE_QUICK_CHIPS: AsistenteQuickChip[] = [
  { id: 'horarios', label: '🕒 Horarios', query: '🕒 Horarios' },
  { id: 'envios', label: '🚚 Envíos y entrega', query: '🚚 Envíos y entrega' },
  { id: 'ubicacion', label: '📍 Ubicación y Maps', query: '📍 Ubicación y Maps' },
  { id: 'pagos', label: '💳 Métodos de pago', query: '💳 Métodos de pago' },
  {
    id: 'catalogos',
    label: '📋 Ver catálogos / precios',
    query: '📋 Ver catálogos / precios',
  },
];

export function getQuickChipsForGiro(
  giroMaestro: GiroMaestro,
  modulos?: ModulosActivos
): AsistenteQuickChip[] {
  const baseEnvio: AsistenteQuickChip = {
    id: 'envios',
    label: '🚚 Envíos / entrega',
    query: '¿Tienen envío a domicilio o cómo entregan?',
  };
  const baseHorarios: AsistenteQuickChip = {
    id: 'horarios',
    label: '🕒 Horarios',
    query: '¿Cuáles son sus horarios de atención?',
  };
  const baseUbicacion: AsistenteQuickChip = {
    id: 'ubicacion',
    label: '📍 Ubicación',
    query: '¿Dónde están ubicados?',
  };
  const basePagos: AsistenteQuickChip = {
    id: 'pagos',
    label: '💳 Medios de pago',
    query: '¿Qué métodos de pago aceptan?',
  };

  switch (giroMaestro) {
    case 'gastronomia':
      return [
        {
          id: 'catalogos',
          label: '🍽️ Ver menú',
          query: '¿Qué tienen en el menú y qué me recomiendas?',
        },
        baseHorarios,
        ...(modulos?.delivery_envios !== false ? [baseEnvio] : []),
        basePagos,
        baseUbicacion,
      ];
    case 'citas':
      return [
        {
          id: 'agendar',
          label: '📅 Agendar cita',
          query: 'Quiero agendar una cita, ¿qué horarios tienen disponibles?',
        },
        {
          id: 'catalogos',
          label: '✨ Ver servicios',
          query: '¿Qué servicios manejan y cuánto duran?',
        },
        baseHorarios,
        basePagos,
        baseUbicacion,
      ];
    case 'talleres':
      return [
        {
          id: 'diagnostico',
          label: '🔧 Cotizar falla / servicio',
          query: 'Necesito cotizar una reparación o servicio',
        },
        {
          id: 'catalogos',
          label: '📋 Servicios y tarifas',
          query: '¿Qué servicios y precios manejan?',
        },
        baseHorarios,
        basePagos,
        baseUbicacion,
      ];
    case 'captacion':
      return [
        {
          id: 'catalogos',
          label: '🏡 Ver opciones',
          query: '¿Qué opciones disponibles tienen y qué precios manejan?',
        },
        {
          id: 'agendar',
          label: '📅 Agendar visita',
          query: 'Me gustaría agendar una visita o llamada con un asesor',
        },
        {
          id: 'requisitos',
          label: '📋 Requisitos',
          query: '¿Cuáles son los requisitos para calificar o apartar?',
        },
        basePagos,
        baseUbicacion,
      ];
    case 'comercio':
    default:
      return [
        {
          id: 'catalogos',
          label: '🛍️ Ver catálogo',
          query: '¿Qué productos tienen disponibles y qué precios manejan?',
        },
        baseHorarios,
        ...(modulos?.delivery_envios ? [baseEnvio] : []),
        basePagos,
        baseUbicacion,
      ];
  }
}

export interface AsistenteProductoMatch {
  id: string;
  nombre: string;
  descripcion: string;
  categoria: string;
  precioTexto: string;
  variantesTexto?: string;
  agotado: boolean;
}

export interface XireActionItem {
  id?: string;
  nombre: string;
  cantidad: number;
  precio: number;
}

export interface XireActionPayload {
  tipo: 'ORDEN' | 'CITA' | 'PROSPECTO';
  cliente_nombre: string;
  cliente_telefono?: string;
  tipo_entrega: 'mostrador' | 'delivery' | 'cita';
  direccion?: string;
  hora_programada?: string;
  duracion_min?: number;
  metodo_pago?: string;
  detalle_recepcion?: string;
  anticipo_sugerido?: number;
  interes_especifico?: string;
  estado_calificacion?: 'calificado' | 'sala_espera';
  datos_calificados?: {
    presupuesto?: string;
    zona?: string;
    forma_pago?: string;
    requisitos_cumplidos?: boolean;
    resumen?: string;
  };
  cita_fecha_hora?: string;
  notas?: string;
  items: XireActionItem[];
  total: number;
}

export interface AsistenteOrdenConfirmada {
  folio: string;
  clienteNombre: string;
  detalle: string;
  tipoEntrega: 'mostrador' | 'delivery' | 'cita';
  direccion?: string;
  horaProgramada?: string;
  metodoPago: string;
  total: number;
  anticipoSugerido?: number;
  detalleRecepcion?: string;
  whatsappUrl: string;
}

export interface AsistenteCitaConfirmada {
  folio: string;
  clienteNombre: string;
  servicioNombre: string;
  fecha: string;
  hora: string;
  duracionMin?: number;
  metodoPago?: string;
  whatsappUrl: string;
}

export interface AsistenteProspectoConfirmado {
  nombre: string;
  telefono: string;
  interesEspecifico: string;
  estadoCalificacion: 'calificado' | 'sala_espera';
  citaAgendadaTexto?: string;
  documentosCount: number;
  whatsappUrl: string;
}

export interface AsistenteReply {
  text: string;
  horarioEnVivo?: EstadoHorarioEnVivo;
  mapsLink?: { url: string; label: string };
  catalogos?: CatalogoVisualItem[];
  productos?: AsistenteProductoMatch[];
  datosCobro?: DatosCobroParsed;
  mediosPago?: MediosPagoDigitales;
  suggestWhatsApp?: boolean;
  whatsappContextHint?: string;
  whatsappButtonLabel?: string;
  action?: XireActionPayload | null;
  ordenConfirmada?: AsistenteOrdenConfirmada;
  citaConfirmada?: AsistenteCitaConfirmada;
  prospectoConfirmado?: AsistenteProspectoConfirmado;
  actionError?: string;
}

export interface AsistenteContext {
  empresaNombre: string;
  giro?: string | null;
  giroMaestro?: GiroMaestro;
  modulosActivos?: ModulosActivos;
  requisitosCalificacion?: string;
  mediosPago?: MediosPagoDigitales;
  identidad: IdentidadVisualParsed;
  datosCobro: DatosCobroParsed;
  catalogo: CatalogoItem[];
}

export type CategoriaGiroPlantilla =
  | 'comida'
  | 'comercio'
  | 'servicios'
  | 'universal';

export function clasificarGiroPlantilla(
  giro: string | null | undefined
): CategoriaGiroPlantilla {
  const norm = normalizarTextoAsistente(giro ?? '');
  if (!norm) return 'universal';

  if (
    /(alimento|comida|bebida|restaur|taquer|cafe|cafeter|pizz|panad|pastel|cocina|antoj|sushi|hamburg|fonda|loncher|bar|marisc|postre|helad)/.test(
      norm
    )
  ) {
    return 'comida';
  }

  if (
    /(servicio|taller|salud|belleza|clinic|spa|estetica|barber|consult|repar|manten|gym|veterin|odont|salon|masaje|lavander|limpieza|agencia|despacho)/.test(
      norm
    )
  ) {
    return 'servicios';
  }

  if (
    /(comercio|tienda|abarrot|boutique|ropa|zapater|ferret|refacc|papel|farmac|regal|distrib|venta|bazar|mercer|electron|muebl|super)/.test(
      norm
    )
  ) {
    return 'comercio';
  }

  return 'universal';
}

export function buildPlantillaPromptNegocio(
  empresaNombre: string,
  giro: string | null | undefined
): string {
  const nombre = empresaNombre.trim() || 'nuestro negocio';
  const categoria = clasificarGiroPlantilla(giro);

  switch (categoria) {
    case 'comida':
      return `Atiende a los clientes de ${nombre} con calidez y antojo, ayudándoles a conocer nuestros platillos, bebidas y precios reales del menú. Responde con claridad sobre horarios de apertura, tiempos de preparación, disponibilidad de envío a domicilio o recolección en sucursal y pagos en efectivo o transferencia SPEI. Nunca inventes platillos ni precios que no aparezcan en el catálogo; si buscan un pedido especial o para evento, invítalos con amabilidad a confirmarlo por WhatsApp.`;
    case 'comercio':
      return `Asesora a los clientes de ${nombre} para encontrar exactamente el producto que buscan, compartiendo precios reales, presentaciones, categorías y listas de precios disponibles. Aclara dudas sobre horarios de tienda, cobertura y costos de envío, ubicación y pagos en efectivo o transferencia SPEI. No inventes productos ni precios fuera del catálogo; si requieren existencias específicas, cotización especial o compra por volumen, invítalos a escribir por WhatsApp.`;
    case 'servicios':
      return `Orienta a los clientes de ${nombre} con trato amable y profesional sobre nuestros servicios, tarifas reales, tiempos de atención y recomendaciones previas. Comparte nuestra ubicación, horarios por día y facilidades para agendar cita o confirmar disponibilidad por WhatsApp. Nunca inventes precios ni horarios fuera de la información registrada; guía con claridad a quienes deseen apartar su lugar o cotizar un servicio a la medida.`;
    case 'universal':
    default:
      return `Atiende a los clientes de ${nombre} de forma clara, cordial y resolutiva, brindando información exacta sobre nuestros productos o servicios, precios reales, horarios de atención, entregas, ubicación y pagos en efectivo o transferencia SPEI. Nunca inventes precios ni promociones que no estén registrados; cuando el cliente esté listo para pedir, agendar o pedir una cotización especial, invítalo amablemente a continuar por WhatsApp.`;
  }
}

const STOP_WORDS = new Set([
  'hola',
  'buenos',
  'buenas',
  'dias',
  'tardes',
  'noches',
  'por',
  'favor',
  'disculpa',
  'disculpe',
  'oye',
  'oiga',
  'que',
  'cual',
  'cuales',
  'como',
  'donde',
  'cuando',
  'cuanto',
  'cuanta',
  'cuantos',
  'cuantas',
  'vale',
  'valen',
  'cuesta',
  'cuestan',
  'precio',
  'precios',
  'tienen',
  'tienes',
  'tiene',
  'manejan',
  'maneja',
  'venden',
  'vende',
  'hay',
  'busco',
  'quiero',
  'necesito',
  'info',
  'informacion',
  'sobre',
  'acerca',
  'del',
  'de',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'con',
  'sin',
  'para',
  'me',
  'nos',
  'puedes',
  'puede',
  'dar',
  'decir',
  'saber',
  'ver',
  'producto',
  'productos',
  'servicio',
  'servicios',
  'cotizar',
]);

export function normalizarTextoAsistente(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizar(input: string): string[] {
  const norm = normalizarTextoAsistente(input);
  if (!norm) return [];
  return norm.split(' ').filter((t) => t.length > 0);
}

function contieneFraseOToken(
  normalizedQuery: string,
  tokens: string[],
  keywords: string[]
): boolean {
  for (const kw of keywords) {
    if (kw.includes(' ')) {
      if (normalizedQuery.includes(kw)) return true;
    } else if (tokens.includes(kw)) {
      return true;
    }
  }
  return false;
}

const PROMPT_LEAK_HEADER_RE =
  /(?:^|[\n.!?]\s*)[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9\s_-]{3,}:/;

const PROMPT_LEAK_PATTERNS: RegExp[] = [
  /\beres\s+(?:xire|un|una|el|la)\b/,
  /\beres\s+[a-z0-9]+\s*(?:,|el|la|un|una|asistente|asesor|asesora|experto|experta|vendedor|vendedora)\b/,
  /\bsobre\s+nuestro\s+producto\b/,
  /\breglas\s+maestras\b/,
  /\b(?:instrucciones|tu\s+rol|tu\s+objetivo|tu\s+mision|actua\s+como|comportate\s+como)\b/,
  /\b(?:nunca\s+inventes|no\s+inventes)\b/,
  /\b(?:atiende|asesora|orienta)\s+a\s+los\s+clientes\b/,
  /\bprompt\b/,
];

function contieneInstruccionesDePrompt(texto: string): boolean {
  if (!texto.trim()) return false;
  if (PROMPT_LEAK_HEADER_RE.test(texto)) return true;
  const norm = normalizarTextoAsistente(texto);
  return PROMPT_LEAK_PATTERNS.some((re) => re.test(norm));
}

const MAYOREO_KEYWORDS = [
  'mayoreo',
  'mayorista',
  'al por mayor',
  'por mayor',
  'volumen',
  'por volumen',
  'descuento',
  'descuentos',
  'descuento por volumen',
  'precio especial',
  'precios especiales',
  'cotizacion especial',
  'pedido grande',
  'pedidos grandes',
  'varias piezas',
  'muchas piezas',
  'por caja',
  'docena',
  'docenas',
  'lote',
  'lotes',
  'distribuidor',
  'reventa',
  'revender',
];

const UNIDADES_NO_VOLUMEN = new Set([
  'ml',
  'l',
  'lt',
  'lts',
  'litro',
  'litros',
  'g',
  'gr',
  'grs',
  'gramo',
  'gramos',
  'kg',
  'kilo',
  'kilos',
  'mg',
  'oz',
  'onza',
  'onzas',
  'peso',
  'pesos',
  'mxn',
  'usd',
  'dolar',
  'dolares',
  'am',
  'pm',
  'h',
  'hr',
  'hrs',
  'hs',
  'hora',
  'horas',
  'min',
  'minuto',
  'minutos',
  'dia',
  'dias',
  'semana',
  'semanas',
  'mes',
  'meses',
  'ano',
  'anos',
  'cm',
  'mm',
  'm',
  'metro',
  'metros',
  'pulgada',
  'pulgadas',
  'porciento',
  'ciento',
  'km',
]);

function detectarConsultaMayoreoOVolumen(
  rawQuery: string,
  normalized: string,
  tokens: string[]
): { match: boolean; cantidad?: number } {
  const regexCantidad = /(?:^|\s)(\$?)(\d{2,4})(%?)(?:\s+([a-záéíóúñ]+))?/gi;
  let cantidadDetectada: number | undefined;

  for (const match of rawQuery.matchAll(regexCantidad)) {
    const prefixCurrency = match[1];
    const digits = match[2];
    const suffixPercent = match[3];
    const nextWordRaw = match[4] ?? '';
    if (prefixCurrency === '$' || suffixPercent === '%') continue;

    const num = Number.parseInt(digits, 10);
    if (!Number.isFinite(num) || num < 10 || num > 10000) continue;

    const nextWordNorm = normalizarTextoAsistente(nextWordRaw);
    if (nextWordNorm && UNIDADES_NO_VOLUMEN.has(nextWordNorm)) continue;

    cantidadDetectada = num;
    break;
  }

  if (
    contieneFraseOToken(normalized, tokens, MAYOREO_KEYWORDS) ||
    cantidadDetectada !== undefined
  ) {
    return { match: true, cantidad: cantidadDetectada };
  }

  return { match: false };
}

function buscarFrasesRelevantesEnTexto(
  queryTokens: string[],
  targetText: string
): string[] {
  if (!targetText.trim()) return [];
  const meaningfulQuery = queryTokens.filter(
    (t) => t.length >= 4 && !STOP_WORDS.has(t)
  );
  if (meaningfulQuery.length === 0) return [];

  const sentences = targetText
    .split(/(?<=[.!?\n])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 10);

  const scored: { sentence: string; score: number }[] = [];

  for (const sentence of sentences) {
    const sentTokens = new Set(
      tokenizar(sentence).filter((t) => t.length >= 4 && !STOP_WORDS.has(t))
    );
    let score = 0;
    for (const qt of meaningfulQuery) {
      if (sentTokens.has(qt)) {
        score += 2;
        continue;
      }
      for (const st of sentTokens) {
        if (
          (qt.length >= 5 && st.startsWith(qt.slice(0, 5))) ||
          (st.length >= 5 && qt.startsWith(st.slice(0, 5)))
        ) {
          score += 1;
          break;
        }
      }
    }
    if (score > 0) {
      scored.push({ sentence, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 2).map((s) => s.sentence);
}

function buscarProductosEnCatalogo(
  query: string,
  catalogo: CatalogoItem[]
): AsistenteProductoMatch[] {
  const cleanTokens = tokenizar(query).filter(
    (t) => t.length >= 2 && !STOP_WORDS.has(t)
  );
  if (cleanTokens.length === 0 || catalogo.length === 0) {
    return [];
  }

  const phrase = cleanTokens.join(' ');
  const scored: { item: CatalogoItem; score: number }[] = [];

  for (const item of catalogo) {
    if (item.disponible === false) continue;
    const nombreNorm = normalizarTextoAsistente(item.nombre);
    const descNorm = normalizarTextoAsistente(
      item.descripcion_ia ?? item.descripcion ?? ''
    );
    const catNorm = normalizarTextoAsistente(item.categoria ?? '');
    const subcatNorm = normalizarTextoAsistente(item.subcategoria ?? '');
    const skuNorm = normalizarTextoAsistente(item.codigo_sku ?? '');
    const { variantes } = getPrecioYVariantesItem(item);
    const variantesNorm = normalizarTextoAsistente(
      variantes.map((v) => v.etiqueta).join(' ')
    );

    const combined =
      `${nombreNorm} ${catNorm} ${subcatNorm} ${skuNorm} ${descNorm} ${variantesNorm}`.trim();
    const combinedTokens = combined.split(' ').filter(Boolean);

    let score = 0;

    if (nombreNorm === phrase) {
      score += 120;
    } else if (phrase.length >= 3 && nombreNorm.includes(phrase)) {
      score += 80;
    } else if (phrase.length >= 3 && combined.includes(phrase)) {
      score += 45;
    }

    let matchedTokenCount = 0;
    for (const qt of cleanTokens) {
      if (nombreNorm.split(' ').includes(qt)) {
        score += 35;
        matchedTokenCount += 1;
      } else if (nombreNorm.includes(qt) && qt.length >= 3) {
        score += 24;
        matchedTokenCount += 1;
      } else if (
        combinedTokens.some(
          (ct) =>
            ct === qt ||
            (qt.length >= 4 && (ct.startsWith(qt) || qt.startsWith(ct)))
        )
      ) {
        score += 16;
        matchedTokenCount += 1;
      } else if (qt.length >= 4 && combined.includes(qt)) {
        score += 12;
        matchedTokenCount += 1;
      }
    }

    if (matchedTokenCount === cleanTokens.length && cleanTokens.length > 1) {
      score += 25;
    }

    if (score >= 16) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, 5).map(({ item }) => {
    const { precioBase, tieneVariantes, variantes } =
      getPrecioYVariantesItem(item);
    const agotado =
      isControlarInventarioItem(item) && Number(item.stock_actual ?? 0) <= 0;
    return {
      id: item.id,
      nombre: item.nombre,
      descripcion:
        item.descripcion_ia?.trim() || item.descripcion?.trim() || '',
      categoria: item.categoria?.trim() || 'General',
      precioTexto: tieneVariantes
        ? `Desde ${formatearMonedaMXN(precioBase)}`
        : formatearMonedaMXN(Number(item.precio) || 0),
      variantesTexto: tieneVariantes
        ? variantes
            .map((v) => `${v.etiqueta}: ${formatearMonedaMXN(v.precio)}`)
            .join(' · ')
        : undefined,
      agotado,
    };
  });
}

export function buildSaludoInicialAsistente(
  empresaNombre: string,
  nombreAsistente: string,
  tono: TonoAsistente,
  giroMaestro?: GiroMaestro
): string {
  const nombre = nombreAsistente.trim() || DEFAULT_ASISTENTE_NOMBRE;

  if (giroMaestro === 'captacion') {
    if (tono === 'elegante') {
      return `Bienvenido a ${empresaNombre}. Soy ${nombre}, su asesor digital. Con gusto le presento nuestras opciones, requisitos y disponibilidad para agendar una visita personalizada. ¿Qué busca hoy?`;
    }
    if (tono === 'directo') {
      return `Hola, soy ${nombre} (${empresaNombre}). Pregúntame por opciones, requisitos o agenda una visita.`;
    }
    return `¡Hola! Soy ${nombre}, asesor digital de ${empresaNombre} 👋 Estoy aquí para mostrarte nuestras opciones, resolver requisitos y ayudarte a agendar tu visita. ¿Qué estás buscando hoy?`;
  }

  if (giroMaestro === 'talleres') {
    if (tono === 'elegante') {
      return `Bienvenido a ${empresaNombre}. Soy ${nombre}, su asistente de recepción. Con gusto le ayudo a cotizar su servicio, revisar tiempos y registrar su orden. ¿En qué podemos ayudarle hoy?`;
    }
    if (tono === 'directo') {
      return `Hola, soy ${nombre} (${empresaNombre}). Cuéntame qué servicio o reparación necesitas y te cotizo al momento.`;
    }
    return `¡Hola! Soy ${nombre} de ${empresaNombre} 🔧 Cuéntame qué equipo o servicio necesitas revisar, y con gusto te doy presupuesto, anticipo y te registro tu orden.`;
  }

  if (giroMaestro === 'citas') {
    if (tono === 'elegante') {
      return `Bienvenido a ${empresaNombre}. Soy ${nombre}, su asistente de agenda. Con gusto le comparto nuestros servicios, tarifas y horarios disponibles para apartar su cita.`;
    }
    if (tono === 'directo') {
      return `Hola, soy ${nombre} (${empresaNombre}). Elige un servicio o dime qué día y hora buscas para tu cita.`;
    }
    return `¡Hola! Soy ${nombre} de ${empresaNombre} 📅 Te ayudo a conocer nuestros servicios, precios y apartar tu cita en el horario que mejor te acomode. ¿Qué servicio buscas?`;
  }

  switch (tono) {
    case 'elegante':
      return `Bienvenido a ${empresaNombre}. Soy ${nombre}, su asistente virtual. Será un gusto brindarle información sobre nuestros horarios, envíos, ubicación, métodos de pago o catálogo de productos. ¿En qué puedo asistirle hoy?`;
    case 'directo':
      return `Hola, soy ${nombre} (${empresaNombre}). Elige una opción rápida o escribe el producto o duda que quieres consultar.`;
    case 'amigable':
    default:
      return `¡Hola! Soy ${nombre}, el asistente de ${empresaNombre} 😊 Estoy para ayudarte con horarios, envíos, ubicación, pagos o precios de cualquier producto. ¿Qué te gustaría saber?`;
  }
}

function tonoText(
  tono: TonoAsistente,
  variants: { elegante: string; amigable: string; directo: string }
): string {
  return variants[tono] ?? variants.amigable;
}

function buildHorariosReply(ctx: AsistenteContext): AsistenteReply {
  const { horarios_estructurados, tono } = ctx.identidad.entrenamiento_asistente;
  const horarioEnVivo = obtenerEstadoHorarioEnVivo(horarios_estructurados);
  const intro = tonoText(tono, {
    elegante: 'Con mucho gusto le comparto nuestros horarios de atención:',
    amigable: '¡Claro! Aquí tienes nuestro estado actual y horarios de atención:',
    directo: 'Estado actual y horarios de atención:',
  });

  return {
    text: `${intro}\n\n${horarioEnVivo.mensajeCorto}`,
    horarioEnVivo,
  };
}

function buildEnviosReply(ctx: AsistenteContext): AsistenteReply {
  const { tiene_envio, detalles_envio, tono } =
    ctx.identidad.entrenamiento_asistente;
  const enviosActivos = Boolean(tiene_envio || ctx.modulosActivos?.delivery_envios);

  if (enviosActivos) {
    const detalle = detalles_envio
      ? `\n\n🚚 ${detalles_envio}`
      : '\n\nContáctanos por WhatsApp para confirmar tu zona de cobertura, costo y tiempo estimado de entrega.';
    return {
      text: `${tonoText(tono, {
        elegante: 'Sí contamos con servicio de envío a domicilio.',
        amigable: '¡Sí! Contamos con servicio de envío y entrega a domicilio.',
        directo: 'Sí tenemos envíos a domicilio.',
      })}${detalle}`,
      suggestWhatsApp: !detalles_envio,
    };
  }

  const extra = detalles_envio ? `\n\nℹ️ ${detalles_envio}` : '';
  return {
    text: `${tonoText(tono, {
      elegante:
        'Por el momento no contamos con servicio de envío a domicilio habilitado; puede realizar su pedido y recogerlo directamente.',
      amigable:
        'Por ahora no tenemos servicio a domicilio activado, pero puedes hacer tu pedido aquí y pasar a recogerlo.',
      directo: 'Por ahora solo entregas en sucursal (sin envío a domicilio).',
    })}${extra}`,
    suggestWhatsApp: true,
    whatsappContextHint: 'Consultar opciones de entrega o recolección',
  };
}

function buildUbicacionReply(ctx: AsistenteContext): AsistenteReply {
  const { ubicacion, maps_url, entrenamiento_asistente } = ctx.identidad;
  const { tono } = entrenamiento_asistente;
  const mapsHref = buildLocationMapsHref(ubicacion, maps_url);

  if (ubicacion || mapsHref) {
    const direccionTexto =
      ubicacion && !/^https?:\/\//i.test(ubicacion)
        ? `\n\n📍 ${ubicacion}`
        : '';
    return {
      text: `${tonoText(tono, {
        elegante: 'Con mucho gusto le comparto nuestra ubicación:',
        amigable: '¡Aquí nos encuentras! Te dejo nuestra ubicación:',
        directo: 'Ubicación del negocio:',
      })}${direccionTexto}`,
      mapsLink: mapsHref
        ? { url: mapsHref, label: 'Abrir en Google Maps' }
        : undefined,
    };
  }

  return {
    text: tonoText(tono, {
      elegante:
        'Aún no contamos con una dirección publicada. Puede solicitar la ubicación exacta por WhatsApp.',
      amigable:
        'Todavía no tenemos la dirección cargada aquí, ¡escríbenos por WhatsApp y te mandamos el pin al momento!',
      directo: 'Ubicación no registrada aquí. Solicítala por WhatsApp.',
    }),
    suggestWhatsApp: true,
    whatsappContextHint: 'Solicitar ubicación del negocio',
  };
}

function buildPagosReply(ctx: AsistenteContext): AsistenteReply {
  const { tono } = ctx.identidad.entrenamiento_asistente;
  const { banco, clabe, titular } = ctx.datosCobro;
  const mp = ctx.mediosPago;
  const hasBank = Boolean(banco || clabe || titular || mp?.detalle_cuenta);

  const listaMetodos: string[] = [];
  if (!mp || mp.efectivo) listaMetodos.push('Efectivo');
  if (!mp || mp.transferencia_spei) listaMetodos.push('Transferencia bancaria (SPEI)');
  if (mp?.tarjeta) listaMetodos.push('Tarjeta (débito/crédito)');
  if (mp?.billetera_digital) listaMetodos.push('Billetera digital / CoDi');
  const metodosStr = listaMetodos.join(', ') || 'Efectivo y Transferencia SPEI';

  const intro = tonoText(tono, {
    elegante: `Para su comodidad, aceptamos: ${metodosStr}.`,
    amigable: `¡Aceptamos ${metodosStr}!`,
    directo: `Métodos de pago activos: ${metodosStr}.`,
  });

  if (hasBank) {
    return {
      text: `${intro}\n\nEstos son nuestros datos de cuenta receptora:`,
      datosCobro: ctx.datosCobro,
      mediosPago: mp,
    };
  }

  return {
    text: `${intro}\n\nAl confirmar tu operación te indicamos los detalles para completar tu pago o anticipo.`,
    mediosPago: mp,
  };
}

function buildCatalogosReply(ctx: AsistenteContext): AsistenteReply {
  const { tono } = ctx.identidad.entrenamiento_asistente;
  const { catalogos_visuales } = ctx.identidad;
  const totalProductos = ctx.catalogo.length;

  const categorias = Array.from(
    new Set(ctx.catalogo.map((i) => i.categoria?.trim() || 'General'))
  ).sort((a, b) => a.localeCompare(b));

  const partes: string[] = [];

  if (catalogos_visuales.length > 0) {
    partes.push(
      tonoText(tono, {
        elegante:
          'Ponemos a su disposición nuestros catálogos y listas de precios descargables:',
        amigable:
          '¡Aquí tienes nuestros catálogos y listas de precios para ver o descargar!',
        directo: 'Catálogos y listas de precios disponibles:',
      })
    );
  } else if (totalProductos > 0) {
    partes.push(
      tonoText(tono, {
        elegante: `Contamos con ${totalProductos} productos disponibles en nuestro catálogo digital.`,
        amigable: `Tenemos ${totalProductos} productos publicados aquí en la tienda.`,
        directo: `${totalProductos} productos disponibles en el catálogo.`,
      })
    );
  } else {
    return {
      text: tonoText(tono, {
        elegante:
          'Por el momento no hay catálogos ni productos publicados. Con gusto le cotizamos directamente por WhatsApp.',
        amigable:
          'Aún no hay productos o archivos publicados aquí, pero mándanos un WhatsApp y te cotizamos al momento.',
        directo: 'Sin catálogo publicado aún. Cotiza directo por WhatsApp.',
      }),
      suggestWhatsApp: true,
      whatsappContextHint: 'Solicitar catálogo y precios',
    };
  }

  if (totalProductos > 0) {
    const catText =
      categorias.length > 0
        ? ` Categorías: ${categorias.slice(0, 6).join(', ')}${categorias.length > 6 ? '…' : ''}.`
        : '';
    partes.push(
      `También puedes escribirme el nombre de cualquier producto (ej. "${ctx.catalogo[0].nombre}") para decirte su precio exacto.${catText}`
    );
  }

  return {
    text: partes.join('\n\n'),
    catalogos:
      catalogos_visuales.length > 0 ? catalogos_visuales : undefined,
  };
}

function buildReglasReply(ctx: AsistenteContext): AsistenteReply {
  const { reglas_negocio, tono } = ctx.identidad.entrenamiento_asistente;
  if (reglas_negocio) {
    return {
      text: `${tonoText(tono, {
        elegante:
          'Con gusto le comparto nuestras políticas y condiciones de servicio:',
        amigable: 'Te comparto nuestras condiciones y preguntas frecuentes:',
        directo: 'Reglas y condiciones del negocio:',
      })}\n\n📌 ${reglas_negocio}`,
    };
  }

  return {
    text: tonoText(tono, {
      elegante:
        'No contamos con condiciones especiales adicionales registradas. Si tiene alguna solicitud particular, con gusto la atendemos por WhatsApp.',
      amigable:
        'No tenemos restricciones especiales publicadas. Si tienes una petición o duda específica, escríbenos por WhatsApp y lo revisamos contigo.',
      directo:
        'Sin reglas adicionales registradas. Confirma casos especiales por WhatsApp.',
    }),
    suggestWhatsApp: true,
    whatsappContextHint: 'Consultar condiciones especiales del negocio',
  };
}

export function generarRespuestaAsistente(
  rawQuery: string,
  ctx: AsistenteContext,
  chipId?: AsistenteChipId
): AsistenteReply {
  const { entrenamiento_asistente } = ctx.identidad;
  const { tono, nombre_asistente } = entrenamiento_asistente;

  if (chipId === 'horarios') return buildHorariosReply(ctx);
  if (chipId === 'envios') return buildEnviosReply(ctx);
  if (chipId === 'ubicacion') return buildUbicacionReply(ctx);
  if (chipId === 'pagos') return buildPagosReply(ctx);
  if (chipId === 'catalogos') return buildCatalogosReply(ctx);
  if (chipId === 'requisitos' && ctx.requisitosCalificacion?.trim()) {
    return {
      text: `Estos son los requisitos para calificar o apartar con nosotros:\n\n📋 ${ctx.requisitosCalificacion.trim()}\n\nSi deseas enviarnos tus datos o documentos, escríbeme tu nombre y teléfono o adjunta tu archivo aquí.`,
    };
  }

  const normalized = normalizarTextoAsistente(rawQuery);
  const tokens = tokenizar(rawQuery);

  if (!normalized) {
    return {
      text: buildSaludoInicialAsistente(
        ctx.empresaNombre,
        nombre_asistente,
        tono
      ),
    };
  }

  const matchesHorarios = contieneFraseOToken(normalized, tokens, [
    'horario',
    'horarios',
    'hora',
    'horas',
    'abren',
    'abre',
    'abierto',
    'abierta',
    'cierran',
    'cierra',
    'cerrado',
    'atencion',
    'atienden',
    'a que hora',
    'que hora',
    'cuando abren',
    'hasta que hora',
    'lunes',
    'martes',
    'miercoles',
    'jueves',
    'viernes',
    'sabado',
    'domingo',
    'fin de semana',
  ]);
  if (matchesHorarios) return buildHorariosReply(ctx);

  const matchesEnvios = contieneFraseOToken(normalized, tokens, [
    'envio',
    'envios',
    'domicilio',
    'reparto',
    'entrega',
    'entregas',
    'llevan',
    'mandan',
    'mandar',
    'envian',
    'enviar',
    'delivery',
    'flete',
    'paqueteria',
    'envio gratis',
    'costo de envio',
    'costo envio',
    'zona',
    'zonas',
    'cobertura',
    'recoger',
    'pasar a recoger',
    'puedo pasar',
    'tarda',
    'tardan',
  ]);
  if (matchesEnvios) return buildEnviosReply(ctx);

  const matchesUbicacion = contieneFraseOToken(normalized, tokens, [
    'ubicacion',
    'ubicados',
    'ubican',
    'direccion',
    'domicilio',
    'donde estan',
    'donde esta',
    'donde quedan',
    'donde se encuentran',
    'donde es',
    'como llegar',
    'mapa',
    'maps',
    'google maps',
    'sucursal',
    'local',
    'tienda fisica',
    'calle',
    'colonia',
  ]);
  if (matchesUbicacion) return buildUbicacionReply(ctx);

  const matchesPagos = contieneFraseOToken(normalized, tokens, [
    'pago',
    'pagos',
    'pagar',
    'como pago',
    'forma de pago',
    'formas de pago',
    'metodo',
    'metodos',
    'transferencia',
    'transferencias',
    'spei',
    'clabe',
    'cuenta',
    'datos bancarios',
    'banco',
    'bancarios',
    'tarjeta',
    'tarjetas',
    'efectivo',
    'deposito',
    'cobran',
  ]);
  if (matchesPagos) return buildPagosReply(ctx);

  const mayoreoCheck = detectarConsultaMayoreoOVolumen(
    rawQuery,
    normalized,
    tokens
  );
  if (mayoreoCheck.match) {
    const ejemploPiezas =
      mayoreoCheck.cantidad && mayoreoCheck.cantidad >= 10
        ? mayoreoCheck.cantidad
        : 30;
    return {
      text: `Para pedidos por volumen o cotizaciones especiales (como ${ejemploPiezas} piezas), con gusto te preparamos una propuesta personalizada directamente con nuestro equipo por WhatsApp.`,
      suggestWhatsApp: true,
      whatsappContextHint: rawQuery.trim(),
    };
  }

  const matchesReglas = contieneFraseOToken(normalized, tokens, [
    'regla',
    'reglas',
    'condicion',
    'condiciones',
    'politica',
    'politicas',
    'garantia',
    'garantias',
    'relleno',
    'rellenos',
    'envase',
    'envases',
    'cambio',
    'cambios',
    'devolucion',
    'devoluciones',
    'anticipo',
    'urgente',
    'urgentes',
    'factura',
    'facturacion',
    'facturan',
    'requisito',
    'requisitos',
    'faq',
  ]);
  if (matchesReglas) return buildReglasReply(ctx);

  const isGenericCatalogQuery = contieneFraseOToken(normalized, tokens, [
    'catalogo',
    'catalogos',
    'menu',
    'lista de precios',
    'lista',
    'ver catalogos',
    'ver precios',
    'precios',
    'pdf',
    'que venden',
    'que tienen',
    'que manejan',
    'productos',
    'servicios',
  ]);
  if (isGenericCatalogQuery && tokens.length <= 6) {
    return buildCatalogosReply(ctx);
  }

  // Búsqueda inteligente en catálogo_items
  const productos = buscarProductosEnCatalogo(rawQuery, ctx.catalogo);
  if (productos.length > 0) {
    const singular = productos.length === 1;
    const intro = tonoText(tono, {
      elegante: singular
        ? 'Encontré este artículo en nuestro catálogo:'
        : `Encontré ${productos.length} opciones relacionadas en nuestro catálogo:`,
      amigable: singular
        ? '¡Sí! Esto es lo que encontré en nuestro catálogo:'
        : `¡Encontré ${productos.length} opciones para ti en nuestro catálogo!`,
      directo: singular
        ? 'Coincidencia en catálogo:'
        : `${productos.length} coincidencias en catálogo:`,
    });

    return {
      text: intro,
      productos,
    };
  }

  // Coincidencia semántica en prompt_negocio únicamente si no contiene instrucciones de rol o sistema
  const promptNegocio = entrenamiento_asistente.prompt_negocio ?? '';
  if (!contieneInstruccionesDePrompt(promptNegocio)) {
    const promptMatches = buscarFrasesRelevantesEnTexto(
      tokens,
      promptNegocio
    ).filter((frase) => !contieneInstruccionesDePrompt(frase));
    if (promptMatches.length > 0) {
      return {
        text: `${tonoText(tono, {
          elegante: `Con gusto le comparto información de ${ctx.empresaNombre}:`,
          amigable: `¡Claro! Te comparto esto sobre ${ctx.empresaNombre}:`,
          directo: `Información de ${ctx.empresaNombre}:`,
        })}\n\n${promptMatches.join(' ')}`,
        suggestWhatsApp: true,
        whatsappContextHint: rawQuery.trim(),
      };
    }
  }

  const reglasMatches = buscarFrasesRelevantesEnTexto(
    tokens,
    entrenamiento_asistente.reglas_negocio
  );
  if (reglasMatches.length > 0) {
    return buildReglasReply(ctx);
  }
  if (
    buscarFrasesRelevantesEnTexto(tokens, entrenamiento_asistente.detalles_envio)
      .length > 0
  ) {
    return buildEnviosReply(ctx);
  }
  if (
    buscarFrasesRelevantesEnTexto(tokens, entrenamiento_asistente.horarios)
      .length > 0
  ) {
    return buildHorariosReply(ctx);
  }

  // Saludos y agradecimientos naturales
  if (
    tokens.length <= 7 &&
    contieneFraseOToken(normalized, tokens, [
      'hola',
      'buen dia',
      'buenos dias',
      'buenas tardes',
      'buenas noches',
      'buenas',
      'que tal',
      'que onda',
      'hey',
      'hi',
      'hello',
      'saludos',
    ])
  ) {
    return {
      text: buildSaludoInicialAsistente(
        ctx.empresaNombre,
        nombre_asistente,
        tono
      ),
    };
  }

  if (
    tokens.length <= 5 &&
    contieneFraseOToken(normalized, tokens, [
      'gracias',
      'muchas gracias',
      'perfecto',
      'excelente',
      'listo',
      'ok',
      'vale',
      'de acuerdo',
      'genial',
    ])
  ) {
    return {
      text: tonoText(tono, {
        elegante:
          'Con todo gusto. Si requiere algo más, quedo a su entera disposición.',
        amigable:
          '¡Para servirte! 😊 Si necesitas algo más, aquí sigo o puedes escribirnos directo por WhatsApp.',
        directo: 'Con gusto. Aquí sigo si necesitas otro dato.',
      }),
    };
  }

  // Si parece pregunta de producto/precio sin coincidencia
  const isProductIntent = contieneFraseOToken(normalized, tokens, [
    'cuanto vale',
    'cuanto cuesta',
    'cuanto',
    'precio',
    'precios',
    'tienen',
    'tienes',
    'manejan',
    'venden',
    'hay',
    'busco',
    'cotizar',
    'costo',
  ]);

  if (isProductIntent) {
    return {
      text: tonoText(tono, {
        elegante: `Por el momento no veo ese artículo exacto en nuestro catálogo en línea de ${ctx.empresaNombre}. Puede revisar nuestros catálogos descargables o consultarnos directamente por WhatsApp para cotizarle al instante.`,
        amigable: `¡Con gusto te ayudo a cotizar! No encontré ese artículo exacto en el catálogo en línea, pero puedes revisar nuestras listas disponibles o mandarnos un WhatsApp y te confirmamos precio y existencias al momento.`,
        directo: `Ese artículo no aparece en el catálogo en línea. Revisa las listas disponibles o confírmalo directo por WhatsApp.`,
      }),
      catalogos:
        ctx.identidad.catalogos_visuales.length > 0
          ? ctx.identidad.catalogos_visuales
          : undefined,
      suggestWhatsApp: true,
      whatsappContextHint: rawQuery.trim(),
    };
  }

  return {
    text: tonoText(tono, {
      elegante: `Con todo gusto le asisto en ${ctx.empresaNombre}. Puede preguntarme por cualquier producto o precio, consultar nuestros horarios de hoy, envíos, ubicación o métodos de pago; si desea atención personalizada, estamos a un clic por WhatsApp.`,
      amigable: `¡Con gusto te ayudo en ${ctx.empresaNombre}! 😊 Pregúntame por el nombre de cualquier producto o servicio, o usa los botones de abajo para ver horarios, envíos, ubicación, pagos o catálogos. También puedes escribirnos directo por WhatsApp.`,
      directo: `Puedo darte precios del catálogo, horarios, envíos, ubicación y métodos de pago de ${ctx.empresaNombre}. Escribe lo que buscas, usa los botones rápidos o contáctanos por WhatsApp.`,
    }),
    suggestWhatsApp: true,
    whatsappContextHint: rawQuery.trim(),
  };
}

export function detectarAdjuntosAsistente(
  rawQuery: string,
  ctx: AsistenteContext,
  chipId?: AsistenteChipId,
  options?: { skipProductos?: boolean }
): Partial<AsistenteReply> {
  if (chipId === 'horarios') {
    return {
      horarioEnVivo: obtenerEstadoHorarioEnVivo(
        ctx.identidad.entrenamiento_asistente.horarios_estructurados
      ),
    };
  }
  if (chipId === 'ubicacion') {
    const href = buildLocationMapsHref(
      ctx.identidad.ubicacion,
      ctx.identidad.maps_url
    );
    return href
      ? { mapsLink: { url: href, label: 'Abrir en Google Maps' } }
      : {};
  }
  if (chipId === 'pagos') {
    const { banco, clabe, titular } = ctx.datosCobro;
    return {
      ...(banco || clabe || titular ? { datosCobro: ctx.datosCobro } : {}),
      ...(ctx.mediosPago ? { mediosPago: ctx.mediosPago } : {}),
    };
  }
  if (chipId === 'catalogos') {
    return ctx.catalogo.length === 0 &&
      ctx.identidad.catalogos_visuales.length > 0
      ? { catalogos: ctx.identidad.catalogos_visuales }
      : {};
  }

  const normalized = normalizarTextoAsistente(rawQuery);
  const tokens = tokenizar(rawQuery);
  if (!normalized) return {};

  const adjuntos: Partial<AsistenteReply> = {};

  if (
    contieneFraseOToken(normalized, tokens, [
      'horario',
      'horarios',
      'abren',
      'abre',
      'abierto',
      'cierran',
      'cierra',
      'cerrado',
      'a que hora',
      'que hora',
      'lunes',
      'martes',
      'miercoles',
      'jueves',
      'viernes',
      'sabado',
      'domingo',
    ])
  ) {
    adjuntos.horarioEnVivo = obtenerEstadoHorarioEnVivo(
      ctx.identidad.entrenamiento_asistente.horarios_estructurados
    );
  }

  if (
    contieneFraseOToken(normalized, tokens, [
      'ubicacion',
      'ubicados',
      'ubican',
      'direccion',
      'donde estan',
      'donde esta',
      'donde quedan',
      'como llegar',
      'mapa',
      'maps',
      'google maps',
      'sucursal',
    ])
  ) {
    const href = buildLocationMapsHref(
      ctx.identidad.ubicacion,
      ctx.identidad.maps_url
    );
    if (href) {
      adjuntos.mapsLink = { url: href, label: 'Abrir en Google Maps' };
    }
  }

  if (
    contieneFraseOToken(normalized, tokens, [
      'pago',
      'pagos',
      'pagar',
      'transferencia',
      'spei',
      'clabe',
      'banco',
      'cuenta',
      'metodo',
      'metodos',
      'tarjeta',
      'efectivo',
      'billetera',
    ])
  ) {
    const { banco, clabe, titular } = ctx.datosCobro;
    if (banco || clabe || titular) {
      adjuntos.datosCobro = ctx.datosCobro;
    }
    if (ctx.mediosPago) {
      adjuntos.mediosPago = ctx.mediosPago;
    }
  }

  if (
    (ctx.catalogo.length === 0 ||
      contieneFraseOToken(normalized, tokens, ['pdf', 'descargar', 'folleto'])) &&
    contieneFraseOToken(normalized, tokens, [
      'catalogo',
      'catalogos',
      'menu',
      'lista de precios',
      'pdf',
    ]) &&
    ctx.identidad.catalogos_visuales.length > 0
  ) {
    adjuntos.catalogos = ctx.identidad.catalogos_visuales;
  }

  if (!options?.skipProductos) {
    const productos = buscarProductosEnCatalogo(rawQuery, ctx.catalogo);
    if (productos.length > 0) {
      adjuntos.productos = productos;
    }
  }

  return adjuntos;
}

export function buildChatXireContextPayload(params: {
  empresaId?: string;
  slug?: string;
  empresaNombre: string;
  giro?: string | null;
  giroMaestro?: GiroMaestro;
  modulosActivos?: ModulosActivos;
  requisitosCalificacion?: string;
  mediosPago?: MediosPagoDigitales;
  identidad: IdentidadVisualParsed;
  datosCobro: DatosCobroParsed;
  catalogo: CatalogoItem[];
  horariosEstructuradosOverride?: HorarioDiaConfig[];
  agendaActiva?: boolean;
  citasOcupadas?: { fecha: string; hora: string; duracion_min?: number }[];
  adjuntosEnChat?: DocumentoProspecto[];
}) {
  const {
    empresaId,
    slug,
    empresaNombre,
    giro,
    giroMaestro,
    modulosActivos,
    requisitosCalificacion,
    mediosPago,
    identidad,
    datosCobro,
    catalogo,
    horariosEstructuradosOverride,
    agendaActiva = false,
    citasOcupadas = [],
    adjuntosEnChat = [],
  } = params;
  const entrenamiento = identidad.entrenamiento_asistente;
  const horariosInput =
    horariosEstructuradosOverride ?? entrenamiento.horarios_estructurados;
  const now = new Date();
  const horarioEnVivo = obtenerEstadoHorarioEnVivo(horariosInput, now);
  const fechaActualIso = fechaLocalHoyInput(now);
  const horaActual24 = `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;

  const catalogoCompacto = catalogo
    .filter((item) => item.disponible !== false)
    .slice(0, 240)
    .map((item) => {
      const { precioBase, tieneVariantes, variantes } =
        getPrecioYVariantesItem(item);
      const controlaInv = isControlarInventarioItem(item);
      const hasStock =
        item.stock_actual !== null && item.stock_actual !== undefined;
      const stockNum = hasStock ? Number(item.stock_actual) : null;
      const unidad = getUnidadMedidaItem(item);
      return {
        id: item.id,
        nombre: item.nombre,
        categoria: item.categoria?.trim() || 'General',
        ...(item.subcategoria?.trim()
          ? { subcategoria: item.subcategoria.trim() }
          : {}),
        ...(item.codigo_sku?.trim()
          ? { codigo_sku: item.codigo_sku.trim() }
          : {}),
        tipo: item.tipo ?? 'producto',
        precio: precioBase,
        precioTexto: tieneVariantes
          ? `Desde ${formatearMonedaMXN(precioBase)}`
          : formatearMonedaMXN(Number(item.precio) || 0),
        variantesTexto: tieneVariantes
          ? variantes
              .map((v) => `${v.etiqueta}: ${formatearMonedaMXN(v.precio)}`)
              .join(' · ')
          : undefined,
        descripcion: item.descripcion?.trim() || undefined,
        descripcion_ia: item.descripcion_ia?.trim() || undefined,
        sugerencia_upsell: item.sugerencia_upsell?.trim() || undefined,
        unidad,
        unidad_medida: unidad,
        duracion_min:
          typeof item.duracion_min === 'number' && item.duracion_min > 0
            ? item.duracion_min
            : undefined,
        anticipo_sugerido:
          typeof item.anticipo_sugerido === 'number' &&
          item.anticipo_sugerido > 0
            ? item.anticipo_sugerido
            : undefined,
        controlar_inventario: controlaInv,
        stock_actual: stockNum,
        disponible: item.disponible !== false,
        agotado: Boolean(controlaInv && (stockNum ?? 0) <= 0),
      };
    });

  return {
    ...(empresaId ? { empresaId } : {}),
    ...(slug ? { slug } : {}),
    empresaNombre,
    giro: giro ?? null,
    ...(giroMaestro ? { giro_maestro: giroMaestro } : {}),
    ...(modulosActivos ? { modulos_activos: modulosActivos } : {}),
    ...(requisitosCalificacion !== undefined
      ? { requisitos_calificacion: requisitosCalificacion }
      : {}),
    ...(mediosPago ? { medios_pago_digitales: mediosPago } : {}),
    ubicacion: identidad.ubicacion,
    maps_url: identidad.maps_url,
    whatsapp: identidad.whatsapp,
    mensaje_bienvenida: identidad.mensaje_bienvenida,
    agendaActiva,
    fechaActualIso,
    horaActual24,
    citasOcupadas,
    ...(adjuntosEnChat.length > 0
      ? {
          adjuntosEnChat: adjuntosEnChat.map((a) => ({
            nombre: a.nombre,
            tipo: a.tipo,
            url: a.url,
          })),
        }
      : {}),
    asistente: {
      nombre_asistente: entrenamiento.nombre_asistente,
      tono: entrenamiento.tono,
      prompt_negocio:
        entrenamiento.prompt_negocio?.trim() ||
        buildPlantillaPromptNegocio(empresaNombre, giro),
      tiene_envio: entrenamiento.tiene_envio,
      detalles_envio: entrenamiento.detalles_envio,
      reglas_negocio: entrenamiento.reglas_negocio,
    },
    horarioEnVivo: {
      abiertoAhora: horarioEnVivo.abiertoAhora,
      mensajeCorto: horarioEnVivo.mensajeCorto,
      detalleEstado: horarioEnVivo.detalleEstado,
      desgloseDias: horarioEnVivo.desgloseDias.map((d) => ({
        nombre: d.nombre,
        textoHorario: d.textoHorario,
      })),
    },
    datosCobro: {
      banco: datosCobro.banco,
      clabe: datosCobro.clabe,
      titular: datosCobro.titular,
    },
    catalogo: catalogoCompacto,
    catalogosVisuales: identidad.catalogos_visuales.map((v) => ({
      titulo: v.titulo,
      tipo: v.tipo,
      url: v.url,
    })),
  };
}

export function buildFallbackPromptGenerado(params: {
  empresaNombre: string;
  giro?: string | null;
  horariosEstructurados?: HorarioDiaConfig[];
  tieneEnvio: boolean;
  detallesEnvio: string;
  ubicacion: string;
  reglasNegocio: string;
  notaActual: string;
  catalogo: CatalogoItem[];
  catalogosVisuales: CatalogoVisualItem[];
}): string {
  const nombre = params.empresaNombre.trim() || 'nuestro negocio';
  const base = buildPlantillaPromptNegocio(nombre, params.giro);
  const resumenHorarios = params.horariosEstructurados
    ? generarTextoResumenHorarios(params.horariosEstructurados)
    : '';

  const categorias = Array.from(
    new Set(params.catalogo.map((i) => i.categoria?.trim() || 'General'))
  ).slice(0, 5);

  const extras: string[] = [];
  if (resumenHorarios) {
    extras.push(`Nuestro horario de atención es ${resumenHorarios}.`);
  }
  if (params.tieneEnvio) {
    extras.push(
      params.detallesEnvio.trim()
        ? `Contamos con envío a domicilio (${params.detallesEnvio.trim()}).`
        : 'Contamos con servicio de envío a domicilio.'
    );
  } else {
    extras.push('Entregas directamente en sucursal.');
  }
  if (params.ubicacion.trim() && !/^https?:\/\//i.test(params.ubicacion.trim())) {
    extras.push(`Estamos ubicados en ${params.ubicacion.trim()}.`);
  }
  if (categorias.length > 0) {
    extras.push(
      `Manejamos categorías como ${categorias.join(', ')} (${params.catalogo.length} artículos en catálogo).`
    );
  } else if (params.catalogosVisuales.length > 0) {
    extras.push(
      `Tenemos catálogos descargables como ${params.catalogosVisuales
        .map((c) => c.titulo)
        .slice(0, 3)
        .join(', ')}.`
    );
  }
  if (params.reglasNegocio.trim()) {
    extras.push(`Políticas clave: ${params.reglasNegocio.trim()}.`);
  }
  if (params.notaActual.trim() && params.notaActual.trim() !== base) {
    extras.push(params.notaActual.trim());
  }

  return `${base} ${extras.join(' ')}`.replace(/\s+/g, ' ').trim();
}

export function buildAsistenteWhatsAppUrl(
  empresaNombre: string,
  nombreAsistente: string,
  whatsapp: string,
  userQueries: string[]
): string {
  const cleanName = nombreAsistente.trim() || DEFAULT_ASISTENTE_NOMBRE;
  const recentQueries = userQueries
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(-3);

  const lines: string[] = [
    `¡Hola *${empresaNombre}*! Estuve platicando con ${cleanName} en su tienda digital.`,
  ];

  if (recentQueries.length > 0) {
    lines.push('');
    lines.push('*Consulta:*');
    for (const q of recentQueries) {
      lines.push(`• ${q}`);
    }
  }

  lines.push('');
  lines.push('¿Me podrían apoyar para continuar con mi pedido o duda?');

  const base = whatsapp ? `https://wa.me/52${whatsapp}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(lines.join('\n'))}`;
}
