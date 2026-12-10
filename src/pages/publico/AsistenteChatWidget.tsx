import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  Bot,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileImage,
  FileText,
  Flame,
  Landmark,
  Loader2,
  MapPin,
  MessageCircle,
  Paperclip,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  MediosPagoDigitales,
  ModulosActivos,
} from '@/config/girosConfig';
import {
  buildAsistenteWhatsAppUrl,
  buildChatXireContextPayload,
  buildSaludoInicialAsistente,
  detectarAdjuntosAsistente,
  generarRespuestaAsistente,
  getQuickChipsForGiro,
  normalizarTextoAsistente,
  type AsistenteChipId,
  type AsistenteContext,
  type AsistenteOrdenConfirmada,
  type AsistenteReply,
  type XireActionPayload,
} from '@/lib/asistente';
import {
  DEFAULT_ASISTENTE_NOMBRE,
  DEFAULT_ENTRENAMIENTO_ASISTENTE,
  XIRE_MEDIA_BUCKET,
  type DatosCobroParsed,
  type IdentidadVisualParsed,
} from '@/lib/branding';
import { getPrecioYVariantesItem } from '@/lib/catalogo';
import {
  fechaLocalHoyInput,
  formatearFechaCorta,
  formatearMonedaMXN,
  generarFolioTicket,
} from '@/lib/format';
import {
  formatearHora12,
  generarFolioCita,
  hora24AMinutos,
  obtenerEstadoHorarioEnVivo,
} from '@/lib/horarios';
import { extraerDiezDigitosMX } from '@/lib/phone';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  CatalogoItem,
  CatalogoVisualTipo,
  DocumentoProspecto,
  GiroMaestro,
  Json,
  MetodoPago,
  OrdenItemDetalle,
} from '@/types/database';

interface AsistenteChatWidgetProps {
  empresaId: string;
  slug?: string;
  empresaNombre: string;
  empresaGiro?: string | null;
  giroMaestro: GiroMaestro;
  modulosActivos: ModulosActivos;
  requisitosCalificacion?: string;
  mediosPago: MediosPagoDigitales;
  identidad: IdentidadVisualParsed;
  datosCobro: DatosCobroParsed;
  catalogo: CatalogoItem[];
  agendaActiva?: boolean;
  hasStickyCartBar: boolean;
  hiddenByModal?: boolean;
  openTrigger?: { seq: number; prefillQuery?: string } | null;
  onCatalogRefresh?: () => Promise<void>;
}

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  reply?: AsistenteReply;
  adjunto?: DocumentoProspecto;
}

const STATIC_INFO_CHIP_IDS = new Set<AsistenteChipId>([
  'horarios',
  'ubicacion',
  'pagos',
  'envios',
]);
const CHAT_FETCH_TIMEOUT_MS = 29_000;

function buildDownloadHref(
  url: string,
  titulo: string,
  tipo: CatalogoVisualTipo
): string {
  const ext =
    tipo === 'pdf'
      ? 'pdf'
      : url.split('.').pop()?.split(/[?#]/)[0] || 'jpg';
  const safeBase =
    titulo
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'catalogo';
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}download=${encodeURIComponent(`${safeBase}.${ext}`)}`;
}

function normalizarMetodoPagoAction(raw?: string): {
  dbMetodo: MetodoPago;
  label: string;
  detalleKey: string;
} {
  const norm = normalizarTextoAsistente(raw ?? '');
  if (norm.includes('billetera') || norm.includes('codi') || norm.includes('mercadopago') || norm.includes('paypal')) {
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

async function compressImageToDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 900;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => resolve(null);
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

async function uploadPublicChatAttachment(
  file: File,
  empresaId: string
): Promise<DocumentoProspecto> {
  const isPdf =
    file.type === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf');
  const tipo = isPdf ? 'pdf' : 'imagen';
  const ext = isPdf
    ? 'pdf'
    : file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') ||
    'jpg';
  const safeBase = file.name
    .replace(/\.[^/.]+$/, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .slice(0, 32) || 'adjunto';
  const storagePath = `${empresaId}/adjuntos/${Date.now()}_${safeBase}.${ext}`;

  if (isSupabaseConfigured) {
    const { error: uploadError } = await supabase.storage
      .from(XIRE_MEDIA_BUCKET)
      .upload(storagePath, file, {
        cacheControl: '3600',
        upsert: true,
        contentType:
          file.type || (isPdf ? 'application/pdf' : 'image/jpeg'),
      });

    if (!uploadError) {
      const { data } = supabase.storage
        .from(XIRE_MEDIA_BUCKET)
        .getPublicUrl(storagePath);
      if (data?.publicUrl) {
        return {
          nombre: file.name,
          url: data.publicUrl,
          tipo,
          verificado: false,
        };
      }
    }
  }

  // Respaldo si el bucket aún no tiene política anon INSERT
  if (!isPdf) {
    const compressedUrl = await compressImageToDataUrl(file);
    if (compressedUrl) {
      return {
        nombre: file.name,
        url: compressedUrl,
        tipo,
        verificado: false,
      };
    }
  } else if (file.size <= 250 * 1024) {
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
    if (dataUrl) {
      return {
        nombre: file.name,
        url: dataUrl,
        tipo,
        verificado: false,
      };
    }
  }

  return {
    nombre: file.name,
    tipo,
    verificado: false,
  };
}

function snapHoraCita30Min(hours: number, minutes: number): string {
  const clampedH = Math.max(0, Math.min(23, hours));
  const snappedM = minutes >= 15 && minutes < 45 ? 30 : minutes >= 45 ? 0 : 0;
  const finalH = minutes >= 45 ? Math.min(23, clampedH + 1) : clampedH;
  return `${String(finalH).padStart(2, '0')}:${String(snappedM).padStart(2, '0')}`;
}

function parseFechaHoraCitaFromAction(raw?: string): { fecha: string; hora: string } {
  const hoyDate = new Date();
  const hoyIso = fechaLocalHoyInput(hoyDate);
  const text = (raw ?? '').trim();

  let fecha = hoyIso;
  const isoMatch = text.match(/(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    fecha = isoMatch[1];
  } else if (/mañana|manana/i.test(text)) {
    const tmr = new Date(hoyDate);
    tmr.setDate(tmr.getDate() + 1);
    fecha = fechaLocalHoyInput(tmr);
  }

  let hora = '10:00';
  const time12Match = text.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  const time24Match = text.match(/\b([01]?\d|2[0-3]):(\d{2})\b/);
  if (time12Match) {
    let h = Number(time12Match[1]);
    const m = Number(time12Match[2] ?? '0');
    const period = time12Match[3].toLowerCase();
    if (period === 'am' && h === 12) h = 0;
    if (period === 'pm' && h !== 12) h += 12;
    hora = snapHoraCita30Min(h, m);
  } else if (time24Match) {
    hora = snapHoraCita30Min(Number(time24Match[1]), Number(time24Match[2]));
  }

  return { fecha, hora };
}

function matchCatalogoItem(
  catalogo: CatalogoItem[],
  itemId?: string,
  nombre?: string
): CatalogoItem | null {
  if (itemId) {
    const byId = catalogo.find((c) => c.id === itemId);
    if (byId) return byId;
  }
  const cleanName = normalizarTextoAsistente(nombre ?? '');
  if (!cleanName) return null;
  const exact = catalogo.find((c) => normalizarTextoAsistente(c.nombre) === cleanName);
  if (exact) return exact;
  return (
    catalogo.find((c) => {
      const n = normalizarTextoAsistente(c.nombre);
      return cleanName.includes(n) || n.includes(cleanName);
    }) ?? null
  );
}

function buildDirectWhatsAppHref(whatsapp: string, message: string): string {
  const base = whatsapp ? `https://wa.me/52${whatsapp}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}

const TECHNICAL_ERROR_RE =
  /\b(?:gemini|http\s*\d{3}|unavailable|resource_exhausted|quota|rate[\s_-]*limit|supabase|pgrst\d*|aborterror|timeout|econn|networkerror|fetch\s+failed|503|429|500|502|504)\b/i;

function sanitizePublicChatNotice(raw?: string | null): string | null {
  const clean = raw?.trim();
  if (!clean) return null;
  if (TECHNICAL_ERROR_RE.test(clean)) {
    return null;
  }
  return clean;
}

export function AsistenteChatWidget({
  empresaId,
  slug,
  empresaNombre,
  empresaGiro = null,
  giroMaestro,
  modulosActivos,
  requisitosCalificacion = '',
  mediosPago,
  identidad,
  datosCobro,
  catalogo,
  agendaActiva = false,
  hasStickyCartBar,
  hiddenByModal = false,
  openTrigger = null,
  onCatalogRefresh,
}: AsistenteChatWidgetProps) {
  const entrenamiento =
    identidad.entrenamiento_asistente ?? DEFAULT_ENTRENAMIENTO_ASISTENTE;
  const activo = entrenamiento.activo !== false;
  const nombreAsistente =
    entrenamiento.nombre_asistente?.trim() || DEFAULT_ASISTENTE_NOMBRE;
  const tono = entrenamiento.tono ?? 'amigable';
  const permiteAdjuntos =
    giroMaestro === 'captacion' ||
    giroMaestro === 'talleres' ||
    modulosActivos.filtro_leads_documentos;
  const quickChips = useMemo(
    () => getQuickChipsForGiro(giroMaestro, modulosActivos),
    [giroMaestro, modulosActivos]
  );

  const [open, setOpen] = useState(false);
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isTyping, setIsTyping] = useState(false);
  const [uploadingAdjunto, setUploadingAdjunto] = useState(false);
  const [adjuntoError, setAdjuntoError] = useState<string | null>(null);
  const [adjuntosSubidos, setAdjuntosSubidos] = useState<DocumentoProspecto[]>(
    []
  );
  const [copiedClabeMsgId, setCopiedClabeMsgId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [citasOcupadas, setCitasOcupadas] = useState<
    { fecha: string; hora: string; duracion_min?: number }[]
  >([]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastEmpresaIdRef = useRef<string>('');
  const prospectoIdRef = useRef<string | null>(null);
  const lastTriggerSeqRef = useRef<number>(0);

  useEffect(() => {
    if (!openTrigger || openTrigger.seq <= lastTriggerSeqRef.current) return;
    lastTriggerSeqRef.current = openTrigger.seq;
    setOpen(true);
    if (openTrigger.prefillQuery?.trim()) {
      setInputText(openTrigger.prefillQuery.trim());
    }
  }, [openTrigger]);

  const fetchCitasOcupadas = useCallback(async () => {
    if (!isSupabaseConfigured || !empresaId) return;
    const hoyIso = fechaLocalHoyInput();
    const { data, error } = await supabase.rpc('get_citas_ocupadas_semana', {
      p_empresa_id: empresaId,
      p_fecha_inicio: hoyIso,
      p_dias: 7,
    });

    if (!error && Array.isArray(data)) {
      setCitasOcupadas(
        data.map((row) => ({ fecha: row.fecha, hora: row.hora }))
      );
      return;
    }

    if (agendaActiva) {
      const { data: hoyData } = await supabase.rpc('get_horas_ocupadas_publicas', {
        p_empresa_id: empresaId,
        p_fecha: hoyIso,
      });
      setCitasOcupadas(
        (hoyData ?? []).map((r) => ({ fecha: hoyIso, hora: r.hora }))
      );
    }
  }, [agendaActiva, empresaId]);

  useEffect(() => {
    if (!open) return;
    void fetchCitasOcupadas();
  }, [open, fetchCitasOcupadas]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const horarioEnVivoHeader = useMemo(
    () =>
      obtenerEstadoHorarioEnVivo(
        entrenamiento.horarios_estructurados,
        new Date(nowTick)
      ),
    [entrenamiento.horarios_estructurados, nowTick]
  );

  const hoyDiaSemana = new Date(nowTick).getDay();

  const saludoInicial = useMemo(
    () =>
      buildSaludoInicialAsistente(
        empresaNombre,
        nombreAsistente,
        tono,
        giroMaestro
      ),
    [empresaNombre, giroMaestro, nombreAsistente, tono]
  );

  useEffect(() => {
    if (lastEmpresaIdRef.current !== empresaId) {
      lastEmpresaIdRef.current = empresaId;
      prospectoIdRef.current = null;
      setAdjuntosSubidos([]);
      setAdjuntoError(null);
      setMessages([
        {
          id: `welcome-${empresaId}`,
          role: 'assistant',
          text: saludoInicial,
        },
      ]);
      setInputText('');
      setIsTyping(false);
    }
  }, [empresaId, saludoInicial]);

  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id.startsWith('welcome-')) {
        return [{ ...prev[0], text: saludoInicial }];
      }
      return prev;
    });
  }, [saludoInicial]);

  useEffect(() => {
    if (!open) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open, isTyping]);

  const userQueries = useMemo(
    () => messages.filter((m) => m.role === 'user').map((m) => m.text),
    [messages]
  );

  const whatsappContextHref = useMemo(
    () =>
      buildAsistenteWhatsAppUrl(
        empresaNombre,
        nombreAsistente,
        identidad.whatsapp,
        userQueries
      ),
    [empresaNombre, nombreAsistente, identidad.whatsapp, userQueries]
  );

  if (!activo || hiddenByModal) {
    return null;
  }

  async function executeStructuredAction(
    action: XireActionPayload,
    currentAdjuntos: DocumentoProspecto[]
  ): Promise<
    Pick<
      AsistenteReply,
      | 'ordenConfirmada'
      | 'citaConfirmada'
      | 'prospectoConfirmado'
      | 'actionError'
      | 'suggestWhatsApp'
      | 'whatsappButtonLabel'
    >
  > {
    if (!isSupabaseConfigured) {
      return {
        actionError:
          'En este momento no pudimos guardar tu registro automáticamente. Puedes enviarlo directo por WhatsApp.',
        suggestWhatsApp: true,
        whatsappButtonLabel: 'Enviar mi pedido por WhatsApp',
      };
    }

    const clienteNombre = action.cliente_nombre?.trim() || 'Cliente Chat IA';
    const celularLimpio =
      extraerDiezDigitosMX(action.cliente_telefono ?? '') ?? null;
    const pagoNorm = normalizarMetodoPagoAction(action.metodo_pago);
    const metodoPago = pagoNorm.dbMetodo;
    const metodoLabel = pagoNorm.label;

    if (action.tipo === 'PROSPECTO') {
      const estadoCalif =
        action.estado_calificacion === 'calificado'
          ? 'calificado'
          : 'sala_espera';
      const interes =
        action.interes_especifico?.trim() ||
        action.items.map((it) => it.nombre).join(', ') ||
        'Consulta general';
      const docsPayload = currentAdjuntos;

      let citaAgendadaAt: string | null = null;
      let citaAgendadaTexto: string | undefined;
      if (action.cita_fecha_hora?.trim()) {
        const { fecha, hora } = parseFechaHoraCitaFromAction(
          action.cita_fecha_hora
        );
        citaAgendadaAt = `${fecha}T${hora}:00`;
        citaAgendadaTexto = `${formatearFechaCorta(`${fecha}T12:00:00`)} · ${formatearHora12(hora)}`;

        if (estadoCalif === 'calificado') {
          const folioCita = generarFolioCita(Math.floor(Math.random() * 900));
          await supabase.from('citas').insert({
            empresa_id: empresaId,
            folio: folioCita,
            fecha,
            hora,
            cliente_nombre: clienteNombre,
            cliente_celular: celularLimpio ?? '0000000000',
            servicio_id: null,
            servicio_nombre: `Visita / Asesoría: ${interes}`,
            duracion_min: 30,
            estado: 'pendiente',
            notas: `Visita agendada desde Aduana IA (${nombreAsistente})`,
            origen: 'chat_ia',
            creado_por: null,
          });
          setCitasOcupadas((prev) => [
            ...prev,
            { fecha, hora, duracion_min: 30 },
          ]);
        }
      }

      const datosCalifPayload = {
        ...(action.datos_calificados ?? {}),
        requisitos_cumplidos: estadoCalif === 'calificado',
      };

      const { data: rpcPros, error: rpcProsErr } = await supabase.rpc(
        'registrar_o_actualizar_prospecto_chat' as never,
        {
          p_empresa_id: empresaId,
          p_prospecto_id: prospectoIdRef.current,
          p_nombre: clienteNombre,
          p_telefono: celularLimpio ?? '',
          p_interes_especifico: interes,
          p_estado_calificacion: estadoCalif,
          p_documentos_adjuntos: docsPayload as unknown as Json,
          p_datos_calificados: datosCalifPayload as unknown as Json,
          p_cita_agendada_at: citaAgendadaAt,
          p_notas:
            action.notas?.trim() ||
            `Capturado por ${nombreAsistente} en chat público`,
        } as never
      );

      if (!rpcProsErr && rpcPros && typeof rpcPros === 'object') {
        const rec = rpcPros as Record<string, unknown>;
        if (typeof rec.id === 'string' && rec.id) {
          prospectoIdRef.current = rec.id;
        }
      } else {
        const { error: insertProsErr } = await supabase
          .from('prospectos')
          .insert({
            empresa_id: empresaId,
            nombre: clienteNombre,
            telefono: celularLimpio ?? '',
            interes_especifico: interes,
            estado_calificacion: estadoCalif,
            documentos_adjuntos: docsPayload as unknown as Json,
            datos_calificados: datosCalifPayload as unknown as Json,
            cita_agendada_at: citaAgendadaAt,
            origen: 'chat_ia',
            notas:
              action.notas?.trim() ||
              `Capturado por ${nombreAsistente} en chat público`,
          });

        if (insertProsErr) {
          console.error('[chat] Error registrando prospecto:', insertProsErr);
          return {
            actionError:
              'No pudimos registrar tu solicitud automáticamente en este momento. Con gusto te atendemos directo por WhatsApp.',
            suggestWhatsApp: true,
            whatsappButtonLabel: 'Continuar por WhatsApp',
          };
        }
      }

      const waMsg = `Hola, soy ${clienteNombre}${celularLimpio ? ` (${celularLimpio})` : ''}. Completé mi registro de interés en: ${interes}${citaAgendadaTexto ? ` · Visita: ${citaAgendadaTexto}` : ''}.`;

      return {
        prospectoConfirmado: {
          nombre: clienteNombre,
          telefono: celularLimpio ?? 'Pendiente',
          interesEspecifico: interes,
          estadoCalificacion: estadoCalif,
          citaAgendadaTexto,
          documentosCount: docsPayload.length,
          whatsappUrl: buildDirectWhatsAppHref(identidad.whatsapp, waMsg),
        },
      };
    }

    if (action.tipo === 'CITA') {
      const { fecha, hora } = parseFechaHoraCitaFromAction(
        action.hora_programada
      );
      const firstItem = action.items[0];
      const matchedItem = matchCatalogoItem(
        catalogo,
        firstItem?.id,
        firstItem?.nombre
      );
      const servicioNombre =
        matchedItem?.nombre || firstItem?.nombre || 'Cita general';
      const duracionMin = Math.max(
        30,
        Number(action.duracion_min ?? matchedItem?.duracion_min ?? 30) || 30
      );

      // Verificar traslape por duración contra citasOcupadas locales
      const reqStartMin = hora24AMinutos(hora) ?? 0;
      const reqBlocks = Math.max(1, Math.ceil(duracionMin / 30));
      const hasConflict = citasOcupadas.some((c) => {
        if (c.fecha !== fecha) return false;
        const cStart = hora24AMinutos(c.hora);
        if (cStart === null) return false;
        const cBlocks = Math.max(1, Math.ceil((c.duracion_min ?? 30) / 30));
        const cEnd = cStart + cBlocks * 30;
        const reqEnd = reqStartMin + reqBlocks * 30;
        return reqStartMin < cEnd && reqEnd > cStart;
      });

      if (hasConflict) {
        void fetchCitasOcupadas();
        return {
          actionError:
            'Ese horario o su duración se empalma con otra cita existente. Por favor elige otro horario disponible.',
        };
      }

      const folioDirecto = generarFolioCita(Math.floor(Math.random() * 900));
      const { error: directCitaErr } = await supabase.from('citas').insert({
        empresa_id: empresaId,
        folio: folioDirecto,
        fecha,
        hora,
        cliente_nombre: clienteNombre,
        cliente_celular: celularLimpio ?? '0000000000',
        servicio_id: matchedItem?.id ?? null,
        servicio_nombre: servicioNombre,
        duracion_min: duracionMin,
        estado: 'pendiente',
        notas: `Cita agendada por ${nombreAsistente} (${duracionMin} min · ${metodoLabel})`,
        origen: 'chat_ia',
        creado_por: null,
      });

      if (!directCitaErr) {
        setCitasOcupadas((prev) => [
          ...prev,
          { fecha, hora, duracion_min: duracionMin },
        ]);
        const waMsg = `Hola, soy ${clienteNombre}. Confirmo mi cita #${folioDirecto}: ${servicioNombre} (${duracionMin} min), fecha ${formatearFechaCorta(
          `${fecha}T12:00:00`
        )} a las ${formatearHora12(hora)}, pago ${metodoLabel}.`;

        return {
          citaConfirmada: {
            folio: folioDirecto,
            clienteNombre,
            servicioNombre,
            fecha,
            hora,
            duracionMin,
            metodoPago: metodoLabel,
            whatsappUrl: buildDirectWhatsAppHref(identidad.whatsapp, waMsg),
          },
        };
      }

      if (directCitaErr.code === '23505') {
        void fetchCitasOcupadas();
        return {
          actionError:
            'Ese horario ya está ocupado. Elige otro horario disponible.',
        };
      }

      // Respaldo vía RPC legacy si la tabla tiene alguna restricción
      const { data: rpcRes, error: rpcErr } = await supabase.rpc(
        'registrar_cita_autonoma',
        {
          p_empresa_id: empresaId,
          p_fecha: fecha,
          p_hora: hora,
          p_cliente_nombre: clienteNombre,
          p_cliente_celular: celularLimpio ?? '0000000000',
          p_servicio_id: matchedItem?.id ?? null,
          p_servicio_nombre: servicioNombre,
          p_notas: `Cita agendada por ${nombreAsistente} (${duracionMin} min · ${metodoLabel})`,
        }
      );

      if (rpcErr) {
        console.error('[chat] Error registrando cita vía RPC:', rpcErr);
        return {
          actionError:
            'No pudimos apartar tu cita automáticamente en este momento. Confírmala directo por WhatsApp.',
          suggestWhatsApp: true,
          whatsappButtonLabel: 'Confirmar cita por WhatsApp',
        };
      }

      const resObj = (rpcRes && typeof rpcRes === 'object' ? rpcRes : {}) as Record<
        string,
        unknown
      >;
      if (resObj.ok !== true) {
        void fetchCitasOcupadas();
        const safeRpcMsg =
          typeof resObj.error === 'string'
            ? sanitizePublicChatNotice(resObj.error)
            : null;
        return {
          actionError:
            safeRpcMsg ??
            'Ese horario ya está ocupado. Elige otro horario disponible.',
        };
      }

      const folio =
        typeof resObj.folio === 'string' && resObj.folio
          ? resObj.folio
          : folioDirecto;
      const fechaFinal = typeof resObj.fecha === 'string' ? resObj.fecha : fecha;
      const horaFinal = typeof resObj.hora === 'string' ? resObj.hora : hora;

      setCitasOcupadas((prev) => [
        ...prev,
        { fecha: fechaFinal, hora: horaFinal, duracion_min: duracionMin },
      ]);

      const waMsg = `Hola, soy ${clienteNombre}. Confirmo mi cita #${folio}: ${servicioNombre} (${duracionMin} min), fecha ${formatearFechaCorta(
        `${fechaFinal}T12:00:00`
      )} a las ${formatearHora12(horaFinal)}, pago ${metodoLabel}.`;

      return {
        citaConfirmada: {
          folio,
          clienteNombre,
          servicioNombre,
          fecha: fechaFinal,
          hora: horaFinal,
          duracionMin,
          metodoPago: metodoLabel,
          whatsappUrl: buildDirectWhatsAppHref(identidad.whatsapp, waMsg),
        },
      };
    }

    // action.tipo === 'ORDEN' (gastronomia, comercio, talleres)
    let anticipoSugeridoTotal = Number(action.anticipo_sugerido) || 0;
    const itemsPayload: OrdenItemDetalle[] = action.items.map((it) => {
      const matched = matchCatalogoItem(catalogo, it.id, it.nombre);
      const unitPrice =
        Number(it.precio) > 0
          ? Number(it.precio)
          : matched
            ? getPrecioYVariantesItem(matched).precioBase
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

    const computedTotal = itemsPayload.reduce((acc, it) => acc + it.subtotal, 0);
    const finalTotal =
      Number(action.total) > 0 ? Number(action.total) : computedTotal;
    const tipoEntrega =
      action.tipo_entrega === 'delivery' || action.tipo_entrega === 'cita'
        ? action.tipo_entrega
        : 'mostrador';
    const folioSugerido = generarFolioTicket(Math.floor(Math.random() * 900));
    const detalleRecepcion = action.detalle_recepcion?.trim() || '';
    const notasParts = [
      giroMaestro === 'talleres'
        ? `Orden de taller recibida por ${nombreAsistente}`
        : `Pedido cerrado automáticamente por ${nombreAsistente}`,
      detalleRecepcion ? `Diagnóstico/Bien: ${detalleRecepcion}` : '',
      currentAdjuntos.length > 0
        ? `Adjuntos: ${currentAdjuntos.map((a) => a.nombre).join(', ')}`
        : '',
    ].filter(Boolean);

    const { data: rpcOrden, error: ordenErr } = await supabase.rpc(
      'registrar_orden_y_descontar_stock',
      {
        p_empresa_id: empresaId,
        p_cliente_nombre: clienteNombre,
        p_cliente_celular: celularLimpio,
        p_origen: 'chat_ia',
        p_tipo_entrega: tipoEntrega,
        p_direccion_entrega: action.direccion?.trim() || null,
        p_hora_programada: action.hora_programada?.trim() || null,
        p_metodo_pago: metodoPago,
        p_estatus_pago: 'pendiente',
        p_items: itemsPayload as unknown as Json,
        p_subtotal: finalTotal,
        p_total: finalTotal,
        p_notas: notasParts.join(' · '),
        p_folio_ticket: folioSugerido,
        p_detalles_json: {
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
          ...(currentAdjuntos.length > 0
            ? { documentos_adjuntos: currentAdjuntos }
            : {}),
        } as unknown as Json,
      }
    );

    if (ordenErr) {
      console.error('[chat] Error registrando orden:', ordenErr);
      return {
        actionError:
          'No pudimos registrar tu pedido automáticamente en este momento. Envíalo directo por WhatsApp y te atendemos de inmediato.',
        suggestWhatsApp: true,
        whatsappButtonLabel: 'Enviar mi pedido por WhatsApp',
      };
    }

    const resObj = (rpcOrden && typeof rpcOrden === 'object' ? rpcOrden : {}) as Record<
      string,
      unknown
    >;
    const folioFinal =
      typeof resObj.folio_ticket === 'string' && resObj.folio_ticket
        ? resObj.folio_ticket
        : folioSugerido;
    const totalFinal =
      typeof resObj.total === 'number' && resObj.total > 0
        ? resObj.total
        : finalTotal;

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
    const horaSuffix = action.hora_programada
      ? ` · ${action.hora_programada}`
      : '';

    const waMsg = `Hola, soy ${clienteNombre}. Confirmo mi folio #${folioFinal}: ${detalleTexto} (${formatearMonedaMXN(
      totalFinal
    )}), modalidad ${entregaLabel}${horaSuffix}, pago ${metodoLabel}${anticipoSugeridoTotal > 0
      ? `, anticipo sugerido ${formatearMonedaMXN(anticipoSugeridoTotal)}`
      : ''
      }.`;

    if (onCatalogRefresh) {
      void onCatalogRefresh();
    }

    return {
      ordenConfirmada: {
        folio: folioFinal,
        clienteNombre,
        detalle: detalleTexto,
        tipoEntrega,
        direccion: action.direccion?.trim() || undefined,
        horaProgramada: action.hora_programada?.trim() || undefined,
        metodoPago: metodoLabel,
        total: totalFinal,
        ...(anticipoSugeridoTotal > 0
          ? { anticipoSugerido: anticipoSugeridoTotal }
          : {}),
        ...(detalleRecepcion ? { detalleRecepcion } : {}),
        whatsappUrl: buildDirectWhatsAppHref(identidad.whatsapp, waMsg),
      },
    };
  }

  async function sendQuery(
    queryText: string,
    chipId?: AsistenteChipId,
    adjunto?: DocumentoProspecto
  ) {
    const clean = queryText.trim();
    if (!clean || isTyping) return;

    const nextAdjuntos = adjunto
      ? [...adjuntosSubidos, adjunto]
      : adjuntosSubidos;
    if (adjunto) {
      setAdjuntosSubidos(nextAdjuntos);
    }

    const now = Date.now();
    const userMsg: ChatMessage = {
      id: `u-${now}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: clean,
      ...(adjunto ? { adjunto } : {}),
    };

    const historialCompleto = [
      ...messages.map((m) => ({
        role: m.role,
        text: m.text,
      })),
      {
        role: 'user' as const,
        text: clean,
      },
    ];

    setMessages((prev) => [...prev, userMsg]);

    const ctx: AsistenteContext = {
      empresaNombre,
      giro: empresaGiro,
      giroMaestro,
      modulosActivos,
      requisitosCalificacion,
      mediosPago,
      identidad,
      datosCobro,
      catalogo,
    };

    // Respuesta instantánea para botones rápidos de información estática de la empresa
    if (!adjunto && chipId && STATIC_INFO_CHIP_IDS.has(chipId)) {
      const instantReply = generarRespuestaAsistente(clean, ctx, chipId);
      const replyNow = Date.now();
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${replyNow}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: instantReply.text,
          reply: instantReply,
        },
      ]);
      return;
    }

    setIsTyping(true);

    let reply: AsistenteReply | null = null;

    const controller = new AbortController();
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      CHAT_FETCH_TIMEOUT_MS
    );

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          mode: 'chat',
          empresaId,
          slug,
          ...(chipId ? { chipId } : {}),
          message: clean,
          messages: historialCompleto,
          history: historialCompleto,
          context: buildChatXireContextPayload({
            empresaId,
            slug,
            empresaNombre,
            giro: empresaGiro,
            giroMaestro,
            modulosActivos,
            requisitosCalificacion,
            mediosPago,
            identidad,
            datosCobro,
            catalogo,
            agendaActiva,
            citasOcupadas,
            adjuntosEnChat: nextAdjuntos,
          }),
        }),
      });

      const rawText = await response.text();
      type ChatApiResponse = {
        ok?: boolean;
        reply?: string;
        action?: XireActionPayload | null;
        serverActionExecuted?: boolean;
        ordenConfirmada?: AsistenteOrdenConfirmada | null;
        instant?: boolean;
        error?: string;
      };
      let data: ChatApiResponse | null = null;

      try {
        data = JSON.parse(rawText) as ChatApiResponse;
      } catch {
        data = null;
      }

      if (
        response.ok &&
        data?.ok &&
        typeof data.reply === 'string' &&
        data.reply.trim()
      ) {
        const adjuntosUi = detectarAdjuntosAsistente(clean, ctx, chipId, {
          skipProductos: true,
        });
        let actionResult: Partial<AsistenteReply> = {};

        if (data.serverActionExecuted && data.ordenConfirmada) {
          const esTransferencia =
            normalizarTextoAsistente(data.ordenConfirmada.metodoPago).includes(
              'transfer'
            ) ||
            normalizarTextoAsistente(data.action?.metodo_pago ?? '').includes(
              'transfer'
            );
          const hasDatosCobro = Boolean(
            datosCobro.banco || datosCobro.clabe || datosCobro.titular
          );
          actionResult = {
            ordenConfirmada: data.ordenConfirmada,
            ...(esTransferencia && hasDatosCobro ? { datosCobro } : {}),
            ...(esTransferencia ? { mediosPago } : {}),
          };
          if (onCatalogRefresh) {
            void onCatalogRefresh();
          }
        } else if (data.action) {
          actionResult = await executeStructuredAction(
            data.action,
            nextAdjuntos
          );
        }

        reply = {
          text: data.reply.trim(),
          ...adjuntosUi,
          action: data.action ?? null,
          ...actionResult,
        };
      } else {
        console.error('[chat] Error en respuesta de POST /api/chat:', {
          status: response.status,
          statusText: response.statusText,
          error: data?.error ?? null,
          bodyPreview: rawText.slice(0, 300),
        });
        reply = {
          text: '¡Hola! En este momento estamos atendiendo muchas consultas por aquí, pero con gusto te atendemos de inmediato y tomamos tu pedido directo por WhatsApp.',
          suggestWhatsApp: true,
          whatsappContextHint: clean,
          whatsappButtonLabel: 'Enviar mi pedido por WhatsApp',
        };
      }
    } catch (err) {
      console.error('[chat] Error de red/timeout al llamar a POST /api/chat:', err);
      reply = {
        text: '¡Hola! Tuvimos una breve interrupción al conectar con el asistente, pero con gusto te atendemos al momento y recibimos tu pedido directo por WhatsApp.',
        suggestWhatsApp: true,
        whatsappContextHint: clean,
        whatsappButtonLabel: 'Enviar mi pedido por WhatsApp',
      };
    } finally {
      window.clearTimeout(timeoutId);
    }

    const replyNow = Date.now();
    setMessages((prev) => [
      ...prev,
      {
        id: `a-${replyNow}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: reply.text,
        reply,
      },
    ]);
    setIsTyping(false);
  }

  async function handleFileUploadChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || uploadingAdjunto || isTyping) return;

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isAllowed =
      ['png', 'jpg', 'jpeg', 'webp', 'pdf'].includes(ext) ||
      file.type.startsWith('image/') ||
      file.type === 'application/pdf';

    if (!isAllowed) {
      setAdjuntoError(
        'Formato no permitido. Sube una imagen (JPG, PNG, WEBP) o PDF.'
      );
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setAdjuntoError('El archivo supera el límite de 8 MB.');
      return;
    }

    setAdjuntoError(null);
    setUploadingAdjunto(true);

    try {
      const doc = await uploadPublicChatAttachment(file, empresaId);

      // Si ya existe un prospecto guardado en esta sesión, intenta actualizar sus documentos
      if (prospectoIdRef.current && isSupabaseConfigured) {
        const nextDocs = [...adjuntosSubidos, doc];
        await supabase.rpc(
          'registrar_o_actualizar_prospecto_chat' as never,
          {
            p_empresa_id: empresaId,
            p_prospecto_id: prospectoIdRef.current,
            p_documentos_adjuntos: nextDocs as unknown as Json,
          } as never
        );
      }

      setUploadingAdjunto(false);
      await sendQuery(
        `📎 Adjunté mi archivo: ${doc.nombre}`,
        undefined,
        doc
      );
    } catch {
      setAdjuntoError('No se pudo adjuntar el archivo. Intenta de nuevo.');
      setUploadingAdjunto(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inputText.trim() || isTyping) return;
    const query = inputText;
    setInputText('');
    void sendQuery(query);
  }

  async function handleCopyClabe(msgId: string, clabe: string) {
    if (!clabe) return;
    try {
      await navigator.clipboard.writeText(clabe);
      setCopiedClabeMsgId(msgId);
      setTimeout(() => setCopiedClabeMsgId(null), 2000);
    } catch {
      // Fallback silencioso
    }
  }

  const launcherBottomClass = hasStickyCartBar ? 'bottom-24' : 'bottom-5';

  return (
    <>
      {/* Botón flotante discreto */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          style={{
            backgroundColor: 'var(--brand-primary)',
            color: 'var(--brand-primary-fg)',
            borderColor: 'var(--brand-accent)',
          }}
          className={`fixed ${launcherBottomClass} right-4 z-40 inline-flex items-center gap-2.5 rounded-full border-2 py-2.5 pr-4 pl-3 text-xs font-bold shadow-lg transition hover:scale-[1.02] hover:brightness-110 active:scale-95 sm:right-6 sm:text-sm`}
          aria-label={`Pregúntale a ${nombreAsistente}`}
        >
          <span
            className="flex h-7 w-7 items-center justify-center rounded-full shadow-xs"
            style={{
              backgroundColor: 'var(--brand-accent)',
              color: 'var(--brand-accent-fg)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <span>Pregúntale a {nombreAsistente}</span>
        </button>
      )}

      {/* Ventana de chat interactivo */}
      {open && (
        <aside
          aria-label={`Chat con ${nombreAsistente}`}
          className="fixed right-3 bottom-3 z-40 flex h-[min(78vh,560px)] w-[calc(100vw-1.5rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:right-6 sm:bottom-5"
        >
          {/* Cabecera */}
          <div
            className="flex items-center justify-between gap-2 px-4 py-3"
            style={{
              backgroundColor: 'var(--brand-primary)',
              color: 'var(--brand-primary-fg)',
            }}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-xs"
                style={{
                  backgroundColor: 'var(--brand-accent)',
                  color: 'var(--brand-accent-fg)',
                }}
              >
                <Bot className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold leading-tight">
                  {nombreAsistente}
                </p>
                <p className="truncate text-[11px] opacity-85">
                  {horarioEnVivoHeader.emoji} {horarioEnVivoHeader.etiquetaEstado} ·{' '}
                  {horarioEnVivoHeader.detalleEstado}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1.5 transition hover:bg-white/15"
              aria-label="Cerrar chat"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          {/* Mensajes */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/80 p-3.5">
            {messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              return (
                <div key={msg.id} className="space-y-2">
                  <div
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      style={
                        isUser
                          ? {
                            backgroundColor: 'var(--brand-primary)',
                            color: 'var(--brand-primary-fg)',
                          }
                          : undefined
                      }
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs ${isUser
                        ? 'rounded-br-sm font-medium'
                        : 'rounded-bl-sm border border-slate-200 bg-white text-slate-800'
                        }`}
                    >
                      <p className="whitespace-pre-line">{msg.text}</p>

                      {msg.adjunto && (
                        <div className="mt-2 flex items-center gap-2 rounded-xl bg-white/15 px-2.5 py-1.5 text-[11px]">
                          {msg.adjunto.tipo === 'pdf' ? (
                            <FileText className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <FileImage className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span className="truncate font-semibold">
                            {msg.adjunto.nombre}
                          </span>
                          {msg.adjunto.url && (
                            <a
                              href={msg.adjunto.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="ml-auto shrink-0 underline"
                            >
                              Ver
                            </a>
                          )}
                        </div>
                      )}

                      {/* Tarjeta de Horarios en Vivo y Desglose por Día */}
                      {msg.reply?.horarioEnVivo && (
                        <div className="mt-2.5 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px]">
                          <div
                            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-bold ${msg.reply.horarioEnVivo.abiertoAhora
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-rose-200 bg-rose-50 text-rose-800'
                              }`}
                          >
                            <Clock className="h-3.5 w-3.5 shrink-0" />
                            <span>{msg.reply.horarioEnVivo.mensajeCorto}</span>
                          </div>

                          <ul className="space-y-1">
                            {msg.reply.horarioEnVivo.desgloseDias.map((d) => {
                              const esHoy = d.dia_semana === hoyDiaSemana;
                              return (
                                <li
                                  key={d.dia_semana}
                                  className={`flex items-center justify-between gap-2 rounded-md px-2 py-1 ${esHoy
                                    ? 'bg-white font-bold text-slate-900 shadow-2xs'
                                    : 'text-slate-600'
                                    }`}
                                >
                                  <span>
                                    {d.nombre}
                                    {esHoy ? ' (Hoy)' : ''}
                                  </span>
                                  <span
                                    className={
                                      d.abierto
                                        ? 'text-slate-800'
                                        : 'italic text-slate-400'
                                    }
                                  >
                                    {d.textoHorario}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}

                      {/* Tarjeta Google Maps */}
                      {msg.reply?.mapsLink && (
                        <a
                          href={msg.reply.mapsLink.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            backgroundColor: 'var(--brand-accent)',
                            color: 'var(--brand-accent-fg)',
                          }}
                          className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold shadow-2xs transition hover:brightness-95"
                        >
                          <MapPin className="h-3.5 w-3.5" />
                          {msg.reply.mapsLink.label}
                          <ExternalLink className="h-3 w-3 opacity-80" />
                        </a>
                      )}

                      {/* Tarjeta Medios de Pago y Datos Bancarios */}
                      {(msg.reply?.datosCobro || msg.reply?.mediosPago) && (
                        <div className="mt-2.5 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px]">
                          {msg.reply.mediosPago && (
                            <div className="flex flex-wrap gap-1">
                              {msg.reply.mediosPago.efectivo && (
                                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                  💵 Efectivo
                                </span>
                              )}
                              {msg.reply.mediosPago.transferencia_spei && (
                                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                  🏦 SPEI
                                </span>
                              )}
                              {msg.reply.mediosPago.tarjeta && (
                                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                  💳 Tarjeta
                                </span>
                              )}
                              {msg.reply.mediosPago.billetera_digital && (
                                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                  📱 Billetera Digital
                                </span>
                              )}
                            </div>
                          )}
                          {msg.reply.mediosPago?.detalle_cuenta && (
                            <p className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700">
                              {msg.reply.mediosPago.detalle_cuenta}
                            </p>
                          )}
                          {msg.reply.datosCobro &&
                            (msg.reply.datosCobro.banco ||
                              msg.reply.datosCobro.titular ||
                              msg.reply.datosCobro.clabe) && (
                              <>
                                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                                  <Landmark className="h-3.5 w-3.5 text-slate-600" />
                                  <span>Datos para Transferencia SPEI</span>
                                </div>
                                {msg.reply.datosCobro.banco && (
                                  <p className="text-slate-600">
                                    Banco:{' '}
                                    <strong className="text-slate-900">
                                      {msg.reply.datosCobro.banco}
                                    </strong>
                                  </p>
                                )}
                                {msg.reply.datosCobro.titular && (
                                  <p className="text-slate-600">
                                    Titular:{' '}
                                    <strong className="text-slate-900">
                                      {msg.reply.datosCobro.titular}
                                    </strong>
                                  </p>
                                )}
                                {msg.reply.datosCobro.clabe && (
                                  <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
                                    <span className="font-mono font-bold text-slate-900">
                                      {msg.reply.datosCobro.clabe}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleCopyClabe(
                                          msg.id,
                                          msg.reply?.datosCobro?.clabe ?? ''
                                        )
                                      }
                                      className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-slate-900"
                                    >
                                      {copiedClabeMsgId === msg.id ? (
                                        <>
                                          <Check className="h-3 w-3 text-emerald-600" />
                                          Copiada
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="h-3 w-3" />
                                          Copiar
                                        </>
                                      )}
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                        </div>
                      )}

                      {/* Lista de Catálogos Visuales */}
                      {msg.reply?.catalogos &&
                        msg.reply.catalogos.length > 0 && (
                          <div className="mt-2.5 space-y-2">
                            {msg.reply.catalogos.map((doc) => (
                              <div
                                key={doc.id}
                                className="rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                              >
                                <div className="flex items-center gap-2">
                                  {doc.tipo === 'pdf' ? (
                                    <FileText className="h-4 w-4 shrink-0 text-rose-600" />
                                  ) : (
                                    <FileImage className="h-4 w-4 shrink-0 text-sky-600" />
                                  )}
                                  <span className="line-clamp-1 flex-1 text-[11px] font-bold text-slate-900">
                                    {doc.titulo}
                                  </span>
                                </div>
                                <div className="mt-2 grid grid-cols-2 gap-1.5">
                                  <a
                                    href={doc.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                      backgroundColor: 'var(--brand-primary)',
                                      color: 'var(--brand-primary-fg)',
                                    }}
                                    className="inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition hover:brightness-110"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    Abrir
                                  </a>
                                  <a
                                    href={buildDownloadHref(
                                      doc.url,
                                      doc.titulo,
                                      doc.tipo
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download
                                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                  >
                                    <Download className="h-3 w-3" />
                                    Descargar
                                  </a>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                      {/* Coincidencias de Productos en Catálogo */}
                      {msg.reply?.productos &&
                        msg.reply.productos.length > 0 && (
                          <div className="mt-2.5 space-y-2">
                            {msg.reply.productos.map((prod) => (
                              <div
                                key={prod.id}
                                className="rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-900">
                                      {prod.nombre}
                                    </p>
                                    <p className="text-[10px] font-medium text-slate-500">
                                      {prod.categoria}
                                    </p>
                                  </div>
                                  <span
                                    style={{ color: 'var(--brand-primary)' }}
                                    className="shrink-0 text-xs font-extrabold"
                                  >
                                    {prod.precioTexto}
                                  </span>
                                </div>
                                {prod.descripcion && (
                                  <p className="mt-1 line-clamp-2 text-[11px] text-slate-600">
                                    {prod.descripcion}
                                  </p>
                                )}
                                {prod.variantesTexto && (
                                  <p className="mt-1 text-[10px] font-medium text-slate-600">
                                    {prod.variantesTexto}
                                  </p>
                                )}
                                {prod.agotado && (
                                  <span className="mt-1.5 inline-block rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                    Agotado por ahora
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                      {/* Tarjeta de Confirmación Automática de Pedido / Orden de Taller (IA) */}
                      {msg.reply?.ordenConfirmada && (
                        <div className="mt-2.5 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/90 p-3 text-[11px] text-slate-800">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                              {giroMaestro === 'talleres'
                                ? 'Orden en Recibido / Diagnóstico'
                                : 'Pedido confirmado'}
                            </span>
                            <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-900 ring-1 ring-emerald-200">
                              #{msg.reply.ordenConfirmada.folio}
                            </span>
                          </div>
                          <div className="space-y-1 text-[11px] text-slate-700">
                            <p>
                              <strong>Cliente:</strong>{' '}
                              {msg.reply.ordenConfirmada.clienteNombre}
                            </p>
                            {msg.reply.ordenConfirmada.detalleRecepcion && (
                              <p>
                                <strong>Diagnóstico / Bien:</strong>{' '}
                                {msg.reply.ordenConfirmada.detalleRecepcion}
                              </p>
                            )}
                            <p>
                              <strong>Detalle:</strong>{' '}
                              {msg.reply.ordenConfirmada.detalle}
                            </p>
                            <p>
                              <strong>Entrega:</strong>{' '}
                              {msg.reply.ordenConfirmada.tipoEntrega === 'delivery'
                                ? `Delivery${msg.reply.ordenConfirmada.direccion
                                  ? ` · ${msg.reply.ordenConfirmada.direccion}`
                                  : ''
                                }`
                                : msg.reply.ordenConfirmada.tipoEntrega === 'cita'
                                  ? 'Cita / Servicio'
                                  : 'Mostrador / Recoger'}
                              {msg.reply.ordenConfirmada.horaProgramada
                                ? ` (${msg.reply.ordenConfirmada.horaProgramada})`
                                : ''}
                            </p>
                            <p>
                              <strong>Pago:</strong>{' '}
                              {msg.reply.ordenConfirmada.metodoPago} ·{' '}
                              <strong className="text-slate-900">
                                {formatearMonedaMXN(msg.reply.ordenConfirmada.total)}
                              </strong>
                            </p>
                            {msg.reply.ordenConfirmada.anticipoSugerido && (
                              <p className="font-semibold text-amber-800">
                                Anticipo sugerido:{' '}
                                {formatearMonedaMXN(
                                  msg.reply.ordenConfirmada.anticipoSugerido
                                )}
                              </p>
                            )}
                          </div>
                          <a
                            href={msg.reply.ordenConfirmada.whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Enviar confirmación por WhatsApp
                          </a>
                        </div>
                      )}

                      {/* Tarjeta de Confirmación Automática de Cita (IA) */}
                      {msg.reply?.citaConfirmada && (
                        <div className="mt-2.5 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/90 p-3 text-[11px] text-slate-800">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
                              <CalendarCheck2 className="h-4 w-4 text-emerald-600" />
                              Cita apartada
                            </span>
                            <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-900 ring-1 ring-emerald-200">
                              #{msg.reply.citaConfirmada.folio}
                            </span>
                          </div>
                          <div className="space-y-1 text-[11px] text-slate-700">
                            <p>
                              <strong>Cliente:</strong>{' '}
                              {msg.reply.citaConfirmada.clienteNombre}
                            </p>
                            <p>
                              <strong>Servicio:</strong>{' '}
                              {msg.reply.citaConfirmada.servicioNombre}
                              {msg.reply.citaConfirmada.duracionMin
                                ? ` (${msg.reply.citaConfirmada.duracionMin} min)`
                                : ''}
                            </p>
                            <p>
                              <strong>Horario:</strong>{' '}
                              {formatearFechaCorta(`${msg.reply.citaConfirmada.fecha}T12:00:00`)} ·{' '}
                              {formatearHora12(msg.reply.citaConfirmada.hora)}
                            </p>
                          </div>
                          <a
                            href={msg.reply.citaConfirmada.whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Confirmar cita por WhatsApp
                          </a>
                        </div>
                      )}

                      {/* Tarjeta de Confirmación de Prospecto en Aduana (IA) */}
                      {msg.reply?.prospectoConfirmado && (
                        <div
                          className={`mt-2.5 space-y-2 rounded-xl border p-3 text-[11px] text-slate-800 ${msg.reply.prospectoConfirmado.estadoCalificacion ===
                            'calificado'
                            ? 'border-emerald-200 bg-emerald-50/90'
                            : 'border-sky-200 bg-sky-50/90'
                            }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 font-bold ${msg.reply.prospectoConfirmado
                                .estadoCalificacion === 'calificado'
                                ? 'text-emerald-800'
                                : 'text-sky-800'
                                }`}
                            >
                              <Flame className="h-4 w-4 text-amber-500" />
                              {msg.reply.prospectoConfirmado
                                .estadoCalificacion === 'calificado'
                                ? 'Lead Calificado · Asesor notificado'
                                : 'Registro en revisión'}
                            </span>
                          </div>
                          <div className="space-y-1 text-[11px] text-slate-700">
                            <p>
                              <strong>Prospecto:</strong>{' '}
                              {msg.reply.prospectoConfirmado.nombre}
                            </p>
                            <p>
                              <strong>Interés:</strong>{' '}
                              {msg.reply.prospectoConfirmado.interesEspecifico}
                            </p>
                            {msg.reply.prospectoConfirmado
                              .citaAgendadaTexto && (
                                <p>
                                  <strong>Visita / Llamada:</strong>{' '}
                                  {
                                    msg.reply.prospectoConfirmado
                                      .citaAgendadaTexto
                                  }
                                </p>
                              )}
                            {msg.reply.prospectoConfirmado.documentosCount >
                              0 && (
                                <p>
                                  <strong>Documentos adjuntos:</strong>{' '}
                                  {
                                    msg.reply.prospectoConfirmado
                                      .documentosCount
                                  }{' '}
                                  archivo(s)
                                </p>
                              )}
                          </div>
                          <a
                            href={msg.reply.prospectoConfirmado.whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Contactar asesor por WhatsApp
                          </a>
                        </div>
                      )}

                      {/* Aviso amable de ejecución automática si aplica (sin detalles técnicos) */}
                      {(() => {
                        const safeNotice = sanitizePublicChatNotice(
                          msg.reply?.actionError
                        );
                        if (!safeNotice) return null;
                        return (
                          <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                            <span>{safeNotice}</span>
                          </div>
                        );
                      })()}

                      {/* Botón directo a WhatsApp cuando el asistente sugiere atención humana o respaldo */}
                      {msg.reply?.suggestWhatsApp &&
                        !msg.reply.ordenConfirmada &&
                        !msg.reply.citaConfirmada &&
                        !msg.reply.prospectoConfirmado && (
                          <a
                            href={buildAsistenteWhatsAppUrl(
                              empresaNombre,
                              nombreAsistente,
                              identidad.whatsapp,
                              msg.reply.whatsappContextHint
                                ? [msg.reply.whatsappContextHint]
                                : userQueries
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            {msg.reply.whatsappButtonLabel ||
                              'Enviar mi pedido por WhatsApp'}
                          </a>
                        )}
                    </div>
                  </div>

                  {/* Chips de consulta rápida adaptados al giro */}
                  {idx === 0 && messages.length === 1 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {quickChips.map((chip) => (
                        <button
                          key={chip.id}
                          type="button"
                          disabled={isTyping}
                          onClick={() => void sendQuery(chip.query, chip.id)}
                          style={{
                            borderColor: 'var(--brand-accent)',
                            color: 'var(--brand-primary)',
                            backgroundColor: 'var(--brand-accent-soft)',
                          }}
                          className="rounded-full border px-3 py-1.5 text-[11px] font-semibold transition hover:brightness-95 active:scale-95 disabled:opacity-50"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {isTyping && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-500 shadow-2xs">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.2s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.1s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" />
                  </span>
                  <span>Escribiendo...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Barra compacta de chips siempre accesible tras iniciar conversación */}
          {messages.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto border-t border-slate-100 bg-white px-3 py-2">
              {quickChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  disabled={isTyping}
                  onClick={() => void sendQuery(chip.query, chip.id)}
                  className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          {adjuntoError && (
            <div className="flex items-center justify-between gap-2 border-t border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
              <span>{adjuntoError}</span>
              <button
                type="button"
                onClick={() => setAdjuntoError(null)}
                className="font-bold hover:underline"
              >
                ×
              </button>
            </div>
          )}

          {/* Campo de texto y botón de adjuntar foto/documento */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-slate-200 bg-white px-3 py-2.5"
          >
            {permiteAdjuntos && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={(e) => void handleFileUploadChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingAdjunto || isTyping}
                  onClick={() => fileInputRef.current?.click()}
                  title={
                    giroMaestro === 'talleres'
                      ? 'Adjuntar foto de falla o evidencia'
                      : 'Adjuntar INE, comprobante o documento'
                  }
                  className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
                  aria-label="Adjuntar foto o documento"
                >
                  {uploadingAdjunto ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Paperclip className="h-3.5 w-3.5" />
                  )}
                </button>
              </>
            )}
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                giroMaestro === 'captacion'
                  ? `Pregunta a ${nombreAsistente} o adjunta requisitos...`
                  : giroMaestro === 'talleres'
                    ? `Describe tu falla o adjunta foto...`
                    : `Escribe a ${nombreAsistente} o busca una opción...`
              }
              className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-slate-500 focus:bg-white"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isTyping}
              style={{
                backgroundColor: 'var(--brand-accent)',
                color: 'var(--brand-accent-fg)',
              }}
              className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl transition hover:brightness-95 disabled:opacity-40"
              aria-label="Enviar mensaje"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>

          {/* Pie fijo con botón directo a WhatsApp con contexto */}
          <div className="border-t border-slate-100 bg-slate-50 px-3 py-2.5">
            <a
              href={whatsappContextHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Hablar o pedir por WhatsApp
            </a>
          </div>
        </aside>
      )}
    </>
  );
}
