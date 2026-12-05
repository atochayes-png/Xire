import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { buildPlantillaPromptNegocio } from '@/lib/asistente';
import {
  DEFAULT_ENTRENAMIENTO_ASISTENTE,
  mergeBloquesActivos,
  parseBloquesActivos,
} from '@/lib/branding';
import { extraerDiezDigitosMX, formatearCelularMX } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type { Empresa, Json } from '@/types/database';

const GIROS_NEGOCIO = [
  'Alimentos y Bebidas',
  'Comercio / Tienda',
  'Servicios / Taller',
  'Salud / Belleza',
  'Otro',
] as const;

const PLANES_DISPONIBLES = ['Básico', 'Pro', 'Enterprise'] as const;

interface DuenoResumen {
  id: string;
  empresa_id: string;
  nombre: string;
  celular: string;
}

interface AltaExitosaResumen {
  nombreEmpresa: string;
  slug: string;
  nombreDueno: string;
  celularDueno: string;
  passwordTemporal: string;
}

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function generarPasswordTemporal(): string {
  const num = Math.floor(100 + Math.random() * 900);
  return `XIRE-${num}`;
}

function leerCampoJson(json: Json | null | undefined, key: string): string | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return null;
  }
  const value = (json as Record<string, Json | undefined>)[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function construirMensajeWhatsApp(resumen: AltaExitosaResumen, origin: string): string {
  const urlPublica = `${origin}/negocio/${resumen.slug}`;
  return [
    `¡Hola ${resumen.nombreDueno}! Tu cuenta en XIRE para *${resumen.nombreEmpresa}* ya está lista.`,
    '',
    `🏢 *Empresa:* ${resumen.nombreEmpresa}`,
    `🌐 *Enlace público:* ${urlPublica}`,
    `📱 *Celular de acceso:* ${resumen.celularDueno}`,
    `🔑 *Contraseña temporal:* ${resumen.passwordTemporal}`,
    '',
    `Ingresa en ${origin}/auth para cambiar tu contraseña y comenzar.`,
  ].join('\n');
}

export function MasterPage() {
  const { perfil, signOut } = useAuth();

  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [duenosPorEmpresa, setDuenosPorEmpresa] = useState<Record<string, DuenoResumen>>({});
  const [totalUsuarios, setTotalUsuarios] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [togglingAgendaId, setTogglingAgendaId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [nombreEmpresa, setNombreEmpresa] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [giro, setGiro] = useState<string>(GIROS_NEGOCIO[0]);
  const [rfc, setRfc] = useState('');
  const [plan, setPlan] = useState<string>(PLANES_DISPONIBLES[0]);
  const [incluirAgenda, setIncluirAgenda] = useState(false);

  const [nombreDueno, setNombreDueno] = useState('');
  const [celularDueno, setCelularDueno] = useState('');
  const [passwordTemporal, setPasswordTemporal] = useState(() => generarPasswordTemporal());
  const [copiedTempPass, setCopiedTempPass] = useState(false);

  const [altaResumen, setAltaResumen] = useState<AltaExitosaResumen | null>(null);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);

    const [empresasRes, duenosRes, usuariosRes] = await Promise.all([
      supabase
        .from('empresas')
        .select('*')
        .order('created_at', { ascending: false }),
      supabase
        .from('perfiles_usuarios')
        .select('id, empresa_id, nombre, celular')
        .eq('rol', 'dueno'),
      supabase
        .from('perfiles_usuarios')
        .select('id', { count: 'exact', head: true }),
    ]);

    if (empresasRes.error) {
      setErrorMsg(
        `No se pudieron cargar las empresas: ${empresasRes.error.message}`
      );
    } else {
      setEmpresas(empresasRes.data ?? []);
    }

    if (!duenosRes.error && duenosRes.data) {
      const map: Record<string, DuenoResumen> = {};
      for (const dueno of duenosRes.data) {
        if (dueno.empresa_id) {
          map[dueno.empresa_id] = {
            id: dueno.id,
            empresa_id: dueno.empresa_id,
            nombre: dueno.nombre,
            celular: dueno.celular,
          };
        }
      }
      setDuenosPorEmpresa(map);
    }

    if (!usuariosRes.error && typeof usuariosRes.count === 'number') {
      setTotalUsuarios(usuariosRes.count);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchDashboardData();
  }, [fetchDashboardData]);

  const empresasFiltradas = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return empresas;

    return empresas.filter((empresa) => {
      const rfcVal = leerCampoJson(empresa.datos_fiscales, 'rfc');
      const dueno = duenosPorEmpresa[empresa.id];
      const matchNombre = empresa.nombre.toLowerCase().includes(query);
      const matchSlug = empresa.slug.toLowerCase().includes(query);
      const matchGiro = empresa.giro?.toLowerCase().includes(query) ?? false;
      const matchRfc = rfcVal?.toLowerCase().includes(query) ?? false;
      const matchDueno =
        (dueno?.nombre.toLowerCase().includes(query) ?? false) ||
        (dueno?.celular.includes(query) ?? false);
      return matchNombre || matchSlug || matchGiro || matchRfc || matchDueno;
    });
  }, [duenosPorEmpresa, empresas, searchTerm]);

  const empresasActivas = useMemo(
    () => empresas.filter((e) => e.activa).length,
    [empresas]
  );

  function handleNombreEmpresaChange(value: string) {
    setNombreEmpresa(value);
    if (!slugTouched) {
      setSlug(slugify(value));
    }
  }

  function openNewModal() {
    setCreateError(null);
    setAltaResumen(null);
    setCopiedWhatsApp(false);
    setNombreEmpresa('');
    setSlug('');
    setSlugTouched(false);
    setGiro(GIROS_NEGOCIO[0]);
    setRfc('');
    setPlan(PLANES_DISPONIBLES[0]);
    setIncluirAgenda(false);
    setNombreDueno('');
    setCelularDueno('');
    setPasswordTemporal(generarPasswordTemporal());
    setCopiedTempPass(false);
    setModalOpen(true);
  }

  function closeModal() {
    if (creating) return;
    setModalOpen(false);
    setCreateError(null);
    setAltaResumen(null);
  }

  async function handleCopyTempPassword() {
    try {
      await navigator.clipboard.writeText(passwordTemporal);
      setCopiedTempPass(true);
      setTimeout(() => setCopiedTempPass(false), 2000);
    } catch {
      setCreateError(`Copia manualmente la contraseña: ${passwordTemporal}`);
    }
  }

  async function handleCopyWhatsAppSummary() {
    if (!altaResumen) return;
    const text = construirMensajeWhatsApp(altaResumen, window.location.origin);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhatsApp(true);
      setTimeout(() => setCopiedWhatsApp(false), 2500);
    } catch {
      setCreateError('No se pudo copiar automáticamente al portapapeles.');
    }
  }

  async function handleCreateEmpresa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);

    const cleanNombre = nombreEmpresa.trim();
    const cleanSlug = slugify(slug || cleanNombre);
    const cleanGiro = giro.trim();
    const cleanNombreDueno = nombreDueno.trim();
    const cleanCelular = extraerDiezDigitosMX(celularDueno) ?? celularDueno.replace(/\D/g, '');
    const cleanPassword = passwordTemporal.trim();
    const cleanRfc = rfc.trim().toUpperCase();

    if (!cleanNombre || !cleanSlug || !cleanGiro) {
      setCreateError(
        'El nombre comercial, el slug y el giro del negocio son obligatorios.'
      );
      return;
    }

    if (!cleanNombreDueno) {
      setCreateError('El nombre completo del dueño es obligatorio.');
      return;
    }

    if (!/^\d{10}$/.test(cleanCelular)) {
      setCreateError(
        'El celular de acceso del dueño debe tener exactamente 10 dígitos numéricos.'
      );
      return;
    }

    if (cleanPassword.length < 6) {
      setCreateError(
        'La contraseña temporal debe tener al menos 6 caracteres.'
      );
      return;
    }

    setCreating(true);

    const { data: celularExistente, error: checkCelularError } = await supabase
      .from('perfiles_usuarios')
      .select('id')
      .eq('celular', cleanCelular)
      .maybeSingle();

    if (checkCelularError) {
      setCreateError(
        `No se pudo validar el celular del dueño: ${checkCelularError.message}`
      );
      setCreating(false);
      return;
    }

    if (celularExistente) {
      setCreateError(
        `El celular ${formatearCelularMX(cleanCelular)} ya está registrado en otro usuario.`
      );
      setCreating(false);
      return;
    }

    const datosFiscales: Json = cleanRfc ? { rfc: cleanRfc } : {};
    const bloquesActivos: Json = { plan, agenda_citas: incluirAgenda };

    const { error: rpcError } = await supabase.rpc('crear_empresa_con_dueno', {
      p_nombre_empresa: cleanNombre,
      p_slug: cleanSlug,
      p_giro: cleanGiro,
      p_datos_fiscales: datosFiscales,
      p_bloques_activos: bloquesActivos,
      p_nombre_dueno: cleanNombreDueno,
      p_celular_dueno: cleanCelular,
      p_password_temporal: cleanPassword,
    });

    if (rpcError) {
      setCreateError(rpcError.message);
      setCreating(false);
      return;
    }

    const initialPrompt = buildPlantillaPromptNegocio(cleanNombre, cleanGiro);
    await supabase
      .from('empresas')
      .update({
        identidad_visual: {
          entrenamiento_asistente: {
            ...DEFAULT_ENTRENAMIENTO_ASISTENTE,
            prompt_negocio: initialPrompt,
          },
        } as unknown as Json,
      })
      .eq('slug', cleanSlug);

    await fetchDashboardData();

    setAltaResumen({
      nombreEmpresa: cleanNombre,
      slug: cleanSlug,
      nombreDueno: cleanNombreDueno,
      celularDueno: cleanCelular,
      passwordTemporal: cleanPassword,
    });
    setCreating(false);
  }

  async function handleToggleActiva(empresa: Empresa) {
    setTogglingId(empresa.id);
    setErrorMsg(null);

    const nextActiva = !empresa.activa;
    const { error } = await supabase
      .from('empresas')
      .update({ activa: nextActiva })
      .eq('id', empresa.id);

    if (error) {
      setErrorMsg(`Error al actualizar estado: ${error.message}`);
    } else {
      setEmpresas((prev) =>
        prev.map((item) =>
          item.id === empresa.id ? { ...item, activa: nextActiva } : item
        )
      );
    }

    setTogglingId(null);
  }

  async function handleToggleAgenda(empresa: Empresa) {
    setTogglingAgendaId(empresa.id);
    setErrorMsg(null);

    const actuales = parseBloquesActivos(empresa.bloques_activos);
    const nextAgenda = !actuales.agenda_citas;
    const nextBloques = mergeBloquesActivos(empresa.bloques_activos, {
      agenda_citas: nextAgenda,
    });

    const { error } = await supabase
      .from('empresas')
      .update({ bloques_activos: nextBloques })
      .eq('id', empresa.id);

    if (error) {
      setErrorMsg(`Error al actualizar bloque Agenda / Citas: ${error.message}`);
    } else {
      setEmpresas((prev) =>
        prev.map((item) =>
          item.id === empresa.id
            ? { ...item, bloques_activos: nextBloques }
            : item
        )
      );
    }

    setTogglingAgendaId(null);
  }

  async function handleCopyPublicUrl(empresaSlug: string) {
    const url = `${window.location.origin}/negocio/${empresaSlug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSlug(empresaSlug);
      setTimeout(() => setCopiedSlug(null), 2000);
    } catch {
      setErrorMsg(`Copia manualmente el enlace: ${url}`);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src="/xire-logo.png"
              alt="XIRE"
              className="h-10 w-10 rounded-xl object-contain"
            />
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                XIRE 2.0 · Panel MASTER
              </h1>
              <p className="text-xs text-slate-500">
                {perfil?.nombre ?? 'Master'} ·{' '}
                {perfil ? formatearCelularMX(perfil.celular) : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            Cerrar sesión
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <section className="grid gap-4 sm:grid-cols-3">
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-medium uppercase tracking-wide">
                Empresas registradas
              </span>
              <Building2 className="h-4 w-4 text-sky-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {empresas.length}
            </p>
          </article>

          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-medium uppercase tracking-wide">
                Empresas activas
              </span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {empresasActivas}
            </p>
          </article>

          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-medium uppercase tracking-wide">
                Usuarios totales
              </span>
              <Users className="h-4 w-4 text-indigo-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {totalUsuarios}
            </p>
          </article>
        </section>

        {errorMsg && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar empresa, giro, slug o dueño..."
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
              />
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void fetchDashboardData()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                />
                Actualizar
              </button>
              <button
                type="button"
                onClick={openNewModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                Registrar empresa
              </button>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2.5 py-14 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
              <span>Cargando empresas...</span>
            </div>
          ) : empresasFiltradas.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <Building2 className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">
                {empresas.length === 0
                  ? 'Aún no hay empresas registradas'
                  : 'No hay coincidencias con tu búsqueda'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Registra una empresa llave en mano con su dueño y enlace público.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Empresa</th>
                    <th className="px-5 py-3">Giro</th>
                    <th className="px-5 py-3">Slug público</th>
                    <th className="px-5 py-3">Dueño asignado</th>
                    <th className="px-5 py-3">Agenda / Citas</th>
                    <th className="px-5 py-3">Estado</th>
                    <th className="px-5 py-3 text-right">Activar / Suspender</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {empresasFiltradas.map((empresa) => {
                    const dueno = duenosPorEmpresa[empresa.id];
                    const bloques = parseBloquesActivos(empresa.bloques_activos);
                    const planEmpresa = bloques.plan ?? leerCampoJson(empresa.bloques_activos, 'plan');
                    const agendaActiva = Boolean(bloques.agenda_citas);
                    const rfcEmpresa = leerCampoJson(empresa.datos_fiscales, 'rfc');

                    return (
                      <tr key={empresa.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-slate-900">
                              {empresa.nombre}
                            </p>
                            {planEmpresa && (
                              <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
                                {planEmpresa}
                              </span>
                            )}
                          </div>
                          {rfcEmpresa && (
                            <p className="mt-0.5 font-mono text-xs text-slate-500">
                              RFC: {rfcEmpresa}
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-600">
                          {empresa.giro ?? '—'}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <code className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                              /negocio/{empresa.slug}
                            </code>
                            <button
                              type="button"
                              onClick={() => void handleCopyPublicUrl(empresa.slug)}
                              className="text-slate-400 hover:text-slate-700"
                              title="Copiar enlace público"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <Link
                              to={`/negocio/${empresa.slug}`}
                              className="text-sky-600 hover:text-sky-700"
                              title="Abrir enlace público"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Link>
                            {copiedSlug === empresa.slug && (
                              <span className="text-xs font-medium text-emerald-600">
                                Copiado
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          {dueno ? (
                            <div>
                              <p className="font-medium text-slate-800">
                                {dueno.nombre}
                              </p>
                              <p className="font-mono text-xs text-slate-500">
                                {formatearCelularMX(dueno.celular)}
                              </p>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">
                              Sin dueño asignado
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={agendaActiva}
                            disabled={togglingAgendaId === empresa.id}
                            onClick={() => void handleToggleAgenda(empresa)}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition disabled:opacity-60 ${
                              agendaActiva
                                ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                            }`}
                          >
                            <CalendarDays className="h-3.5 w-3.5" />
                            <span>
                              {togglingAgendaId === empresa.id
                                ? 'Guardando...'
                                : agendaActiva
                                  ? 'Activa'
                                  : 'Inactiva'}
                            </span>
                          </button>
                        </td>
                        <td className="px-5 py-3.5">
                          {empresa.activa ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Activa
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                              <XCircle className="h-3.5 w-3.5" />
                              Suspendida
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2.5">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={empresa.activa}
                              aria-label={
                                empresa.activa
                                  ? `Suspender ${empresa.nombre}`
                                  : `Activar ${empresa.nombre}`
                              }
                              disabled={togglingId === empresa.id}
                              onClick={() => void handleToggleActiva(empresa)}
                              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-sky-500/30 disabled:cursor-not-allowed disabled:opacity-60 ${
                                empresa.activa ? 'bg-emerald-600' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                                  empresa.activa ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>
                            <button
                              type="button"
                              disabled={togglingId === empresa.id}
                              onClick={() => void handleToggleActiva(empresa)}
                              className="text-xs font-medium text-slate-700 hover:text-slate-900 disabled:opacity-60"
                            >
                              {togglingId === empresa.id
                                ? 'Guardando...'
                                : empresa.activa
                                  ? 'Suspender'
                                  : 'Activar'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4">
          <div className="my-8 w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {altaResumen ? 'Empresa creada con éxito' : 'Registrar empresa'}
                </h2>
                <p className="text-xs text-slate-500">
                  {altaResumen
                    ? 'Envía estos datos de acceso al dueño por WhatsApp.'
                    : 'Alta llave en mano: negocio + usuario Dueño.'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={creating}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {createError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{createError}</span>
              </div>
            )}

            {altaResumen ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-slate-800">
                  <div className="mb-3 flex items-center gap-2 font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Resumen listo para WhatsApp</span>
                  </div>
                  <dl className="space-y-2 text-xs">
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Empresa:</dt>
                      <dd className="text-right font-semibold text-slate-900">
                        {altaResumen.nombreEmpresa}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Enlace público:</dt>
                      <dd className="text-right font-mono font-medium text-sky-700">
                        /negocio/{altaResumen.slug}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Celular de acceso:</dt>
                      <dd className="text-right font-mono font-semibold text-slate-900">
                        {altaResumen.celularDueno}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Contraseña temporal:</dt>
                      <dd className="text-right font-mono font-semibold text-slate-900">
                        {altaResumen.passwordTemporal}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700">
                    {construirMensajeWhatsApp(altaResumen, window.location.origin)}
                  </pre>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyWhatsAppSummary()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                    >
                      {copiedWhatsApp ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copiado para WhatsApp
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copiar para WhatsApp
                        </>
                      )}
                    </button>

                    <a
                      href={`https://wa.me/52${altaResumen.celularDueno}?text=${encodeURIComponent(
                        construirMensajeWhatsApp(altaResumen, window.location.origin)
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Abrir WhatsApp
                    </a>
                  </div>

                  <button
                    type="button"
                    onClick={closeModal}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateEmpresa} className="mt-5 space-y-5">
                <div className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <Building2 className="h-3.5 w-3.5 text-sky-600" />
                    <span>Datos del negocio</span>
                  </div>

                  <div>
                    <label
                      htmlFor="empresa-nombre"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Nombre comercial *
                    </label>
                    <input
                      id="empresa-nombre"
                      type="text"
                      required
                      value={nombreEmpresa}
                      onChange={(e) => handleNombreEmpresaChange(e.target.value)}
                      placeholder="Ej. Taquería El Sol"
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="empresa-slug"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Slug del enlace público *
                    </label>
                    <div className="mt-1.5 flex overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/20">
                      <span className="flex items-center border-r border-slate-200 bg-slate-100 px-3 font-mono text-xs text-slate-500">
                        /negocio/
                      </span>
                      <input
                        id="empresa-slug"
                        type="text"
                        required
                        value={slug}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setSlug(slugify(e.target.value));
                        }}
                        placeholder="taqueria-el-sol"
                        className="w-full px-3 py-2 font-mono text-sm text-slate-900 outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="empresa-giro"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Giro del negocio *
                      </label>
                      <select
                        id="empresa-giro"
                        required
                        value={giro}
                        onChange={(e) => setGiro(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                      >
                        {GIROS_NEGOCIO.map((opcion) => (
                          <option key={opcion} value={opcion}>
                            {opcion}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="empresa-plan"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Plan
                      </label>
                      <select
                        id="empresa-plan"
                        value={plan}
                        onChange={(e) => setPlan(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                      >
                        {PLANES_DISPONIBLES.map((opcion) => (
                          <option key={opcion} value={opcion}>
                            {opcion}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="empresa-rfc"
                      className="block text-sm font-medium text-slate-700"
                    >
                      RFC (opcional)
                    </label>
                    <input
                      id="empresa-rfc"
                      type="text"
                      maxLength={13}
                      value={rfc}
                      onChange={(e) => setRfc(e.target.value.toUpperCase())}
                      placeholder="XAXX010101000"
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm uppercase text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    />
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <CalendarDays className="h-4 w-4 text-indigo-600" />
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          Activar bloque Agenda / Citas
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Permite gestionar citas y reservas públicas según sus horarios.
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={incluirAgenda}
                      onChange={(e) => setIncluirAgenda(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </label>
                </div>

                <div className="space-y-3.5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <UserCheck className="h-3.5 w-3.5 text-indigo-600" />
                    <span>Datos del Dueño</span>
                  </div>

                  <div>
                    <label
                      htmlFor="dueno-nombre"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Nombre completo del dueño *
                    </label>
                    <input
                      id="dueno-nombre"
                      type="text"
                      required
                      value={nombreDueno}
                      onChange={(e) => setNombreDueno(e.target.value)}
                      placeholder="Ej. Carlos Pérez López"
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="dueno-celular"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Celular de acceso del dueño (10 dígitos) *
                    </label>
                    <div className="mt-1.5 flex overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/20">
                      <span className="flex items-center border-r border-slate-200 bg-slate-100 px-3 text-xs font-medium text-slate-600">
                        +52
                      </span>
                      <input
                        id="dueno-celular"
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        required
                        value={celularDueno}
                        onChange={(e) =>
                          setCelularDueno(e.target.value.replace(/\D/g, '').slice(0, 10))
                        }
                        placeholder="9993351889"
                        className="w-full px-3.5 py-2 font-mono text-sm text-slate-900 outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="dueno-password"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Contraseña temporal *
                    </label>
                    <div className="mt-1.5 flex gap-2">
                      <div className="relative flex-1">
                        <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          id="dueno-password"
                          type="text"
                          required
                          minLength={6}
                          value={passwordTemporal}
                          onChange={(e) => setPasswordTemporal(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 font-mono text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setPasswordTemporal(generarPasswordTemporal())}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
                        title="Generar nuevo código"
                      >
                        <RefreshCw className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyTempPassword()}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                      >
                        {copiedTempPass ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            Copiada
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copiar
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      El dueño deberá cambiarla en su primer inicio de sesión.
                    </p>
                  </div>
                </div>

                <div className="flex justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={closeModal}
                    disabled={creating}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
                  >
                    {creating && <Loader2 className="h-4 w-4 animate-spin" />}
                    Crear empresa
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
