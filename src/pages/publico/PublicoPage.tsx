import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Banknote,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileImage,
  FileText,
  Landmark,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { useParams } from 'react-router-dom';
import {
  GIROS_CONFIG,
  parseGiroMaestro,
  parseMediosPagoDigitales,
  parseModulosActivos,
} from '@/config/girosConfig';
import {
  buildLocationMapsHref,
  getBrandCssVars,
  getContrastTextColor,
  hexToRgba,
  parseBloquesActivos,
  parseDatosCobro,
  parseIdentidadVisual,
} from '@/lib/branding';
import {
  fetchAllCatalogoItems,
  getPrecioYVariantesItem,
  getUnidadMedidaItem,
  isControlarInventarioItem,
} from '@/lib/catalogo';
import { AsistenteChatWidget } from '@/pages/publico/AsistenteChatWidget';
import {
  fechaLocalHoyInput,
  formatearFechaCorta,
  formatearMonedaMXN,
  generarFolioTicket,
} from '@/lib/format';
import {
  formatearHora12,
  generarFolioCita,
  obtenerDisponibilidadFecha,
  obtenerEstadoHorarioEnVivo,
} from '@/lib/horarios';
import { extraerDiezDigitosMX, formatearCelularMX } from '@/lib/phone';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  CatalogoItem,
  CatalogoVisualTipo,
  Empresa,
  Json,
  MetodoPago,
  OrdenItemDetalle,
  ProductoVariante,
} from '@/types/database';

type PublicoEmpresa = Pick<
  Empresa,
  | 'id'
  | 'nombre'
  | 'slug'
  | 'giro'
  | 'giro_maestro'
  | 'modulos_activos'
  | 'requisitos_calificacion'
  | 'medios_pago_digitales'
  | 'identidad_visual'
  | 'datos_cobro'
  | 'bloques_activos'
  | 'activa'
>;

interface ConfirmedCitaSummary {
  folio: string;
  fecha: string;
  hora: string;
  clienteNombre: string;
  clienteCelular: string;
  servicioNombre: string;
  notas: string;
}

type MetodoPagoPublico =
  | 'efectivo'
  | 'transferencia'
  | 'tarjeta'
  | 'billetera_digital';

interface ConfirmedOrderSummary {
  folioTicket: string;
  clienteNombre: string;
  clienteCelular: string;
  metodoPago: MetodoPagoPublico;
  subtotal: number;
  total: number;
  items: OrdenItemDetalle[];
  notas: string;
}

interface PublicoCartEntry {
  itemId: string;
  varianteEtiqueta?: string;
  precio: number;
  cantidad: number;
}

function getPublicoCartKey(itemId: string, varianteEtiqueta?: string): string {
  return varianteEtiqueta ? `${itemId}::${varianteEtiqueta}` : itemId;
}

function getTotalQtyInPublicoCart(
  cart: Record<string, PublicoCartEntry>,
  itemId: string
): number {
  let total = 0;
  for (const entry of Object.values(cart)) {
    if (entry.itemId === itemId) {
      total += entry.cantidad;
    }
  }
  return total;
}

function buildLocationHref(ubicacion: string, mapsUrl?: string): string {
  return buildLocationMapsHref(ubicacion, mapsUrl) ?? '#';
}

function buildCatalogoDownloadUrl(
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

function buildCatalogoWhatsAppUrl(
  empresaNombre: string,
  catalogoTitulo: string,
  whatsapp: string
): string {
  const msg = `¡Hola *${empresaNombre}*! Estuve viendo su catálogo *"${catalogoTitulo}"* y me gustaría pedir o cotizar algunos productos.`;
  const base = whatsapp ? `https://wa.me/52${whatsapp}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(msg)}`;
}

function getMetodoPagoLabelPublico(metodo: MetodoPagoPublico): string {
  switch (metodo) {
    case 'transferencia':
      return 'Transferencia SPEI';
    case 'tarjeta':
      return 'Tarjeta (débito/crédito)';
    case 'billetera_digital':
      return 'Billetera digital / CoDi';
    default:
      return 'Efectivo';
  }
}

function buildWhatsAppTicketMessage(
  empresaNombre: string,
  order: ConfirmedOrderSummary
): string {
  const lines: string[] = [
    `Hola *${empresaNombre}*, acabo de realizar un pedido desde su catálogo digital:`,
    '',
    `🧾 *Folio:* ${order.folioTicket}`,
    `👤 *Cliente:* ${order.clienteNombre}`,
    `📱 *Celular:* ${formatearCelularMX(order.clienteCelular)}`,
    `💳 *Método de pago:* ${getMetodoPagoLabelPublico(order.metodoPago)}`,
    '',
    '*Detalle del pedido:*',
    ...order.items.map(
      (it) =>
        `• ${it.cantidad}x ${it.nombre} — ${formatearMonedaMXN(it.subtotal)}`
    ),
    '',
    `*Total:* ${formatearMonedaMXN(order.total)}`,
  ];

  if (order.notas.trim()) {
    lines.push(`📝 *Notas:* ${order.notas.trim()}`);
  }

  return lines.join('\n');
}

export function PublicoPage() {
  const { slug } = useParams<{ slug: string }>();

  const [empresa, setEmpresa] = useState<PublicoEmpresa | null>(null);
  const [catalogo, setCatalogo] = useState<CatalogoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [logoError, setLogoError] = useState(false);

  // Filtros catálogo
  const [searchTerm, setSearchTerm] = useState('');
  const [categoriaFiltro, setCategoriaFiltro] = useState('Todas');
  const [subcategoriaFiltro, setSubcategoriaFiltro] = useState('Todas');
  const [visibleCatalogLimit, setVisibleCatalogLimit] = useState(48);

  // Carrito y checkout
  const [carrito, setCarrito] = useState<Record<string, PublicoCartEntry>>({});
  const [selectedVarianteByItem, setSelectedVarianteByItem] = useState<
    Record<string, string>
  >({});
  const [cartOpen, setCartOpen] = useState(false);
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteCelular, setClienteCelular] = useState('');
  const [metodoPago, setMetodoPago] = useState<MetodoPagoPublico>('efectivo');
  const [notas, setNotas] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [copiedClabe, setCopiedClabe] = useState(false);
  const [confirmedOrder, setConfirmedOrder] =
    useState<ConfirmedOrderSummary | null>(null);

  // Horario en vivo y desglose
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [horariosDesgloseOpen, setHorariosDesgloseOpen] = useState(false);
  const [chatOpenTrigger, setChatOpenTrigger] = useState<{
    seq: number;
    prefillQuery?: string;
  } | null>(null);

  function openChatWithQuery(prefillQuery?: string) {
    setChatOpenTrigger((prev) => ({
      seq: (prev?.seq ?? 0) + 1,
      prefillQuery,
    }));
  }

  // Reserva de citas pública (cuando bloque Agenda / Citas está activo)
  const hoyIso = fechaLocalHoyInput();
  const [citaModalOpen, setCitaModalOpen] = useState(false);
  const [fechaCita, setFechaCita] = useState(hoyIso);
  const [horaCita, setHoraCita] = useState('');
  const [horasOcupadasCita, setHorasOcupadasCita] = useState<string[]>([]);
  const [loadingHorasCita, setLoadingHorasCita] = useState(false);
  const [citaServicioId, setCitaServicioId] = useState('');
  const [citaServicioCustom, setCitaServicioCustom] = useState('');
  const [citaNombre, setCitaNombre] = useState('');
  const [citaCelular, setCitaCelular] = useState('');
  const [citaNotas, setCitaNotas] = useState('');
  const [submittingCita, setSubmittingCita] = useState(false);
  const [citaError, setCitaError] = useState<string | null>(null);
  const [confirmedCita, setConfirmedCita] =
    useState<ConfirmedCitaSummary | null>(null);

  const loadStore = useCallback(async () => {
    if (!slug) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    if (!isSupabaseConfigured) {
      setLoadError('La conexión con Supabase no está configurada.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setNotFound(false);
    setLoadError(null);
    setLogoError(false);

    const { data: empresaData, error: empresaError } = await supabase
      .from('empresas')
      .select(
        'id, nombre, slug, giro, giro_maestro, modulos_activos, requisitos_calificacion, medios_pago_digitales, identidad_visual, datos_cobro, bloques_activos, activa'
      )
      .eq('slug', slug.toLowerCase())
      .maybeSingle();

    if (empresaError) {
      setLoadError(empresaError.message);
      setLoading(false);
      return;
    }

    if (!empresaData) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    setEmpresa(empresaData);

    if (!empresaData.activa) {
      setCatalogo([]);
      setLoading(false);
      return;
    }

    const { data: itemsData, error: itemsError } = await fetchAllCatalogoItems(
      empresaData.id,
      { onlyActive: true, orderByCategoria: true }
    );

    if (itemsError) {
      setLoadError(itemsError);
      setLoading(false);
      return;
    }

    setCatalogo(itemsData ?? []);
    setLoading(false);
  }, [slug]);

  useEffect(() => {
    void loadStore();
  }, [loadStore]);

  const refreshCatalogoSilent = useCallback(async () => {
    if (!empresa?.id || !isSupabaseConfigured) return;
    const { data: itemsData, error: itemsErr } = await fetchAllCatalogoItems(
      empresa.id,
      { onlyActive: true, orderByCategoria: true }
    );
    if (!itemsErr && itemsData) {
      setCatalogo(itemsData);
    }
  }, [empresa?.id]);

  useEffect(() => {
    if (empresa?.nombre) {
      document.title = `${empresa.nombre} · Catálogo Digital`;
    }
    return () => {
      document.title = 'XIRE 2.0';
    };
  }, [empresa?.nombre]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const identidad = useMemo(
    () => parseIdentidadVisual(empresa?.identidad_visual),
    [empresa?.identidad_visual]
  );
  const giroMaestro = useMemo(
    () => parseGiroMaestro(empresa?.giro_maestro, empresa?.giro),
    [empresa?.giro, empresa?.giro_maestro]
  );
  const modulosActivos = useMemo(
    () =>
      parseModulosActivos(
        empresa?.modulos_activos,
        giroMaestro,
        empresa?.bloques_activos,
        empresa?.identidad_visual
      ),
    [
      empresa?.bloques_activos,
      empresa?.identidad_visual,
      empresa?.modulos_activos,
      giroMaestro,
    ]
  );
  const mediosPago = useMemo(
    () => parseMediosPagoDigitales(empresa?.medios_pago_digitales),
    [empresa?.medios_pago_digitales]
  );
  const bloquesActivos = useMemo(
    () => parseBloquesActivos(empresa?.bloques_activos),
    [empresa?.bloques_activos]
  );
  const esCaptacion = giroMaestro === 'captacion';
  const agendaCitasActivo = Boolean(
    modulosActivos.agenda_citas ||
      bloquesActivos.agenda_citas ||
      giroMaestro === 'citas' ||
      giroMaestro === 'captacion'
  );
  const catalogoDisponible = useMemo(
    () => catalogo.filter((item) => item.disponible !== false),
    [catalogo]
  );
  const horarioEnVivo = useMemo(
    () =>
      obtenerEstadoHorarioEnVivo(
        identidad.entrenamiento_asistente.horarios_estructurados,
        new Date(nowTick)
      ),
    [identidad.entrenamiento_asistente.horarios_estructurados, nowTick]
  );
  const hoyDiaSemana = new Date(nowTick).getDay();

  useEffect(() => {
    if (!citaModalOpen || !empresa?.id || !agendaCitasActivo || !fechaCita) {
      return;
    }

    let cancelled = false;
    async function fetchHorasOcupadas() {
      if (!empresa?.id) return;
      setLoadingHorasCita(true);
      const { data, error } = await supabase.rpc('get_horas_ocupadas_publicas', {
        p_empresa_id: empresa.id,
        p_fecha: fechaCita,
      });

      if (cancelled) return;
      if (error) {
        setHorasOcupadasCita([]);
      } else {
        setHorasOcupadasCita((data ?? []).map((row) => row.hora));
      }
      setLoadingHorasCita(false);
    }

    void fetchHorasOcupadas();
    return () => {
      cancelled = true;
    };
  }, [agendaCitasActivo, citaModalOpen, empresa?.id, fechaCita]);

  const selectedCitaDuracionMin = useMemo(() => {
    const found = catalogoDisponible.find((i) => i.id === citaServicioId);
    const dur = Number(found?.duracion_min);
    return Number.isFinite(dur) && dur > 0 ? dur : 30;
  }, [catalogoDisponible, citaServicioId]);

  const disponibilidadCita = useMemo(
    () =>
      obtenerDisponibilidadFecha(
        fechaCita,
        identidad.entrenamiento_asistente.horarios_estructurados,
        horasOcupadasCita,
        {
          bloquearHorasPasadasHoy: true,
          now: new Date(nowTick),
          duracionMin: selectedCitaDuracionMin,
        }
      ),
    [
      fechaCita,
      horasOcupadasCita,
      identidad.entrenamiento_asistente.horarios_estructurados,
      nowTick,
      selectedCitaDuracionMin,
    ]
  );

  useEffect(() => {
    if (!disponibilidadCita.abierto) {
      setHoraCita('');
      return;
    }
    const stillValid = disponibilidadCita.slots.some(
      (s) => s.hora === horaCita && s.disponible
    );
    if (!stillValid) {
      const first = disponibilidadCita.slots.find((s) => s.disponible);
      setHoraCita(first ? first.hora : '');
    }
  }, [disponibilidadCita, horaCita]);
  const brandCssVars = useMemo(() => getBrandCssVars(identidad), [identidad]);
  const primaryFg = useMemo(
    () => getContrastTextColor(identidad.color_primario),
    [identidad.color_primario]
  );
  const accentFg = useMemo(
    () => getContrastTextColor(identidad.color_acento),
    [identidad.color_acento]
  );
  const datosCobro = useMemo(
    () => parseDatosCobro(empresa?.datos_cobro),
    [empresa?.datos_cobro]
  );

  const categorias = useMemo(() => {
    const set = new Set<string>();
    for (const item of catalogoDisponible) {
      set.add(item.categoria?.trim() || 'General');
    }
    return ['Todas', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [catalogoDisponible]);

  const subcategorias = useMemo(() => {
    const set = new Set<string>();
    for (const item of catalogoDisponible) {
      const cat = item.categoria?.trim() || 'General';
      if (categoriaFiltro !== 'Todas' && cat !== categoriaFiltro) continue;
      const sub = item.subcategoria?.trim();
      if (sub) set.add(sub);
    }
    if (set.size === 0) return [];
    return ['Todas', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [catalogoDisponible, categoriaFiltro]);

  const effectiveSubcategoria = subcategorias.includes(subcategoriaFiltro)
    ? subcategoriaFiltro
    : 'Todas';

  const catalogoFiltrado = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return catalogoDisponible.filter((item) => {
      const cat = item.categoria?.trim() || 'General';
      const sub = item.subcategoria?.trim() || '';
      if (categoriaFiltro !== 'Todas' && cat !== categoriaFiltro) {
        return false;
      }
      if (effectiveSubcategoria !== 'Todas' && sub !== effectiveSubcategoria) {
        return false;
      }
      if (!q) return true;
      return (
        item.nombre.toLowerCase().includes(q) ||
        (item.descripcion_ia?.toLowerCase().includes(q) ?? false) ||
        (item.descripcion?.toLowerCase().includes(q) ?? false) ||
        cat.toLowerCase().includes(q) ||
        sub.toLowerCase().includes(q) ||
        (item.codigo_sku?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [catalogoDisponible, categoriaFiltro, effectiveSubcategoria, searchTerm]);

  const catalogoPaginado = useMemo(
    () => catalogoFiltrado.slice(0, visibleCatalogLimit),
    [catalogoFiltrado, visibleCatalogLimit]
  );

  const carritoDetalle = useMemo(() => {
    const rows: {
      cartKey: string;
      item: CatalogoItem;
      varianteEtiqueta?: string;
      concepto: string;
      precioUnitario: number;
      cantidad: number;
      subtotal: number;
    }[] = [];
    for (const [cartKey, entry] of Object.entries(carrito)) {
      if (entry.cantidad <= 0) continue;
      const item = catalogo.find((i) => i.id === entry.itemId);
      if (!item) continue;
      const concepto = entry.varianteEtiqueta
        ? `${item.nombre} (${entry.varianteEtiqueta})`
        : item.nombre;
      rows.push({
        cartKey,
        item,
        varianteEtiqueta: entry.varianteEtiqueta,
        concepto,
        precioUnitario: entry.precio,
        cantidad: entry.cantidad,
        subtotal: entry.precio * entry.cantidad,
      });
    }
    return rows;
  }, [carrito, catalogo]);

  const totalUnidades = useMemo(
    () => carritoDetalle.reduce((acc, row) => acc + row.cantidad, 0),
    [carritoDetalle]
  );

  const totalCarrito = useMemo(
    () => carritoDetalle.reduce((acc, row) => acc + row.subtotal, 0),
    [carritoDetalle]
  );

  function addToCart(item: CatalogoItem, variante?: ProductoVariante) {
    setCheckoutError(null);
    const key = getPublicoCartKey(item.id, variante?.etiqueta);
    const unitPrice = variante ? variante.precio : Number(item.precio) || 0;

    setCarrito((prev) => {
      const totalItemQty = getTotalQtyInPublicoCart(prev, item.id);
      if (isControlarInventarioItem(item) && totalItemQty + 1 > item.stock_actual) {
        return prev;
      }
      const existing = prev[key];
      return {
        ...prev,
        [key]: {
          itemId: item.id,
          varianteEtiqueta: variante?.etiqueta,
          precio: unitPrice,
          cantidad: (existing?.cantidad ?? 0) + 1,
        },
      };
    });
  }

  function updateQty(cartKey: string, item: CatalogoItem, delta: number) {
    setCheckoutError(null);
    setCarrito((prev) => {
      const existing = prev[cartKey];
      if (!existing) return prev;
      const next = existing.cantidad + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[cartKey];
        return copy;
      }
      if (delta > 0 && isControlarInventarioItem(item)) {
        const totalItemQty = getTotalQtyInPublicoCart(prev, item.id);
        if (totalItemQty + delta > item.stock_actual) {
          return prev;
        }
      }
      return {
        ...prev,
        [cartKey]: { ...existing, cantidad: next },
      };
    });
  }

  function removeFromCart(cartKey: string) {
    setCarrito((prev) => {
      const copy = { ...prev };
      delete copy[cartKey];
      return copy;
    });
  }

  async function handleCopyClabe() {
    if (!datosCobro.clabe) return;
    try {
      await navigator.clipboard.writeText(datosCobro.clabe);
      setCopiedClabe(true);
      setTimeout(() => setCopiedClabe(false), 2000);
    } catch {
      // Fallback silencioso
    }
  }

  function openCitaModal(servicioIdPre?: string) {
    setCitaError(null);
    setConfirmedCita(null);
    if (servicioIdPre) {
      setCitaServicioId(servicioIdPre);
    }
    setCitaModalOpen(true);
  }

  async function handleConfirmCita(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!empresa || !empresa.activa || !agendaCitasActivo) return;

    setCitaError(null);

    if (!disponibilidadCita.fechaValida) {
      setCitaError('Selecciona una fecha válida para tu cita.');
      return;
    }

    if (!disponibilidadCita.abierto) {
      setCitaError(
        disponibilidadCita.mensajeCerrado ??
          'Negocio cerrado este día según tu horario configurado'
      );
      return;
    }

    const slotSelected = disponibilidadCita.slots.find(
      (s) => s.hora === horaCita
    );
    if (!slotSelected || !slotSelected.disponible) {
      setCitaError('Elige un horario disponible para reservar tu cita.');
      return;
    }

    const cleanNombre = citaNombre.trim();
    if (!cleanNombre) {
      setCitaError('Ingresa tu nombre para confirmar la cita.');
      return;
    }

    const cleanCel = extraerDiezDigitosMX(citaCelular);
    if (!cleanCel) {
      setCitaError('Ingresa un celular válido de 10 dígitos para contactarte.');
      return;
    }

    const selectedItem =
      catalogoDisponible.find((i) => i.id === citaServicioId) ?? null;
    const servicioNombreFinal =
      selectedItem?.nombre || citaServicioCustom.trim() || 'Cita general';
    const duracionFinal =
      selectedItem &&
      typeof selectedItem.duracion_min === 'number' &&
      selectedItem.duracion_min > 0
        ? selectedItem.duracion_min
        : 30;

    const folio = generarFolioCita(Math.floor(Math.random() * 900));
    setSubmittingCita(true);

    const { error } = await supabase.from('citas').insert({
      empresa_id: empresa.id,
      folio,
      fecha: fechaCita,
      hora: slotSelected.hora,
      cliente_nombre: cleanNombre,
      cliente_celular: cleanCel,
      servicio_id: selectedItem ? selectedItem.id : null,
      servicio_nombre: servicioNombreFinal,
      duracion_min: duracionFinal,
      estado: 'pendiente',
      notas: citaNotas.trim() || null,
      origen: 'tienda_publica',
      creado_por: null,
    });

    if (error) {
      if (error.code === '23505') {
        setCitaError(
          'Ese horario acaba de ser reservado. Por favor elige otro horario disponible.'
        );
        setHorasOcupadasCita((prev) =>
          prev.includes(slotSelected.hora) ? prev : [...prev, slotSelected.hora]
        );
      } else {
        setCitaError(`No se pudo registrar tu cita: ${error.message}`);
      }
      setSubmittingCita(false);
      return;
    }

    setConfirmedCita({
      folio,
      fecha: fechaCita,
      hora: slotSelected.hora,
      clienteNombre: cleanNombre,
      clienteCelular: cleanCel,
      servicioNombre: servicioNombreFinal,
      notas: citaNotas.trim(),
    });
    setHorasOcupadasCita((prev) =>
      prev.includes(slotSelected.hora) ? prev : [...prev, slotSelected.hora]
    );
    setCitaNotas('');
    setSubmittingCita(false);
  }

  function openCheckoutDrawer() {
    setCheckoutError(null);
    setConfirmedOrder(null);
    setCartOpen(true);
  }

  async function handleConfirmOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!empresa || !empresa.activa) return;

    setCheckoutError(null);

    if (carritoDetalle.length === 0) {
      setCheckoutError('Agrega al menos un producto antes de confirmar.');
      return;
    }

    const cleanNombre = clienteNombre.trim();
    if (!cleanNombre) {
      setCheckoutError('Ingresa tu nombre para identificar el pedido.');
      return;
    }

    const cleanCel = extraerDiezDigitosMX(clienteCelular);
    if (!cleanCel) {
      setCheckoutError(
        'Ingresa un número celular válido de 10 dígitos para contactarte.'
      );
      return;
    }

    const itemsPayload: OrdenItemDetalle[] = carritoDetalle.map((row) => ({
      item_id: row.item.id,
      nombre: row.concepto,
      precio: row.precioUnitario,
      cantidad: row.cantidad,
      subtotal: row.subtotal,
      ...(row.varianteEtiqueta ? { variante: row.varianteEtiqueta } : {}),
    }));

    const folioTicket = generarFolioTicket(Math.floor(Math.random() * 900));
    const dbMetodoPago: MetodoPago =
      metodoPago === 'tarjeta'
        ? 'tarjeta'
        : metodoPago === 'transferencia' || metodoPago === 'billetera_digital'
          ? 'transferencia'
          : 'efectivo';
    const detallesPayload: Json = {
      origen: 'tienda_publica',
      giro_maestro: giroMaestro,
      slug: empresa.slug,
      metodo_pago: dbMetodoPago,
      metodo_pago_detalle: metodoPago,
      subtotal: totalCarrito,
      total: totalCarrito,
      items: itemsPayload as unknown as Json,
    };

    setSubmitting(true);

    let finalFolio = folioTicket;
    const { data: rpcRes, error: rpcError } = await supabase.rpc(
      'registrar_orden_y_descontar_stock',
      {
        p_empresa_id: empresa.id,
        p_cliente_nombre: cleanNombre,
        p_cliente_celular: cleanCel,
        p_origen: 'tienda',
        p_tipo_entrega: 'mostrador',
        p_direccion_entrega: null,
        p_hora_programada: null,
        p_metodo_pago: dbMetodoPago,
        p_estatus_pago: 'pendiente',
        p_items: itemsPayload as unknown as Json,
        p_subtotal: totalCarrito,
        p_total: totalCarrito,
        p_notas: notas.trim() || null,
        p_folio_ticket: folioTicket,
        p_detalles_json: detallesPayload,
      }
    );

    if (rpcError) {
      const { error: insertError } = await supabase.from('ordenes').insert({
        empresa_id: empresa.id,
        folio_ticket: folioTicket,
        cliente_nombre: cleanNombre,
        cliente_celular: cleanCel,
        estado: 'pendiente',
        estatus_pago: 'pendiente',
        metodo_pago:
          dbMetodoPago === 'tarjeta' ? 'transferencia' : dbMetodoPago,
        subtotal: totalCarrito,
        total: totalCarrito,
        items: itemsPayload as unknown as Json,
        detalles_json: detallesPayload,
        notas: notas.trim() || null,
        creado_por: null,
      });

      if (insertError) {
        setCheckoutError(
          `No se pudo registrar tu pedido: ${insertError.message}`
        );
        setSubmitting(false);
        return;
      }
    } else if (
      rpcRes &&
      typeof rpcRes === 'object' &&
      !Array.isArray(rpcRes) &&
      typeof (rpcRes as Record<string, unknown>).folio_ticket === 'string'
    ) {
      finalFolio = (rpcRes as Record<string, unknown>).folio_ticket as string;
      void refreshCatalogoSilent();
    }

    setConfirmedOrder({
      folioTicket: finalFolio,
      clienteNombre: cleanNombre,
      clienteCelular: cleanCel,
      metodoPago,
      subtotal: totalCarrito,
      total: totalCarrito,
      items: itemsPayload,
      notas: notas.trim(),
    });
    setCarrito({});
    setNotas('');
    setSubmitting(false);
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-slate-700" />
          <span>Cargando catálogo...</span>
        </div>
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <section className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-7 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-4 text-lg font-bold text-slate-900">
            No pudimos cargar la tienda
          </h1>
          <p className="mt-2 text-xs text-slate-600">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadStore()}
            className="mt-5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Reintentar
          </button>
        </section>
      </main>
    );
  }

  if (notFound || !empresa) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <Store className="mx-auto h-10 w-10 text-slate-400" />
          <h1 className="mt-4 text-lg font-bold text-slate-900">
            Negocio no encontrado
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            El enlace <span className="font-mono font-medium">/{slug}</span> no corresponde a una tienda activa en XIRE.
          </p>
        </section>
      </main>
    );
  }

  if (!empresa.activa) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <section className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-8 text-center shadow-sm">
          <Store className="mx-auto h-10 w-10 text-amber-500" />
          <h1 className="mt-4 text-lg font-bold text-slate-900">
            {empresa.nombre}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Esta tienda se encuentra temporalmente fuera de servicio.
          </p>
        </section>
      </main>
    );
  }

  const directWhatsAppHref = identidad.whatsapp
    ? `https://wa.me/52${identidad.whatsapp}?text=${encodeURIComponent(
        `¡Hola ${empresa.nombre}! Me gustaría hacer una consulta sobre su catálogo.`
      )}`
    : null;

  const orderWhatsAppHref = confirmedOrder
    ? `${
        identidad.whatsapp
          ? `https://wa.me/52${identidad.whatsapp}`
          : 'https://wa.me/'
      }?text=${encodeURIComponent(
        buildWhatsAppTicketMessage(empresa.nombre, confirmedOrder)
      )}`
    : '#';

  const hasBankDetails = Boolean(
    datosCobro.banco || datosCobro.clabe || datosCobro.titular
  );

  return (
    <div
      style={brandCssVars}
      className="min-h-screen bg-slate-50 pb-28 text-slate-900"
    >
      {/* Encabezado de marca */}
      <header
        style={{
          backgroundColor: identidad.color_primario,
          color: primaryFg,
          borderBottom: `4px solid ${identidad.color_acento}`,
        }}
        className="shadow-sm"
      >
        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="flex h-14 min-w-14 max-w-[220px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-md sm:h-16">
                {identidad.logo_url && !logoError ? (
                  <img
                    src={identidad.logo_url}
                    alt={empresa.nombre}
                    onError={() => setLogoError(true)}
                    className="max-h-full max-w-full w-auto object-contain"
                  />
                ) : (
                  <Store
                    className="h-7 w-7"
                    style={{ color: identidad.color_primario }}
                  />
                )}
              </div>

              <div className="min-w-0">
                <span
                  className="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
                  style={{
                    backgroundColor: identidad.color_acento,
                    color: accentFg,
                  }}
                >
                  {empresa.giro || GIROS_CONFIG[giroMaestro].badge}
                </span>
                <h1 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">
                  {empresa.nombre}
                </h1>
                {identidad.mensaje_bienvenida && (
                  <p className="mt-1 max-w-xl text-xs opacity-90 sm:text-sm">
                    {identidad.mensaje_bienvenida}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {agendaCitasActivo && (
                <button
                  type="button"
                  onClick={() => openCitaModal()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-xs transition hover:bg-slate-100"
                >
                  <CalendarDays
                    className="h-3.5 w-3.5"
                    style={{ color: identidad.color_acento }}
                  />
                  {esCaptacion ? 'Agendar visita' : 'Agendar cita'}
                </button>
              )}

              {giroMaestro === 'talleres' && (
                <button
                  type="button"
                  onClick={() =>
                    openChatWithQuery('Hola, quiero cotizar una falla o servicio')
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-xs transition hover:bg-slate-100"
                >
                  <Wrench
                    className="h-3.5 w-3.5"
                    style={{ color: identidad.color_acento }}
                  />
                  Cotizar diagnóstico
                </button>
              )}

              {esCaptacion && (
                <button
                  type="button"
                  onClick={() =>
                    openChatWithQuery('Hola, me interesa calificar y conocer opciones')
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-xs transition hover:bg-slate-100"
                >
                  <Sparkles
                    className="h-3.5 w-3.5"
                    style={{ color: identidad.color_acento }}
                  />
                  Asesoría en línea
                </button>
              )}

              {(identidad.ubicacion || identidad.maps_url) && (
                <a
                  href={buildLocationHref(identidad.ubicacion, identidad.maps_url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold backdrop-blur-xs transition hover:bg-white/25"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="max-w-[200px] truncate">
                    {!identidad.ubicacion || /^https?:\/\//i.test(identidad.ubicacion)
                      ? 'Ver ubicación'
                      : identidad.ubicacion}
                  </span>
                  <ExternalLink className="h-3 w-3 opacity-80" />
                </a>
              )}

              {directWhatsAppHref && (
                <a
                  href={directWhatsAppHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold shadow-xs transition hover:brightness-95"
                  style={{
                    backgroundColor: identidad.color_acento,
                    color: accentFg,
                  }}
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp
                </a>
              )}
            </div>
          </div>

          {/* Indicador en vivo de horarios y desglose por días */}
          <div className="mt-4 border-t border-white/15 pt-3">
            <button
              type="button"
              onClick={() => setHorariosDesgloseOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-semibold backdrop-blur-xs transition hover:bg-white/25"
            >
              <span>{horarioEnVivo.mensajeCorto}</span>
              {horariosDesgloseOpen ? (
                <ChevronUp className="h-3.5 w-3.5 opacity-85" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 opacity-85" />
              )}
            </button>

            {horariosDesgloseOpen && (
              <div className="mt-3 max-w-md rounded-2xl border border-white/20 bg-white/95 p-3.5 text-xs text-slate-800 shadow-lg">
                <div className="mb-2 flex items-center gap-1.5 font-bold text-slate-900">
                  <Clock
                    className="h-3.5 w-3.5"
                    style={{ color: identidad.color_acento }}
                  />
                  <span>Horarios de atención por día</span>
                </div>
                <ul className="space-y-1">
                  {horarioEnVivo.desgloseDias.map((d) => {
                    const esHoy = d.dia_semana === hoyDiaSemana;
                    return (
                      <li
                        key={d.dia_semana}
                        className={`flex items-center justify-between gap-3 rounded-lg px-2.5 py-1 ${
                          esHoy
                            ? 'bg-slate-100 font-bold text-slate-900'
                            : 'text-slate-600'
                        }`}
                      >
                        <span>
                          {d.nombre}
                          {esHoy ? ' (Hoy)' : ''}
                        </span>
                        <span
                          className={
                            d.abierto ? 'text-slate-900' : 'italic text-slate-400'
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
          </div>
        </div>
      </header>

      {/* Contenido principal */}
      <main className="mx-auto max-w-5xl space-y-5 px-4 py-5 sm:px-6">
        {/* Banner Agenda / Citas cuando el bloque está activo */}
        {agendaCitasActivo && (
          <section
            style={{ borderLeft: `4px solid ${identidad.color_acento}` }}
            className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:p-5"
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: hexToRgba(identidad.color_acento, 0.12),
                  color: identidad.color_acento,
                }}
              >
                <CalendarDays className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 sm:text-base">
                  {esCaptacion
                    ? 'Agenda tu visita o llamada personalizada'
                    : 'Agenda tu cita en línea'}
                </h2>
                <p className="text-xs text-slate-500">
                  Consulta fechas y horarios disponibles en tiempo real según nuestro horario de atención.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openCitaModal()}
              style={{
                backgroundColor: identidad.color_primario,
                color: primaryFg,
              }}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold shadow-xs transition hover:brightness-110"
            >
              <CalendarDays className="h-4 w-4" />
              {esCaptacion ? 'Agendar visita ahora' : 'Reservar cita ahora'}
            </button>
          </section>
        )}

        {/* Banner Requisitos de Calificación (Captación / Filtro de Leads) */}
        {(esCaptacion || modulosActivos.filtro_leads_documentos) &&
          empresa.requisitos_calificacion?.trim() && (
            <section className="flex flex-col justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50/70 p-4 shadow-xs sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-sky-600 shadow-2xs">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-sky-900">
                    Requisitos para calificar o apartar
                  </h2>
                  <p className="mt-0.5 text-xs text-sky-950">
                    {empresa.requisitos_calificacion}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  openChatWithQuery(
                    'Hola, quiero iniciar mi precalificación y enviar mis datos'
                  )
                }
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-sky-700"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Calificar en chat
              </button>
            </section>
          )}

        {/* Medios de Pago Aceptados (Economía Digital) */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Medios de pago aceptados
              </h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {mediosPago.efectivo && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                    <Banknote className="h-3.5 w-3.5" />
                    Efectivo
                  </span>
                )}
                {mediosPago.transferencia_spei && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800">
                    <Landmark className="h-3.5 w-3.5" />
                    Transferencia SPEI
                  </span>
                )}
                {mediosPago.tarjeta && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800">
                    <CreditCard className="h-3.5 w-3.5" />
                    Tarjeta (Débito / Crédito)
                  </span>
                )}
                {mediosPago.billetera_digital && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-800">
                    <Smartphone className="h-3.5 w-3.5" />
                    Billetera Digital / CoDi
                  </span>
                )}
              </div>
            </div>

            {(mediosPago.detalle_cuenta || hasBankDetails) && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                {mediosPago.detalle_cuenta && (
                  <p className="font-semibold text-slate-800">
                    {mediosPago.detalle_cuenta}
                  </p>
                )}
                {hasBankDetails && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    {datosCobro.banco && (
                      <span>
                        Banco:{' '}
                        <strong className="text-slate-900">
                          {datosCobro.banco}
                        </strong>
                      </span>
                    )}
                    {datosCobro.titular && (
                      <span>
                        Titular:{' '}
                        <strong className="text-slate-900">
                          {datosCobro.titular}
                        </strong>
                      </span>
                    )}
                    {datosCobro.clabe && (
                      <button
                        type="button"
                        onClick={() => void handleCopyClabe()}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono font-bold text-slate-900 hover:bg-slate-100"
                      >
                        CLABE: {datosCobro.clabe}
                        {copiedClabe ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3 text-slate-500" />
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Catálogos Visuales PDF / Imágenes */}
        {identidad.catalogos_visuales.length > 0 && (
          <section
            style={{ borderTop: `3px solid ${identidad.color_acento}` }}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={{
                    backgroundColor: hexToRgba(identidad.color_acento, 0.12),
                    color: identidad.color_acento,
                  }}
                >
                  <BookOpen className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Catálogos, Menús y Listas de Precios
                  </h2>
                  <p className="text-xs text-slate-500">
                    Ábrelos o descárgalos en tu celular y cotiza directo por WhatsApp.
                  </p>
                </div>
              </div>

              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                style={{
                  backgroundColor: hexToRgba(identidad.color_primario, 0.08),
                  color: identidad.color_primario,
                }}
              >
                {identidad.catalogos_visuales.length}{' '}
                {identidad.catalogos_visuales.length === 1
                  ? 'documento'
                  : 'documentos'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {identidad.catalogos_visuales.map((doc) => {
                const downloadHref = buildCatalogoDownloadUrl(
                  doc.url,
                  doc.titulo,
                  doc.tipo
                );
                const whatsappHref = buildCatalogoWhatsAppUrl(
                  empresa.nombre,
                  doc.titulo,
                  identidad.whatsapp
                );
                return (
                  <article
                    key={doc.id}
                    className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/50 transition hover:shadow-md"
                  >
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="relative block aspect-[16/10] w-full overflow-hidden bg-slate-100"
                    >
                      {doc.tipo === 'imagen' ? (
                        <img
                          src={doc.url}
                          alt={doc.titulo}
                          loading="lazy"
                          className="h-full w-full object-cover transition duration-300 hover:scale-105"
                        />
                      ) : doc.portada_url ? (
                        <img
                          src={doc.portada_url}
                          alt={`Portada de ${doc.titulo}`}
                          loading="lazy"
                          className="h-full w-full object-cover transition duration-300 hover:scale-105"
                        />
                      ) : (
                        <div
                          className="flex h-full w-full flex-col items-center justify-center gap-2"
                          style={{
                            backgroundColor: hexToRgba(
                              identidad.color_primario,
                              0.07
                            ),
                          }}
                        >
                          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white shadow-xs">
                            <FileText className="h-6 w-6 text-rose-600" />
                          </div>
                          <span className="text-[11px] font-semibold text-slate-600">
                            Toca para abrir PDF
                          </span>
                        </div>
                      )}

                      <span
                        className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-xs backdrop-blur-xs ${
                          doc.tipo === 'pdf'
                            ? 'bg-rose-600 text-white'
                            : 'bg-white/95 text-slate-700'
                        }`}
                      >
                        {doc.tipo === 'pdf' ? (
                          <FileText className="h-3 w-3" />
                        ) : (
                          <FileImage className="h-3 w-3" />
                        )}
                        {doc.tipo === 'pdf' ? 'PDF' : 'Imagen'}
                      </span>
                    </a>

                    <div className="flex flex-1 flex-col justify-between gap-3 bg-white p-3.5">
                      <h3 className="line-clamp-2 text-sm font-bold text-slate-900">
                        {doc.titulo}
                      </h3>

                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <a
                            href={doc.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              backgroundColor: identidad.color_primario,
                              color: primaryFg,
                            }}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition hover:brightness-110"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Ver
                          </a>
                          <a
                            href={downloadHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            download
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Descargar
                          </a>
                        </div>

                        <a
                          href={whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Pedir o cotizar por WhatsApp
                        </a>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Buscador y filtro por categoría */}
        {(catalogoDisponible.length > 0 ||
          identidad.catalogos_visuales.length === 0) && (
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setVisibleCatalogLimit(48);
                }}
                placeholder={
                  giroMaestro === 'gastronomia'
                    ? 'Buscar platillos, bebidas o combos...'
                    : giroMaestro === 'citas'
                      ? 'Buscar servicios o tratamientos...'
                      : giroMaestro === 'talleres'
                        ? 'Buscar reparaciones, servicios o refacciones...'
                        : giroMaestro === 'captacion'
                          ? 'Buscar propiedades, unidades o proyectos...'
                          : 'Buscar productos o categorías...'
                }
                className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-slate-500"
              />
            </div>

            {!esCaptacion && (
              <button
                type="button"
                onClick={openCheckoutDrawer}
                className="btn-brand-primary hidden items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold sm:inline-flex"
              >
                <ShoppingCart className="h-4 w-4" />
                {giroMaestro === 'talleres' ? 'Solicitud' : 'Pedido'} ({totalUnidades}) ·{' '}
                {formatearMonedaMXN(totalCarrito)}
              </button>
            )}
          </div>

          {categorias.length > 1 && (
            <div className="space-y-2">
              <div className="flex gap-2 overflow-x-auto pb-1">
                {categorias.map((cat) => {
                  const selected = categoriaFiltro === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setCategoriaFiltro(cat);
                        setSubcategoriaFiltro('Todas');
                        setVisibleCatalogLimit(48);
                      }}
                      style={
                        selected
                          ? {
                              backgroundColor: identidad.color_acento,
                              color: accentFg,
                            }
                          : {
                              backgroundColor: hexToRgba(
                                identidad.color_primario,
                                0.06
                              ),
                              color: '#334155',
                            }
                      }
                      className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition"
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              {subcategorias.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {subcategorias.map((sub) => {
                    const selected = effectiveSubcategoria === sub;
                    return (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => {
                          setSubcategoriaFiltro(sub);
                          setVisibleCatalogLimit(48);
                        }}
                        style={
                          selected
                            ? {
                                backgroundColor: identidad.color_primario,
                                color: primaryFg,
                              }
                            : undefined
                        }
                        className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                          selected
                            ? 'border-transparent shadow-2xs'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {sub}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          </section>
        )}

        {/* Grid de productos */}
        {catalogoDisponible.length === 0 ? (
          identidad.catalogos_visuales.length > 0 ? null : (
            <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center shadow-xs">
              <Package className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm font-semibold text-slate-700">
                Aún no hay productos publicados
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Vuelve pronto o contáctanos directamente por WhatsApp.
              </p>
            </div>
          )
        ) : catalogoFiltrado.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white py-14 text-center shadow-xs">
            <Search className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-700">
              No encontramos productos con ese filtro
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setCategoriaFiltro('Todas');
                setSubcategoriaFiltro('Todas');
                setVisibleCatalogLimit(48);
              }}
              className="mt-3 text-xs font-semibold underline"
              style={{ color: identidad.color_acento }}
            >
              Mostrar todo el catálogo
            </button>
          </div>
        ) : (
          <section className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {catalogoPaginado.map((item) => {
              const { precioBase, tieneVariantes, variantes } =
                getPrecioYVariantesItem(item);
              const selectedVariante = tieneVariantes
                ? (variantes.find(
                    (v) => v.etiqueta === selectedVarianteByItem[item.id]
                  ) ?? variantes[0])
                : undefined;
              const activeCartKey = getPublicoCartKey(
                item.id,
                selectedVariante?.etiqueta
              );
              const qty = carrito[activeCartKey]?.cantidad ?? 0;
              const totalItemQty = getTotalQtyInPublicoCart(carrito, item.id);
              const controlaInv = isControlarInventarioItem(item);
              const agotado = controlaInv && item.stock_actual <= 0;
              const stockLimitReached =
                controlaInv && totalItemQty >= item.stock_actual;
              const precioMostrado = selectedVariante
                ? selectedVariante.precio
                : Number(item.precio) || 0;

              return (
                <article
                  key={item.id}
                  style={
                    !agotado && totalItemQty > 0
                      ? {
                          borderColor: identidad.color_acento,
                          boxShadow: `0 0 0 1px ${hexToRgba(identidad.color_acento, 0.25)}`,
                        }
                      : undefined
                  }
                  className={`flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition ${
                    agotado ? 'opacity-70' : 'hover:shadow-md'
                  }`}
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100">
                    {item.imagen_url ? (
                      <img
                        src={item.imagen_url}
                        alt={item.nombre}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div
                        className="flex h-full w-full items-center justify-center"
                        style={{
                          backgroundColor: hexToRgba(
                            identidad.color_primario,
                            0.06
                          ),
                        }}
                      >
                        <ShoppingBag
                          className="h-10 w-10 opacity-30"
                          style={{ color: identidad.color_primario }}
                        />
                      </div>
                    )}

                    <span className="absolute top-2.5 left-2.5 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 shadow-xs backdrop-blur-xs">
                      {item.categoria || 'General'}
                      {item.subcategoria?.trim()
                        ? ` · ${item.subcategoria.trim()}`
                        : ''}
                    </span>

                    {agotado && (
                      <span className="absolute top-2.5 right-2.5 rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
                        Agotado
                      </span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        {item.nombre}
                      </h2>
                      {(item.descripcion_ia?.trim() || item.descripcion) && (
                        <p className="mt-1 line-clamp-2 text-xs text-slate-500">
                          {item.descripcion_ia?.trim() || item.descripcion}
                        </p>
                      )}

                      {(Boolean(item.duracion_min && item.duracion_min > 0 && (giroMaestro === 'citas' || giroMaestro === 'talleres')) ||
                        Boolean(item.anticipo_sugerido && item.anticipo_sugerido > 0)) && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {item.duracion_min &&
                            item.duracion_min > 0 &&
                            (giroMaestro === 'citas' ||
                              giroMaestro === 'talleres') && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                                <Clock className="h-3 w-3 text-slate-500" />
                                {item.duracion_min} min
                              </span>
                            )}
                          {item.anticipo_sugerido &&
                            item.anticipo_sugerido > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                {esCaptacion ? 'Apartado' : 'Anticipo'}:{' '}
                                {formatearMonedaMXN(item.anticipo_sugerido)}
                              </span>
                            )}
                        </div>
                      )}

                      {tieneVariantes && (
                        <div className="mt-3 space-y-1.5">
                          <p className="text-[11px] font-semibold text-slate-500">
                            Presentación:
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {variantes.map((v) => {
                              const isSelected =
                                selectedVariante?.etiqueta === v.etiqueta;
                              const vKey = getPublicoCartKey(item.id, v.etiqueta);
                              const vQty = carrito[vKey]?.cantidad ?? 0;
                              return (
                                <button
                                  key={v.etiqueta}
                                  type="button"
                                  disabled={agotado}
                                  onClick={() =>
                                    setSelectedVarianteByItem((prev) => ({
                                      ...prev,
                                      [item.id]: v.etiqueta,
                                    }))
                                  }
                                  style={
                                    isSelected
                                      ? {
                                          borderColor: identidad.color_acento,
                                          backgroundColor: hexToRgba(
                                            identidad.color_acento,
                                            0.12
                                          ),
                                          color: identidad.color_primario,
                                        }
                                      : undefined
                                  }
                                  className={`inline-flex min-h-8 items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-semibold transition disabled:cursor-not-allowed ${
                                    isSelected
                                      ? 'shadow-2xs'
                                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  <span>{v.etiqueta}</span>
                                  <span className="opacity-75">
                                    · {formatearMonedaMXN(v.precio)}
                                  </span>
                                  {vQty > 0 && (
                                    <span
                                      className="ml-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-bold"
                                      style={{
                                        backgroundColor: identidad.color_primario,
                                        color: primaryFg,
                                      }}
                                    >
                                      {vQty}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
                      <div>
                        {tieneVariantes && (
                          <p className="text-[11px] font-semibold text-slate-500">
                            Desde {formatearMonedaMXN(precioBase)}
                          </p>
                        )}
                        <p
                          className="text-lg font-extrabold"
                          style={{ color: identidad.color_primario }}
                        >
                          {formatearMonedaMXN(precioMostrado)}
                          <span className="ml-1 text-[11px] font-semibold text-slate-400">
                            / {getUnidadMedidaItem(item)}
                          </span>
                        </p>
                        {isControlarInventarioItem(item) && !agotado && (
                          <p className="text-[11px] text-slate-500">
                            {item.stock_actual} {getUnidadMedidaItem(item)} disponibles
                          </p>
                        )}
                      </div>

                      {esCaptacion ? (
                        <button
                          type="button"
                          onClick={() =>
                            openChatWithQuery(
                              `Hola, me interesa "${item.nombre}" (${formatearMonedaMXN(precioMostrado)}). ¿Me das más información y requisitos?`
                            )
                          }
                          style={{
                            backgroundColor: identidad.color_primario,
                            color: primaryFg,
                          }}
                          className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          Me interesa
                        </button>
                      ) : giroMaestro === 'citas' &&
                        item.tipo !== 'producto' &&
                        agendaCitasActivo ? (
                        <button
                          type="button"
                          onClick={() => openCitaModal(item.id)}
                          style={{
                            backgroundColor: identidad.color_primario,
                            color: primaryFg,
                          }}
                          className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition"
                        >
                          <CalendarDays className="h-3.5 w-3.5" />
                          Reservar
                        </button>
                      ) : agotado ? (
                        <button
                          type="button"
                          disabled
                          className="cursor-not-allowed rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-400"
                        >
                          Sin stock
                        </button>
                      ) : qty > 0 ? (
                        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
                          <button
                            type="button"
                            onClick={() => updateQty(activeCartKey, item, -1)}
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-slate-700 shadow-2xs hover:bg-slate-100"
                            aria-label={`Quitar ${item.nombre}`}
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-7 text-center text-xs font-bold text-slate-900">
                            {qty}
                          </span>
                          <button
                            type="button"
                            disabled={stockLimitReached}
                            onClick={() => updateQty(activeCartKey, item, 1)}
                            style={{
                              backgroundColor: identidad.color_acento,
                              color: accentFg,
                            }}
                            className="flex h-7 w-7 items-center justify-center rounded-lg shadow-2xs transition hover:brightness-95 disabled:opacity-40"
                            aria-label={`Agregar otro ${item.nombre}`}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => addToCart(item, selectedVariante)}
                          style={{
                            backgroundColor: identidad.color_primario,
                            color: primaryFg,
                          }}
                          className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {giroMaestro === 'gastronomia'
                            ? 'Pedir'
                            : giroMaestro === 'talleres'
                              ? 'Solicitar'
                              : 'Agregar'}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
            </div>

            {catalogoFiltrado.length > catalogoPaginado.length && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleCatalogLimit((prev) => prev + 48)}
                  className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-xs font-bold text-slate-800 shadow-xs transition hover:bg-slate-50"
                >
                  Ver más ({Math.min(48, catalogoFiltrado.length - catalogoPaginado.length)} de{' '}
                  {catalogoFiltrado.length - catalogoPaginado.length} restantes)
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Footer sutil */}
      <footer className="mx-auto max-w-5xl px-4 pt-4 pb-6 text-center text-[11px] text-slate-400">
        Catálogo digital impulsado por <span className="font-semibold text-slate-500">XIRE 2.0</span>
      </footer>

      {/* Barra inferior sticky en móvil / cuando hay productos en carrito */}
      {!esCaptacion && totalUnidades > 0 && (
        <div
          style={{ borderTop: `3px solid ${identidad.color_acento}` }}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur-xs"
        >
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500">
                {totalUnidades} {totalUnidades === 1 ? 'producto' : 'productos'} en tu pedido
              </p>
              <p className="text-base font-extrabold text-slate-900">
                {formatearMonedaMXN(totalCarrito)}
              </p>
            </div>

            <button
              type="button"
              onClick={openCheckoutDrawer}
              style={{
                backgroundColor: identidad.color_acento,
                color: accentFg,
              }}
              className="inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold shadow-sm transition hover:brightness-95"
            >
              <ShoppingCart className="h-4 w-4" />
              Ver pedido y confirmar
            </button>
          </div>
        </div>
      )}

      {/* Drawer / Modal de Carrito y Checkout */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 sm:items-center sm:p-4">
          <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl">
            <div
              className="flex items-center justify-between px-5 py-4"
              style={{
                backgroundColor: identidad.color_primario,
                color: primaryFg,
              }}
            >
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="h-5 w-5" />
                <div>
                  <h2 className="text-base font-bold">
                    {confirmedOrder ? '¡Pedido confirmado!' : 'Tu pedido'}
                  </h2>
                  <p className="text-[11px] opacity-80">{empresa.nombre}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setCartOpen(false)}
                className="rounded-lg p-1.5 hover:bg-white/15"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {confirmedOrder ? (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
                    <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" />
                    <p className="mt-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                      Folio de pedido
                    </p>
                    <p className="mt-0.5 font-mono text-lg font-extrabold text-slate-900">
                      {confirmedOrder.folioTicket}
                    </p>
                    <p className="mt-1 text-xs text-emerald-800">
                      Tu orden quedó registrada correctamente. Envía tu ticket por WhatsApp para confirmar recepción.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs">
                    <p className="font-bold text-slate-900">
                      Resumen del pedido
                    </p>
                    <ul className="mt-2.5 space-y-1.5 border-b border-slate-200 pb-3">
                      {confirmedOrder.items.map((it, idx) => (
                        <li
                          key={`${it.item_id}-${idx}`}
                          className="flex justify-between gap-2 text-slate-700"
                        >
                          <span>
                            <strong className="text-slate-900">
                              {it.cantidad}x
                            </strong>{' '}
                            {it.nombre}
                          </span>
                          <span className="font-semibold text-slate-900">
                            {formatearMonedaMXN(it.subtotal)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 flex items-center justify-between text-sm font-extrabold text-slate-900">
                      <span>Total</span>
                      <span>{formatearMonedaMXN(confirmedOrder.total)}</span>
                    </div>
                  </div>

                  {confirmedOrder.metodoPago === 'transferencia' &&
                    hasBankDetails && (
                      <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-xs text-slate-700">
                        <p className="font-bold text-slate-900">
                          Datos para transferencia SPEI
                        </p>
                        <dl className="mt-2 space-y-1">
                          {datosCobro.banco && (
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-500">Banco:</dt>
                              <dd className="font-semibold text-slate-900">
                                {datosCobro.banco}
                              </dd>
                            </div>
                          )}
                          {datosCobro.clabe && (
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-500">CLABE:</dt>
                              <dd className="font-mono font-bold text-slate-900">
                                {datosCobro.clabe}
                              </dd>
                            </div>
                          )}
                          {datosCobro.titular && (
                            <div className="flex justify-between gap-2">
                              <dt className="text-slate-500">Titular:</dt>
                              <dd className="font-semibold text-slate-900">
                                {datosCobro.titular}
                              </dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    )}

                  <div className="space-y-2.5 pt-1">
                    <a
                      href={orderWhatsAppHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Enviar pedido por WhatsApp
                    </a>

                    <button
                      type="button"
                      onClick={() => {
                        setConfirmedOrder(null);
                        setCartOpen(false);
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Volver al catálogo
                    </button>
                  </div>
                </div>
              ) : carritoDetalle.length === 0 ? (
                <div className="py-12 text-center">
                  <ShoppingCart className="mx-auto h-10 w-10 text-slate-300" />
                  <p className="mt-3 text-sm font-semibold text-slate-700">
                    Tu carrito está vacío
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Agrega productos del catálogo para realizar tu pedido.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleConfirmOrder} className="space-y-4">
                  {/* Items */}
                  <ul className="space-y-2">
                    {carritoDetalle.map(
                      ({
                        cartKey,
                        item,
                        concepto,
                        precioUnitario,
                        cantidad,
                        subtotal,
                      }) => {
                        const totalItemQty = getTotalQtyInPublicoCart(
                          carrito,
                          item.id
                        );
                        const limitReached =
                          isControlarInventarioItem(item) &&
                          totalItemQty >= item.stock_actual;
                        return (
                          <li
                            key={cartKey}
                            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-slate-900">
                                {concepto}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {formatearMonedaMXN(precioUnitario)} c/u
                              </p>
                            </div>

                            <div className="flex items-center gap-2">
                              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                                <button
                                  type="button"
                                  onClick={() => updateQty(cartKey, item, -1)}
                                  className="p-1.5 text-slate-600 hover:bg-slate-100"
                                  aria-label="Disminuir"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="min-w-6 text-center text-xs font-bold text-slate-900">
                                  {cantidad}
                                </span>
                                <button
                                  type="button"
                                  disabled={limitReached}
                                  onClick={() => updateQty(cartKey, item, 1)}
                                  className="p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                                  aria-label="Aumentar"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>

                              <span className="w-20 text-right text-xs font-bold text-slate-900">
                                {formatearMonedaMXN(subtotal)}
                              </span>

                              <button
                                type="button"
                                onClick={() => removeFromCart(cartKey)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                aria-label="Eliminar producto"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </li>
                        );
                      }
                    )}
                  </ul>

                  <div className="flex items-center justify-between rounded-xl bg-slate-100 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-600">
                      Total del pedido
                    </span>
                    <span className="text-base font-extrabold text-slate-900">
                      {formatearMonedaMXN(totalCarrito)}
                    </span>
                  </div>

                  {checkoutError && (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{checkoutError}</span>
                    </div>
                  )}

                  {/* Datos del cliente */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        Tu nombre *
                      </label>
                      <input
                        type="text"
                        required
                        value={clienteNombre}
                        onChange={(e) => setClienteNombre(e.target.value)}
                        placeholder="Ej. Laura Méndez"
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        Tu celular (10 dígitos) *
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        required
                        value={clienteCelular}
                        onChange={(e) => setClienteCelular(e.target.value)}
                        placeholder="9991234567"
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                      />
                    </div>
                  </div>

                  {/* Método de pago */}
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Método de pago
                    </label>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      {(
                        [
                          ...(mediosPago.efectivo
                            ? [
                                {
                                  id: 'efectivo' as const,
                                  label: 'Efectivo',
                                  Icon: Banknote,
                                },
                              ]
                            : []),
                          ...(mediosPago.transferencia_spei
                            ? [
                                {
                                  id: 'transferencia' as const,
                                  label: 'Transferencia SPEI',
                                  Icon: Landmark,
                                },
                              ]
                            : []),
                          ...(mediosPago.tarjeta
                            ? [
                                {
                                  id: 'tarjeta' as const,
                                  label: 'Tarjeta',
                                  Icon: CreditCard,
                                },
                              ]
                            : []),
                          ...(mediosPago.billetera_digital
                            ? [
                                {
                                  id: 'billetera_digital' as const,
                                  label: 'Billetera Digital',
                                  Icon: Smartphone,
                                },
                              ]
                            : []),
                          ...(!mediosPago.efectivo &&
                          !mediosPago.transferencia_spei &&
                          !mediosPago.tarjeta &&
                          !mediosPago.billetera_digital
                            ? [
                                {
                                  id: 'efectivo' as const,
                                  label: 'Efectivo',
                                  Icon: Banknote,
                                },
                                {
                                  id: 'transferencia' as const,
                                  label: 'Transferencia',
                                  Icon: Landmark,
                                },
                              ]
                            : []),
                        ]
                      ).map(({ id, label, Icon }) => {
                        const selected = metodoPago === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setMetodoPago(id)}
                            style={
                              selected
                                ? {
                                    borderColor: identidad.color_acento,
                                    backgroundColor: hexToRgba(
                                      identidad.color_acento,
                                      0.08
                                    ),
                                    color: identidad.color_primario,
                                  }
                                : undefined
                            }
                            className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold transition ${
                              selected
                                ? ''
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                            {label}
                          </button>
                        );
                      })}
                    </div>

                    {(metodoPago === 'transferencia' ||
                      metodoPago === 'billetera_digital') && (
                      <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                        {mediosPago.detalle_cuenta && (
                          <p className="mb-2 font-semibold text-slate-800">
                            {mediosPago.detalle_cuenta}
                          </p>
                        )}
                        {hasBankDetails ? (
                          <div className="space-y-1.5">
                            <p className="font-bold text-slate-900">
                              Datos bancarios para transferencia
                            </p>
                            {datosCobro.banco && (
                              <p className="text-slate-600">
                                Banco:{' '}
                                <strong className="text-slate-900">
                                  {datosCobro.banco}
                                </strong>
                              </p>
                            )}
                            {datosCobro.titular && (
                              <p className="text-slate-600">
                                Titular:{' '}
                                <strong className="text-slate-900">
                                  {datosCobro.titular}
                                </strong>
                              </p>
                            )}
                            {datosCobro.clabe && (
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5">
                                <span className="font-mono font-bold text-slate-900">
                                  {datosCobro.clabe}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyClabe()}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-900"
                                >
                                  {copiedClabe ? (
                                    <>
                                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                                      Copiada
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3.5 w-3.5" />
                                      Copiar CLABE
                                    </>
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        ) : !mediosPago.detalle_cuenta ? (
                          <p className="text-slate-600">
                            Solicita los datos de pago por WhatsApp al confirmar tu pedido.
                          </p>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Notas o indicaciones (opcional)
                    </label>
                    <textarea
                      rows={2}
                      value={notas}
                      onChange={(e) => setNotas(e.target.value)}
                      placeholder="Ej. Sin cebolla, paso a recoger a las 5 pm..."
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    style={{
                      backgroundColor: identidad.color_primario,
                      color: primaryFg,
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold shadow-sm transition hover:brightness-110 disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Registrando pedido...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Confirmar pedido · {formatearMonedaMXN(totalCarrito)}
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Reserva de Cita Pública */}
      {citaModalOpen && agendaCitasActivo && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 sm:items-center sm:p-4">
          <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl">
            <div
              className="flex items-center justify-between px-5 py-4"
              style={{
                backgroundColor: identidad.color_primario,
                color: primaryFg,
              }}
            >
              <div className="flex items-center gap-2.5">
                <CalendarDays className="h-5 w-5" />
                <div>
                  <h2 className="text-base font-bold">
                    {confirmedCita ? '¡Cita solicitada!' : 'Agendar cita'}
                  </h2>
                  <p className="text-[11px] opacity-80">{empresa.nombre}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={submittingCita}
                onClick={() => setCitaModalOpen(false)}
                className="rounded-lg p-1.5 hover:bg-white/15"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {confirmedCita ? (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
                    <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" />
                    <p className="mt-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                      Folio de cita
                    </p>
                    <p className="mt-0.5 font-mono text-lg font-extrabold text-slate-900">
                      {confirmedCita.folio}
                    </p>
                    <p className="mt-1 text-xs text-emerald-800">
                      Tu solicitud quedó registrada. Confirma tu asistencia por WhatsApp.
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                    <p>
                      Fecha:{' '}
                      <strong className="text-slate-900">
                        {formatearFechaCorta(`${confirmedCita.fecha}T12:00:00`)}
                      </strong>
                    </p>
                    <p>
                      Hora:{' '}
                      <strong className="text-slate-900">
                        {formatearHora12(confirmedCita.hora)}
                      </strong>
                    </p>
                    <p>
                      Servicio:{' '}
                      <strong className="text-slate-900">
                        {confirmedCita.servicioNombre}
                      </strong>
                    </p>
                    <p>
                      Cliente:{' '}
                      <strong className="text-slate-900">
                        {confirmedCita.clienteNombre} (
                        {formatearCelularMX(confirmedCita.clienteCelular)})
                      </strong>
                    </p>
                  </div>

                  <a
                    href={`${
                      identidad.whatsapp
                        ? `https://wa.me/52${identidad.whatsapp}`
                        : 'https://wa.me/'
                    }?text=${encodeURIComponent(
                      `Hola *${empresa.nombre}*, acabo de reservar una cita:\n\n📅 *Folio:* ${confirmedCita.folio}\n🗓 *Fecha:* ${formatearFechaCorta(`${confirmedCita.fecha}T12:00:00`)}\n🕒 *Hora:* ${formatearHora12(confirmedCita.hora)}\n🛠 *Servicio:* ${confirmedCita.servicioNombre}\n👤 *Nombre:* ${confirmedCita.clienteNombre}\n📱 *Celular:* ${formatearCelularMX(confirmedCita.clienteCelular)}${confirmedCita.notas ? `\n📝 *Notas:* ${confirmedCita.notas}` : ''}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Confirmar cita por WhatsApp
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      setConfirmedCita(null);
                      setCitaModalOpen(false);
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Volver a la tienda
                  </button>
                </div>
              ) : (
                <form onSubmit={handleConfirmCita} className="space-y-4">
                  {citaError && (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{citaError}</span>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Elige la fecha *
                    </label>
                    <input
                      type="date"
                      min={hoyIso}
                      required
                      value={fechaCita}
                      onChange={(e) => setFechaCita(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                    />
                  </div>

                  {disponibilidadCita.fechaValida &&
                  !disponibilidadCita.abierto ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      <div>
                        <p className="font-bold">
                          {disponibilidadCita.mensajeCerrado}
                        </p>
                        <p className="mt-0.5 text-[11px] text-rose-700">
                          El día {disponibilidadCita.diaNombre} no tenemos servicio. Por favor selecciona otro día en el calendario.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-semibold text-slate-700">
                          Horarios disponibles ({disponibilidadCita.diaNombre}) *
                        </label>
                        {loadingHorasCita ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Consultando...
                          </span>
                        ) : (
                          disponibilidadCita.aperturaLabel &&
                          disponibilidadCita.cierreLabel && (
                            <span className="text-[11px] text-slate-500">
                              {disponibilidadCita.aperturaLabel} –{' '}
                              {disponibilidadCita.cierreLabel}
                            </span>
                          )
                        )}
                      </div>

                      {disponibilidadCita.slots.length === 0 ? (
                        <p className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                          No hay horarios disponibles para esta fecha.
                        </p>
                      ) : (
                        <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                          {disponibilidadCita.slots.map((slot) => {
                            const selected = horaCita === slot.hora;
                            return (
                              <button
                                key={slot.hora}
                                type="button"
                                disabled={!slot.disponible}
                                onClick={() => setHoraCita(slot.hora)}
                                style={
                                  selected && slot.disponible
                                    ? {
                                        backgroundColor:
                                          identidad.color_primario,
                                        color: primaryFg,
                                        borderColor: identidad.color_primario,
                                      }
                                    : undefined
                                }
                                className={`rounded-xl border px-2 py-2 text-center text-[11px] font-semibold transition ${
                                  !slot.disponible
                                    ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through'
                                    : selected
                                      ? 'shadow-xs'
                                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
                                }`}
                                title={
                                  slot.ocupado
                                    ? 'Horario ya reservado'
                                    : slot.pasado
                                      ? 'Horario pasado'
                                      : slot.label
                                }
                              >
                                {slot.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Servicio o motivo
                    </label>
                    {catalogoDisponible.length > 0 && (
                      <select
                        value={citaServicioId}
                        onChange={(e) => setCitaServicioId(e.target.value)}
                        disabled={!disponibilidadCita.abierto}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:bg-slate-100"
                      >
                        <option value="">Otro motivo / servicio</option>
                        {catalogoDisponible.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.nombre}
                            {it.duracion_min && it.duracion_min > 0
                              ? ` (${it.duracion_min} min)`
                              : ''}
                          </option>
                        ))}
                      </select>
                    )}
                    {!citaServicioId && (
                      <input
                        type="text"
                        disabled={!disponibilidadCita.abierto}
                        value={citaServicioCustom}
                        onChange={(e) => setCitaServicioCustom(e.target.value)}
                        placeholder="Ej. Consulta, corte, cotización..."
                        className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:bg-slate-100"
                      />
                    )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Tu nombre *
                      </label>
                      <input
                        type="text"
                        required
                        disabled={!disponibilidadCita.abierto}
                        value={citaNombre}
                        onChange={(e) => setCitaNombre(e.target.value)}
                        placeholder="Ej. Laura Méndez"
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700">
                        Tu celular (10 dígitos) *
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        required
                        disabled={!disponibilidadCita.abierto}
                        value={citaCelular}
                        onChange={(e) => setCitaCelular(e.target.value)}
                        placeholder="9991234567"
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:bg-slate-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Notas (opcional)
                    </label>
                    <textarea
                      rows={2}
                      disabled={!disponibilidadCita.abierto}
                      value={citaNotas}
                      onChange={(e) => setCitaNotas(e.target.value)}
                      placeholder="Comentarios adicionales..."
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 disabled:bg-slate-100"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={
                      submittingCita ||
                      !disponibilidadCita.abierto ||
                      !horaCita
                    }
                    style={{
                      backgroundColor: identidad.color_primario,
                      color: primaryFg,
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submittingCita ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Reservando cita...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Confirmar cita
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Widget de Chat Vivo "Asistente XIRE" */}
      <AsistenteChatWidget
        empresaId={empresa.id}
        slug={empresa.slug}
        empresaNombre={empresa.nombre}
        empresaGiro={empresa.giro}
        giroMaestro={giroMaestro}
        modulosActivos={modulosActivos}
        requisitosCalificacion={empresa.requisitos_calificacion ?? ''}
        mediosPago={mediosPago}
        identidad={identidad}
        datosCobro={datosCobro}
        catalogo={catalogoDisponible}
        agendaActiva={agendaCitasActivo}
        hasStickyCartBar={!esCaptacion && totalUnidades > 0}
        hiddenByModal={cartOpen || citaModalOpen}
        openTrigger={chatOpenTrigger}
        onCatalogRefresh={refreshCatalogoSilent}
      />
    </div>
  );
}
