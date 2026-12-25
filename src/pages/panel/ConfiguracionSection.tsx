import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import ConfiguracionFiscal from '../../components/ConfiguracionFiscal';
import {
  AlertCircle,
  Banknote,
  Bot,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  CreditCard,
  FileCheck2,
  Image as ImageIcon,
  Landmark,
  Loader2,
  MapPin,
  MessageCircle,
  Palette,
  Save,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  Truck,
  Upload,
  Utensils,
  Wand2,
  Wrench,
} from 'lucide-react';
import {
  DEFAULT_MEDIOS_PAGO_DIGITALES,
  DEFAULT_MODULOS_VACIOS,
  getDefaultModulosParaGiro,
  GIROS_CONFIG,
  GIROS_MAESTROS_LIST,
  MODULOS_OPERATIVOS_META,
  parseGiroMaestro,
  parseMediosPagoDigitales,
  parseModulosActivos,
  type GiroMaestroId,
  type MediosPagoDigitales,
  type ModuloOperativoKey,
  type ModulosActivos,
} from '@/config/girosConfig';
import {
  buildChatXireContextPayload,
  buildFallbackPromptGenerado,
  buildPlantillaPromptNegocio,
} from '@/lib/asistente';
import {
  DEFAULT_ASISTENTE_NOMBRE,
  DEFAULT_BRAND_ACCENT,
  DEFAULT_BRAND_PRIMARY,
  extractColorsFromLogoImage,
  getContrastTextColor,
  hexToRgba,
  mergeBloquesActivos,
  mergeIdentidadVisual,
  normalizeHexColor,
  PALETAS_MARCA_SUGERIDAS,
  parseDatosCobro,
  parseIdentidadVisual,
  uploadXireMediaImage,
} from '@/lib/branding';
import {
  buildDefaultHorariosEstructurados,
  DIAS_SEMANA_LABELS,
  DIAS_SEMANA_ORDEN,
  generarTextoResumenHorarios,
  hora24AMinutos,
  MAX_HORA_MINUTOS,
  minutosAHora24,
  OPCIONES_HORA_30_MIN,
} from '@/lib/horarios';
import { leerJsonObjeto } from '@/lib/format';
import { extraerDiezDigitosMX, formatearCelularMX } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type {
  CatalogoItem,
  Empresa,
  HorarioDiaConfig,
  HorarioDiaSemana,
  Json,
  PerfilUsuario,
  TonoAsistente,
} from '@/types/database';

interface ConfiguracionSectionProps {
  empresa: Empresa;
  perfil: PerfilUsuario;
  catalogo?: CatalogoItem[];
  onRefreshData: () => Promise<void>;
}

const REGIMENES_FISCALES_MX = [
  '626 - Régimen Simplificado de Confianza (RESICO)',
  '612 - Personas Físicas con Actividades Empresariales y Profesionales',
  '601 - General de Ley Personas Morales',
  '625 - Actividades Empresariales con ingresos a través de Plataformas Tecnológicas',
  '621 - Incorporación Fiscal',
  'Otro',
];

const TONOS_ASISTENTE: {
  id: TonoAsistente;
  label: string;
  desc: string;
}[] = [
  {
    id: 'amigable',
    label: 'Amigable',
    desc: 'Cercano, cálido y con trato ameno.',
  },
  {
    id: 'elegante',
    label: 'Elegante',
    desc: 'Cordial, formal y de trato distinguido.',
  },
  {
    id: 'directo',
    label: 'Directo',
    desc: 'Claro, breve y al grano.',
  },
];

const GIRO_ICONS: Record<GiroMaestroId, typeof Store> = {
  gastronomia: Utensils,
  comercio: ShoppingBag,
  citas: CalendarDays,
  talleres: Wrench,
  captacion: Briefcase,
};

export function ConfiguracionSection({
  empresa,
  perfil,
  catalogo = [],
  onRefreshData,
}: ConfiguracionSectionProps) {
  const esDueno = perfil.rol === 'dueno';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const paletteCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const syncedEmpresaIdRef = useRef<string | null>(null);

  // Arquitectura camaleónica (5 Giros Maestros + Interruptores + Economía Digital)
  const [giroMaestro, setGiroMaestro] = useState<GiroMaestroId>('comercio');
  const [modulosActivos, setModulosActivos] = useState<ModulosActivos>(() => ({
    ...DEFAULT_MODULOS_VACIOS,
  }));
  const [giroPrecargadoNotice, setGiroPrecargadoNotice] = useState<string | null>(
    null
  );
  const [requisitosCalificacion, setRequisitosCalificacion] = useState('');
  const [mediosPagoDigitales, setMediosPagoDigitales] =
    useState<MediosPagoDigitales>(() => ({ ...DEFAULT_MEDIOS_PAGO_DIGITALES }));

  // Identidad visual y contacto
  const [logoUrl, setLogoUrl] = useState('');
  const [colorPrimario, setColorPrimario] = useState(DEFAULT_BRAND_PRIMARY);
  const [colorAcento, setColorAcento] = useState(DEFAULT_BRAND_ACCENT);
  const [whatsapp, setWhatsapp] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [mensajeBienvenida, setMensajeBienvenida] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [detectingColors, setDetectingColors] = useState(false);

  // Datos de cobro
  const [banco, setBanco] = useState('');
  const [clabe, setClabe] = useState('');
  const [titular, setTitular] = useState('');

  // Datos fiscales
  const [rfc, setRfc] = useState('');
  const [razonSocial, setRazonSocial] = useState('');
  const [regimen, setRegimen] = useState('');

  // Entrenamiento de Asistente XIRE y Horarios
  const [asistenteActivo, setAsistenteActivo] = useState(true);
  const [nombreAsistente, setNombreAsistente] = useState(DEFAULT_ASISTENTE_NOMBRE);
  const [tonoAsistente, setTonoAsistente] = useState<TonoAsistente>('amigable');
  const [horariosEstructurados, setHorariosEstructurados] = useState<
    HorarioDiaConfig[]
  >(() => buildDefaultHorariosEstructurados());
  const [horariosPersonalizados, setHorariosPersonalizados] = useState(false);
  const [tieneEnvio, setTieneEnvio] = useState(false);
  const [detallesEnvio, setDetallesEnvio] = useState('');
  const [reglasNegocio, setReglasNegocio] = useState('');
  const [promptNegocio, setPromptNegocio] = useState('');
  const [generatingPrompt, setGeneratingPrompt] = useState(false);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const resumenHorariosGenerado = useMemo(
    () => generarTextoResumenHorarios(horariosEstructurados),
    [horariosEstructurados]
  );

  const modulosOrdenados = useMemo(() => {
    const sugeridos = GIROS_CONFIG[giroMaestro].modulosSugeridos;
    const rank = new Map<ModuloOperativoKey, number>();
    sugeridos.forEach((key, index) => rank.set(key, index));

    return [...MODULOS_OPERATIVOS_META].sort((a, b) => {
      const ra = rank.get(a.key) ?? 999;
      const rb = rank.get(b.key) ?? 999;
      return ra - rb;
    });
  }, [giroMaestro]);

  useEffect(() => {
    if (syncedEmpresaIdRef.current === empresa.id) return;
    syncedEmpresaIdRef.current = empresa.id;

    const parsedGiro = parseGiroMaestro(empresa.giro_maestro, empresa.giro);
    const parsedModulos = parseModulosActivos(
      empresa.modulos_activos,
      parsedGiro,
      empresa.bloques_activos,
      empresa.identidad_visual
    );
    const parsedMediosPago = parseMediosPagoDigitales(
      empresa.medios_pago_digitales
    );

    const identidad = parseIdentidadVisual(empresa.identidad_visual);
    const cobro = parseDatosCobro(empresa.datos_cobro);
    const fiscales = leerJsonObjeto(empresa.datos_fiscales);

    setGiroMaestro(parsedGiro);
    setModulosActivos(parsedModulos);
    setGiroPrecargadoNotice(null);
    setRequisitosCalificacion(empresa.requisitos_calificacion ?? '');
    setMediosPagoDigitales(parsedMediosPago);

    setLogoUrl(identidad.logo_url);
    setColorPrimario(identidad.color_primario);
    setColorAcento(identidad.color_acento);
    setWhatsapp(identidad.whatsapp);
    setUbicacion(identidad.ubicacion);
    setMensajeBienvenida(identidad.mensaje_bienvenida);

    setBanco(cobro.banco);
    setClabe(cobro.clabe);
    setTitular(cobro.titular);

    setRfc(fiscales.rfc ?? '');
    setRazonSocial(fiscales.razon_social ?? '');
    setRegimen(fiscales.regimen ?? '');

    const asistente = identidad.entrenamiento_asistente;
    setAsistenteActivo(asistente.activo);
    setNombreAsistente(asistente.nombre_asistente);
    setTonoAsistente(asistente.tono);
    if (
      asistente.horarios_estructurados &&
      asistente.horarios_estructurados.length > 0
    ) {
      setHorariosEstructurados(asistente.horarios_estructurados);
      setHorariosPersonalizados(true);
    } else {
      setHorariosEstructurados(buildDefaultHorariosEstructurados());
      setHorariosPersonalizados(false);
    }
    setTieneEnvio(parsedModulos.delivery_envios);
    setDetallesEnvio(asistente.detalles_envio);
    setReglasNegocio(asistente.reglas_negocio);
    setPromptNegocio(
      asistente.prompt_negocio?.trim() ||
        buildPlantillaPromptNegocio(empresa.nombre, empresa.giro)
    );
  }, [empresa]);

  function handleSelectGiroMaestro(nuevoGiro: GiroMaestroId) {
    if (!esDueno) return;
    const defaults = getDefaultModulosParaGiro(nuevoGiro);
    setGiroMaestro(nuevoGiro);
    setModulosActivos(defaults);
    setTieneEnvio(defaults.delivery_envios);
    setGiroPrecargadoNotice(
      `Se precargaron los interruptores recomendados para "${GIROS_CONFIG[nuevoGiro].nombre}". Ajusta los que necesites y presiona "Guardar cambios".`
    );
  }

  function handleToggleModuloOperativo(key: ModuloOperativoKey) {
    if (!esDueno) return;
    setModulosActivos((prev) => {
      const nextValue = !prev[key];
      if (key === 'delivery_envios') {
        setTieneEnvio(nextValue);
      }
      return {
        ...prev,
        [key]: nextValue,
      };
    });
  }

  function handleToggleMedioPago(
    key: 'efectivo' | 'transferencia_spei' | 'tarjeta' | 'billetera_digital'
  ) {
    if (!esDueno) return;
    setMediosPagoDigitales((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }

  async function handleLogoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !esDueno) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    setUploadingLogo(true);

    const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
    const safeExt = ext === 'jpeg' ? 'jpg' : ext;
    const storagePath = `${empresa.id}/logo-${Date.now()}.${safeExt}`;

    const { publicUrl, error } = await uploadXireMediaImage(file, storagePath);
    if (error || !publicUrl) {
      setErrorMsg(error ?? 'No se pudo subir el logotipo.');
      setUploadingLogo(false);
      return;
    }

    const { error: updateError } = await supabase
      .from('empresas')
      .update({
        identidad_visual: mergeIdentidadVisual(empresa.identidad_visual, {
          logo_url: publicUrl,
        }),
      })
      .eq('id', empresa.id);

    if (updateError) {
      setLogoUrl(publicUrl);
      setErrorMsg(
        `El logo se subió, pero falló al guardar en empresa: ${updateError.message}`
      );
      setUploadingLogo(false);
      return;
    }

    setLogoUrl(publicUrl);
    await onRefreshData();
    setUploadingLogo(false);
    setSuccessMsg('Logotipo actualizado correctamente.');
  }

  function handleRemoveLogo() {
    if (!esDueno) return;
    setLogoUrl('');
  }

  async function handleDetectLogoColors() {
    if (!esDueno || !logoUrl || !paletteCanvasRef.current) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    setDetectingColors(true);

    try {
      const detected = await extractColorsFromLogoImage(
        logoUrl,
        paletteCanvasRef.current
      );
      setColorPrimario(detected.color_primario);
      setColorAcento(detected.color_acento);
      setSuccessMsg(
        `Paleta detectada (${detected.color_primario.toUpperCase()} / ${detected.color_acento.toUpperCase()}). Revisa la vista previa y presiona "Guardar cambios" para aplicarla.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudieron detectar los colores del logotipo.'
      );
    } finally {
      setDetectingColors(false);
    }
  }

  function handleToggleDiaHorario(dia: HorarioDiaSemana) {
    if (!esDueno) return;
    setHorariosEstructurados((prev) =>
      prev.map((item) =>
        item.dia_semana === dia ? { ...item, abierto: !item.abierto } : item
      )
    );
  }

  function handleChangeHoraDia(
    dia: HorarioDiaSemana,
    campo: 'apertura' | 'cierre',
    valor: string
  ) {
    if (!esDueno) return;
    setHorariosEstructurados((prev) =>
      prev.map((item) => {
        if (item.dia_semana !== dia) return item;
        if (campo === 'apertura') {
          const apMin = hora24AMinutos(valor) ?? 9 * 60;
          const ciMin = hora24AMinutos(item.cierre) ?? 19 * 60;
          let nextCierre = item.cierre;
          if (ciMin <= apMin) {
            nextCierre = minutosAHora24(Math.min(MAX_HORA_MINUTOS, apMin + 30));
          }
          // Si apertura quedó en 23:30, retrocede a 23:00 para mantener al menos 30 min de ventana
          const safeApertura =
            apMin >= MAX_HORA_MINUTOS
              ? minutosAHora24(MAX_HORA_MINUTOS - 30)
              : valor;
          return {
            ...item,
            apertura: safeApertura,
            cierre: nextCierre,
          };
        }
        const apMin = hora24AMinutos(item.apertura) ?? 9 * 60;
        const ciMin = hora24AMinutos(valor) ?? 19 * 60;
        if (ciMin <= apMin) {
          return item;
        }
        return { ...item, cierre: valor };
      })
    );
  }

  function handleAplicarHorarioRapido(diasObjetivo: HorarioDiaSemana[]) {
    if (!esDueno) return;
    setHorariosEstructurados((prev) => {
      const lunes = prev.find((h) => h.dia_semana === 1);
      const aperturaBase = lunes?.apertura || '09:00';
      const cierreBase = lunes?.cierre || '19:00';
      const setTarget = new Set<HorarioDiaSemana>(diasObjetivo);

      return prev.map((item) => {
        if (!setTarget.has(item.dia_semana)) return item;
        return {
          ...item,
          abierto: true,
          apertura: aperturaBase,
          cierre: cierreBase,
        };
      });
    });
  }

  async function handleGeneratePromptWithAI() {
    if (!esDueno || generatingPrompt) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setGeneratingPrompt(true);

    const identidadActual = parseIdentidadVisual(empresa.identidad_visual);
    const cobroActual = {
      banco: banco.trim(),
      clabe: clabe.replace(/\D/g, ''),
      titular: titular.trim(),
    };

    const payloadContext = buildChatXireContextPayload({
      empresaNombre: empresa.nombre,
      giro: empresa.giro,
      identidad: {
        ...identidadActual,
        whatsapp: extraerDiezDigitosMX(whatsapp.trim()) ?? identidadActual.whatsapp,
        ubicacion: ubicacion.trim(),
        mensaje_bienvenida: mensajeBienvenida.trim(),
        entrenamiento_asistente: {
          activo: asistenteActivo,
          nombre_asistente: nombreAsistente.trim() || DEFAULT_ASISTENTE_NOMBRE,
          tono: tonoAsistente,
          horarios: resumenHorariosGenerado,
          horarios_estructurados: horariosEstructurados,
          tiene_envio: tieneEnvio,
          detalles_envio: detallesEnvio.trim(),
          reglas_negocio: reglasNegocio.trim(),
          prompt_negocio: promptNegocio.trim(),
        },
      },
      datosCobro: cobroActual,
      catalogo,
      horariosEstructuradosOverride: horariosEstructurados,
    });

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'generar_prompt',
          context: payloadContext,
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        prompt?: string;
      } | null;

      if (response.ok && data?.ok && typeof data.prompt === 'string' && data.prompt.trim()) {
        setPromptNegocio(data.prompt.trim());
        setSuccessMsg(
          'Instrucciones redactadas con IA listas. Revísalas y haz clic en "Guardar cambios" para aplicarlas.'
        );
        setGeneratingPrompt(false);
        return;
      }
    } catch {
      // Fallback local sin costo si el endpoint no está disponible o sin API Key
    }

    const fallbackPrompt = buildFallbackPromptGenerado({
      empresaNombre: empresa.nombre,
      giro: empresa.giro,
      horariosEstructurados,
      tieneEnvio,
      detallesEnvio,
      ubicacion,
      reglasNegocio,
      notaActual: promptNegocio,
      catalogo,
      catalogosVisuales: identidadActual.catalogos_visuales,
    });

    setPromptNegocio(fallbackPrompt);
    setSuccessMsg(
      'Instrucciones generadas con tus datos reales (modo respaldo local). Haz clic en "Guardar cambios" para guardarlas.'
    );
    setGeneratingPrompt(false);
  }

  async function handleSaveConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!esDueno) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanWhatsappRaw = whatsapp.trim();
    let cleanWhatsapp = '';
    if (cleanWhatsappRaw.length > 0) {
      const diez = extraerDiezDigitosMX(cleanWhatsappRaw);
      if (!diez) {
        setErrorMsg(
          'El WhatsApp del negocio debe tener exactamente 10 dígitos válidos.'
        );
        return;
      }
      cleanWhatsapp = diez;
    }

    const cleanClabe = clabe.replace(/\D/g, '');
    if (cleanClabe.length > 0 && cleanClabe.length !== 18) {
      setErrorMsg('La CLABE interbancaria debe tener exactamente 18 dígitos.');
      return;
    }

    const cleanRfc = rfc.trim().toUpperCase();
    if (cleanRfc.length > 0 && (cleanRfc.length < 12 || cleanRfc.length > 13)) {
      setErrorMsg('El RFC debe tener 12 caracteres (moral) o 13 (física).');
      return;
    }

    const cleanPrimary = normalizeHexColor(colorPrimario, DEFAULT_BRAND_PRIMARY);
    const cleanAccent = normalizeHexColor(colorAcento, DEFAULT_BRAND_ACCENT);
    const cleanNombreAsistente =
      nombreAsistente.trim() || DEFAULT_ASISTENTE_NOMBRE;

    const existingCobro = leerJsonObjeto(empresa.datos_cobro);
    const existingFiscales = leerJsonObjeto(empresa.datos_fiscales);

    const nextIdentidadVisual: Json = mergeIdentidadVisual(
      empresa.identidad_visual,
      {
        logo_url: logoUrl.trim(),
        color_primario: cleanPrimary,
        color_acento: cleanAccent,
        whatsapp: cleanWhatsapp,
        ubicacion: ubicacion.trim(),
        mensaje_bienvenida: mensajeBienvenida.trim(),
        entrenamiento_asistente: {
          activo: asistenteActivo,
          nombre_asistente: cleanNombreAsistente,
          tono: tonoAsistente,
          horarios: resumenHorariosGenerado,
          horarios_estructurados: horariosEstructurados as unknown as Json,
          tiene_envio: tieneEnvio,
          detalles_envio: detallesEnvio.trim(),
          reglas_negocio: reglasNegocio.trim(),
          prompt_negocio: promptNegocio.trim(),
        },
      }
    );

    const nextBloquesActivos: Json = mergeBloquesActivos(
      empresa.bloques_activos,
      {
        agenda_citas: modulosActivos.agenda_citas,
      }
    );

    const nextDatosCobro: Json = {
      ...existingCobro,
      banco: banco.trim(),
      clabe: cleanClabe,
      titular: titular.trim(),
    };

    const nextDatosFiscales: Json = {
      ...existingFiscales,
      rfc: cleanRfc,
      razon_social: razonSocial.trim(),
      regimen: regimen.trim(),
    };

    const nextMediosPagoDigitales: Json = {
      efectivo: mediosPagoDigitales.efectivo,
      transferencia_spei: mediosPagoDigitales.transferencia_spei,
      tarjeta: mediosPagoDigitales.tarjeta,
      billetera_digital: mediosPagoDigitales.billetera_digital,
      detalle_cuenta: mediosPagoDigitales.detalle_cuenta.trim(),
    };

    setSaving(true);

    const { error } = await supabase
      .from('empresas')
      .update({
        giro_maestro: giroMaestro,
        modulos_activos: modulosActivos as unknown as Json,
        requisitos_calificacion: requisitosCalificacion.trim(),
        medios_pago_digitales: nextMediosPagoDigitales,
        identidad_visual: nextIdentidadVisual,
        bloques_activos: nextBloquesActivos,
        datos_cobro: nextDatosCobro,
        datos_fiscales: nextDatosFiscales,
      })
      .eq('id', empresa.id);

    if (error) {
      setErrorMsg(`No se pudo guardar la configuración: ${error.message}`);
      setSaving(false);
      return;
    }

    setColorPrimario(cleanPrimary);
    setColorAcento(cleanAccent);
    setWhatsapp(cleanWhatsapp);
    setNombreAsistente(cleanNombreAsistente);
    setHorariosPersonalizados(true);
    setGiroPrecargadoNotice(null);
    await onRefreshData();
    setSaving(false);
    setSuccessMsg(
      'Configuración camaleónica, módulos operativos, medios de pago, horarios, asistente e información fiscal actualizados correctamente.'
    );
  }

  const previewPrimary = normalizeHexColor(colorPrimario, DEFAULT_BRAND_PRIMARY);
  const previewAccent = normalizeHexColor(colorAcento, DEFAULT_BRAND_ACCENT);
  const previewPrimaryFg = getContrastTextColor(previewPrimary);
  const previewAccentFg = getContrastTextColor(previewAccent);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900">
          Configuración de Empresa
        </h2>
        <p className="text-sm text-slate-500">
          Personaliza la identidad visual de tu marca, datos de contacto, cobros y facturación.
        </p>
      </div>

      {!esDueno && (
        <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-800">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Estás viendo la configuración en modo lectura. Solo el dueño puede modificar estos datos.
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSaveConfig} className="grid gap-6 lg:grid-cols-2">
        {/* Giro Maestro Camaleónico (Selector de 5 tarjetas) */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="text-brand-accent h-4 w-4" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Giro Maestro del Negocio (Modo Camaleónico)
                </h3>
                <p className="text-xs text-slate-500">
                  Elige el modelo operativo de tu negocio. XIRE adapta automáticamente tu menú lateral y precarga los interruptores recomendados.
                </p>
              </div>
            </div>
            <span className="badge-brand-accent rounded-full px-2.5 py-1 text-[11px] font-bold">
              {GIROS_CONFIG[giroMaestro].nombre}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {GIROS_MAESTROS_LIST.map((giroItem) => {
              const Icon = GIRO_ICONS[giroItem.id];
              const selected = giroMaestro === giroItem.id;
              return (
                <button
                  key={giroItem.id}
                  type="button"
                  disabled={!esDueno}
                  onClick={() => handleSelectGiroMaestro(giroItem.id)}
                  className={`group flex flex-col justify-between rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    selected
                      ? 'border-slate-900 bg-slate-900/5 ring-2 ring-slate-900/15 shadow-xs'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border ${
                          selected
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 group-hover:bg-white'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      {selected && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      )}
                    </div>

                    <p className="mt-3 text-xs font-bold text-slate-900">
                      {giroItem.nombre}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                      {giroItem.ejemplos.slice(0, 4).join(' · ')}
                    </p>
                  </div>

                  <span
                    className={`mt-3 inline-flex w-fit rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                      selected
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {giroItem.badge}
                  </span>
                </button>
              );
            })}
          </div>

          {giroPrecargadoNotice && (
            <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
              <span>{giroPrecargadoNotice}</span>
            </div>
          )}
        </section>

        {/* Interruptores Operativos de tu Negocio */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="text-brand-accent h-4 w-4" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Interruptores Operativos de tu Negocio
                </h3>
                <p className="text-xs text-slate-500">
                  Enciende o apaga cada capacidad operativa según cómo trabaja tu equipo hoy.
                </p>
              </div>
            </div>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
              {Object.values(modulosActivos).filter(Boolean).length} módulos activos
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {modulosOrdenados.map((meta) => {
              const activo = modulosActivos[meta.key];
              const esRecomendado =
                GIROS_CONFIG[giroMaestro].modulosDefault[meta.key];
              return (
                <div
                  key={meta.key}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 transition ${
                    activo
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-xs font-bold text-slate-900">
                        {meta.pregunta}
                      </p>
                      {esRecomendado && (
                        <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                          Recomendado
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                      {meta.descripcion}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={activo}
                    aria-label={meta.pregunta}
                    disabled={!esDueno}
                    onClick={() => handleToggleModuloOperativo(meta.key)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      activo
                        ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <span
                      className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                        activo ? 'bg-emerald-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                          activo ? 'translate-x-3.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                    <span>{activo ? 'Sí' : 'No'}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {(giroMaestro === 'captacion' ||
            modulosActivos.filtro_leads_documentos) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
              <div className="flex items-start gap-2.5">
                <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="w-full">
                  <label
                    htmlFor="xire-requisitos-calificacion"
                    className="block text-xs font-bold text-slate-900"
                  >
                    Requisitos para Calificar Prospectos (Aduana Comercial)
                  </label>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Define qué información o documentos debe cumplir el prospecto (ej. INE, comprobante de ingresos, presupuesto mínimo, zona o enganche) antes de agendar visita o pasar con un asesor.
                  </p>
                  <textarea
                    id="xire-requisitos-calificacion"
                    rows={3}
                    disabled={!esDueno}
                    value={requisitosCalificacion}
                    onChange={(e) => setRequisitosCalificacion(e.target.value)}
                    placeholder="Ej. 1) Presupuesto o crédito preaprobado, 2) Zona de interés, 3) Identificación oficial (INE) y comprobante de domicilio para apartados o visitas."
                    className="mt-2.5 w-full rounded-xl border border-amber-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 disabled:bg-slate-100 disabled:text-slate-500"
                  />
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Identidad Visual y Contacto del Negocio */}
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Palette className="text-brand-accent h-4 w-4" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Identidad Visual y Contacto del Negocio
              </h3>
              <p className="text-xs text-slate-500">
                Tu logotipo, colores y datos de contacto se aplican automáticamente en este panel y en tu tienda pública.
              </p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Columna izquierda: Logotipo + Paleta */}
            <div className="space-y-5 lg:col-span-7">
              {/* Logotipo */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <label className="block text-xs font-semibold text-slate-800">
                  Logotipo del negocio
                </label>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Formatos PNG, JPG o WEBP (máx. 5 MB). Se mostrará en la barra lateral y en tu catálogo público.
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-4">
                  <div className="flex h-16 min-w-16 max-w-[220px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-xs">
                    {logoUrl ? (
                      <img
                        src={logoUrl}
                        alt={`Logo de ${empresa.nombre}`}
                        className="max-h-full max-w-full w-auto object-contain"
                      />
                    ) : (
                      <ImageIcon className="h-7 w-7 text-slate-300" />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={!esDueno || uploadingLogo}
                      onChange={(e) => void handleLogoChange(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={!esDueno || uploadingLogo}
                      onClick={() => fileInputRef.current?.click()}
                      className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60"
                    >
                      {uploadingLogo ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Subiendo logo...
                        </>
                      ) : (
                        <>
                          <Upload className="h-3.5 w-3.5" />
                          {logoUrl ? 'Cambiar logotipo' : 'Subir logotipo'}
                        </>
                      )}
                    </button>

                    {logoUrl && esDueno && (
                      <button
                        type="button"
                        disabled={uploadingLogo}
                        onClick={handleRemoveLogo}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-rose-600 transition hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Quitar
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Selectores de color */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Color primario
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      type="color"
                      disabled={!esDueno}
                      value={previewPrimary}
                      onChange={(e) => setColorPrimario(e.target.value)}
                      className="h-10 w-12 cursor-pointer rounded-xl border border-slate-300 bg-white p-1 disabled:cursor-not-allowed disabled:opacity-60"
                    />
                    <input
                      type="text"
                      disabled={!esDueno}
                      value={colorPrimario}
                      onChange={(e) => setColorPrimario(e.target.value)}
                      placeholder="#0f172a"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 uppercase outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Color de acento
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      type="color"
                      disabled={!esDueno}
                      value={previewAccent}
                      onChange={(e) => setColorAcento(e.target.value)}
                      className="h-10 w-12 cursor-pointer rounded-xl border border-slate-300 bg-white p-1 disabled:cursor-not-allowed disabled:opacity-60"
                    />
                    <input
                      type="text"
                      disabled={!esDueno}
                      value={colorAcento}
                      onChange={(e) => setColorAcento(e.target.value)}
                      placeholder="#2563eb"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 uppercase outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50"
                    />
                  </div>
                </div>
              </div>

              {/* Extractor automático desde logotipo */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                <canvas
                  ref={paletteCanvasRef}
                  className="hidden"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800">
                    ¿Quieres usar los colores exactos de tu marca?
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Analiza tu logotipo en 1 clic ignorando fondos blancos.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!esDueno || !logoUrl || detectingColors || uploadingLogo}
                  onClick={() => void handleDetectLogoColors()}
                  style={
                    logoUrl
                      ? {
                          backgroundColor: hexToRgba(previewAccent, 0.12),
                          borderColor: hexToRgba(previewAccent, 0.35),
                          color: previewPrimary,
                        }
                      : undefined
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {detectingColors ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Analizando...
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-3.5 w-3.5" />
                      Detectar colores de mi logotipo
                    </>
                  )}
                </button>
              </div>

              {/* Paletas sugeridas */}
              <div>
                <p className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <Sparkles className="text-brand-accent h-3.5 w-3.5" />
                  Paletas rápidas sugeridas
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PALETAS_MARCA_SUGERIDAS.map((paleta) => {
                    const selected =
                      previewPrimary === paleta.color_primario &&
                      previewAccent === paleta.color_acento;
                    return (
                      <button
                        key={paleta.id}
                        type="button"
                        disabled={!esDueno}
                        onClick={() => {
                          setColorPrimario(paleta.color_primario);
                          setColorAcento(paleta.color_acento);
                        }}
                        className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                          selected
                            ? 'border-slate-900 bg-slate-900/5 text-slate-900 ring-1 ring-slate-900/20'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="inline-flex items-center -space-x-1">
                          <span
                            className="h-3.5 w-3.5 rounded-full ring-1 ring-white"
                            style={{ backgroundColor: paleta.color_primario }}
                          />
                          <span
                            className="h-3.5 w-3.5 rounded-full ring-1 ring-white"
                            style={{ backgroundColor: paleta.color_acento }}
                          />
                        </span>
                        {paleta.nombre}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Contacto y Ubicación */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    WhatsApp para recibir pedidos (10 dígitos)
                  </label>
                  <div className="relative mt-1">
                    <MessageCircle className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="tel"
                      inputMode="numeric"
                      disabled={!esDueno}
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      placeholder="9991234567"
                      className="w-full rounded-xl border border-slate-300 py-2 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Ubicación (dirección o link de Google Maps)
                  </label>
                  <div className="relative mt-1">
                    <MapPin className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      disabled={!esDueno}
                      value={ubicacion}
                      onChange={(e) => setUbicacion(e.target.value)}
                      placeholder="Av. Reforma #120 o https://maps.app.goo.gl/..."
                      className="w-full rounded-xl border border-slate-300 py-2 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Mensaje de bienvenida en tu tienda
                </label>
                <textarea
                  rows={2}
                  disabled={!esDueno}
                  value={mensajeBienvenida}
                  onChange={(e) => setMensajeBienvenida(e.target.value)}
                  placeholder="Ej. ¡Bienvenido! Arma tu pedido en línea y recíbelo hoy mismo."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
            </div>

            {/* Columna derecha: Vista previa en vivo */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Vista previa en vivo
                </p>

                <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  {/* Header simulado */}
                  <div
                    className="p-4"
                    style={{
                      backgroundColor: previewPrimary,
                      color: previewPrimaryFg,
                    }}
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 min-w-12 max-w-[160px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-xs">
                        {logoUrl ? (
                          <img
                            src={logoUrl}
                            alt="Preview logo"
                            className="max-h-full max-w-full w-auto object-contain"
                          />
                        ) : (
                          <Store
                            className="h-5 w-5"
                            style={{ color: previewPrimary }}
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold">
                          {empresa.nombre}
                        </p>
                        {empresa.giro && (
                          <p className="truncate text-[11px] opacity-80">
                            {empresa.giro}
                          </p>
                        )}
                      </div>
                    </div>

                    <p className="mt-3 text-xs opacity-90">
                      {mensajeBienvenida.trim() ||
                        'Explora nuestro catálogo y realiza tu pedido en minutos.'}
                    </p>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <span
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                        style={{
                          backgroundColor: previewAccent,
                          color: previewAccentFg,
                        }}
                      >
                        <MessageCircle className="h-3 w-3" />
                        {whatsapp ? formatearCelularMX(whatsapp) : 'WhatsApp'}
                      </span>
                      {ubicacion.trim() && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-medium">
                          <MapPin className="h-3 w-3" />
                          Ubicación
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Cuerpo simulado */}
                  <div className="space-y-3 p-4">
                    <div className="flex items-center gap-2">
                      <span
                        className="rounded-full px-3 py-1 text-[11px] font-semibold"
                        style={{
                          backgroundColor: previewAccent,
                          color: previewAccentFg,
                        }}
                      >
                        Destacados
                      </span>
                      <span
                        className="rounded-full px-3 py-1 text-[11px] font-medium"
                        style={{
                          backgroundColor: hexToRgba(previewAccent, 0.12),
                          color: previewAccent,
                        }}
                      >
                        Categoría
                      </span>
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          Producto de ejemplo
                        </p>
                        <p
                          className="text-xs font-bold"
                          style={{ color: previewAccent }}
                        >
                          $149.00
                        </p>
                      </div>
                      <span
                        className="rounded-xl px-3 py-1.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: previewPrimary,
                          color: previewPrimaryFg,
                        }}
                      >
                        Agregar
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Medios de Pago Digitales (Economía Digital) */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <CreditCard className="text-brand-accent h-4 w-4" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Medios de Pago Digitales (Economía Digital)
                </h3>
                <p className="text-xs text-slate-500">
                  Declara con transparencia los medios electrónicos y cuentas receptoras autorizadas de tu negocio.
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:col-span-7">
              {[
                {
                  key: 'transferencia_spei' as const,
                  label: 'Transferencia SPEI',
                  desc: 'Pagos interbancarios directos por CLABE.',
                  icon: Landmark,
                },
                {
                  key: 'billetera_digital' as const,
                  label: 'Billeteras (Spin / Nu / Mercado Pago)',
                  desc: 'Depósitos o transferencias a cuenta digital.',
                  icon: Smartphone,
                },
                {
                  key: 'tarjeta' as const,
                  label: 'Tarjeta / Terminal',
                  desc: 'Cobro con terminal física o link de pago.',
                  icon: CreditCard,
                },
                {
                  key: 'efectivo' as const,
                  label: 'Efectivo',
                  desc: 'Pago en efectivo en mostrador o contra entrega.',
                  icon: Banknote,
                },
              ].map((medio) => {
                const Icon = medio.icon;
                const enabled = mediosPagoDigitales[medio.key];
                return (
                  <div
                    key={medio.key}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition ${
                      enabled
                        ? 'border-sky-200 bg-sky-50/40'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <Icon className="text-brand-accent mt-0.5 h-4 w-4 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">
                          {medio.label}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {medio.desc}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={medio.label}
                      disabled={!esDueno}
                      onClick={() => handleToggleMedioPago(medio.key)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                        enabled
                          ? 'border-sky-300 bg-sky-100 text-sky-900'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <span
                        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                          enabled ? 'bg-sky-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                            enabled ? 'translate-x-3.5' : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                      <span>{enabled ? 'Activo' : 'No'}</span>
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="lg:col-span-5">
              <label
                htmlFor="xire-detalle-cuenta-digital"
                className="block text-xs font-semibold text-slate-800"
              >
                Datos de transferencia / cuenta receptora
              </label>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Registra CLABE SPEI, número de tarjeta Spin/Nu, usuario de Mercado Pago o indicaciones para enviar comprobante.
              </p>
              <textarea
                id="xire-detalle-cuenta-digital"
                rows={4}
                disabled={!esDueno}
                value={mediosPagoDigitales.detalle_cuenta}
                onChange={(e) =>
                  setMediosPagoDigitales((prev) => ({
                    ...prev,
                    detalle_cuenta: e.target.value,
                  }))
                }
                placeholder="Ej. Nu México CLABE 638180000123456789 · Mercado Pago alias: xire.tienda · Enviar captura por WhatsApp."
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>
          </div>
        </section>

        {/* Datos de cobro */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Landmark className="text-brand-accent h-4 w-4" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Datos de cobro (Transferencias)
              </h3>
              <p className="text-xs text-slate-500">
                Cuenta destino para pagos de tus clientes por SPEI en POS y tienda pública.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Banco o institución
            </label>
            <input
              type="text"
              disabled={!esDueno}
              value={banco}
              onChange={(e) => setBanco(e.target.value)}
              placeholder="Ej. BBVA, Santander, NU, Mercado Pago"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              CLABE interbancaria (18 dígitos)
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={18}
              disabled={!esDueno}
              value={clabe}
              onChange={(e) => setClabe(e.target.value.replace(/\D/g, ''))}
              placeholder="012180001234567890"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Nombre del titular
            </label>
            <input
              type="text"
              disabled={!esDueno}
              value={titular}
              onChange={(e) => setTitular(e.target.value)}
              placeholder="Nombre completo o razón social titular"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>
        </section>

        {/* Datos fiscales */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Building2 className="text-brand-accent h-4 w-4" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Datos fiscales (SAT)
              </h3>
              <p className="text-xs text-slate-500">
                Información fiscal de {empresa.nombre}.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              RFC
            </label>
            <input
              type="text"
              maxLength={13}
              disabled={!esDueno}
              value={rfc}
              onChange={(e) => setRfc(e.target.value.toUpperCase())}
              placeholder="XAXX010101000"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm uppercase text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Razón social
            </label>
            <input
              type="text"
              disabled={!esDueno}
              value={razonSocial}
              onChange={(e) => setRazonSocial(e.target.value)}
              placeholder="Ej. Taquería El Sol S.A. de C.V."
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Régimen fiscal
            </label>
            <input
              type="text"
              list="xire-regimenes-sat"
              disabled={!esDueno}
              value={regimen}
              onChange={(e) => setRegimen(e.target.value)}
              placeholder="Ej. 626 - RESICO"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
            <datalist id="xire-regimenes-sat">
              {REGIMENES_FISCALES_MX.map((reg) => (
                <option key={reg} value={reg} />
              ))}
            </datalist>
          </div>
        </section>

        {/* Entrenamiento de Asistente XIRE */}
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Bot className="text-brand-accent h-4 w-4" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Entrenamiento de Asistente XIRE
                </h3>
                <p className="text-xs text-slate-500">
                  Configura la operación diaria de tu chat inteligente en la tienda pública. Usa automáticamente tu catálogo, ubicación, WhatsApp y datos de cobro.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={asistenteActivo}
              disabled={!esDueno}
              onClick={() => setAsistenteActivo((prev) => !prev)}
              className={`inline-flex items-center gap-2.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                asistenteActivo
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-slate-100 text-slate-600'
              }`}
            >
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  asistenteActivo ? 'bg-emerald-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                    asistenteActivo ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
              <span>{asistenteActivo ? 'Chat activo en tienda' : 'Chat apagado'}</span>
            </button>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Nombre y Tono */}
            <div className="space-y-4 lg:col-span-5">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Nombre del asistente
                </label>
                <input
                  type="text"
                  maxLength={40}
                  disabled={!esDueno}
                  value={nombreAsistente}
                  onChange={(e) => setNombreAsistente(e.target.value)}
                  placeholder="Ej. Xire o Lupita"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  En tu tienda se mostrará como{' '}
                  <strong className="text-slate-700">
                    “Pregúntale a {nombreAsistente.trim() || DEFAULT_ASISTENTE_NOMBRE}”
                  </strong>
                  .
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Tono de atención
                </label>
                <div className="mt-1.5 grid gap-2">
                  {TONOS_ASISTENTE.map((opcion) => {
                    const selected = tonoAsistente === opcion.id;
                    return (
                      <button
                        key={opcion.id}
                        type="button"
                        disabled={!esDueno}
                        onClick={() => setTonoAsistente(opcion.id)}
                        className={`flex items-start justify-between rounded-xl border px-3.5 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
                          selected
                            ? 'border-slate-900 bg-slate-900/5 ring-1 ring-slate-900/15'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-bold text-slate-900">
                            {opcion.label}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {opcion.desc}
                          </p>
                        </div>
                        <span
                          className={`mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 ${
                            selected
                              ? 'border-slate-900 bg-slate-900'
                              : 'border-slate-300 bg-white'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Horarios, Envíos y Reglas */}
            <div className="space-y-4 lg:col-span-7">
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="text-brand-accent h-4 w-4" />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          Horarios de atención por día
                        </span>
                        {!horariosPersonalizados && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            Predeterminado (guarda para personalizar)
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Controla el estado en vivo en tu tienda, respuestas de XIRE y disponibilidad en Agenda / Citas.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Botones rápidos */}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!esDueno}
                    onClick={() =>
                      handleAplicarHorarioRapido([1, 2, 3, 4, 5])
                    }
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Aplicar Lunes a Viernes
                  </button>
                  <button
                    type="button"
                    disabled={!esDueno}
                    onClick={() =>
                      handleAplicarHorarioRapido([1, 2, 3, 4, 5, 6])
                    }
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Aplicar Lunes a Sábado
                  </button>
                </div>

                {/* Filas de los 7 días */}
                <div className="mt-3 space-y-2">
                  {DIAS_SEMANA_ORDEN.map((diaIdx) => {
                    const config = horariosEstructurados.find(
                      (h) => h.dia_semana === diaIdx
                    ) ?? {
                      dia_semana: diaIdx,
                      abierto: diaIdx !== 0,
                      apertura: '09:00',
                      cierre: '19:00',
                    };
                    const apMin = hora24AMinutos(config.apertura) ?? 9 * 60;

                    return (
                      <div
                        key={diaIdx}
                        className={`flex flex-col gap-2 rounded-xl border px-3 py-2.5 transition sm:flex-row sm:items-center sm:justify-between ${
                          config.abierto
                            ? 'border-slate-200 bg-white'
                            : 'border-slate-200/80 bg-slate-100/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 sm:min-w-[185px]">
                          <span className="text-xs font-bold text-slate-800">
                            {DIAS_SEMANA_LABELS[diaIdx]}
                          </span>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={config.abierto}
                            disabled={!esDueno}
                            onClick={() => handleToggleDiaHorario(diaIdx)}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                              config.abierto
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-slate-300 bg-white text-slate-500'
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                config.abierto
                                  ? 'bg-emerald-500'
                                  : 'bg-slate-400'
                              }`}
                            />
                            {config.abierto ? 'Abierto' : 'Cerrado'}
                          </button>
                        </div>

                        {config.abierto ? (
                          <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:items-center">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-medium text-slate-400 sm:hidden">
                                Abre:
                              </span>
                              <select
                                aria-label={`Hora de apertura ${DIAS_SEMANA_LABELS[diaIdx]}`}
                                disabled={!esDueno}
                                value={config.apertura}
                                onChange={(e) =>
                                  handleChangeHoraDia(
                                    diaIdx,
                                    'apertura',
                                    e.target.value
                                  )
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-sky-500 disabled:bg-slate-100 disabled:text-slate-400 sm:w-32"
                              >
                                {OPCIONES_HORA_30_MIN.filter(
                                  (opt) => opt.minutes < MAX_HORA_MINUTOS
                                ).map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <span className="hidden text-xs text-slate-400 sm:inline">
                              a
                            </span>

                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-medium text-slate-400 sm:hidden">
                                Cierra:
                              </span>
                              <select
                                aria-label={`Hora de cierre ${DIAS_SEMANA_LABELS[diaIdx]}`}
                                disabled={!esDueno}
                                value={config.cierre}
                                onChange={(e) =>
                                  handleChangeHoraDia(
                                    diaIdx,
                                    'cierre',
                                    e.target.value
                                  )
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-sky-500 disabled:bg-slate-100 disabled:text-slate-400 sm:w-32"
                              >
                                {OPCIONES_HORA_30_MIN.filter(
                                  (opt) => opt.minutes > apMin
                                ).map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-1 items-center justify-end gap-2">
                            <span className="text-xs font-medium italic text-slate-400">
                              Cerrado todo el día
                            </span>
                            <select
                              aria-label={`Hora de apertura ${DIAS_SEMANA_LABELS[diaIdx]} (deshabilitado)`}
                              disabled
                              value={config.apertura}
                              className="hidden w-28 rounded-lg border border-slate-200 bg-slate-100 px-2 py-1 text-xs text-slate-400 sm:block"
                            >
                              {OPCIONES_HORA_30_MIN.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label={`Hora de cierre ${DIAS_SEMANA_LABELS[diaIdx]} (deshabilitado)`}
                              disabled
                              value={config.cierre}
                              className="hidden w-28 rounded-lg border border-slate-200 bg-slate-100 px-2 py-1 text-xs text-slate-400 sm:block"
                            >
                              {OPCIONES_HORA_30_MIN.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Resumen generado automáticamente */}
                <div className="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-600">
                  <span className="font-semibold text-slate-800">
                    Resumen automático:{' '}
                  </span>
                  <span>{resumenHorariosGenerado}</span>
                </div>
              </div>

              {/* Estado sincronizado de Agenda / Citas */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-start gap-2.5">
                  <CalendarDays className="text-brand-accent mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      Módulo de Agenda / Citas
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Se controla desde los Interruptores Operativos superiores y respeta tu horario configurado.
                    </p>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                    modulosActivos.agenda_citas
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      modulosActivos.agenda_citas ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  {modulosActivos.agenda_citas ? 'Activo' : 'Desactivado'}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Truck className="text-brand-accent h-4 w-4" />
                    <span className="text-xs font-semibold text-slate-800">
                      ¿Cuentas con envío o entrega a domicilio?
                    </span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={tieneEnvio}
                    disabled={!esDueno}
                    onClick={() => {
                      const next = !tieneEnvio;
                      setTieneEnvio(next);
                      setModulosActivos((prev) => ({
                        ...prev,
                        delivery_envios: next,
                      }));
                    }}
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      tieneEnvio
                        ? 'border-sky-200 bg-sky-50 text-sky-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <span
                      className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                        tieneEnvio ? 'bg-sky-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                          tieneEnvio ? 'translate-x-3.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                    <span>{tieneEnvio ? 'Sí realizamos envíos' : 'Solo en tienda'}</span>
                  </button>
                </div>

                <div className="mt-3">
                  <label className="block text-xs font-medium text-slate-700">
                    Detalles de envío / entrega (zonas, costo, envío gratis, tiempos)
                  </label>
                  <textarea
                    rows={2}
                    disabled={!esDueno}
                    value={detallesEnvio}
                    onChange={(e) => setDetallesEnvio(e.target.value)}
                    placeholder={
                      tieneEnvio
                        ? 'Ej. Envíos en zona centro y norte desde $35 MXN. Envío gratis en compras mayores a $499. Tiempo estimado: 45 min.'
                        : 'Ej. Por ahora solo entregas en sucursal; pedidos listos en 20 min tras confirmar.'
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Reglas del negocio y preguntas frecuentes
                </label>
                <textarea
                  rows={3}
                  disabled={!esDueno}
                  value={reglasNegocio}
                  onChange={(e) => setReglasNegocio(e.target.value)}
                  placeholder="Ej. Sí hacemos rellenos trayendo tu envase limpio. Pedidos urgentes se confirman por WhatsApp. Cambios únicamente con ticket dentro de 7 días."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
            </div>

            {/* Caja Autoservicio: Conocimiento / Prompt del Negocio */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 lg:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <label
                    htmlFor="xire-prompt-negocio"
                    className="block text-xs font-bold text-slate-900"
                  >
                    Conocimiento e instrucciones del negocio (Prompt de entrenamiento)
                  </label>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Define cómo debe atender, qué destacar y cómo cerrar ventas tu asistente. Se prellena según tu giro para evitar empezar en blanco.
                  </p>
                </div>

                {esDueno && (
                  <button
                    type="button"
                    disabled={generatingPrompt || saving}
                    onClick={() => void handleGeneratePromptWithAI()}
                    style={{
                      backgroundColor: hexToRgba(previewAccent, 0.12),
                      borderColor: hexToRgba(previewAccent, 0.35),
                      color: previewPrimary,
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-2xs transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {generatingPrompt ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Redactando con IA...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        ✨ Generar / Mejorar instrucciones con IA
                      </>
                    )}
                  </button>
                )}
              </div>

              <textarea
                id="xire-prompt-negocio"
                rows={5}
                disabled={!esDueno}
                value={promptNegocio}
                onChange={(e) => setPromptNegocio(e.target.value)}
                placeholder="Describe el estilo de atención, productos estrella, promociones vigentes y cómo guiar al cliente a comprar o agendar..."
                className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>
        </section>

        {esDueno && (
          <div className="flex justify-end lg:col-span-2">
            <button
              type="submit"
              disabled={saving || uploadingLogo}
              className="btn-brand-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Guardando cambios...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  Guardar cambios
                </>
              )}
            </button>
          </div>
        )}
       </form>
      {esDueno && empresa?.id && (
        <div className="mt-8">
          <ConfiguracionFiscal empresaId={empresa.id} />
        </div>
      )}
    </div>
  );
}
      </form>
    </div>
  );
}
