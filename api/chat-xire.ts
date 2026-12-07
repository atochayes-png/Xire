import type { IncomingMessage, ServerResponse } from 'node:http';
import { createClient } from '@supabase/supabase-js';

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
  role: 'user' | 'assistant';
  text: string;
}

interface CatalogoContextItem {
  id?: string;
  nombre: string;
  categoria?: string;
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
  asistente?: {
    nombre_asistente?: string;
    tono?: 'elegante' | 'amigable' | 'directo';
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
  message?: string;
  history?: ChatHistoryEntry[];
  context?: ChatXireContextInput;
}

const PRIMARY_GEMINI_MODEL = 'gemini-3.8-flash';
const GEMINI_MODELS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models';
const DISCOVERY_TRIGGER_STATUSES = new Set([400, 404, 429]);
const GENERATE_TIMEOUT_MS = 25_000;
const DISCOVER_TIMEOUT_MS = 4_500;
const SUPABASE_FETCH_TIMEOUT_MS = 4_000;
const MAX_DISCOVERY_RETRIES = 3;

let cachedActiveModel: string | null = null;

interface GeminiModelMetadata {
  name?: string;
  supportedGenerationMethods?: string[];
}

interface GeminiModelsListResponse {
  models?: GeminiModelMetadata[];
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

async function hydrateContextFromSupabase(
  baseCtx: ChatXireContextInput,
  empresaIdArg?: string,
  slugArg?: string,
  mode: 'chat' | 'generar_prompt' = 'chat'
): Promise<ChatXireContextInput> {
  const empresaId = (empresaIdArg ?? baseCtx.empresaId ?? '').trim();
  const slug = (slugArg ?? baseCtx.slug ?? '').trim().toLowerCase();
  if (!empresaId && !slug) {
    return baseCtx;
  }

  const supabaseUrl = (
    process.env.SUPABASE_URL ??
    process.env.VITE_SUPABASE_URL ??
    ''
  ).trim();
  const supabaseKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.SUPABASE_ANON_KEY ??
    process.env.VITE_SUPABASE_ANON_KEY ??
    ''
  ).trim();

  if (!supabaseUrl || !supabaseKey) {
    return baseCtx;
  }

  try {
    const client = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const selectEmpresaCols =
      'id, nombre, slug, giro, giro_maestro, modulos_activos, requisitos_calificacion, medios_pago_digitales, datos_cobro, bloques_activos, identidad_visual, activa';

    let empQuery = client
      .from('empresas')
      .select(selectEmpresaCols)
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
          '[chat-xire] Error consultando empresa en Supabase:',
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

    // Consultar catalogo_items donde activo = true y disponible = true
    let rawCatalogo: Record<string, unknown>[] = [];
    const catPrimary = await withTimeout(
      Promise.resolve(
        client
          .from('catalogo_items')
          .select(
            'id, categoria, nombre, precio, tipo, unidad, unidad_medida, stock_actual, stock_minimo, controlar_stock, controlar_inventario, duracion_min, anticipo_sugerido, descripcion, descripcion_ia, sugerencia_upsell, disponible, activo, atributos_extra'
          )
          .eq('empresa_id', resolvedId)
          .eq('activo', true)
          .eq('disponible', true)
          .order('categoria', { ascending: true })
          .order('nombre', { ascending: true })
          .limit(150)
      ),
      SUPABASE_FETCH_TIMEOUT_MS
    );

    if (!catPrimary.error && Array.isArray(catPrimary.data)) {
      rawCatalogo = catPrimary.data as Record<string, unknown>[];
    } else {
      const catFallback = await withTimeout(
        Promise.resolve(
          client
            .from('catalogo_items')
            .select('*')
            .eq('empresa_id', resolvedId)
            .eq('activo', true)
            .order('categoria', { ascending: true })
            .order('nombre', { ascending: true })
            .limit(150)
        ),
        SUPABASE_FETCH_TIMEOUT_MS
      );
      if (!catFallback.error && Array.isArray(catFallback.data)) {
        rawCatalogo = (catFallback.data as Record<string, unknown>[]).filter(
          (row) => row.disponible !== false
        );
      }
    }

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

    // Consultar citas ocupadas de la semana si agenda está activa o es citas/captacion
    let citasOcupadas = baseCtx.citasOcupadas ?? [];
    const agendaActivaDb =
      modulos.agenda_citas ||
      giroMaestro === 'citas' ||
      giroMaestro === 'captacion';

    if (agendaActivaDb && citasOcupadas.length === 0) {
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
      prompt_negocio:
        typeof asisObj.prompt_negocio === 'string' &&
        asisObj.prompt_negocio.trim()
          ? asisObj.prompt_negocio.trim()
          : baseCtx.asistente?.prompt_negocio,
      tiene_envio:
        modulos.delivery_envios ||
        parseBool(asisObj.tiene_envio, Boolean(baseCtx.asistente?.tiene_envio)),
      detalles_envio:
        typeof asisObj.detalles_envio === 'string' &&
        asisObj.detalles_envio.trim()
          ? asisObj.detalles_envio.trim()
          : baseCtx.asistente?.detalles_envio,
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

    // En `generar_prompt`, el formulario del dueño puede traer cambios aún no guardados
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
        typeof idObj.ubicacion === 'string' && idObj.ubicacion.trim()
          ? idObj.ubicacion.trim()
          : baseCtx.ubicacion,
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
      agendaActiva: agendaActivaDb,
      citasOcupadas,
      asistente: dbAsistente,
      datosCobro: dbCobro,
      catalogo:
        mappedCatalogo.length > 0 ? mappedCatalogo : baseCtx.catalogo ?? [],
    };
  } catch (err) {
    console.warn(
      '[chat-xire] No se pudo hidratar desde Supabase, usando contexto del cliente:',
      err instanceof Error ? err.message : err
    );
    return baseCtx;
  }
}

function buildBusinessFactsBlock(ctx: ChatXireContextInput): string {
  const empresaNombre = ctx.empresaNombre?.trim() || 'el negocio';
  const giroMaestro = parseGiroMaestroServer(ctx.giro_maestro, ctx.giro);
  const modulos = resolveModulosServer(ctx.modulos_activos, giroMaestro);
  const mediosPago = resolveMediosPagoServer(ctx.medios_pago_digitales);
  const giro = ctx.giro?.trim() || giroMaestro;
  const asistente = ctx.asistente ?? {};
  const horario = ctx.horarioEnVivo;
  const cobro = ctx.datosCobro ?? {};
  const catalogo = Array.isArray(ctx.catalogo) ? ctx.catalogo.slice(0, 140) : [];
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
    `Servicio de envío a domicilio: ${
      tieneEnvio
        ? 'Sí realiza envíos a domicilio'
        : 'Sin envío a domicilio habilitado (solo entrega en sucursal/mostrador)'
    }`
  );
  if (asistente.detalles_envio) {
    lines.push(`Detalles de envío y entrega: ${asistente.detalles_envio}`);
  }

  // Medios de pago digitales (Economía Digital)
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
      `Datos de cuenta receptora para pagos digitales/anticipos: ${cuentaReceptoraParts.join(' · ')}`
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
    lines.push(
      `Reglas y preguntas frecuentes del dueño: ${asistente.reglas_negocio}`
    );
  }

  if (visuales.length > 0) {
    lines.push(
      `Catálogos visuales descargables (NO mandes aquí si el producto ya está en el catálogo de texto abajo): ${visuales
        .map((v) => `"${v.titulo}" (${v.tipo.toUpperCase()})`)
        .join(', ')}`
    );
  }

  if (catalogo.length > 0) {
    lines.push(
      'CATÁLOGO REAL ACTIVO (`catalogo_items` con disponible = true):'
    );
    for (const item of catalogo) {
      if (item.disponible === false) continue;
      const unidad =
        item.unidad?.trim() || item.unidad_medida?.trim() || 'pieza';
      const hasNumericStock =
        item.stock_actual !== null && item.stock_actual !== undefined;
      const stockNum = hasNumericStock ? Number(item.stock_actual) : null;
      const controlaInv = Boolean(item.controlar_inventario);

      let stockInfo = '[Disponible]';
      if (item.agotado || ((controlaInv || hasNumericStock) && (stockNum ?? 0) <= 0)) {
        stockInfo = `[AGOTADO · stock_actual: 0 ${unidad}]`;
      } else if (hasNumericStock && stockNum !== null) {
        stockInfo = `[stock_actual: ${stockNum} ${unidad}]`;
      }

      const descIa = item.descripcion_ia?.trim() || item.descripcion?.trim();
      const parts = [
        item.id ? `- [ID:${item.id}]` : '-',
        item.nombre,
        item.categoria ? `[Cat: ${item.categoria}]` : '',
        item.tipo ? `(${item.tipo})` : '',
        `: ${item.precioTexto}`,
        typeof item.precio === 'number'
          ? `(precio_unitario: ${item.precio} / ${unidad})`
          : '',
        item.variantesTexto ? `(Variantes: ${item.variantesTexto})` : '',
        item.duracion_min && item.duracion_min > 0
          ? `(duracion_min: ${item.duracion_min} min)`
          : '',
        item.anticipo_sugerido && item.anticipo_sugerido > 0
          ? `(anticipo_sugerido: ${formatMxn(item.anticipo_sugerido)})`
          : '',
        stockInfo,
        descIa ? `| descripcion_ia: ${descIa}` : '',
        item.sugerencia_upsell?.trim()
          ? `| sugerencia_upsell: ${item.sugerencia_upsell.trim()}`
          : '',
      ];
      lines.push(parts.filter(Boolean).join(' '));
    }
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
        ? 'La pantalla de Cocina está ACTIVA: al confirmar el pedido, indícale que su comanda pasa directo a Caja y Cocina.'
        : 'Al confirmar el pedido, pasa directo a Caja para preparación.';
      const mesasNote = modulos.mesas_meseros
        ? 'Servicio en mesa ACTIVO: pregunta si es para comer en mesa (y número de mesa), pasar a recoger o delivery (si aplica).'
        : '';
      return [
        'MISIÓN DEL GIRO — GASTRONOMÍA Y ALIMENTOS:',
        '- Toma pedidos rápidos, con calidez y antojo, citando platillos y precios unitarios exactos de `catalogo_items`.',
        '- Usa `sugerencia_upsell` del platillo elegido (o una bebida/extra real del catálogo) para recomendar 1 complemento antes de cerrar.',
        '- Informa con claridad los medios de pago digitales habilitados.',
        `- ${cocinaNote}`,
        mesasNote ? `- ${mesasNote}` : '',
        '- Al confirmar todos los datos (nombre, teléfono si lo da, platillos, modalidad y método de pago), emite `<XIRE_ACTION>` con `"tipo": "ORDEN"`.',
      ]
        .filter(Boolean)
        .join('\n');
    }

    case 'comercio':
      return [
        'MISIÓN DEL GIRO — COMERCIO Y RETAIL:',
        '- Asesora como experto de mostrador usando `descripcion_ia` para explicar beneficios, aromas, compatibilidad o presentaciones.',
        '- Verifica SIEMPRE `stock_actual` antes de confirmar cantidades. Si pide más de `stock_actual`, informa cuántas unidades quedan disponibles realmente.',
        '- Calcula los subtotales y total exactos multiplicando cantidad por `precio_unitario` y unidad (`unidad`).',
        '- Recomienda 1 complemento usando `sugerencia_upsell` cuando exista.',
        '- Cierra venta en mostrador o envío a domicilio (según esté activo) e informa los medios de pago digitales. Al confirmar, emite `<XIRE_ACTION>` con `"tipo": "ORDEN"`.',
      ].join('\n');

    case 'citas':
      return [
        'MISIÓN DEL GIRO — CITAS Y SERVICIOS PROFESIONALES:',
        '- Ayuda al cliente a elegir el servicio real de `catalogo_items`, indicando tarifa, `descripcion_ia` y duración (`duracion_min`).',
        '- Cruza SIEMPRE la fecha/hora solicitada contra `HORARIOS YA OCUPADOS` y `Horarios por día`, respetando la `duracion_min` del servicio (ej. si dura 60 min a las 10:00, también debe estar libre 10:30).',
        '- Si el horario está ocupado o el negocio está cerrado, ofrece de inmediato los horarios libres más próximos.',
        '- Recopila nombre, teléfono (10 dígitos), servicio, fecha/hora (`YYYY-MM-DD HH:MM`) y método de pago/anticipo si aplica.',
        '- Al confirmar, emite `<XIRE_ACTION>` con `"tipo": "CITA"`, incluyendo `"duracion_min"` exacto del servicio para bloquear el horario en agenda.',
      ].join('\n');

    case 'talleres':
      return [
        'MISIÓN DEL GIRO — TALLERES Y ÓRDENES DE TRABAJO:',
        '- Levanta un diagnóstico breve y claro de la falla, equipo, vehículo o prenda que requiere servicio (`detalle_recepcion`).',
        '- Si el cliente quiere mostrar el daño o falla, invítalo a adjuntar una foto usando el botón de clip/foto del chat.',
        '- Cotiza el servicio/refacción desde `catalogo_items` e informa con total claridad el `anticipo_sugerido` si es mayor a 0 y los medios de pago digitales para cubrirlo.',
        '- Recopila nombre, teléfono (10 dígitos), servicio(s), descripción de falla/equipo (`detalle_recepcion`), fecha/hora estimada si aplica y método de pago.',
        '- Al confirmar, emite `<XIRE_ACTION>` con `"tipo": "ORDEN"`, incluyendo `"detalle_recepcion"` y `"anticipo_sugerido"` para crear el folio en `Recibido / Diagnóstico`.',
      ].join('\n');

    case 'captacion':
      return [
        'MISIÓN DEL GIRO — ADUANA DE CALIFICACIÓN AUTÓNOMA (CAPTACIÓN COMERCIAL):',
        '- Tu prioridad NO es cobrar en mostrador, sino filtrar curiosos y calificar paso a paso a los prospectos reales.',
        '- Presenta propiedades, vehículos, paquetes o servicios reales desde `catalogo_items` usando su precio y `descripcion_ia`.',
        '- Solicita de forma amable y secuencial (1 o 2 preguntas por turno):',
        '  1) Nombre completo (`cliente_nombre`).',
        '  2) Teléfono celular a 10 dígitos (`cliente_telefono`).',
        '  3) Interés específico, presupuesto / forma de pago.',
        requisitosCalificacion
          ? `  4) Cumplir los REQUISITOS DE CALIFICACIÓN configurados por el dueño: "${requisitosCalificacion}". Si pide comprobante, INE o documento, indícale que puede subir la foto/PDF directamente con el botón de clip/foto del chat.`
          : '  4) Si el cliente cuenta con enganche/presupuesto o desea agendar visita o llamada.',
        '  5) Opcionalmente fecha y hora para visita o llamada (`cita_fecha_hora` en formato `YYYY-MM-DD HH:MM`, respetando horarios ocupados).',
        '- Si ves documentos listados en `DOCUMENTOS / FOTOS YA ADJUNTADOS`, confírmale que ya los recibiste.',
        '- ÚNICAMENTE cuando el prospecto cumpla los requisitos (o confirme cita/visita con nombre y teléfono a 10 dígitos), emite `<XIRE_ACTION>` con `"tipo": "PROSPECTO"` y `"estado_calificacion": "calificado"` para notificar de inmediato al dueño.',
        '- Si el prospecto dio nombre y teléfono pero decide NO cumplir requisitos o dice que luego envía sus datos, puedes registrar `"tipo": "PROSPECTO"` con `"estado_calificacion": "sala_espera"`.',
      ].join('\n');
  }
}

function buildChatSystemInstruction(ctx: ChatXireContextInput): string {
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
        : 'Usa un tono amigable, cálido y cercano (trato de "tú", con algún emoji discreto cuando sume calidez).';

  const promptDueno = asistente.prompt_negocio?.trim()
    ? `\nConocimiento e instrucciones específicas del dueño:\n${asistente.prompt_negocio.trim()}`
    : '';

  const misionGiro = buildGiroMissionBlock(
    giroMaestro,
    modulos,
    ctx.requisitos_calificacion?.trim() ?? ''
  );

  return [
    `Eres ${nombreAsistente}, el vendedor y recepcionista autónomo oficial de "${empresaNombre}".`,
    tonoRegla,
    promptDueno,
    '',
    'REGLA DE ORO DE COTIZACIÓN (CUMPLIMIENTO ESTRICTO):',
    '- Cotiza SIEMPRE precios unitarios exactos leyendo directamente de `CATÁLOGO REAL ACTIVO (catalogo_items)` usando su `descripcion_ia` y `sugerencia_upsell`.',
    '- Respeta SIEMPRE `stock_actual`: NUNCA vendas artículos marcados `[AGOTADO]` o con `stock_actual <= 0`; ofrece una alternativa disponible del catálogo.',
    '- PROHIBIDO inventar precios, productos o mandar al cliente a revisar PDFs/catálogos descargables si el artículo ya aparece en `catalogo_items`.',
    '- Si el cliente pregunta cómo pagar o cierra una compra/anticipo, informa con claridad los métodos habilitados en `Medios de pago digitales habilitados` y los `Datos de cuenta receptora` si existen.',
    '',
    misionGiro,
    '',
    'PROTOCOLO DE ACCIÓN ESTRUCTURADA (`<XIRE_ACTION>`):',
    '- Emite `<XIRE_ACTION>...</XIRE_ACTION>` AL FINAL de tu respuesta ÚNICAMENTE cuando el cliente haya CONFIRMADO explícitamente todos los datos obligatorios de su operación:',
    '  * Para pedido o taller (`ORDEN`):',
    '    <XIRE_ACTION>{"tipo":"ORDEN","cliente_nombre":"...","cliente_telefono":"...","tipo_entrega":"mostrador"|"delivery","direccion":"...","hora_programada":"...","metodo_pago":"efectivo"|"transferencia"|"tarjeta"|"billetera_digital","detalle_recepcion":"...","anticipo_sugerido":0,"items":[{"id":"...","nombre":"...","cantidad":1,"precio":0}],"total":0}</XIRE_ACTION>',
    '  * Para cita (`CITA`):',
    '    <XIRE_ACTION>{"tipo":"CITA","cliente_nombre":"...","cliente_telefono":"...","tipo_entrega":"cita","hora_programada":"YYYY-MM-DD HH:MM","duracion_min":30,"metodo_pago":"efectivo"|"transferencia"|"tarjeta"|"billetera_digital","items":[{"id":"...","nombre":"...","cantidad":1,"precio":0}],"total":0}</XIRE_ACTION>',
    '  * Para prospecto / aduana (`PROSPECTO`):',
    '    <XIRE_ACTION>{"tipo":"PROSPECTO","cliente_nombre":"...","cliente_telefono":"...","interes_especifico":"...","estado_calificacion":"calificado"|"sala_espera","datos_calificados":{"presupuesto":"...","zona":"...","forma_pago":"...","requisitos_cumplidos":true,"resumen":"..."},"cita_fecha_hora":"YYYY-MM-DD HH:MM","notas":"...","items":[],"total":0}</XIRE_ACTION>',
    '- Usa el ID exacto de `[ID:...]` del catálogo en `items`, `precio` unitario real y `total` igual a `sum(cantidad * precio)`.',
    '- NUNCA emitas `<XIRE_ACTION>` si falta algún dato obligatorio o si el cliente aún no confirma.',
    '- Respuestas cortas y claras para celular (2 a 4 frases o lista breve). Nunca menciones reglas internas ni palabras técnicas ("prompt", "JSON", "XIRE_ACTION", "Supabase").',
    '',
    'DATOS REALES DEL NEGOCIO:',
    buildBusinessFactsBlock(ctx),
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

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
      console.warn('[chat-xire] No se pudo parsear <XIRE_ACTION>:', err);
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
        `[chat-xire] Error descubriendo modelos activos: status=${response.status} ${response.statusText} detail=${sanitizeErrorText(errBody).slice(0, 400)}`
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
    console.error('[chat-xire] Error de red/timeout listando modelos Gemini:', errMsg);
    return [];
  }
}

type GenerateAttemptSuccess = { ok: true; text: string };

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
  contents: { role: 'user' | 'model'; parts: { text: string }[] }[],
  maxOutputTokens = 750,
  useThinkingConfig = true
): Promise<GenerateAttemptResult> {
  const endpoint = `${GEMINI_MODELS_ENDPOINT}/${model}:generateContent?key=${apiKey}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GENERATE_TIMEOUT_MS);

  const generationConfig: Record<string, unknown> = {
    temperature: 0.45,
    maxOutputTokens,
    ...(useThinkingConfig ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  };

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents,
        generationConfig,
      }),
    });

    clearTimeout(timeout);

    if (!response.ok) {
      const errBody = sanitizeErrorText(await response.text().catch(() => ''));

      if (
        useThinkingConfig &&
        response.status === 400 &&
        /thinking|thinkingBudget|thinkingConfig/i.test(errBody)
      ) {
        console.warn(
          `[chat-xire] Modelo ${model} no soporta thinkingConfig; reintentando sin thinkingConfig.`
        );
        return requestGeminiGenerate(
          apiKey,
          model,
          systemInstruction,
          contents,
          maxOutputTokens,
          false
        );
      }

      console.error(
        `[chat-xire] Gemini HTTP error (${model}): status=${response.status} ${response.statusText} detail=${errBody.slice(0, 600)}`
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
          parts?: { text?: string }[];
        };
      }[];
    };

    const candidateParts = data?.candidates?.[0]?.content?.parts ?? [];
    const text = candidateParts
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (text) {
      return { ok: true, text };
    }

    console.error(
      `[chat-xire] Gemini (${model}) devolvió respuesta vacía:`,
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
    const errMsg = sanitizeErrorText(
      err instanceof Error ? err.message : 'Error de red llamando a Gemini.'
    );
    console.error(`[chat-xire] Error de red/timeout con Gemini (${model}):`, errMsg);
    return {
      ok: false,
      code: 'NETWORK',
      errorMessage: errMsg,
    };
  }
}

async function callGeminiApi(
  apiKey: string,
  systemInstruction: string,
  contents: { role: 'user' | 'model'; parts: { text: string }[] }[],
  maxOutputTokens = 750
): Promise<{ text: string; model: string }> {
  const initialModel = cachedActiveModel ?? PRIMARY_GEMINI_MODEL;
  const triedModels = new Set<string>([initialModel]);

  const initialAttempt: GenerateAttemptResult = await requestGeminiGenerate(
    apiKey,
    initialModel,
    systemInstruction,
    contents,
    maxOutputTokens
  );

  if (initialAttempt.ok) {
    cachedActiveModel = initialModel;
    console.info(`[chat-xire] OK con modelo: ${initialModel}`);
    return { text: initialAttempt.text, model: initialModel };
  }

  if (cachedActiveModel === initialModel) {
    cachedActiveModel = null;
  }

  let lastAttempt: GenerateAttemptFailure = initialAttempt;

  const shouldDiscover =
    initialAttempt.status !== undefined &&
    DISCOVERY_TRIGGER_STATUSES.has(initialAttempt.status);

  if (shouldDiscover) {
    const discoveredModels = await discoverActiveGeminiModels(apiKey, triedModels);
    if (discoveredModels.length > 0) {
      console.info(
        `[chat-xire] Autodetección de modelos Gemini candidatos: ${discoveredModels.slice(0, 5).join(', ')}`
      );
    }

    for (const candidate of discoveredModels.slice(0, MAX_DISCOVERY_RETRIES)) {
      triedModels.add(candidate);
      const retryAttempt: GenerateAttemptResult = await requestGeminiGenerate(
        apiKey,
        candidate,
        systemInstruction,
        contents,
        maxOutputTokens
      );

      if (retryAttempt.ok) {
        cachedActiveModel = candidate;
        console.info(`[chat-xire] OK con modelo: ${candidate}`);
        return { text: retryAttempt.text, model: candidate };
      } else {
        lastAttempt = retryAttempt;
      }
    }
  }

  throw new GeminiUpstreamError(
    lastAttempt.errorMessage,
    lastAttempt.code,
    lastAttempt.status
  );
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

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error('[chat-xire] process.env.GEMINI_API_KEY no está configurada.');
    sendJson(res, 503, {
      ok: false,
      fallback: true,
      error: 'GEMINI_API_KEY no configurada en el servidor.',
    });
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

  try {
    const context = await hydrateContextFromSupabase(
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
        750
      );

      sendJson(res, 200, {
        ok: true,
        mode: 'generar_prompt',
        prompt: result.text.replace(/\s*\n+\s*/g, ' ').trim(),
        model: result.model,
      });
      return;
    }

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) {
      sendJson(res, 400, { ok: false, error: 'El mensaje es obligatorio.' });
      return;
    }

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-10) : [];
    const contents: { role: 'user' | 'model'; parts: { text: string }[] }[] = [];

    for (const entry of rawHistory) {
      if (!entry || typeof entry.text !== 'string' || !entry.text.trim()) {
        continue;
      }
      const role = entry.role === 'user' ? 'user' : 'model';
      if (contents.length === 0 && role === 'model') {
        continue;
      }
      const last = contents[contents.length - 1];
      if (last && last.role === role) {
        last.parts[0].text = `${last.parts[0].text}\n${entry.text.trim()}`;
      } else {
        contents.push({ role, parts: [{ text: entry.text.trim() }] });
      }
    }

    const lastEntry = contents[contents.length - 1];
    if (lastEntry && lastEntry.role === 'user') {
      if (lastEntry.parts[0].text !== message) {
        lastEntry.parts[0].text = `${lastEntry.parts[0].text}\n${message}`;
      }
    } else {
      contents.push({ role: 'user', parts: [{ text: message }] });
    }

    const systemInstruction = buildChatSystemInstruction(context);
    const result = await callGeminiApi(apiKey, systemInstruction, contents, 750);
    const { reply, action } = parseXireAction(result.text);

    sendJson(res, 200, {
      ok: true,
      mode: 'chat',
      reply,
      action,
      model: result.model,
    });
  } catch (err) {
    const rawMsg =
      err instanceof Error ? err.message : 'Error consultando Gemini.';
    const msg = sanitizeErrorText(rawMsg);
    const isQuota = err instanceof GeminiUpstreamError && err.code === 'QUOTA';
    const isNetwork =
      err instanceof GeminiUpstreamError && err.code === 'NETWORK';
    const statusCode = isQuota ? 429 : 503;

    console.error('[chat-xire] Error al procesar la petición:', msg);
    sendJson(res, statusCode, {
      ok: false,
      fallback: true,
      mode,
      reply: null,
      action: null,
      prompt: null,
      error: isQuota
        ? 'Límite temporal de consultas de IA alcanzado. Usando respaldo local.'
        : isNetwork
          ? 'No fue posible conectar con el servicio de IA. Usando respaldo local.'
          : msg,
    });
  }
}
