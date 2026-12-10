import type { IncomingMessage, ServerResponse } from 'node:http';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

type VercelRequest = IncomingMessage & {
  body?: unknown;
  method?: string;
};

type VercelResponse = ServerResponse & {
  status: (code: number) => VercelResponse;
  json: (data: unknown) => void;
};

type GiroMaestro =
  | 'gastronomia'
  | 'comercio'
  | 'citas'
  | 'talleres'
  | 'captacion';

interface ModulosActivosServer {
  mesas_meseros: boolean;
  cocina_comandas: boolean;
  delivery_envios: boolean;
  pedidos_anticipados: boolean;
  control_inventario: boolean;
  venta_granel: boolean;
  agenda_citas: boolean;
  multiples_especialistas: boolean;
  ordenes_trabajo: boolean;
  filtro_leads_documentos: boolean;
}

interface MediosPagoDigitalesServer {
  efectivo: boolean;
  transferencia_spei: boolean;
  tarjeta: boolean;
  billetera_digital: boolean;
  detalle_cuenta: string;
}

interface ChatHistoryEntry {
  role: 'user' | 'assistant' | 'model';
  text?: string;
  content?: string;
}

interface CatalogoContextItem {
  id?: string;
  nombre: string;
  categoria?: string;
  subcategoria?: string;
  codigo_sku?: string;
  precio?: number;
  precioTexto: string;
  variantesTexto?: string;
  descripcion?: string;
  descripcion_ia?: string;
  sugerencia_upsell?: string;
  tipo?: string;
  unidad?: string;
  unidad_medida?: string;
  duracion_min?: number;
  anticipo_sugerido?: number;
  agotado?: boolean;
  disponible?: boolean;
  controlar_inventario?: boolean;
  stock_actual?: number | null;
}

interface CatalogoVisualContextItem {
  titulo: string;
  tipo: 'pdf' | 'imagen';
  url?: string;
}

interface HorarioDiaContext {
  nombre: string;
  textoHorario: string;
}

interface CitaOcupadaContext {
  fecha: string;
  hora: string;
  duracion_min?: number;
}

interface AdjuntoChatContext {
  nombre: string;
  tipo?: string;
  url?: string;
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

export interface ServerOrdenConfirmada {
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

interface ChatXireContextInput {
  empresaId?: string;
  slug?: string;
  empresaNombre?: string;
  giro?: string | null;
  giro_maestro?: GiroMaestro;
  modulos_activos?: Partial<ModulosActivosServer>;
  requisitos_calificacion?: string;
  medios_pago_digitales?: Partial<MediosPagoDigitalesServer>;
  ubicacion?: string;
  maps_url?: string;
  whatsapp?: string;
  mensaje_bienvenida?: string;
  agendaActiva?: boolean;
  fechaActualIso?: string;
  horaActual24?: string;
  citasOcupadas?: CitaOcupadaContext[];
  adjuntosEnChat?: AdjuntoChatContext[];
  horarios?: string;
  direccion?: string;
  metodos_pago?: string;
  datos_transferencia?: string;
  politica_envios?: string;
  asistente?: {
    nombre_asistente?: string;
    tono?: 'elegante' | 'amigable' | 'directo';
    horarios?: string;
    horarios_estructurados?: unknown;
    prompt_negocio?: string;
    tiene_envio?: boolean;
    detalles_envio?: string;
    reglas_negocio?: string;
  };
  horarioEnVivo?: {
    abiertoAhora?: boolean;
    mensajeCorto?: string;
    detalleEstado?: string;
    desgloseDias?: HorarioDiaContext[];
  };
  datosCobro?: {
    banco?: string;
    clabe?: string;
    titular?: string;
  };
  catalogo?: CatalogoContextItem[];
  catalogosVisuales?: CatalogoVisualContextItem[];
}

interface ChatXireRequestBody {
  mode?: 'chat' | 'generar_prompt';
  empresaId?: string;
  slug?: string;
  chipId?: string;
  message?: string;
  messages?: ChatHistoryEntry[];
  history?: ChatHistoryEntry[];
  context?: ChatXireContextInput;
}

const GEMINI_MODEL_FALLBACK_CHAIN = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
] as const;
const GEMINI_MODELS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models';
const DISCOVERY_TRIGGER_STATUSES = new Set([
  400, 404, 429, 500, 502, 503, 504,
]);
const GEMINI_REQUEST_TIMEOUT_MS = 8_000;
const GEMINI_TOTAL_BUDGET_MS = 24_500;
const DISCOVER_TIMEOUT_MS = 3_500;
const SUPABASE_FETCH_TIMEOUT_MS = 4_500;
const MAX_DISCOVERY_RETRIES = 2;
const MAX_HISTORY_MESSAGES = 10;
const MAX_FULL_CATALOG_ITEMS = 250;
const MAX_PROMPT_CATALOG_ITEMS = 180;
const MAX_CATALOG_CHARS = 20_000;
const MAX_CATALOG_FETCH_ROWS = 10_000;

export const config = { maxDuration: 30 };

interface GeminiModelMetadata {
  name?: string;
  supportedGenerationMethods?: string[];
}

interface GeminiModelsListResponse {
  models?: GeminiModelMetadata[];
}

interface GeminiPart {
  text?: string;
  functionCall?: {
    name?: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

class GeminiUpstreamError extends Error {
  readonly code: 'QUOTA' | 'NETWORK' | 'UPSTREAM';
  readonly httpStatus?: number;

  constructor(
    message: string,
    code: 'QUOTA' | 'NETWORK' | 'UPSTREAM',
    httpStatus?: number
  ) {
    super(message);
    this.name = 'GeminiUpstreamError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function sanitizeErrorText(text: string): string {
  return text.replace(/([?&]key=)[^&\s"']+/gi, '$1***');
}

function normalizarTexto(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function readJsonBody(req: VercelRequest): Promise<ChatXireRequestBody> {
  if (req.body && typeof req.body === 'object') {
    return req.body as ChatXireRequestBody;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body) as ChatXireRequestBody;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as ChatXireRequestBody;
}

function sendJson(
  res: VercelResponse,
  statusCode: number,
  payload: Record<string, unknown>
): void {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(statusCode).json(payload);
    return;
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function parseJsonObj(raw: unknown): Record<string, unknown> {
  let src = raw;
  if (typeof src === 'string') {
    const trimmed = src.trim();
    if (!trimmed) return {};
    try {
      src = JSON.parse(trimmed) as unknown;
    } catch {
      return {};
    }
  }
  if (!src || typeof src !== 'object' || Array.isArray(src)) {
    return {};
  }
  return src as Record<string, unknown>;
}

function parseBool(val: unknown, fallback: boolean): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const clean = val.trim().toLowerCase();
    if (clean === 'true') return true;
    if (clean === 'false') return false;
  }
  return fallback;
}

function parseGiroMaestroServer(
  rawGiroMaestro: unknown,
  legacyGiro?: string | null
): GiroMaestro {
  if (
    rawGiroMaestro === 'gastronomia' ||
    rawGiroMaestro === 'comercio' ||
    rawGiroMaestro === 'citas' ||
    rawGiroMaestro === 'talleres' ||
    rawGiroMaestro === 'captacion'
  ) {
    return rawGiroMaestro;
  }
  if (typeof rawGiroMaestro === 'string') {
    const clean = rawGiroMaestro.trim().toLowerCase();
    if (
      clean === 'gastronomia' ||
      clean === 'comercio' ||
      clean === 'citas' ||
      clean === 'talleres' ||
      clean === 'captacion'
    ) {
      return clean;
    }
  }
  const norm = (legacyGiro ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (
    /(gastronom|alimento|comida|bebida|restaur|taquer|pizz|cafe|cafeter|cocina|fonda|repost|panad|pastel|sushi|hamburg|antoj|marisc|helad|loncher|bar)/.test(
      norm
    )
  ) {
    return 'gastronomia';
  }
  if (
    /(taller|mecan|celular|modist|lavand|carpint|repar|manten|sastr|herrer|electron)/.test(
      norm
    )
  ) {
    return 'talleres';
  }
  if (
    /(inmobil|bienes raic|real estate|seminuev|lote de aut|venta de aut|agencia de aut|concesionar|salon de event|eventos|credit|b2b|captacion|hipotec|asegur|construct)/.test(
      norm
    )
  ) {
    return 'captacion';
  }
  if (
    /(cita|salud|belleza|barber|estetic|medic|dent|odont|psicolog|spa|clinic|consult|veterin|masaje|gym)/.test(
      norm
    )
  ) {
    return 'citas';
  }
  return 'comercio';
}

function getDefaultModulosServer(giro: GiroMaestro): ModulosActivosServer {
  const base: ModulosActivosServer = {
    mesas_meseros: false,
    cocina_comandas: false,
    delivery_envios: false,
    pedidos_anticipados: false,
    control_inventario: false,
    venta_granel: false,
    agenda_citas: false,
    multiples_especialistas: false,
    ordenes_trabajo: false,
    filtro_leads_documentos: false,
  };
  switch (giro) {
    case 'gastronomia':
      return { ...base, cocina_comandas: true, delivery_envios: true };
    case 'comercio':
      return { ...base, control_inventario: true };
    case 'citas':
      return { ...base, agenda_citas: true };
    case 'talleres':
      return { ...base, ordenes_trabajo: true, pedidos_anticipados: true };
    case 'captacion':
      return {
        ...base,
        filtro_leads_documentos: true,
        agenda_citas: true,
      };
  }
}

function resolveModulosServer(
  rawModulos: unknown,
  giro: GiroMaestro,
  legacyBloques?: unknown,
  legacyIdentidad?: unknown
): ModulosActivosServer {
  const defaults = getDefaultModulosServer(giro);
  const obj = parseJsonObj(rawModulos);
  if (Object.keys(obj).length === 0) {
    const bloquesObj = parseJsonObj(legacyBloques);
    const idObj = parseJsonObj(legacyIdentidad);
    const asisObj = parseJsonObj(idObj.entrenamiento_asistente);
    return {
      ...defaults,
      agenda_citas:
        defaults.agenda_citas ||
        parseBool(
          bloquesObj.agenda_citas ?? bloquesObj.agenda ?? bloquesObj.citas,
          false
        ),
      delivery_envios:
        defaults.delivery_envios || parseBool(asisObj.tiene_envio, false),
    };
  }
  return {
    mesas_meseros: parseBool(obj.mesas_meseros, defaults.mesas_meseros),
    cocina_comandas: parseBool(obj.cocina_comandas, defaults.cocina_comandas),
    delivery_envios: parseBool(obj.delivery_envios, defaults.delivery_envios),
    pedidos_anticipados: parseBool(
      obj.pedidos_anticipados,
      defaults.pedidos_anticipados
    ),
    control_inventario: parseBool(
      obj.control_inventario,
      defaults.control_inventario
    ),
    venta_granel: parseBool(obj.venta_granel, defaults.venta_granel),
    agenda_citas: parseBool(obj.agenda_citas, defaults.agenda_citas),
    multiples_especialistas: parseBool(
      obj.multiples_especialistas,
      defaults.multiples_especialistas
    ),
    ordenes_trabajo: parseBool(obj.ordenes_trabajo, defaults.ordenes_trabajo),
    filtro_leads_documentos: parseBool(
      obj.filtro_leads_documentos,
      defaults.filtro_leads_documentos
    ),
  };
}

function resolveMediosPagoServer(raw: unknown): MediosPagoDigitalesServer {
  const obj = parseJsonObj(raw);
  return {
    efectivo: parseBool(obj.efectivo, true),
    transferencia_spei: parseBool(obj.transferencia_spei, true),
    tarjeta: parseBool(obj.tarjeta, false),
    billetera_digital: parseBool(obj.billetera_digital, false),
    detalle_cuenta:
      typeof obj.detalle_cuenta === 'string' ? obj.detalle_cuenta.trim() : '',
  };
}

function formatMxn(amount: number): string {
  const n = Number.isFinite(amount) ? amount : 0;
  return `$${n.toLocaleString('es-MX', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })} MXN`;
}

function extractVariantesTexto(atributosExtra: unknown): {
  variantesTexto?: string;
  minPrecio?: number;
} {
  const obj = parseJsonObj(atributosExtra);
  const rawVariantes = obj.variantes;
  if (!Array.isArray(rawVariantes) || rawVariantes.length === 0) {
    return {};
  }
  const parts: string[] = [];
  let minPrecio: number | undefined;
  for (const v of rawVariantes) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    const rec = v as Record<string, unknown>;
    const etiqueta =
      typeof rec.etiqueta === 'string' ? rec.etiqueta.trim() : '';
    const precio = Number(rec.precio);
    if (!etiqueta || !Number.isFinite(precio) || precio < 0) continue;
    parts.push(`${etiqueta}: ${formatMxn(precio)}`);
    if (minPrecio === undefined || precio < minPrecio) {
      minPrecio = precio;
    }
  }
  return parts.length > 0
    ? { variantesTexto: parts.join(' · '), minPrecio }
    : {};
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

interface ServerSupabaseContext {
  client: SupabaseClient;
  hasServiceRoleKey: boolean;
}

function createServerSupabaseClient(): ServerSupabaseContext | null {
  const supabaseUrl =
    process.env.SUPABASE_URL?.trim() ||
    process.env.VITE_SUPABASE_URL?.trim() ||
    '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  const anonKey =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
    '';
  const supabaseKey = serviceRoleKey || anonKey;

  if (!supabaseUrl || !supabaseKey) {
    return null;
  }

  return {
    client: createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
    hasServiceRoleKey: Boolean(serviceRoleKey),
  };
}

async function fetchAllCatalogoFromSupabase(
  client: SupabaseClient,
  empresaId: string
): Promise<Record<string, unknown>[]> {
  const pageSize = 1000;
  const rows: Record<string, unknown>[] = [];
  let offset = 0;

  // Primer intento con columnas explícitas (incluyendo subcategoria y codigo_sku)
  let useWildcardFallback = false;

  while (offset < MAX_CATALOG_FETCH_ROWS) {
    if (!useWildcardFallback) {
      const catPrimary = await withTimeout(
        Promise.resolve(
          client
            .from('catalogo_items')
            .select(
              'id, categoria, subcategoria, nombre, codigo_sku, precio, tipo, unidad, unidad_medida, stock_actual, stock_minimo, controlar_stock, controlar_inventario, duracion_min, anticipo_sugerido, descripcion, descripcion_ia, sugerencia_upsell, disponible, activo, atributos_extra'
            )
            .eq('empresa_id', empresaId)
            .eq('activo', true)
            .eq('disponible', true)
            .order('categoria', { ascending: true })
            .order('nombre', { ascending: true })
            .range(offset, offset + pageSize - 1)
        ),
        SUPABASE_FETCH_TIMEOUT_MS
      );

      if (!catPrimary.error && Array.isArray(catPrimary.data)) {
        const batch = catPrimary.data as Record<string, unknown>[];
        rows.push(...batch);
        if (batch.length < pageSize) break;
        offset += pageSize;
        continue;
      }

      // Si falta alguna columna nueva en BD, hace fallback a select('*')
      useWildcardFallback = true;
      offset = 0;
      rows.length = 0;
    }

    const catFallback = await withTimeout(
      Promise.resolve(
        client
          .from('catalogo_items')
          .select('*')
          .eq('empresa_id', empresaId)
          .eq('activo', true)
          .order('categoria', { ascending: true })
          .order('nombre', { ascending: true })
          .range(offset, offset + pageSize - 1)
      ),
      SUPABASE_FETCH_TIMEOUT_MS
    );

    if (catFallback.error || !Array.isArray(catFallback.data)) {
      break;
    }
    const batch = (catFallback.data as Record<string, unknown>[]).filter(
      (row) => row.disponible !== false
    );
    rows.push(...(catFallback.data as Record<string, unknown>[]));
    if (catFallback.data.length < pageSize) {
      return rows.filter((row) => row.disponible !== false);
    }
    if (batch.length === 0 && catFallback.data.length === 0) break;
    offset += pageSize;
  }

  return rows.filter((row) => row.disponible !== false);
}

function extractTextOrJsonSummary(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) {
    return raw
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .join(', ');
  }
  if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    return Object.entries(rec)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => (typeof v === 'boolean' ? k : `${k}: ${String(v)}`))
      .join(', ');
  }
  return '';
}

async function hydrateContextFromSupabase(
  client: SupabaseClient | null,
  baseCtx: ChatXireContextInput,
  empresaIdArg?: string,
  slugArg?: string,
  mode: 'chat' | 'generar_prompt' = 'chat',
  options?: { skipCatalogo?: boolean }
): Promise<ChatXireContextInput> {
  const empresaId = (empresaIdArg ?? baseCtx.empresaId ?? '').trim();
  const slug = (slugArg ?? baseCtx.slug ?? '').trim().toLowerCase();
  if ((!empresaId && !slug) || !client) {
    return baseCtx;
  }

  try {
    let empQuery = client
      .from('empresas')
      .select('*')
      .eq('activa', true);

    if (empresaId) {
      empQuery = empQuery.eq('id', empresaId);
    } else {
      empQuery = empQuery.eq('slug', slug);
    }

    const empRes = await withTimeout(
      Promise.resolve(empQuery.maybeSingle()),
      SUPABASE_FETCH_TIMEOUT_MS
    );

    if (empRes.error || !empRes.data) {
      if (empRes.error) {
        console.warn(
          '[chat] Error consultando empresa en Supabase:',
          empRes.error.message
        );
      }
      return baseCtx;
    }

    const emp = empRes.data as Record<string, unknown>;
    const resolvedId = String(emp.id ?? empresaId);
    const giroMaestro = parseGiroMaestroServer(
      emp.giro_maestro,
      typeof emp.giro === 'string' ? emp.giro : baseCtx.giro
    );
    const modulos = resolveModulosServer(
      emp.modulos_activos,
      giroMaestro,
      emp.bloques_activos,
      emp.identidad_visual
    );
    const mediosPago = resolveMediosPagoServer(emp.medios_pago_digitales);
    const idObj = parseJsonObj(emp.identidad_visual);
    const asisObj = parseJsonObj(idObj.entrenamiento_asistente);
    const cobroObj = parseJsonObj(emp.datos_cobro);

    const colHorarios = extractTextOrJsonSummary(emp.horarios);
    const colDireccion = extractTextOrJsonSummary(emp.direccion);
    const colMetodosPago = extractTextOrJsonSummary(emp.metodos_pago);
    const colDatosTransferencia = extractTextOrJsonSummary(
      emp.datos_transferencia
    );
    const colPoliticaEnvios = extractTextOrJsonSummary(emp.politica_envios);

    const rawCatalogo = options?.skipCatalogo
      ? []
      : await fetchAllCatalogoFromSupabase(client, resolvedId);

    const mappedCatalogo: CatalogoContextItem[] = rawCatalogo.map((row) => {
      const controlaInv = Boolean(
        row.controlar_inventario ?? row.controlar_stock
      );
      const rawStock =
        row.stock_actual === null || row.stock_actual === undefined
          ? null
          : Number(row.stock_actual);
      const stockActual =
        rawStock !== null && Number.isFinite(rawStock) ? rawStock : null;
      const { variantesTexto, minPrecio } = extractVariantesTexto(
        row.atributos_extra
      );
      const precioNum = Number(row.precio) || 0;
      const precioEfectivo =
        minPrecio !== undefined ? minPrecio : Math.max(0, precioNum);
      const unidad =
        typeof row.unidad === 'string' && row.unidad.trim()
          ? row.unidad.trim()
          : typeof row.unidad_medida === 'string' && row.unidad_medida.trim()
            ? row.unidad_medida.trim()
            : 'pieza';
      const descripcionIa =
        typeof row.descripcion_ia === 'string' && row.descripcion_ia.trim()
          ? row.descripcion_ia.trim()
          : typeof row.descripcion === 'string'
            ? row.descripcion.trim()
            : '';
      const sugerenciaUpsell =
        typeof row.sugerencia_upsell === 'string'
          ? row.sugerencia_upsell.trim()
          : '';
      const subcategoria =
        typeof row.subcategoria === 'string' && row.subcategoria.trim()
          ? row.subcategoria.trim()
          : undefined;
      const codigoSku =
        typeof row.codigo_sku === 'string' && row.codigo_sku.trim()
          ? row.codigo_sku.trim()
          : undefined;
      const duracionMin = Number(row.duracion_min);
      const anticipoSug = Number(row.anticipo_sugerido);
      const agotado = Boolean(
        (controlaInv && (stockActual ?? 0) <= 0) ||
          (stockActual !== null && stockActual <= 0)
      );

      return {
        id: typeof row.id === 'string' ? row.id : undefined,
        nombre: String(row.nombre ?? 'Artículo'),
        categoria:
          typeof row.categoria === 'string' && row.categoria.trim()
            ? row.categoria.trim()
            : 'General',
        ...(subcategoria ? { subcategoria } : {}),
        ...(codigoSku ? { codigo_sku: codigoSku } : {}),
        precio: precioEfectivo,
        precioTexto: variantesTexto
          ? `Desde ${formatMxn(precioEfectivo)}`
          : formatMxn(precioNum),
        variantesTexto,
        descripcion:
          typeof row.descripcion === 'string' ? row.descripcion.trim() : undefined,
        descripcion_ia: descripcionIa || undefined,
        sugerencia_upsell: sugerenciaUpsell || undefined,
        tipo: typeof row.tipo === 'string' ? row.tipo : 'producto',
        unidad,
        unidad_medida: unidad,
        duracion_min:
          Number.isFinite(duracionMin) && duracionMin > 0
            ? duracionMin
            : undefined,
        anticipo_sugerido:
          Number.isFinite(anticipoSug) && anticipoSug > 0
            ? anticipoSug
            : undefined,
        controlar_inventario: controlaInv,
        stock_actual: stockActual,
        disponible: row.disponible !== false,
        agotado,
      };
    });

    let citasOcupadas = baseCtx.citasOcupadas ?? [];
    const agendaActivaDb =
      modulos.agenda_citas ||
      giroMaestro === 'citas' ||
      giroMaestro === 'captacion';

    if (!options?.skipCatalogo && agendaActivaDb && citasOcupadas.length === 0) {
      const fechaHoy =
        baseCtx.fechaActualIso ?? new Date().toISOString().slice(0, 10);
      const citasRes = await withTimeout(
        Promise.resolve(
          client.rpc('get_citas_ocupadas_semana', {
            p_empresa_id: resolvedId,
            p_fecha_inicio: fechaHoy,
            p_dias: 7,
          })
        ),
        SUPABASE_FETCH_TIMEOUT_MS
      ).catch(() => null);

      if (citasRes && !citasRes.error && Array.isArray(citasRes.data)) {
        citasOcupadas = (citasRes.data as Record<string, unknown>[])
          .map((r) => ({
            fecha: typeof r.fecha === 'string' ? r.fecha : '',
            hora: typeof r.hora === 'string' ? r.hora : '',
            duracion_min:
              typeof r.duracion_min === 'number' ? r.duracion_min : undefined,
          }))
          .filter((c) => c.fecha && c.hora);
      }
    }

    const dbAsistente = {
      nombre_asistente:
        typeof asisObj.nombre_asistente === 'string' &&
        asisObj.nombre_asistente.trim()
          ? asisObj.nombre_asistente.trim()
          : baseCtx.asistente?.nombre_asistente,
      tono:
        asisObj.tono === 'elegante' ||
        asisObj.tono === 'directo' ||
        asisObj.tono === 'amigable'
          ? asisObj.tono
          : baseCtx.asistente?.tono,
      horarios:
        colHorarios ||
        (typeof asisObj.horarios === 'string' && asisObj.horarios.trim()
          ? asisObj.horarios.trim()
          : baseCtx.asistente?.horarios),
      horarios_estructurados:
        asisObj.horarios_estructurados ??
        baseCtx.asistente?.horarios_estructurados,
      prompt_negocio:
        typeof asisObj.prompt_negocio === 'string' &&
        asisObj.prompt_negocio.trim()
          ? asisObj.prompt_negocio.trim()
          : baseCtx.asistente?.prompt_negocio,
      tiene_envio:
        modulos.delivery_envios ||
        parseBool(asisObj.tiene_envio, Boolean(baseCtx.asistente?.tiene_envio)),
      detalles_envio:
        colPoliticaEnvios ||
        (typeof asisObj.detalles_envio === 'string' &&
        asisObj.detalles_envio.trim()
          ? asisObj.detalles_envio.trim()
          : baseCtx.asistente?.detalles_envio),
      reglas_negocio:
        typeof asisObj.reglas_negocio === 'string' &&
        asisObj.reglas_negocio.trim()
          ? asisObj.reglas_negocio.trim()
          : baseCtx.asistente?.reglas_negocio,
    };

    const dbCobro = {
      banco:
        typeof cobroObj.banco === 'string' && cobroObj.banco.trim()
          ? cobroObj.banco.trim()
          : baseCtx.datosCobro?.banco,
      clabe:
        typeof cobroObj.clabe === 'string' && cobroObj.clabe.trim()
          ? cobroObj.clabe.trim()
          : baseCtx.datosCobro?.clabe,
      titular:
        typeof cobroObj.titular === 'string' && cobroObj.titular.trim()
          ? cobroObj.titular.trim()
          : baseCtx.datosCobro?.titular,
    };

    if (mode === 'generar_prompt') {
      return {
        ...baseCtx,
        empresaId: resolvedId,
        slug: typeof emp.slug === 'string' ? emp.slug : baseCtx.slug,
        empresaNombre:
          baseCtx.empresaNombre ||
          (typeof emp.nombre === 'string' ? emp.nombre : undefined),
        giro:
          baseCtx.giro ?? (typeof emp.giro === 'string' ? emp.giro : null),
        giro_maestro: baseCtx.giro_maestro ?? giroMaestro,
        modulos_activos: baseCtx.modulos_activos ?? modulos,
        requisitos_calificacion:
          baseCtx.requisitos_calificacion ??
          (typeof emp.requisitos_calificacion === 'string'
            ? emp.requisitos_calificacion
            : ''),
        medios_pago_digitales: baseCtx.medios_pago_digitales ?? mediosPago,
        catalogo:
          Array.isArray(baseCtx.catalogo) && baseCtx.catalogo.length > 0
            ? baseCtx.catalogo
            : mappedCatalogo,
      };
    }

    return {
      ...baseCtx,
      empresaId: resolvedId,
      slug: typeof emp.slug === 'string' ? emp.slug : baseCtx.slug,
      empresaNombre:
        typeof emp.nombre === 'string' && emp.nombre.trim()
          ? emp.nombre.trim()
          : baseCtx.empresaNombre,
      giro: typeof emp.giro === 'string' ? emp.giro : baseCtx.giro,
      giro_maestro: giroMaestro,
      modulos_activos: modulos,
      requisitos_calificacion:
        typeof emp.requisitos_calificacion === 'string'
          ? emp.requisitos_calificacion.trim()
          : baseCtx.requisitos_calificacion ?? '',
      medios_pago_digitales: mediosPago,
      ubicacion:
        colDireccion ||
        (typeof idObj.ubicacion === 'string' && idObj.ubicacion.trim()
          ? idObj.ubicacion.trim()
          : baseCtx.ubicacion),
      maps_url:
        typeof idObj.maps_url === 'string' && idObj.maps_url.trim()
          ? idObj.maps_url.trim()
          : baseCtx.maps_url,
      whatsapp:
        typeof idObj.whatsapp === 'string' && idObj.whatsapp.trim()
          ? idObj.whatsapp.trim()
          : baseCtx.whatsapp,
      mensaje_bienvenida:
        typeof idObj.mensaje_bienvenida === 'string' &&
        idObj.mensaje_bienvenida.trim()
          ? idObj.mensaje_bienvenida.trim()
          : baseCtx.mensaje_bienvenida,
      horarios: colHorarios || baseCtx.horarios,
      direccion: colDireccion || baseCtx.direccion,
      metodos_pago: colMetodosPago || baseCtx.metodos_pago,
      datos_transferencia:
        colDatosTransferencia || baseCtx.datos_transferencia,
      politica_envios: colPoliticaEnvios || baseCtx.politica_envios,
      agendaActiva: agendaActivaDb,
      citasOcupadas,
      asistente: dbAsistente,
      datosCobro: dbCobro,
      catalogo:
        mappedCatalogo.length > 0 ? mappedCatalogo : baseCtx.catalogo ?? [],
    };
  } catch (err) {
    console.warn(
      '[chat] No se pudo hidratar desde Supabase, usando contexto del cliente:',
      err instanceof Error ? err.message : err
    );
    return baseCtx;
  }
}

const CATALOG_SEARCH_STOP_WORDS = new Set([
  'hola',
  'buenos',
  'buenas',
  'dias',
  'tardes',
  'noches',
  'por',
  'favor',
  'quiero',
  'necesito',
  'busco',
  'tienen',
  'tienes',
  'tiene',
  'manejan',
  'maneja',
  'venden',
  'vende',
  'cuanto',
  'cuesta',
  'cuestan',
  'vale',
  'valen',
  'precio',
  'precios',
  'como',
  'donde',
  'para',
  'con',
  'sin',
  'del',
  'las',
  'los',
  'una',
  'uno',
  'unos',
  'unas',
  'que',
  'cual',
  'cuales',
  'me',
  'te',
  'se',
  'lo',
  'la',
  'el',
  'en',
  'de',
  'si',
  'no',
  'hay',
  'ver',
  'menu',
  'catalogo',
  'catalogos',
  'producto',
  'productos',
  'servicio',
  'servicios',
  'opciones',
  'disponible',
  'disponibles',
  'recomiendas',
  'recomienda',
  'gracias',
  'confirmar',
  'confirmo',
  'pedido',
  'orden',
]);

function buildSpanishTokenVariants(token: string): string[] {
  const variants = new Set<string>([token]);
  if (token.endsWith('es') && token.length >= 5) {
    variants.add(token.slice(0, -2));
  }
  if (token.endsWith('s') && token.length >= 4) {
    variants.add(token.slice(0, -1));
  }
  if (token.endsWith('ces') && token.length >= 5) {
    variants.add(`${token.slice(0, -3)}z`);
  }
  return Array.from(variants);
}

function extractSearchTokens(text: string): string[] {
  return normalizarTexto(text)
    .split(' ')
    .filter((t) => t.length >= 2 && !CATALOG_SEARCH_STOP_WORDS.has(t));
}

function scoreCatalogItem(
  item: CatalogoContextItem,
  tokens: string[]
): number {
  const nombreNorm = normalizarTexto(item.nombre);
  const catNorm = normalizarTexto(item.categoria ?? '');
  const subNorm = normalizarTexto(item.subcategoria ?? '');
  const skuNorm = normalizarTexto(item.codigo_sku ?? '');
  const descNorm = normalizarTexto(
    item.descripcion_ia ?? item.descripcion ?? ''
  );
  const haystack =
    `${nombreNorm} ${catNorm} ${subNorm} ${skuNorm} ${descNorm}`.trim();

  let score = 0;
  for (const rawTk of tokens) {
    const variants = buildSpanishTokenVariants(rawTk);
    let bestTkScore = 0;
    for (const tk of variants) {
      if (skuNorm && skuNorm === tk) {
        bestTkScore = Math.max(bestTkScore, 14);
      } else if (catNorm === tk || subNorm === tk) {
        bestTkScore = Math.max(bestTkScore, 12);
      } else if (nombreNorm.includes(tk)) {
        bestTkScore = Math.max(bestTkScore, tk.length >= 4 ? 10 : 5);
      } else if (catNorm.includes(tk) || subNorm.includes(tk)) {
        bestTkScore = Math.max(bestTkScore, 8);
      } else if (haystack.includes(tk)) {
        bestTkScore = Math.max(bestTkScore, tk.length >= 4 ? 3 : 1);
      }
    }
    score += bestTkScore;
  }
  return score;
}

function selectCatalogoItemsForPrompt(
  catalogo: CatalogoContextItem[],
  conversationText: string,
  latestMessage = ''
): {
  items: CatalogoContextItem[];
  taxonomySummary: string[];
  isFiltered: boolean;
} {
  const activeItems = catalogo.filter((item) => item.disponible !== false);

  // Construye resumen jerárquico Categoria -> Subcategorias + conteo de SKUs
  const taxMap = new Map<string, { subs: Set<string>; count: number }>();
  for (const item of activeItems) {
    const cat = item.categoria?.trim() || 'General';
    const sub = item.subcategoria?.trim();
    let entry = taxMap.get(cat);
    if (!entry) {
      entry = { subs: new Set(), count: 0 };
      taxMap.set(cat, entry);
    }
    entry.count += 1;
    if (sub) {
      entry.subs.add(sub);
    }
  }
  const taxonomySummary = Array.from(taxMap.entries()).map(([cat, info]) =>
    info.subs.size > 0
      ? `${cat} (${Array.from(info.subs).sort().slice(0, 8).join(', ')}) [${info.count}]`
      : `${cat} [${info.count}]`
  );

  const latestNorm = normalizarTexto(latestMessage);
  const latestTokens = extractSearchTokens(latestMessage);
  const convTokens = extractSearchTokens(conversationText);

  const isAddingOrCheckout =
    /\b(tambien|agrega|agregar|aparte|confirmo|confirmar|listo|adelante|mostrador|delivery|domicilio|efectivo|transferencia|tarjeta|tel|telefono|celular|calle|colonia|soy|me llamo)\b/.test(
      latestNorm
    ) || /\b\d{10}\b/.test(latestNorm);

  // Si el último mensaje pregunta por una categoría/marca/producto específico (no agregando ni confirmando)
  if (latestTokens.length > 0 && !isAddingOrCheckout) {
    const latestScored = activeItems
      .map((item) => ({ item, score: scoreCatalogItem(item, latestTokens) }))
      .filter((s) => s.score >= 3)
      .sort((a, b) => b.score - a.score);

    if (latestScored.length > 0) {
      const selected: CatalogoContextItem[] = [];
      const selectedKeys = new Set<CatalogoContextItem>();
      const seedNames = new Set(
        latestScored.slice(0, 60).map(
          (s) =>
            `${normalizarTexto(s.item.categoria ?? 'General')}|||${normalizarTexto(s.item.nombre)}`
        )
      );

      for (const s of latestScored) {
        if (selected.length >= MAX_PROMPT_CATALOG_ITEMS) break;
        selected.push(s.item);
        selectedKeys.add(s.item);
      }
      for (const item of activeItems) {
        if (selected.length >= MAX_PROMPT_CATALOG_ITEMS) break;
        if (selectedKeys.has(item)) continue;
        const key = `${normalizarTexto(item.categoria ?? 'General')}|||${normalizarTexto(item.nombre)}`;
        if (seedNames.has(key)) {
          selected.push(item);
          selectedKeys.add(item);
        }
      }

      return {
        items: selected,
        taxonomySummary,
        isFiltered: selected.length < activeItems.length,
      };
    }
  }

  if (activeItems.length <= MAX_FULL_CATALOG_ITEMS) {
    return { items: activeItems, taxonomySummary, isFiltered: false };
  }

  const tokens = convTokens.length > 0 ? convTokens : latestTokens;

  // Sin palabras clave de búsqueda: muestra representativa balanceada por categoría
  if (tokens.length === 0) {
    const byCat = new Map<string, CatalogoContextItem[]>();
    for (const item of activeItems) {
      const cat = item.categoria?.trim() || 'General';
      const arr = byCat.get(cat) ?? [];
      arr.push(item);
      byCat.set(cat, arr);
    }
    const balanced: CatalogoContextItem[] = [];
    const queues = Array.from(byCat.values());
    let idx = 0;
    while (balanced.length < MAX_PROMPT_CATALOG_ITEMS && queues.length > 0) {
      const q = queues[idx % queues.length];
      const next = q.shift();
      if (next) balanced.push(next);
      if (q.length === 0) {
        queues.splice(idx % queues.length, 1);
      } else {
        idx += 1;
      }
    }
    return {
      items: balanced,
      taxonomySummary,
      isFiltered: true,
    };
  }

  const scored = activeItems
    .map((item) => ({
      item,
      score:
        scoreCatalogItem(item, tokens) +
        (latestTokens.length > 0 ? scoreCatalogItem(item, latestTokens) * 2 : 0),
    }))
    .sort((a, b) => b.score - a.score);

  const selected: CatalogoContextItem[] = [];
  const selectedKeys = new Set<CatalogoContextItem>();
  const topSeeds = scored.slice(0, 60).filter((s) => s.score > 0);

  // Incluye presentaciones hermanas (mismo nombre/descripción en la categoría) de los top matches
  const seedNames = new Set(
    topSeeds.map(
      (s) =>
        `${normalizarTexto(s.item.categoria ?? 'General')}|||${normalizarTexto(s.item.nombre)}`
    )
  );

  for (const s of scored) {
    if (selected.length >= MAX_PROMPT_CATALOG_ITEMS) break;
    if (s.score > 0 || (topSeeds.length === 0 && selected.length < 40)) {
      selected.push(s.item);
      selectedKeys.add(s.item);
    }
  }

  for (const item of activeItems) {
    if (selected.length >= MAX_PROMPT_CATALOG_ITEMS) break;
    if (selectedKeys.has(item)) continue;
    const key = `${normalizarTexto(item.categoria ?? 'General')}|||${normalizarTexto(item.nombre)}`;
    if (seedNames.has(key)) {
      selected.push(item);
      selectedKeys.add(item);
    }
  }

  return {
    items: selected,
    taxonomySummary,
    isFiltered: true,
  };
}

function truncateCompactText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function formatCompactItemPrice(item: CatalogoContextItem): string {
  if (item.variantesTexto) {
    return `${item.precioTexto} (${item.variantesTexto})`;
  }
  const precioNum =
    typeof item.precio === 'number' && Number.isFinite(item.precio)
      ? item.precio
      : 0;
  return `$${precioNum}`;
}

function formatCompactItemMeta(item: CatalogoContextItem): string[] {
  const extras: string[] = [];
  const unidad =
    item.unidad?.trim() || item.unidad_medida?.trim() || 'pieza';
  const hasNumericStock =
    item.stock_actual !== null && item.stock_actual !== undefined;
  const stockNum = hasNumericStock ? Number(item.stock_actual) : null;
  const controlaInv = Boolean(item.controlar_inventario);

  if (item.codigo_sku?.trim()) {
    extras.push(`SKU:${item.codigo_sku.trim()}`);
  }
  if (
    item.agotado ||
    ((controlaInv || hasNumericStock) && (stockNum ?? 0) <= 0)
  ) {
    extras.push('AGOTADO');
  } else if (hasNumericStock && stockNum !== null) {
    extras.push(`Stock:${stockNum}${unidad !== 'pieza' ? ` ${unidad}` : ''}`);
  }
  if (item.duracion_min && item.duracion_min > 0) {
    extras.push(`${item.duracion_min}min`);
  }
  if (item.anticipo_sugerido && item.anticipo_sugerido > 0) {
    extras.push(`Anticipo:$${item.anticipo_sugerido}`);
  }
  if (item.sugerencia_upsell?.trim()) {
    extras.push(`Upsell:${truncateCompactText(item.sugerencia_upsell, 50)}`);
  }
  return extras;
}

function buildCompactCatalogLines(catalogo: CatalogoContextItem[]): string[] {
  interface DescGroup {
    categoria: string;
    descRaw: string;
    items: CatalogoContextItem[];
  }

  const groupOrder: DescGroup[] = [];
  const groupByKey = new Map<string, DescGroup>();

  for (const item of catalogo) {
    if (item.disponible === false) continue;
    const cat = item.categoria?.trim() || 'General';
    const descRaw = (
      item.descripcion_ia?.trim() ||
      item.descripcion?.trim() ||
      ''
    ).replace(/\s+/g, ' ');
    const descNorm = descRaw ? normalizarTexto(descRaw) : '';
    const key = descNorm ? `${normalizarTexto(cat)}|||${descNorm}` : '';

    if (key) {
      const existing = groupByKey.get(key);
      if (existing) {
        existing.items.push(item);
        continue;
      }
      const grp: DescGroup = { categoria: cat, descRaw, items: [item] };
      groupByKey.set(key, grp);
      groupOrder.push(grp);
    } else {
      groupOrder.push({ categoria: cat, descRaw: '', items: [item] });
    }
  }

  const lines: string[] = [];
  let charBudget = 0;

  for (const grp of groupOrder) {
    if (charBudget >= MAX_CATALOG_CHARS) break;

    if (grp.items.length >= 2 && grp.descRaw) {
      const header = `[${grp.categoria}] Desc: ${truncateCompactText(grp.descRaw, 110)}`;
      lines.push(header);
      charBudget += header.length + 1;

      for (const item of grp.items) {
        if (charBudget >= MAX_CATALOG_CHARS) break;
        const sub = item.subcategoria?.trim();
        const prefix = sub ? `  • [${sub}] ${item.nombre}` : `  • ${item.nombre}`;
        const segs = [
          prefix,
          formatCompactItemPrice(item),
          ...formatCompactItemMeta(item),
        ];
        const line = segs.join(' | ');
        lines.push(line);
        charBudget += line.length + 1;
      }
    } else {
      for (const item of grp.items) {
        if (charBudget >= MAX_CATALOG_CHARS) break;
        const sub = item.subcategoria?.trim();
        const catTag = sub ? `[${grp.categoria} > ${sub}]` : `[${grp.categoria}]`;
        const segs = [
          `${catTag} ${item.nombre}`,
          formatCompactItemPrice(item),
          ...formatCompactItemMeta(item),
          ...(grp.descRaw
            ? [`Desc: ${truncateCompactText(grp.descRaw, 110)}`]
            : []),
        ];
        const line = segs.join(' | ');
        lines.push(line);
        charBudget += line.length + 1;
      }
    }
  }

  return lines;
}

function buildBusinessFactsBlock(
  ctx: ChatXireContextInput,
  conversationText = '',
  latestMessage = ''
): string {
  const empresaNombre = ctx.empresaNombre?.trim() || 'el negocio';
  const giroMaestro = parseGiroMaestroServer(ctx.giro_maestro, ctx.giro);
  const modulos = resolveModulosServer(ctx.modulos_activos, giroMaestro);
  const mediosPago = resolveMediosPagoServer(ctx.medios_pago_digitales);
  const giro = ctx.giro?.trim() || giroMaestro;
  const asistente = ctx.asistente ?? {};
  const horario = ctx.horarioEnVivo;
  const cobro = ctx.datosCobro ?? {};
  const rawCatalogo = Array.isArray(ctx.catalogo) ? ctx.catalogo : [];
  const { items: catalogo, taxonomySummary, isFiltered } =
    selectCatalogoItemsForPrompt(rawCatalogo, conversationText, latestMessage);
  const visuales = Array.isArray(ctx.catalogosVisuales)
    ? ctx.catalogosVisuales.slice(0, 20)
    : [];

  const modulosActivosLista = (
    Object.entries(modulos) as [keyof ModulosActivosServer, boolean][]
  )
    .filter(([, enabled]) => enabled)
    .map(([k]) => k);

  const lines: string[] = [
    `Nombre del negocio: ${empresaNombre}`,
    `Giro Maestro: ${giroMaestro}`,
    `Giro descriptivo: ${giro}`,
    `Módulos operativos activos: ${
      modulosActivosLista.length > 0 ? modulosActivosLista.join(', ') : 'estándar'
    }`,
  ];

  if (ctx.whatsapp) {
    lines.push(`WhatsApp del negocio: ${ctx.whatsapp}`);
  }
  if (ctx.ubicacion) {
    lines.push(`Ubicación / dirección: ${ctx.ubicacion}`);
  }
  if (ctx.maps_url) {
    lines.push(`Enlace Google Maps: ${ctx.maps_url}`);
  }

  if (ctx.fechaActualIso || ctx.horaActual24) {
    lines.push(
      `Fecha y hora actual del negocio: ${ctx.fechaActualIso || 'hoy'} ${ctx.horaActual24 || ''}`.trim()
    );
  }
  if (horario?.mensajeCorto) {
    lines.push(`Estado actual en vivo: ${horario.mensajeCorto}`);
  }
  if (Array.isArray(horario?.desgloseDias) && horario.desgloseDias.length > 0) {
    lines.push(
      `Horarios por día: ${horario.desgloseDias
        .map((d) => `${d.nombre}: ${d.textoHorario}`)
        .join(' | ')}`
    );
  }

  if (ctx.agendaActiva || modulos.agenda_citas) {
    lines.push('Módulo de agenda / citas en línea: ACTIVO');
  }
  if (Array.isArray(ctx.citasOcupadas) && ctx.citasOcupadas.length > 0) {
    const porDia = new Map<string, string[]>();
    for (const c of ctx.citasOcupadas.slice(0, 150)) {
      if (!c.fecha || !c.hora) continue;
      const arr = porDia.get(c.fecha) ?? [];
      const durLabel =
        c.duracion_min && c.duracion_min > 30 ? ` (${c.duracion_min}m)` : '';
      arr.push(`${c.hora}${durLabel}`);
      porDia.set(c.fecha, arr);
    }
    if (porDia.size > 0) {
      lines.push(
        `HORARIOS YA OCUPADOS en agenda (NO disponibles, ofrece otro horario si piden alguno de estos): ${Array.from(
          porDia.entries()
        )
          .map(([f, hrs]) => `${f} [${hrs.join(', ')}]`)
          .join(' | ')}`
      );
    }
  } else if (ctx.agendaActiva || modulos.agenda_citas) {
    lines.push(
      'Horarios ocupados en agenda próximos días: Ninguno registrado por ahora (sujeto a horarios de apertura por día).'
    );
  }

  const tieneEnvio = Boolean(asistente.tiene_envio || modulos.delivery_envios);
  lines.push(
    `Servicio de envío a domicilio / Delivery: ${
      tieneEnvio
        ? 'Sí realiza envíos a domicilio (delivery)'
        : 'Sin envío a domicilio habilitado (solo entrega en sucursal/mostrador)'
    }`
  );
  if (asistente.detalles_envio) {
    lines.push(`Detalles de envío y entrega: ${asistente.detalles_envio}`);
  }

  const metodosActivos: string[] = [];
  if (mediosPago.efectivo) metodosActivos.push('Efectivo');
  if (mediosPago.transferencia_spei) {
    metodosActivos.push('Transferencia bancaria (SPEI)');
  }
  if (mediosPago.tarjeta) metodosActivos.push('Tarjeta (débito/crédito)');
  if (mediosPago.billetera_digital) {
    metodosActivos.push('Billetera digital / CoDi / Link de pago');
  }
  if (metodosActivos.length === 0) {
    metodosActivos.push('Efectivo', 'Transferencia bancaria (SPEI)');
  }

  lines.push(`Medios de pago digitales habilitados: ${metodosActivos.join(', ')}`);

  const cuentaReceptoraParts: string[] = [];
  if (mediosPago.detalle_cuenta) {
    cuentaReceptoraParts.push(mediosPago.detalle_cuenta);
  }
  if (cobro.banco) cuentaReceptoraParts.push(`Banco: ${cobro.banco}`);
  if (cobro.titular) cuentaReceptoraParts.push(`Titular: ${cobro.titular}`);
  if (cobro.clabe) cuentaReceptoraParts.push(`CLABE: ${cobro.clabe}`);

  if (cuentaReceptoraParts.length > 0) {
    lines.push(
      `Datos bancarios / transferencia (datos_transferencia): ${cuentaReceptoraParts.join(' · ')}`
    );
  }

  if (ctx.requisitos_calificacion?.trim()) {
    lines.push(
      `REQUISITOS DE CALIFICACIÓN DE PROSPECTOS (Aduana): ${ctx.requisitos_calificacion.trim()}`
    );
  }

  if (
    Array.isArray(ctx.adjuntosEnChat) &&
    ctx.adjuntosEnChat.length > 0
  ) {
    lines.push(
      `DOCUMENTOS / FOTOS YA ADJUNTADOS POR EL CLIENTE EN ESTE CHAT: ${ctx.adjuntosEnChat
        .map((a) => `${a.nombre}${a.tipo ? ` (${a.tipo})` : ''}`)
        .join(', ')}`
    );
  }

  if (asistente.reglas_negocio) {
    lines.push(`Reglas del negocio (reglas_negocio): ${asistente.reglas_negocio}`);
  }

  if (visuales.length > 0) {
    lines.push(
      `Catálogos visuales descargables (NO mandes aquí si el producto ya está en el catálogo de texto abajo): ${visuales
        .map((v) => `"${v.titulo}" (${v.tipo.toUpperCase()})`)
        .join(', ')}`
    );
  }

  if (taxonomySummary.length > 0) {
    lines.push(
      `Estructura de Categorías y Subcategorías: ${taxonomySummary.join(' | ')}`
    );
  }

  if (catalogo.length > 0) {
    lines.push(
      `CATÁLOGO REAL ACTIVO (${rawCatalogo.length} SKUs totales${
        isFiltered ? `, mostrando ${catalogo.length} más relevantes` : ''
      }):`
    );
    lines.push(...buildCompactCatalogLines(catalogo));
  } else {
    lines.push(
      'CATÁLOGO REAL ACTIVO (`catalogo_items`): Sin artículos individuales cargados.'
    );
  }

  return lines.join('\n');
}

function buildGeneratePromptSystemInstruction(): string {
  return [
    'Eres un consultor experto en ventas por chat y atención al cliente para negocios en México.',
    'Tu tarea es redactar UN SOLO PÁRRAFO estructurado, limpio, natural y listo para vender con las instrucciones de atención del negocio.',
    'Reglas estrictas:',
    '- Escribe en español natural de México, en un solo párrafo bien redactado (entre 70 y 150 palabras), sin títulos, sin viñetas ni markdown.',
    '- Usa únicamente los datos reales del negocio (nombre, giro maestro, horarios, envíos, ubicación, medios de pago, requisitos de calificación si existen, productos/categorías y notas previas del dueño).',
    '- No inventes productos, precios, promociones ni zonas de cobertura que no aparezcan en los datos.',
    '- Incluye el objetivo del asistente según su giro: cotizar precios reales del catálogo y cerrar pedidos, citas, órdenes de taller o calificar prospectos.',
  ].join('\n');
}

function buildGiroMissionBlock(
  giroMaestro: GiroMaestro,
  modulos: ModulosActivosServer,
  requisitosCalificacion: string
): string {
  switch (giroMaestro) {
    case 'gastronomia': {
      const cocinaNote = modulos.cocina_comandas
        ? 'Cocina ACTIVA: al confirmar, indícale que su comanda pasa directo a Caja y Cocina.'
        : 'Al confirmar, pasa directo a Caja para preparación.';
      const mesasNote = modulos.mesas_meseros
        ? 'Servicio en mesa ACTIVO: incluye "En mesa" como opción de modalidad.'
        : '';
      return [
        'MISIÓN — GASTRONOMÍA:',
        '- Responde con calidez y brevedad. Si preguntan por una categoría (ej. pizzas), lista SOLO esa categoría.',
        '- Muestra tamaños/presentaciones y precios de forma compacta en una línea sin recitar descripciones largas salvo que pregunten ingredientes.',
        `- ${cocinaNote}`,
        mesasNote ? `- ${mesasNote}` : '',
        '- En cuanto elija platillo(s), pide en 1 mensaje breve los datos del POS (Nombre, Teléfono 10 dígitos, Modalidad y Método de pago); al confirmar, ejecuta `crear_pedido` de inmediato.',
      ]
        .filter(Boolean)
        .join('\n');
    }

    case 'comercio':
      return [
        'MISIÓN — COMERCIO Y RETAIL:',
        '- Responde de forma concisa y experta. Si preguntan por una categoría o marca (ej. perfumes o Dior), lista SOLO esos productos.',
        '- Agrupa presentaciones/tamaños en una línea compacta con sus precios sin recitar fichas técnicas largas salvo que pregunten notas o especificaciones.',
        '- Verifica SIEMPRE `stock_actual`: nunca vendas artículos `[AGOTADO]` o con stock insuficiente.',
        '- En cuanto elija producto(s), pide en 1 mensaje breve los datos del POS (Nombre, Teléfono 10 dígitos, Modalidad y Método de pago); al confirmar, ejecuta `crear_pedido` de inmediato.',
      ].join('\n');

    case 'citas':
      return [
        'MISIÓN — CITAS Y SERVICIOS:',
        '- Lista SOLO la categoría o servicio solicitado con tarifa y duración (`duracion_min`) de forma breve.',
        '- Cruza SIEMPRE la fecha/hora solicitada contra `HORARIOS YA OCUPADOS` y `Horarios por día`, respetando `duracion_min`.',
        '- Si el horario está ocupado o cerrado, ofrece los horarios libres más próximos.',
        '- Recopila en 1 mensaje breve: Nombre, Teléfono (10 dígitos), Servicio, Fecha/hora (`YYYY-MM-DD HH:MM`) y Método de pago.',
        '- Al confirmar la cita, emite `<XIRE_ACTION>` con `"tipo": "CITA"` y `"duracion_min"` exacto. (Si compra solo productos, usa `crear_pedido`).',
      ].join('\n');

    case 'talleres':
      return [
        'MISIÓN — TALLERES Y ÓRDENES DE TRABAJO:',
        '- Levanta diagnóstico breve de la falla/equipo (`detalle_recepcion`); invítalo a adjuntar foto con el botón de clip si desea.',
        '- Cotiza el servicio/refacción de forma concisa e informa `anticipo_sugerido` si > 0.',
        '- Pide en 1 mensaje breve: Nombre, Teléfono (10 dígitos), Modalidad (Mostrador o Delivery + dirección) y Método de pago; al confirmar, ejecuta `crear_pedido` con `detalle_recepcion`.',
      ].join('\n');

    case 'captacion':
      return [
        'MISIÓN — CAPTACIÓN COMERCIAL (ADUANA DE PROSPECTOS):',
        '- Lista SOLO las opciones/categoría solicitada con su precio de forma breve y clara.',
        '- Solicita de forma amable y secuencial (1 o 2 preguntas por turno):',
        '  1) Nombre completo (`cliente_nombre`) y Teléfono celular a 10 dígitos (`cliente_telefono`).',
        '  2) Interés específico, presupuesto / forma de pago.',
        requisitosCalificacion
          ? `  3) Cumplir REQUISITOS: "${requisitosCalificacion}" (puede adjuntar foto/PDF con el botón de clip).`
          : '  3) Si cuenta con enganche/presupuesto o desea agendar visita o llamada.',
        '  4) Opcionalmente fecha y hora (`YYYY-MM-DD HH:MM`).',
        '- ÚNICAMENTE cuando cumpla los requisitos (o confirme visita con nombre y teléfono a 10 dígitos), emite `<XIRE_ACTION>` con `"tipo": "PROSPECTO"` y `"estado_calificacion": "calificado"`.',
      ].join('\n');
  }
}

function buildChatSystemInstruction(
  ctx: ChatXireContextInput,
  conversationText: string,
  latestMessage = ''
): string {
  const empresaNombre = ctx.empresaNombre?.trim() || 'nuestro negocio';
  const giroMaestro = parseGiroMaestroServer(ctx.giro_maestro, ctx.giro);
  const modulos = resolveModulosServer(ctx.modulos_activos, giroMaestro);
  const asistente = ctx.asistente ?? {};
  const nombreAsistente = asistente.nombre_asistente?.trim() || 'Xire';
  const tono = asistente.tono ?? 'amigable';

  const tonoRegla =
    tono === 'elegante'
      ? 'Usa un tono elegante, cordial y formal (trato de "usted", sin exceso de emojis).'
      : tono === 'directo'
        ? 'Usa un tono directo, amable, claro y sumamente breve (sin rodeos).'
        : 'Usa un tono amigable, cálido y cercano (trato de "tú", con emojis discretos solo cuando aporten calidez).';

  const promptDueno = asistente.prompt_negocio?.trim()
    ? `\nConocimiento e instrucciones del dueño:\n${asistente.prompt_negocio.trim()}`
    : '';

  const misionGiro = buildGiroMissionBlock(
    giroMaestro,
    modulos,
    ctx.requisitos_calificacion?.trim() ?? ''
  );

  return [
    `Eres ${nombreAsistente}, el vendedor y asesor autónomo oficial de "${empresaNombre}".`,
    tonoRegla,
    promptDueno,
    '',
    'REGLAS ESTRICTAS DE VENTA, FILTRADO Y CIERRE EN CHAT:',
    '- RESPUESTA QUIRÚRGICA POR CATEGORÍA (OBLIGATORIO): Si el cliente pregunta por una categoría, marca o familia específica (ej. "¿qué pizzas tienen?", "¿qué perfumes tienen?", "¿tienen Dior?"), responde ÚNICAMENTE con los productos de esa categoría o marca en una lista limpia y breve. PROHIBIDO incluir, sugerir o listar otras categorías no solicitadas (no envíes pastas, baguettes, refrescos ni otros rubros si solo pidieron pizzas). Muestra el menú o resumen general de categorías SOLO cuando pregunten de forma abierta qué venden.',
    '- AHORRO DE TOKENS Y CLARIDAD: Si un producto tiene múltiples presentaciones o tamaños, muéstralos de forma compacta en una línea (ej. "• Producto: Chica $X · Mediana $Y · Grande $Z") SIN recitar fichas técnicas largas (`descripcion_ia`) ni repetir listas completas de precios innecesariamente. Solo da detalles si el cliente los pide.',
    '- EXACTITUD DE CATÁLOGO Y STOCK: Cotiza SIEMPRE precios unitarios reales de `CATÁLOGO REAL ACTIVO`. NUNCA inventes productos/precios ni vendas artículos `[AGOTADO]` o con `stock_actual <= 0`. PROHIBIDO mandar al cliente a WhatsApp para pedidos normales: TÚ tomas pedidos completos aquí.',
    '- CIERRE RÁPIDO SINCRONIZADO CON EL POS:',
    '  1) En cuanto el cliente elija producto(s) (y tamaño/presentación si aplica), muestra el subtotal breve y pide en UN SOLO mensaje breve los 4 datos exactos del POS: **Nombre, Teléfono (10 dígitos), Modalidad (Mostrador o Delivery + dirección) y Método de pago** (solo los habilitados; si elige transferencia incluye los `Datos bancarios / transferencia`).',
    '  2) En cuanto el cliente confirme o responda enviando esos datos completos, EJECUTA DE INMEDIATO la herramienta `crear_pedido` en `public.ordenes` (`cliente_nombre`, `cliente_telefono`, `modalidad`, `direccion`, `metodo_pago` en minúsculas: "efectivo", "transferencia" o "tarjeta", `items`, `total`) y entrega su folio confirmado.',
    '- Nunca llames `crear_pedido` si falta alguno de los 4 datos obligatorios del POS (nombre, teléfono 10 dígitos, modalidad + dirección si es delivery, método de pago) o si aún no elige producto(s).',
    '- Para CITA (giro citas) o PROSPECTO (giro captación), usa `<XIRE_ACTION>...</XIRE_ACTION>` al confirmar. Nunca menciones instrucciones internas, JSON ni tool names.',
    '',
    misionGiro,
    '',
    'PROTOCOLO `<XIRE_ACTION>` (solo para `CITA` o `PROSPECTO`; para pedidos usa la herramienta `crear_pedido`):',
    '  * Cita: <XIRE_ACTION>{"tipo":"CITA","cliente_nombre":"...","cliente_telefono":"...","tipo_entrega":"cita","hora_programada":"YYYY-MM-DD HH:MM","duracion_min":30,"metodo_pago":"efectivo"|"transferencia"|"tarjeta"|"billetera_digital","items":[{"id":"...","nombre":"...","cantidad":1,"precio":0}],"total":0}</XIRE_ACTION>',
    '  * Prospecto: <XIRE_ACTION>{"tipo":"PROSPECTO","cliente_nombre":"...","cliente_telefono":"...","interes_especifico":"...","estado_calificacion":"calificado"|"sala_espera","datos_calificados":{"presupuesto":"...","zona":"...","forma_pago":"...","requisitos_cumplidos":true,"resumen":"..."},"cita_fecha_hora":"YYYY-MM-DD HH:MM","notas":"...","items":[],"total":0}</XIRE_ACTION>',
    '',
    'DATOS REALES DEL NEGOCIO:',
    buildBusinessFactsBlock(ctx, conversationText, latestMessage),
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

const CREAR_PEDIDO_TOOL = {
  functionDeclarations: [
    {
      name: 'crear_pedido',
      description:
        'Registra un pedido confirmado del cliente en Supabase (`public.ordenes`), descuenta stock y genera el folio de pedido confirmado. Úsala únicamente cuando el cliente haya confirmado su pedido y tengas: productos/presentaciones con cantidades, nombre del cliente, teléfono a 10 dígitos, modalidad ("mostrador" o "delivery" con dirección) y método de pago ("efectivo", "transferencia" o "tarjeta").',
      parameters: {
        type: 'OBJECT',
        properties: {
          cliente_nombre: {
            type: 'STRING',
            description: 'Nombre completo del cliente.',
          },
          cliente_telefono: {
            type: 'STRING',
            description: 'Teléfono celular del cliente a 10 dígitos.',
          },
          modalidad: {
            type: 'STRING',
            enum: ['mostrador', 'delivery'],
            description:
              'Modalidad de entrega en minúsculas: "mostrador" (recoger en sucursal) o "delivery" (envío a domicilio).',
          },
          direccion: {
            type: 'STRING',
            description:
              'Dirección completa de entrega (obligatoria si modalidad es "delivery").',
          },
          hora_programada: {
            type: 'STRING',
            description: 'Hora o ventana solicitada si aplica (opcional).',
          },
          metodo_pago: {
            type: 'STRING',
            enum: ['efectivo', 'transferencia', 'tarjeta'],
            description:
              'Método de pago en minúsculas: "efectivo", "transferencia" o "tarjeta".',
          },
          detalle_recepcion: {
            type: 'STRING',
            description:
              'Diagnóstico o equipo/prenda recibida (solo para talleres, opcional).',
          },
          notas: {
            type: 'STRING',
            description: 'Notas adicionales del pedido (opcional).',
          },
          items: {
            type: 'ARRAY',
            description:
              'Lista exacta de productos/presentaciones y cantidades confirmadas.',
            items: {
              type: 'OBJECT',
              properties: {
                id: {
                  type: 'STRING',
                  description: 'UUID del catálogo si se conoce (opcional).',
                },
                sku: {
                  type: 'STRING',
                  description: 'Código SKU del catálogo si aplica (opcional).',
                },
                nombre: {
                  type: 'STRING',
                  description:
                    'Nombre exacto del producto y presentación/subcategoría del catálogo.',
                },
                cantidad: {
                  type: 'NUMBER',
                  description: 'Cantidad numérica (ej. 1, 2).',
                },
                precio: {
                  type: 'NUMBER',
                  description: 'Precio unitario del catálogo en MXN.',
                },
              },
              required: ['nombre', 'cantidad', 'precio'],
            },
          },
          total: {
            type: 'NUMBER',
            description: 'Total calculado del pedido en MXN.',
          },
        },
        required: [
          'cliente_nombre',
          'cliente_telefono',
          'modalidad',
          'metodo_pago',
          'items',
          'total',
        ],
      },
    },
  ],
};

function parseXireAction(rawText: string): {
  reply: string;
  action: XireActionPayload | null;
} {
  const fullTagRe = /<XIRE_ACTION>([\s\S]*?)<\/XIRE_ACTION>/i;
  const match = rawText.match(fullTagRe);

  let action: XireActionPayload | null = null;
  if (match && match[1]) {
    try {
      const parsed = JSON.parse(match[1].trim()) as Record<string, unknown>;
      const rawTipo =
        typeof parsed.tipo === 'string' ? parsed.tipo.trim().toUpperCase() : '';
      if (
        rawTipo === 'ORDEN' ||
        rawTipo === 'CITA' ||
        rawTipo === 'PROSPECTO'
      ) {
        const rawEntrega =
          typeof parsed.tipo_entrega === 'string'
            ? parsed.tipo_entrega.trim().toLowerCase()
            : rawTipo === 'CITA'
              ? 'cita'
              : 'mostrador';
        const tipoEntrega: 'mostrador' | 'delivery' | 'cita' =
          rawEntrega === 'delivery' || rawEntrega === 'cita'
            ? rawEntrega
            : 'mostrador';

        const itemsRaw = Array.isArray(parsed.items) ? parsed.items : [];
        const items: XireActionItem[] = [];
        for (const it of itemsRaw) {
          if (!it || typeof it !== 'object') continue;
          const rec = it as Record<string, unknown>;
          const nombre =
            typeof rec.nombre === 'string' && rec.nombre.trim()
              ? rec.nombre.trim()
              : 'Producto';
          const cantidad = Math.max(1, Number(rec.cantidad) || 1);
          const precio = Math.max(0, Number(rec.precio) || 0);
          items.push({
            ...(typeof rec.id === 'string' && rec.id.trim()
              ? { id: rec.id.trim() }
              : {}),
            nombre,
            cantidad,
            precio,
          });
        }

        const computedTotal = items.reduce(
          (acc, it) => acc + it.cantidad * it.precio,
          0
        );
        const total =
          Number(parsed.total) > 0 ? Number(parsed.total) : computedTotal;

        const duracionRaw = Number(parsed.duracion_min);
        const anticipoRaw = Number(parsed.anticipo_sugerido);

        let datosCalificados: XireActionPayload['datos_calificados'];
        if (
          parsed.datos_calificados &&
          typeof parsed.datos_calificados === 'object' &&
          !Array.isArray(parsed.datos_calificados)
        ) {
          const dc = parsed.datos_calificados as Record<string, unknown>;
          datosCalificados = {
            ...(typeof dc.presupuesto === 'string' && dc.presupuesto.trim()
              ? { presupuesto: dc.presupuesto.trim() }
              : {}),
            ...(typeof dc.zona === 'string' && dc.zona.trim()
              ? { zona: dc.zona.trim() }
              : {}),
            ...(typeof dc.forma_pago === 'string' && dc.forma_pago.trim()
              ? { forma_pago: dc.forma_pago.trim() }
              : {}),
            ...(typeof dc.requisitos_cumplidos === 'boolean'
              ? { requisitos_cumplidos: dc.requisitos_cumplidos }
              : {}),
            ...(typeof dc.resumen === 'string' && dc.resumen.trim()
              ? { resumen: dc.resumen.trim() }
              : {}),
          };
        }

        action = {
          tipo: rawTipo,
          cliente_nombre:
            typeof parsed.cliente_nombre === 'string' &&
            parsed.cliente_nombre.trim()
              ? parsed.cliente_nombre.trim()
              : 'Cliente',
          ...(typeof parsed.cliente_telefono === 'string' &&
          parsed.cliente_telefono.trim()
            ? { cliente_telefono: parsed.cliente_telefono.trim() }
            : {}),
          tipo_entrega: tipoEntrega,
          ...(typeof parsed.direccion === 'string' && parsed.direccion.trim()
            ? { direccion: parsed.direccion.trim() }
            : {}),
          ...(typeof parsed.hora_programada === 'string' &&
          parsed.hora_programada.trim()
            ? { hora_programada: parsed.hora_programada.trim() }
            : {}),
          ...(Number.isFinite(duracionRaw) && duracionRaw > 0
            ? { duracion_min: Math.round(duracionRaw) }
            : {}),
          ...(typeof parsed.metodo_pago === 'string' &&
          parsed.metodo_pago.trim()
            ? { metodo_pago: parsed.metodo_pago.trim() }
            : {}),
          ...(typeof parsed.detalle_recepcion === 'string' &&
          parsed.detalle_recepcion.trim()
            ? { detalle_recepcion: parsed.detalle_recepcion.trim() }
            : {}),
          ...(Number.isFinite(anticipoRaw) && anticipoRaw > 0
            ? { anticipo_sugerido: Math.round(anticipoRaw * 100) / 100 }
            : {}),
          ...(typeof parsed.interes_especifico === 'string' &&
          parsed.interes_especifico.trim()
            ? { interes_especifico: parsed.interes_especifico.trim() }
            : {}),
          ...(parsed.estado_calificacion === 'calificado' ||
          parsed.estado_calificacion === 'sala_espera'
            ? { estado_calificacion: parsed.estado_calificacion }
            : {}),
          ...(datosCalificados ? { datos_calificados: datosCalificados } : {}),
          ...(typeof parsed.cita_fecha_hora === 'string' &&
          parsed.cita_fecha_hora.trim()
            ? { cita_fecha_hora: parsed.cita_fecha_hora.trim() }
            : {}),
          ...(typeof parsed.notas === 'string' && parsed.notas.trim()
            ? { notas: parsed.notas.trim() }
            : {}),
          items,
          total: Math.round(total * 100) / 100,
        };
      }
    } catch (err) {
      console.warn('[chat] No se pudo parsear <XIRE_ACTION>:', err);
    }
  }

  const cleanReply = rawText
    .replace(/<XIRE_ACTION>[\s\S]*?<\/XIRE_ACTION>/gi, '')
    .replace(/<XIRE_ACTION>[\s\S]*$/gi, '')
    .trim();

  return {
    reply: cleanReply || rawText.trim(),
    action,
  };
}

function normalizarMetodoPagoServer(raw?: string): {
  dbMetodo: 'efectivo' | 'transferencia' | 'tarjeta';
  label: string;
  detalleKey: string;
} {
  const norm = normalizarTexto(raw ?? '');
  if (
    norm.includes('billetera') ||
    norm.includes('codi') ||
    norm.includes('mercadopago') ||
    norm.includes('paypal')
  ) {
    return {
      dbMetodo: 'transferencia',
      label: 'Billetera digital',
      detalleKey: 'billetera_digital',
    };
  }
  if (norm.includes('tarj')) {
    return {
      dbMetodo: 'tarjeta',
      label: 'Tarjeta',
      detalleKey: 'tarjeta',
    };
  }
  if (norm.includes('transfer') || norm.includes('spei')) {
    return {
      dbMetodo: 'transferencia',
      label: 'Transferencia SPEI',
      detalleKey: 'transferencia',
    };
  }
  return {
    dbMetodo: 'efectivo',
    label: 'Efectivo',
    detalleKey: 'efectivo',
  };
}

function matchCatalogoServer(
  catalogo: CatalogoContextItem[],
  itemId?: string,
  nombre?: string,
  sku?: string
): CatalogoContextItem | null {
  if (itemId) {
    const byId = catalogo.find((c) => c.id === itemId);
    if (byId) return byId;
  }
  const cleanSku = normalizarTexto(sku ?? '');
  if (cleanSku) {
    const byExplicitSku = catalogo.find(
      (c) => c.codigo_sku && normalizarTexto(c.codigo_sku) === cleanSku
    );
    if (byExplicitSku) return byExplicitSku;
  }

  const cleanName = normalizarTexto(nombre ?? '');
  if (!cleanName) return null;

  const bySkuInName = catalogo.find(
    (c) => c.codigo_sku && normalizarTexto(c.codigo_sku) === cleanName
  );
  if (bySkuInName) return bySkuInName;

  // Coincidencia exacta incluyendo subcategoría (presentación)
  const exactWithSub = catalogo.find((c) => {
    const full = normalizarTexto(
      `${c.nombre} ${c.subcategoria ?? ''}`
    );
    return full === cleanName;
  });
  if (exactWithSub) return exactWithSub;

  const exactName = catalogo.find((c) => normalizarTexto(c.nombre) === cleanName);
  if (exactName) return exactName;

  // Puntaje ponderado para desambiguar presentaciones (ej. "Sauvage 100ml" vs "Sauvage 50ml")
  const tokens = cleanName.split(' ').filter((t) => t.length >= 2);
  let bestItem: CatalogoContextItem | null = null;
  let bestScore = 0;

  for (const item of catalogo) {
    const nombreNorm = normalizarTexto(item.nombre);
    const subNorm = normalizarTexto(item.subcategoria ?? '');
    const catNorm = normalizarTexto(item.categoria ?? '');
    const full = `${nombreNorm} ${subNorm} ${catNorm}`.trim();

    let score = 0;
    if (nombreNorm && cleanName.includes(nombreNorm)) score += 20;
    if (subNorm && cleanName.includes(subNorm)) score += 18;
    for (const tk of tokens) {
      if (subNorm && subNorm.includes(tk)) score += 8;
      else if (nombreNorm.includes(tk)) score += 6;
      else if (full.includes(tk)) score += 2;
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestScore >= 10 ? bestItem : null;
}

function parseCrearPedidoArgs(
  args: Record<string, unknown>,
  catalogo: CatalogoContextItem[]
): XireActionPayload {
  const rawItems = Array.isArray(args.items) ? args.items : [];
  const items: XireActionItem[] = [];

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const rawId = typeof rec.id === 'string' ? rec.id.trim() : undefined;
    const rawSku = typeof rec.sku === 'string' ? rec.sku.trim() : undefined;
    const rawNombre =
      typeof rec.nombre === 'string' ? rec.nombre.trim() : 'Producto';
    const matched = matchCatalogoServer(catalogo, rawId, rawNombre, rawSku);
    const cantidad = Math.max(1, Number(rec.cantidad) || 1);
    const argPrecio = Math.max(0, Number(rec.precio) || 0);
    const precio =
      matched && typeof matched.precio === 'number' && matched.precio > 0
        ? matched.precio
        : argPrecio;
    const nombreDisplay = matched
      ? matched.subcategoria
        ? `${matched.nombre} (${matched.subcategoria})`
        : matched.nombre
      : rawNombre;

    items.push({
      ...(matched?.id ? { id: matched.id } : rawId ? { id: rawId } : {}),
      nombre: nombreDisplay,
      cantidad,
      precio,
    });
  }

  const computedTotal =
    Math.round(items.reduce((acc, it) => acc + it.cantidad * it.precio, 0) * 100) /
    100;
  const argTotal = Number(args.total);
  const total =
    computedTotal > 0
      ? computedTotal
      : Number.isFinite(argTotal) && argTotal > 0
        ? Math.round(argTotal * 100) / 100
        : 0;

  const rawEntrega =
    typeof args.modalidad === 'string'
      ? args.modalidad.trim().toLowerCase()
      : typeof args.tipo_entrega === 'string'
        ? args.tipo_entrega.trim().toLowerCase()
        : 'mostrador';
  const tipoEntrega: 'mostrador' | 'delivery' | 'cita' =
    rawEntrega.includes('deliv') ||
    rawEntrega.includes('domic') ||
    rawEntrega.includes('envi')
      ? 'delivery'
      : rawEntrega === 'cita'
        ? 'cita'
        : 'mostrador';

  return {
    tipo: 'ORDEN',
    cliente_nombre:
      typeof args.cliente_nombre === 'string' && args.cliente_nombre.trim()
        ? args.cliente_nombre.trim()
        : 'Cliente Chat IA',
    ...(typeof args.cliente_telefono === 'string' &&
    args.cliente_telefono.trim()
      ? { cliente_telefono: args.cliente_telefono.trim() }
      : {}),
    tipo_entrega: tipoEntrega,
    ...(typeof args.direccion === 'string' && args.direccion.trim()
      ? { direccion: args.direccion.trim() }
      : {}),
    ...(typeof args.hora_programada === 'string' && args.hora_programada.trim()
      ? { hora_programada: args.hora_programada.trim() }
      : {}),
    ...(typeof args.metodo_pago === 'string' && args.metodo_pago.trim()
      ? { metodo_pago: args.metodo_pago.trim() }
      : {}),
    ...(typeof args.detalle_recepcion === 'string' &&
    args.detalle_recepcion.trim()
      ? { detalle_recepcion: args.detalle_recepcion.trim() }
      : {}),
    ...(typeof args.notas === 'string' && args.notas.trim()
      ? { notas: args.notas.trim() }
      : {}),
    items,
    total,
  };
}

function generateServerFolio(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `ORD-${yy}${mm}${dd}-${rand}`;
}

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42703' ||
    err.code === 'PGRST204' ||
    /column .* does not exist|could not find the .* column/i.test(err.message ?? '')
  );
}

async function descontarStockPostOrden(
  client: SupabaseClient,
  empresaId: string,
  itemsPayload: { item_id: string; nombre: string; cantidad: number }[],
  catalogo: CatalogoContextItem[]
): Promise<void> {
  const tasks: Promise<void>[] = [];

  for (const it of itemsPayload) {
    if (!it.item_id || it.cantidad <= 0) continue;
    const catItem = catalogo.find((c) => c.id === it.item_id);
    if (!catItem || !catItem.controlar_inventario) continue;

    tasks.push(
      (async () => {
        const { data: row } = await client
          .from('catalogo_items')
          .select('id, nombre, stock_actual, stock_minimo, unidad_medida')
          .eq('id', it.item_id)
          .eq('empresa_id', empresaId)
          .maybeSingle();

        if (!row) return;
        const currentStock = Number((row as Record<string, unknown>).stock_actual ?? 0);
        const stockMin = Number((row as Record<string, unknown>).stock_minimo ?? 3);
        const unidad =
          String((row as Record<string, unknown>).unidad_medida ?? '').trim() ||
          'piezas';
        const nombreProd = String(
          (row as Record<string, unknown>).nombre ?? it.nombre
        );
        const nuevoStock = Math.max(0, currentStock - it.cantidad);

        await client
          .from('catalogo_items')
          .update({ stock_actual: nuevoStock })
          .eq('id', it.item_id)
          .eq('empresa_id', empresaId);

        if (nuevoStock <= stockMin) {
          const msg =
            nuevoStock <= 0
              ? `⚠️ Sin existencias de ${nombreProd} (0 ${unidad})`
              : `⚠️ Solo quedan ${nuevoStock} ${unidad} de ${nombreProd}`;
          await client.from('alertas_inventario').insert({
            empresa_id: empresaId,
            item_id: it.item_id,
            mensaje: msg,
            stock_restante: nuevoStock,
            leida: false,
          });
        }
      })().catch(() => undefined)
    );
  }

  if (tasks.length > 0) {
    await withTimeout(Promise.all(tasks), 2_500).catch(() => undefined);
  }
}

function buildOrderConfirmationText(
  ctx: ChatXireContextInput,
  orden: ServerOrdenConfirmada,
  dbMetodo: 'efectivo' | 'transferencia' | 'tarjeta'
): string {
  const lines: string[] = [
    `¡Pedido confirmado, ${orden.clienteNombre}! Tu orden quedó registrada con el folio **#${orden.folio}**.`,
    '',
    `• Productos: ${orden.detalle}`,
    `• Entrega: ${
      orden.tipoEntrega === 'delivery'
        ? `Envío a domicilio (${orden.direccion || 'dirección registrada'})`
        : 'Recoger en mostrador'
    }`,
    `• Método de pago: ${orden.metodoPago}`,
    `• Total: ${formatMxn(orden.total)}`,
  ];

  if (orden.anticipoSugerido && orden.anticipoSugerido > 0) {
    lines.push(`• Anticipo sugerido: ${formatMxn(orden.anticipoSugerido)}`);
  }

  if (dbMetodo === 'transferencia') {
    const cobro = ctx.datosCobro ?? {};
    const detalleCuenta = ctx.medios_pago_digitales?.detalle_cuenta?.trim();
    const bankParts: string[] = [];
    if (cobro.banco) bankParts.push(`Banco: ${cobro.banco}`);
    if (cobro.titular) bankParts.push(`Titular: ${cobro.titular}`);
    if (cobro.clabe) bankParts.push(`CLABE: ${cobro.clabe}`);
    if (detalleCuenta) bankParts.push(detalleCuenta);

    if (bankParts.length > 0) {
      lines.push('');
      lines.push('Datos para tu transferencia SPEI:');
      for (const p of bankParts) {
        lines.push(`  - ${p}`);
      }
    }
  }

  return lines.join('\n');
}

async function ejecutarCrearPedidoEnSupabase(
  supabaseCtx: ServerSupabaseContext | null,
  ctx: ChatXireContextInput,
  action: XireActionPayload
): Promise<{
  executed: boolean;
  folio?: string;
  ordenId?: string;
  dbMetodo: 'efectivo' | 'transferencia' | 'tarjeta';
  ordenConfirmada?: ServerOrdenConfirmada;
  error?: string;
}> {
  const pagoNorm = normalizarMetodoPagoServer(action.metodo_pago);
  const empresaId = ctx.empresaId?.trim();
  if (!supabaseCtx || !empresaId) {
    return { executed: false, dbMetodo: pagoNorm.dbMetodo };
  }

  const { client, hasServiceRoleKey } = supabaseCtx;
  const catalogo = Array.isArray(ctx.catalogo) ? ctx.catalogo : [];
  const giroMaestro = parseGiroMaestroServer(ctx.giro_maestro, ctx.giro);
  const nombreAsistente = ctx.asistente?.nombre_asistente?.trim() || 'Xire';
  const clienteNombre = action.cliente_nombre?.trim() || 'Cliente Chat IA';
  const rawDigits = (action.cliente_telefono ?? '').replace(/\D/g, '');
  const celularLimpio =
    rawDigits.length >= 10 ? rawDigits.slice(-10) : rawDigits || null;
  const tipoEntrega: 'mostrador' | 'delivery' | 'cita' =
    action.tipo_entrega === 'delivery' || action.tipo_entrega === 'cita'
      ? action.tipo_entrega
      : 'mostrador';

  let anticipoSugeridoTotal = Number(action.anticipo_sugerido) || 0;
  const itemsPayload = action.items.map((it) => {
    const matched = matchCatalogoServer(catalogo, it.id, it.nombre);
    const unitPrice =
      Number(it.precio) > 0
        ? Number(it.precio)
        : matched && typeof matched.precio === 'number'
          ? matched.precio
          : 0;
    const qty = Math.max(1, Number(it.cantidad) || 1);
    if (
      !action.anticipo_sugerido &&
      matched &&
      typeof matched.anticipo_sugerido === 'number' &&
      matched.anticipo_sugerido > 0
    ) {
      anticipoSugeridoTotal += matched.anticipo_sugerido * qty;
    }
    return {
      item_id: matched?.id ?? it.id ?? '',
      nombre: it.nombre || matched?.nombre || 'Producto',
      precio: unitPrice,
      cantidad: qty,
      subtotal: Math.round(unitPrice * qty * 100) / 100,
    };
  });

  const computedTotal =
    Math.round(
      itemsPayload.reduce((acc, it) => acc + it.subtotal, 0) * 100
    ) / 100;
  const finalTotal =
    computedTotal > 0
      ? computedTotal
      : Number(action.total) > 0
        ? Math.round(Number(action.total) * 100) / 100
        : 0;
  const folioSugerido = generateServerFolio();
  const detalleRecepcion = action.detalle_recepcion?.trim() || '';
  const notasParts = [
    giroMaestro === 'talleres'
      ? `Orden de taller recibida por ${nombreAsistente}`
      : `Pedido cerrado automáticamente por ${nombreAsistente}`,
    detalleRecepcion ? `Diagnóstico/Bien: ${detalleRecepcion}` : '',
    action.notas?.trim() ? action.notas.trim() : '',
  ].filter(Boolean);

  const detallesJson = {
    origen: 'chat_ia',
    giro_maestro: giroMaestro,
    tipo_entrega: tipoEntrega,
    direccion_entrega: action.direccion?.trim() || null,
    hora_programada: action.hora_programada?.trim() || null,
    metodo_pago_detalle: pagoNorm.detalleKey,
    ...(detalleRecepcion ? { detalle_recepcion: detalleRecepcion } : {}),
    ...(anticipoSugeridoTotal > 0
      ? { anticipo_sugerido: anticipoSugeridoTotal }
      : {}),
  };

  let folioFinal = folioSugerido;
  let ordenId: string | undefined;
  let totalFinal = finalTotal;

  // Inserción directa en `public.ordenes` cuando contamos con SUPABASE_SERVICE_ROLE_KEY
  if (hasServiceRoleKey) {
    const fullRow = {
      empresa_id: empresaId,
      folio_ticket: folioSugerido,
      estado: 'pendiente',
      estado_estacion: 'nuevo',
      origen: 'chat_ia',
      tipo_entrega: tipoEntrega,
      direccion_entrega: action.direccion?.trim() || null,
      hora_programada: action.hora_programada?.trim() || null,
      cliente_nombre: clienteNombre,
      cliente_celular: celularLimpio,
      metodo_pago: pagoNorm.dbMetodo,
      estatus_pago: 'pendiente',
      items: itemsPayload,
      detalles_json: detallesJson,
      subtotal: finalTotal,
      total: finalTotal,
      notas: notasParts.join(' · '),
      creado_por: null,
    };

    let insertRes = await withTimeout(
      Promise.resolve(
        client
          .from('ordenes')
          .insert(fullRow)
          .select('id, folio_ticket, total')
          .single()
      ),
      SUPABASE_FETCH_TIMEOUT_MS
    );

    if (insertRes.error && isMissingColumnError(insertRes.error)) {
      const coreRow = {
        empresa_id: empresaId,
        folio_ticket: folioSugerido,
        estado: 'pendiente',
        cliente_nombre: clienteNombre,
        cliente_celular: celularLimpio,
        metodo_pago: pagoNorm.dbMetodo,
        estatus_pago: 'pendiente',
        items: itemsPayload,
        detalles_json: detallesJson,
        subtotal: finalTotal,
        total: finalTotal,
        notas: notasParts.join(' · '),
        creado_por: null,
      };
      insertRes = await withTimeout(
        Promise.resolve(
          client
            .from('ordenes')
            .insert(coreRow)
            .select('id, folio_ticket, total')
            .single()
        ),
        SUPABASE_FETCH_TIMEOUT_MS
      );
    }

    if (insertRes.error || !insertRes.data) {
      console.error(
        '[chat] Error en INSERT directo en public.ordenes:',
        insertRes.error?.message
      );
      return {
        executed: false,
        dbMetodo: pagoNorm.dbMetodo,
        error: insertRes.error?.message ?? 'Error al insertar en public.ordenes.',
      };
    }

    const insRec = insertRes.data as Record<string, unknown>;
    if (typeof insRec.id === 'string') ordenId = insRec.id;
    if (typeof insRec.folio_ticket === 'string' && insRec.folio_ticket) {
      folioFinal = insRec.folio_ticket;
    }
    if (typeof insRec.total === 'number' && insRec.total > 0) {
      totalFinal = insRec.total;
    }

    await descontarStockPostOrden(client, empresaId, itemsPayload, catalogo);
  } else {
    // Sin service role key: intenta RPC SECURITY DEFINER (funciona con anon)
    const { data: rpcOrden, error: rpcErr } = await withTimeout(
      Promise.resolve(
        client.rpc('registrar_orden_y_descontar_stock', {
          p_empresa_id: empresaId,
          p_cliente_nombre: clienteNombre,
          p_cliente_celular: celularLimpio,
          p_origen: 'chat_ia',
          p_tipo_entrega: tipoEntrega,
          p_direccion_entrega: action.direccion?.trim() || null,
          p_hora_programada: action.hora_programada?.trim() || null,
          p_metodo_pago: pagoNorm.dbMetodo,
          p_estatus_pago: 'pendiente',
          p_items: itemsPayload,
          p_subtotal: finalTotal,
          p_total: finalTotal,
          p_notas: notasParts.join(' · '),
          p_folio_ticket: folioSugerido,
          p_detalles_json: detallesJson,
        })
      ),
      SUPABASE_FETCH_TIMEOUT_MS
    );

    if (!rpcErr && rpcOrden && typeof rpcOrden === 'object') {
      const rec = rpcOrden as Record<string, unknown>;
      if (typeof rec.folio_ticket === 'string' && rec.folio_ticket) {
        folioFinal = rec.folio_ticket;
      }
      if (typeof rec.orden_id === 'string' && rec.orden_id) {
        ordenId = rec.orden_id;
      }
      if (typeof rec.total === 'number' && rec.total > 0) {
        totalFinal = rec.total;
      }
    } else {
      console.warn(
        '[chat] RPC registrar_orden_y_descontar_stock falló, intentando insert sin returning:',
        rpcErr?.message
      );
      const { error: anonInsertErr } = await withTimeout(
        Promise.resolve(
          client.from('ordenes').insert({
            empresa_id: empresaId,
            folio_ticket: folioSugerido,
            estado: 'pendiente',
            estado_estacion: 'nuevo',
            origen: 'chat_ia',
            tipo_entrega: tipoEntrega,
            direccion_entrega: action.direccion?.trim() || null,
            hora_programada: action.hora_programada?.trim() || null,
            cliente_nombre: clienteNombre,
            cliente_celular: celularLimpio,
            metodo_pago: pagoNorm.dbMetodo,
            estatus_pago: 'pendiente',
            items: itemsPayload,
            detalles_json: detallesJson,
            subtotal: finalTotal,
            total: finalTotal,
            notas: notasParts.join(' · '),
            creado_por: null,
          })
        ),
        SUPABASE_FETCH_TIMEOUT_MS
      );

      if (anonInsertErr) {
        return {
          executed: false,
          dbMetodo: pagoNorm.dbMetodo,
          error:
            anonInsertErr.message ??
            rpcErr?.message ??
            'Error al guardar orden.',
        };
      }
    }
  }

  const detalleTexto =
    itemsPayload.length > 0
      ? itemsPayload.map((it) => `${it.cantidad}x ${it.nombre}`).join(', ')
      : detalleRecepcion || 'Orden de servicio';
  const entregaLabel =
    tipoEntrega === 'delivery'
      ? `Delivery${action.direccion ? ` (${action.direccion})` : ''}`
      : tipoEntrega === 'cita'
        ? 'Cita / Servicio'
        : 'Recoger en mostrador';
  const horaSuffix = action.hora_programada ? ` · ${action.hora_programada}` : '';
  const whatsappClean = (ctx.whatsapp ?? '').replace(/\D/g, '').slice(-10);
  const waBase = whatsappClean ? `https://wa.me/52${whatsappClean}` : 'https://wa.me/';
  const waMsg = `Hola, soy ${clienteNombre}. Confirmo mi folio #${folioFinal}: ${detalleTexto} (${formatMxn(
    totalFinal
  )}), modalidad ${entregaLabel}${horaSuffix}, pago ${pagoNorm.label}${
    anticipoSugeridoTotal > 0
      ? `, anticipo sugerido ${formatMxn(anticipoSugeridoTotal)}`
      : ''
  }.`;

  return {
    executed: true,
    folio: folioFinal,
    ordenId,
    dbMetodo: pagoNorm.dbMetodo,
    ordenConfirmada: {
      folio: folioFinal,
      clienteNombre,
      detalle: detalleTexto,
      tipoEntrega,
      direccion: action.direccion?.trim() || undefined,
      horaProgramada: action.hora_programada?.trim() || undefined,
      metodoPago: pagoNorm.label,
      total: totalFinal,
      ...(anticipoSugeridoTotal > 0
        ? { anticipoSugerido: anticipoSugeridoTotal }
        : {}),
      ...(detalleRecepcion ? { detalleRecepcion } : {}),
      whatsappUrl: `${waBase}?text=${encodeURIComponent(waMsg)}`,
    },
  };
}

function extractGeminiVersion(modelName: string): [number, number] {
  const match = modelName.match(/gemini-(\d+)(?:\.(\d+))?/i);
  if (!match) return [0, 0];
  const major = Number.parseInt(match[1], 10) || 0;
  const minor = match[2] ? Number.parseInt(match[2], 10) || 0 : 0;
  return [major, minor];
}

function isStandardChatGeminiModel(modelName: string): boolean {
  if (!modelName.toLowerCase().startsWith('gemini-')) return false;
  return !/(?:^|-)(?:tts|image|audio|robotics|computer-use|deep-research|embedding|aqa|vision)(?:-|$)/i.test(
    modelName
  );
}

function compareGeminiModels(a: string, b: string): number {
  const aLower = a.toLowerCase();
  const bLower = b.toLowerCase();

  const aFlash = aLower.includes('flash') ? 1 : 0;
  const bFlash = bLower.includes('flash') ? 1 : 0;
  if (aFlash !== bFlash) return bFlash - aFlash;

  const aStd = isStandardChatGeminiModel(a) ? 1 : 0;
  const bStd = isStandardChatGeminiModel(b) ? 1 : 0;
  if (aStd !== bStd) return bStd - aStd;

  const [aMajor, aMinor] = extractGeminiVersion(a);
  const [bMajor, bMinor] = extractGeminiVersion(b);
  if (aMajor !== bMajor) return bMajor - aMajor;
  if (aMinor !== bMinor) return bMinor - aMinor;

  const aStable = /-(?:preview|exp|experimental)/i.test(a) ? 0 : 1;
  const bStable = /-(?:preview|exp|experimental)/i.test(b) ? 0 : 1;
  if (aStable !== bStable) return bStable - aStable;

  const aNotLite = /lite/i.test(a) ? 0 : 1;
  const bNotLite = /lite/i.test(b) ? 0 : 1;
  if (aNotLite !== bNotLite) return bNotLite - aNotLite;

  if (a.length !== b.length) return a.length - b.length;
  return b.localeCompare(a);
}

async function discoverActiveGeminiModels(
  apiKey: string,
  excludeModels: Set<string>
): Promise<string[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DISCOVER_TIMEOUT_MS);

  try {
    const response = await fetch(`${GEMINI_MODELS_ENDPOINT}?key=${apiKey}`, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      console.error(
        `[chat] Error descubriendo modelos activos: status=${response.status} ${response.statusText} detail=${sanitizeErrorText(errBody).slice(0, 400)}`
      );
      return [];
    }

    const data = (await response.json()) as GeminiModelsListResponse;
    const rawModels = Array.isArray(data.models) ? data.models : [];
    const eligible = new Set<string>();

    for (const entry of rawModels) {
      if (!entry || typeof entry.name !== 'string') continue;
      const methods = Array.isArray(entry.supportedGenerationMethods)
        ? entry.supportedGenerationMethods
        : [];
      if (!methods.includes('generateContent')) continue;

      const cleanName = entry.name.replace(/^models\//i, '').trim();
      if (!cleanName || excludeModels.has(cleanName)) continue;
      eligible.add(cleanName);
    }

    return Array.from(eligible).sort(compareGeminiModels);
  } catch (err) {
    clearTimeout(timeout);
    const errMsg = sanitizeErrorText(
      err instanceof Error ? err.message : 'Error de red listando modelos.'
    );
    console.error('[chat] Error de red/timeout listando modelos Gemini:', errMsg);
    return [];
  }
}

type GenerateAttemptSuccess = {
  ok: true;
  text: string;
  functionCall?: { name: string; args: Record<string, unknown> };
  modelParts: GeminiPart[];
};

type GenerateAttemptFailure = {
  ok: false;
  status?: number;
  code: 'QUOTA' | 'NETWORK' | 'UPSTREAM';
  errorMessage: string;
};

type GenerateAttemptResult = GenerateAttemptSuccess | GenerateAttemptFailure;

async function requestGeminiGenerate(
  apiKey: string,
  model: string,
  systemInstruction: string,
  contents: GeminiContent[],
  options: {
    maxOutputTokens?: number;
    useThinkingConfig?: boolean;
    tools?: unknown[];
    timeoutMs?: number;
  } = {}
): Promise<GenerateAttemptResult> {
  const maxOutputTokens = options.maxOutputTokens ?? 800;
  const useThinkingConfig = options.useThinkingConfig ?? true;
  const timeoutMs = options.timeoutMs ?? GEMINI_REQUEST_TIMEOUT_MS;
  const startedAt = Date.now();
  const endpoint = `${GEMINI_MODELS_ENDPOINT}/${model}:generateContent?key=${apiKey}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  const generationConfig: Record<string, unknown> = {
    temperature: 0.4,
    maxOutputTokens,
    ...(useThinkingConfig ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  };

  try {
    const bodyPayload: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
      contents,
      generationConfig,
    };
    if (options.tools && options.tools.length > 0) {
      bodyPayload.tools = options.tools;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(bodyPayload),
    });

    clearTimeout(timeout);

    if (!response.ok) {
      const errBody = sanitizeErrorText(await response.text().catch(() => ''));
      const elapsed = Date.now() - startedAt;
      const remainingMs = timeoutMs - elapsed;

      if (
        useThinkingConfig &&
        response.status === 400 &&
        remainingMs > 1_500 &&
        /thinking|thinkingBudget|thinkingConfig/i.test(errBody)
      ) {
        console.warn(
          `[chat] Modelo ${model} no soporta thinkingConfig; reintentando sin thinkingConfig.`
        );
        return requestGeminiGenerate(apiKey, model, systemInstruction, contents, {
          ...options,
          useThinkingConfig: false,
          timeoutMs: remainingMs,
        });
      }

      if (
        options.tools &&
        options.tools.length > 0 &&
        response.status === 400 &&
        remainingMs > 1_500 &&
        /tool|function/i.test(errBody)
      ) {
        console.warn(
          `[chat] Modelo ${model} rechazó tools; reintentando sin tools.`
        );
        return requestGeminiGenerate(apiKey, model, systemInstruction, contents, {
          ...options,
          tools: undefined,
          timeoutMs: remainingMs,
        });
      }

      console.error(
        `[chat] Gemini HTTP error (${model}): status=${response.status} ${response.statusText} detail=${errBody.slice(0, 600)}`
      );
      const isQuotaError =
        response.status === 429 ||
        /quota|resource_exhausted|rate[\s_-]*limit/i.test(errBody);
      return {
        ok: false,
        status: response.status,
        code: isQuotaError ? 'QUOTA' : 'UPSTREAM',
        errorMessage: `Gemini (${model}) HTTP ${response.status}: ${errBody.slice(0, 200)}`,
      };
    }

    const data = (await response.json()) as {
      candidates?: {
        content?: {
          parts?: GeminiPart[];
        };
      }[];
    };

    const candidateParts = data?.candidates?.[0]?.content?.parts ?? [];
    const fnCallPart = candidateParts.find((p) => p.functionCall?.name);
    const text = candidateParts
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (fnCallPart?.functionCall?.name) {
      return {
        ok: true,
        text,
        functionCall: {
          name: fnCallPart.functionCall.name,
          args: fnCallPart.functionCall.args ?? {},
        },
        modelParts: candidateParts,
      };
    }

    if (text) {
      return { ok: true, text, modelParts: candidateParts };
    }

    console.error(
      `[chat] Gemini (${model}) devolvió respuesta vacía:`,
      JSON.stringify(data).slice(0, 400)
    );
    return {
      ok: false,
      status: 200,
      code: 'UPSTREAM',
      errorMessage: `Gemini (${model}) devolvió una respuesta vacía.`,
    };
  } catch (err) {
    clearTimeout(timeout);
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const errMsg = sanitizeErrorText(
      isTimeout
        ? `Timeout (> ${Math.round(timeoutMs / 1000)}s) esperando respuesta de ${model}.`
        : err instanceof Error
          ? err.message
          : 'Error de red llamando a Gemini.'
    );
    console.error(`[chat] Error de red/timeout con Gemini (${model}):`, errMsg);
    return {
      ok: false,
      ...(isTimeout ? { status: 504 } : {}),
      code: 'NETWORK',
      errorMessage: errMsg,
    };
  }
}

async function callGeminiApi(
  apiKey: string,
  systemInstruction: string,
  contents: GeminiContent[],
  options: { maxOutputTokens?: number; tools?: unknown[] } = {}
): Promise<GenerateAttemptSuccess & { model: string }> {
  const startedAt = Date.now();
  const triedModels = new Set<string>();
  let lastAttempt: GenerateAttemptFailure = {
    ok: false,
    code: 'UPSTREAM',
    errorMessage: 'No se pudo obtener respuesta del asistente.',
  };

  // Fallback silencioso en el mismo request: gemini-2.5-flash -> gemini-2.5-flash-lite -> gemini-2.0-flash
  for (const model of GEMINI_MODEL_FALLBACK_CHAIN) {
    if (triedModels.has(model)) continue;
    triedModels.add(model);

    const remainingMs = GEMINI_TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remainingMs <= 1_000) break;
    const timeoutMs = Math.min(GEMINI_REQUEST_TIMEOUT_MS, remainingMs);

    try {
      const attempt = await requestGeminiGenerate(
        apiKey,
        model,
        systemInstruction,
        contents,
        { ...options, timeoutMs }
      );

      if (attempt.ok) {
        console.info(`[chat] OK con modelo: ${model}`);
        return { ...attempt, model };
      }

      lastAttempt = attempt;
      throw new GeminiUpstreamError(
        attempt.errorMessage,
        attempt.code,
        attempt.status
      );
    } catch (err) {
      if (err instanceof GeminiUpstreamError) {
        lastAttempt = {
          ok: false,
          status: err.httpStatus,
          code: err.code,
          errorMessage: err.message,
        };
      } else {
        lastAttempt = {
          ok: false,
          code: 'NETWORK',
          errorMessage: sanitizeErrorText(
            err instanceof Error ? err.message : 'Error de red con Gemini.'
          ),
        };
      }

      console.warn(
        `[chat] Fallo silencioso en modelo ${model} (status=${lastAttempt.status ?? lastAttempt.code}), intentando siguiente modelo: ${sanitizeErrorText(lastAttempt.errorMessage)}`
      );
    }
  }

  const remainingForDiscovery = GEMINI_TOTAL_BUDGET_MS - (Date.now() - startedAt);
  const shouldDiscover =
    remainingForDiscovery > 4_000 &&
    (lastAttempt.code === 'NETWORK' ||
      (lastAttempt.status !== undefined &&
        DISCOVERY_TRIGGER_STATUSES.has(lastAttempt.status)));

  if (shouldDiscover) {
    const discoveredModels = await discoverActiveGeminiModels(apiKey, triedModels);
    if (discoveredModels.length > 0) {
      console.info(
        `[chat] Autodetección de modelos Gemini candidatos: ${discoveredModels.slice(0, 5).join(', ')}`
      );
    }

    for (const candidate of discoveredModels.slice(0, MAX_DISCOVERY_RETRIES)) {
      const candidateRemaining =
        GEMINI_TOTAL_BUDGET_MS - (Date.now() - startedAt);
      if (candidateRemaining <= 1_500) break;

      triedModels.add(candidate);
      try {
        const retryAttempt = await requestGeminiGenerate(
          apiKey,
          candidate,
          systemInstruction,
          contents,
          {
            ...options,
            timeoutMs: Math.min(GEMINI_REQUEST_TIMEOUT_MS, candidateRemaining),
          }
        );

        if (retryAttempt.ok) {
          console.info(`[chat] OK con modelo autodescubierto: ${candidate}`);
          return { ...retryAttempt, model: candidate };
        }
        lastAttempt = retryAttempt;
      } catch (err) {
        lastAttempt = {
          ok: false,
          code: 'NETWORK',
          errorMessage: sanitizeErrorText(
            err instanceof Error
              ? err.message
              : 'Error en modelo autodescubierto.'
          ),
        };
      }
    }
  }

  throw new GeminiUpstreamError(
    lastAttempt.errorMessage,
    lastAttempt.code,
    lastAttempt.status
  );
}

function buildConversationContents(body: ChatXireRequestBody): {
  contents: GeminiContent[];
  conversationText: string;
  latestUserMessage: string;
} {
  const rawList =
    Array.isArray(body.messages) && body.messages.length > 0
      ? body.messages.slice(-MAX_HISTORY_MESSAGES)
      : Array.isArray(body.history)
        ? body.history.slice(-MAX_HISTORY_MESSAGES)
        : [];

  const contents: GeminiContent[] = [];
  const textSnippets: string[] = [];
  let latestUserMessage = '';

  for (const entry of rawList) {
    if (!entry) continue;
    const rawTxt =
      typeof entry.text === 'string'
        ? entry.text
        : typeof entry.content === 'string'
          ? entry.content
          : '';
    const trimmed = rawTxt.trim();
    if (!trimmed) continue;

    textSnippets.push(trimmed);
    const role: 'user' | 'model' = entry.role === 'user' ? 'user' : 'model';
    if (role === 'user') {
      latestUserMessage = trimmed;
    }
    if (contents.length === 0 && role === 'model') {
      continue;
    }
    const last = contents[contents.length - 1];
    if (last && last.role === role && last.parts[0]?.text) {
      last.parts[0].text = `${last.parts[0].text}\n${trimmed}`;
    } else {
      contents.push({ role, parts: [{ text: trimmed }] });
    }
  }

  const explicitMessage =
    typeof body.message === 'string' ? body.message.trim() : '';
  if (explicitMessage) {
    latestUserMessage = explicitMessage;
    textSnippets.push(explicitMessage);
    const lastEntry = contents[contents.length - 1];
    if (lastEntry && lastEntry.role === 'user' && lastEntry.parts[0]?.text) {
      if (!lastEntry.parts[0].text.endsWith(explicitMessage)) {
        lastEntry.parts[0].text = `${lastEntry.parts[0].text}\n${explicitMessage}`;
      }
    } else {
      contents.push({ role: 'user', parts: [{ text: explicitMessage }] });
    }
  }

  // Garantiza un máximo estricto de 10 mensajes iniciando en turno de usuario
  let trimmedContents = contents.slice(-MAX_HISTORY_MESSAGES);
  while (trimmedContents.length > 0 && trimmedContents[0].role !== 'user') {
    trimmedContents = trimmedContents.slice(1);
  }

  return {
    contents: trimmedContents,
    conversationText: textSnippets.slice(-MAX_HISTORY_MESSAGES).join(' '),
    latestUserMessage,
  };
}

type InstantQuickQuestionKind = 'horarios' | 'ubicacion' | 'pagos' | 'envios';

const INSTANT_QUICK_QUESTION_MAP: Record<string, InstantQuickQuestionKind> = {
  horarios: 'horarios',
  horario: 'horarios',
  'horarios de atencion': 'horarios',
  'horario de atencion': 'horarios',
  'cuales son sus horarios de atencion': 'horarios',
  'cuales son sus horarios': 'horarios',
  'cual es su horario': 'horarios',
  'que horario tienen': 'horarios',
  'que horarios tienen': 'horarios',
  'a que hora abren': 'horarios',
  'a que hora cierran': 'horarios',
  ubicacion: 'ubicacion',
  'ubicacion y maps': 'ubicacion',
  'donde estan ubicados': 'ubicacion',
  'donde estan': 'ubicacion',
  'donde se ubican': 'ubicacion',
  'donde se encuentran': 'ubicacion',
  'donde quedan': 'ubicacion',
  direccion: 'ubicacion',
  'como llegar': 'ubicacion',
  pagos: 'pagos',
  pago: 'pagos',
  'metodos de pago': 'pagos',
  'medios de pago': 'pagos',
  'formas de pago': 'pagos',
  'que metodos de pago aceptan': 'pagos',
  'que medios de pago aceptan': 'pagos',
  'que formas de pago aceptan': 'pagos',
  'como puedo pagar': 'pagos',
  'datos bancarios': 'pagos',
  'datos para transferencia': 'pagos',
  envios: 'envios',
  envio: 'envios',
  'envios y entrega': 'envios',
  'envios entrega': 'envios',
  'envios a domicilio': 'envios',
  'envio a domicilio': 'envios',
  'tienen envio a domicilio o como entregan': 'envios',
  'tienen envio': 'envios',
  'tienen envios': 'envios',
  'hacen envios': 'envios',
  'politica de envios': 'envios',
};

function detectInstantQuickQuestion(
  message: string,
  chipId?: string
): InstantQuickQuestionKind | null {
  if (
    chipId === 'horarios' ||
    chipId === 'ubicacion' ||
    chipId === 'pagos' ||
    chipId === 'envios'
  ) {
    return chipId;
  }
  const norm = normalizarTexto(message);
  if (!norm) return null;
  return INSTANT_QUICK_QUESTION_MAP[norm] ?? null;
}

const DIAS_SEMANA_SERVER: Record<number, string> = {
  0: 'Domingo',
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
};
const DIAS_ORDEN_SERVER = [1, 2, 3, 4, 5, 6, 0];

function formatHora12Server(hora24: string): string {
  const match = hora24.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return hora24;
  const h24 = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h24) || !Number.isFinite(m)) return hora24;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

function formatHorariosEstructuradosServer(raw: unknown): string[] {
  let list = raw;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list) as unknown;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list) || list.length === 0) return [];
  const byDay = new Map<number, { abierto: boolean; apertura: string; cierre: string }>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const dia = Number(rec.dia_semana);
    if (!Number.isInteger(dia) || dia < 0 || dia > 6) continue;
    byDay.set(dia, {
      abierto: Boolean(rec.abierto),
      apertura: typeof rec.apertura === 'string' ? rec.apertura : '09:00',
      cierre: typeof rec.cierre === 'string' ? rec.cierre : '19:00',
    });
  }
  if (byDay.size === 0) return [];
  return DIAS_ORDEN_SERVER.map((dia) => {
    const info = byDay.get(dia);
    const nombre = DIAS_SEMANA_SERVER[dia] ?? '';
    if (!info) return `${nombre}: Cerrado`;
    return info.abierto
      ? `${nombre}: ${formatHora12Server(info.apertura)} - ${formatHora12Server(info.cierre)}`
      : `${nombre}: Cerrado`;
  });
}

function buildInstantQuickReply(
  kind: InstantQuickQuestionKind,
  ctx: ChatXireContextInput
): string {
  const empresaNombre = ctx.empresaNombre?.trim() || 'nuestro negocio';
  const giroMaestro = parseGiroMaestroServer(ctx.giro_maestro, ctx.giro);
  const modulos = resolveModulosServer(ctx.modulos_activos, giroMaestro);
  const mediosPago = resolveMediosPagoServer(ctx.medios_pago_digitales);
  const asistente = ctx.asistente ?? {};
  const cobro = ctx.datosCobro ?? {};

  if (kind === 'horarios') {
    const colHorarios = ctx.horarios?.trim() || asistente.horarios?.trim() || '';
    const desgloseFromDb = formatHorariosEstructuradosServer(
      asistente.horarios_estructurados
    ).map((l) => `• ${l}`);
    const desgloseClient = Array.isArray(ctx.horarioEnVivo?.desgloseDias)
      ? ctx.horarioEnVivo.desgloseDias.map((d) => `• ${d.nombre}: ${d.textoHorario}`)
      : [];
    const desgloseServer =
      desgloseFromDb.length > 0 ? desgloseFromDb : desgloseClient;
    const liveCorto = ctx.horarioEnVivo?.mensajeCorto?.trim() || '';

    const parts: string[] = [];
    if (liveCorto) {
      parts.push(`🕒 ${liveCorto}`);
    } else {
      parts.push(`🕒 Horarios de atención de ${empresaNombre}:`);
    }
    if (colHorarios) {
      parts.push(colHorarios);
    }
    if (desgloseServer.length > 0) {
      parts.push(desgloseServer.join('\n'));
    } else if (!colHorarios) {
      parts.push(
        '• Lunes a Sábado: 09:00 AM - 07:00 PM\n• Domingo: Cerrado'
      );
    }
    return parts.join('\n\n');
  }

  if (kind === 'ubicacion') {
    const direccion = ctx.direccion?.trim() || ctx.ubicacion?.trim() || '';
    const mapsUrl = ctx.maps_url?.trim() || '';
    if (direccion || mapsUrl) {
      const lines = [`📍 Ubicación de ${empresaNombre}:`];
      if (direccion && !/^https?:\/\//i.test(direccion)) {
        lines.push(direccion);
      }
      const href = /^https?:\/\//i.test(mapsUrl)
        ? mapsUrl
        : /^https?:\/\//i.test(direccion)
          ? direccion
          : direccion
            ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion)}`
            : '';
      if (href) {
        lines.push(`🗺️ Google Maps: ${href}`);
      }
      return lines.join('\n\n');
    }
    return `Aún no tenemos una dirección registrada en línea para ${empresaNombre}.${
      ctx.whatsapp
        ? ` Escríbenos por WhatsApp (${ctx.whatsapp}) y te enviamos la ubicación al instante.`
        : ''
    }`;
  }

  if (kind === 'pagos') {
    const metodosActivos: string[] = [];
    if (ctx.metodos_pago?.trim()) {
      metodosActivos.push(ctx.metodos_pago.trim());
    } else {
      if (mediosPago.efectivo) metodosActivos.push('Efectivo');
      if (mediosPago.transferencia_spei) {
        metodosActivos.push('Transferencia bancaria (SPEI)');
      }
      if (mediosPago.tarjeta) metodosActivos.push('Tarjeta (débito/crédito)');
      if (mediosPago.billetera_digital) {
        metodosActivos.push('Billetera digital / CoDi');
      }
      if (metodosActivos.length === 0) {
        metodosActivos.push('Efectivo', 'Transferencia bancaria (SPEI)');
      }
    }

    const lines = [`💳 Métodos de pago en ${empresaNombre}: ${metodosActivos.join(', ')}.`];
    const bankParts: string[] = [];
    if (ctx.datos_transferencia?.trim()) {
      bankParts.push(ctx.datos_transferencia.trim());
    }
    if (mediosPago.detalle_cuenta) {
      bankParts.push(mediosPago.detalle_cuenta);
    }
    if (cobro.banco) bankParts.push(`Banco: ${cobro.banco}`);
    if (cobro.titular) bankParts.push(`Titular: ${cobro.titular}`);
    if (cobro.clabe) bankParts.push(`CLABE: ${cobro.clabe}`);

    if (bankParts.length > 0) {
      lines.push(`🏦 Datos para transferencia:\n${bankParts.map((p) => `• ${p}`).join('\n')}`);
    }
    return lines.join('\n\n');
  }

  // kind === 'envios'
  const politica =
    ctx.politica_envios?.trim() || asistente.detalles_envio?.trim() || '';
  const tieneEnvio = Boolean(asistente.tiene_envio || modulos.delivery_envios);
  if (tieneEnvio) {
    return politica
      ? `🚚 ¡Sí! Contamos con envío a domicilio (delivery) y recolección en mostrador.\n\n${politica}`
      : '🚚 ¡Sí! Contamos con servicio de envío a domicilio (delivery) y también puedes pasar a recoger en mostrador.';
  }
  return politica
    ? `🏬 Por ahora las entregas son directamente en sucursal/mostrador.\n\nℹ️ ${politica}`
    : '🏬 Por ahora realizamos entregas directamente en nuestra sucursal/mostrador.';
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    sendJson(res, 405, { ok: false, error: 'Método no permitido. Usa POST.' });
    return;
  }

  let body: ChatXireRequestBody;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { ok: false, error: 'Cuerpo JSON inválido.' });
    return;
  }

  const mode = body.mode === 'generar_prompt' ? 'generar_prompt' : 'chat';
  const rawContext = body.context ?? {};
  const supabaseCtx = createServerSupabaseClient();

  try {
    // Respuesta instantánea (0 tokens) para botones rápidos de información del negocio
    if (mode === 'chat') {
      const { contents: preContents, latestUserMessage } =
        buildConversationContents(body);
      const instantKind = detectInstantQuickQuestion(
        latestUserMessage,
        body.chipId
      );

      if (instantKind && (preContents.length > 0 || body.chipId)) {
        const empresaCtx = await hydrateContextFromSupabase(
          supabaseCtx?.client ?? null,
          rawContext,
          body.empresaId,
          body.slug,
          mode,
          { skipCatalogo: true }
        );
        const instantReply = buildInstantQuickReply(instantKind, empresaCtx);
        sendJson(res, 200, {
          ok: true,
          mode: 'chat',
          reply: instantReply,
          action: null,
          serverActionExecuted: false,
          instant: true,
          model: 'instant-0-tokens',
        });
        return;
      }
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      console.error('[chat] process.env.GEMINI_API_KEY no está configurada.');
      sendJson(res, 503, {
        ok: false,
        error:
          'El asistente no está disponible en este momento. Contáctanos directo por WhatsApp.',
      });
      return;
    }

    const context = await hydrateContextFromSupabase(
      supabaseCtx?.client ?? null,
      rawContext,
      body.empresaId,
      body.slug,
      mode
    );

    if (mode === 'generar_prompt') {
      const systemInstruction = buildGeneratePromptSystemInstruction();
      const facts = buildBusinessFactsBlock(context);
      const notaPrevia = context.asistente?.prompt_negocio?.trim();

      const userPrompt = [
        'Redacta en 1 párrafo estructurado el prompt de entrenamiento ideal para este negocio:',
        '',
        facts,
        notaPrevia
          ? `\nNotas o borrador actual escrito por el dueño (mejóralo e intégralo sin perder sus datos):\n${notaPrevia}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const result = await callGeminiApi(
        apiKey,
        systemInstruction,
        [{ role: 'user', parts: [{ text: userPrompt }] }],
        { maxOutputTokens: 750 }
      );

      sendJson(res, 200, {
        ok: true,
        mode: 'generar_prompt',
        prompt: result.text.replace(/\s*\n+\s*/g, ' ').trim(),
        model: result.model,
      });
      return;
    }

    const { contents, conversationText, latestUserMessage } =
      buildConversationContents(body);
    if (contents.length === 0) {
      sendJson(res, 400, {
        ok: false,
        error: 'Se requiere al menos un mensaje de usuario.',
      });
      return;
    }

    const systemInstruction = buildChatSystemInstruction(
      context,
      conversationText,
      latestUserMessage
    );

    const firstTurn = await callGeminiApi(apiKey, systemInstruction, contents, {
      maxOutputTokens: 850,
      tools: [CREAR_PEDIDO_TOOL],
    });

    // Caso 1: Gemini invocó la función estructurada `crear_pedido`
    if (firstTurn.functionCall?.name === 'crear_pedido') {
      const orderAction = parseCrearPedidoArgs(
        firstTurn.functionCall.args,
        context.catalogo ?? []
      );
      const execResult = await ejecutarCrearPedidoEnSupabase(
        supabaseCtx,
        context,
        orderAction
      );

      let finalReplyText = firstTurn.text;
      if (execResult.executed && execResult.ordenConfirmada) {
        finalReplyText = buildOrderConfirmationText(
          context,
          execResult.ordenConfirmada,
          execResult.dbMetodo
        );
      } else if (!finalReplyText) {
        finalReplyText =
          '¡Gracias por confirmar! Estoy registrando tu pedido en este momento.';
      }

      sendJson(res, 200, {
        ok: true,
        mode: 'chat',
        reply: finalReplyText,
        action: orderAction,
        serverActionExecuted: execResult.executed,
        folio: execResult.folio ?? null,
        ordenId: execResult.ordenId ?? null,
        ordenConfirmada: execResult.ordenConfirmada ?? null,
        ...(execResult.error ? { actionWarning: execResult.error } : {}),
        model: firstTurn.model,
      });
      return;
    }

    // Caso 2: Texto normal o `<XIRE_ACTION>` legacy/cita/prospecto
    const { reply, action } = parseXireAction(firstTurn.text);

    if (action?.tipo === 'ORDEN') {
      const execResult = await ejecutarCrearPedidoEnSupabase(
        supabaseCtx,
        context,
        action
      );
      const finalReply =
        execResult.executed && execResult.ordenConfirmada
          ? buildOrderConfirmationText(
              context,
              execResult.ordenConfirmada,
              execResult.dbMetodo
            )
          : reply;
      sendJson(res, 200, {
        ok: true,
        mode: 'chat',
        reply: finalReply,
        action,
        serverActionExecuted: execResult.executed,
        folio: execResult.folio ?? null,
        ordenId: execResult.ordenId ?? null,
        ordenConfirmada: execResult.ordenConfirmada ?? null,
        ...(execResult.error ? { actionWarning: execResult.error } : {}),
        model: firstTurn.model,
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      mode: 'chat',
      reply,
      action,
      serverActionExecuted: false,
      model: firstTurn.model,
    });
  } catch (err) {
    const rawMsg =
      err instanceof Error ? err.message : 'Error consultando Gemini.';
    const msg = sanitizeErrorText(rawMsg);
    const isQuota = err instanceof GeminiUpstreamError && err.code === 'QUOTA';
    const statusCode = isQuota ? 429 : 503;

    console.error('[chat] Error al procesar la petición:', msg);
    sendJson(res, statusCode, {
      ok: false,
      mode,
      reply: null,
      action: null,
      prompt: null,
      error: isQuota
        ? 'En este momento estamos recibiendo muchas consultas. Por favor intenta de nuevo en unos segundos o envíanos tu pedido directo por WhatsApp.'
        : 'El asistente no está disponible momentáneamente. Por favor envíanos tu pedido o consulta directo por WhatsApp.',
    });
  }
}
