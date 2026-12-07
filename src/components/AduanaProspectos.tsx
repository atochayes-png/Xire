import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowUpRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  FileText,
  Flame,
  Hourglass,
  Loader2,
  MessageCircle,
  Paperclip,
  Phone,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import {
  parseGiroMaestro,
  parseModulosActivos,
} from '@/config/girosConfig';
import { formatearFechaHora } from '@/lib/format';
import { extraerDiezDigitosMX, formatearCelularMX } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type {
  DatosCalificadosProspecto,
  DocumentoProspecto,
  Empresa,
  EstadoCalificacionProspecto,
  Json,
  PerfilUsuario,
  Prospecto,
} from '@/types/database';

interface AduanaProspectosProps {
  empresaId: string;
  empresa: Empresa;
  perfil: PerfilUsuario;
  prospectos: Prospecto[];
  equipo?: PerfilUsuario[];
  prospectosTableMissing: boolean;
  onRefreshData: () => Promise<void>;
}

function parseJsonObjectSafe(raw: Json | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  let source: unknown = raw;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return {};
    try {
      source = JSON.parse(trimmed) as unknown;
    } catch {
      return {};
    }
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return {};
  }
  return source as Record<string, unknown>;
}

function parseDocumentosAdjuntos(
  raw: Json | null | undefined
): DocumentoProspecto[] {
  let source: unknown = raw;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return [];
    try {
      source = JSON.parse(trimmed) as unknown;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(source)) return [];
  const result: DocumentoProspecto[] = [];
  for (const entry of source) {
    if (typeof entry === 'string' && entry.trim()) {
      result.push({ nombre: entry.trim() });
      continue;
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const nombre =
      typeof rec.nombre === 'string' && rec.nombre.trim()
        ? rec.nombre.trim()
        : 'Documento adjunto';
    result.push({
      nombre,
      ...(typeof rec.url === 'string' && rec.url.trim()
        ? { url: rec.url.trim() }
        : {}),
      ...(typeof rec.tipo === 'string' && rec.tipo.trim()
        ? { tipo: rec.tipo.trim() }
        : {}),
      ...(typeof rec.verificado === 'boolean'
        ? { verificado: rec.verificado }
        : {}),
    });
  }
  return result;
}

function parseDatosCalificados(
  raw: Json | null | undefined
): { entries: { key: string; label: string; value: string }[] } {
  const obj = parseJsonObjectSafe(raw);
  const labelMap: Record<string, string> = {
    presupuesto: 'Presupuesto',
    zona: 'Zona / Ubicación',
    forma_pago: 'Forma de pago',
    requisitos_cumplidos: 'Requisitos cumplidos',
    resumen: 'Resumen',
  };
  const entries: { key: string; label: string; value: string }[] = [];
  for (const [key, val] of Object.entries(obj)) {
    if (val === null || val === undefined || val === '') continue;
    const label =
      labelMap[key] ??
      key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
    const value =
      typeof val === 'boolean' ? (val ? 'Sí' : 'No') : String(val).trim();
    if (value) {
      entries.push({ key, label, value });
    }
  }
  return { entries };
}

export function AduanaProspectos({
  empresaId,
  empresa,
  perfil,
  prospectos,
  equipo = [],
  prospectosTableMissing,
  onRefreshData,
}: AduanaProspectosProps) {
  const canOperate =
    perfil.rol === 'dueno' ||
    perfil.rol === 'admin' ||
    perfil.rol === 'operativo';

  const giroMaestro = useMemo(
    () => parseGiroMaestro(empresa.giro_maestro, empresa.giro),
    [empresa.giro, empresa.giro_maestro]
  );

  const modulosActivos = useMemo(
    () =>
      parseModulosActivos(
        empresa.modulos_activos,
        giroMaestro,
        empresa.bloques_activos,
        empresa.identidad_visual
      ),
    [
      empresa.bloques_activos,
      empresa.identidad_visual,
      empresa.modulos_activos,
      giroMaestro,
    ]
  );

  const asesoresActivos = useMemo(
    () => equipo.filter((m) => m.activo),
    [equipo]
  );

  const [activeTab, setActiveTab] = useState<'calificados' | 'sala_espera'>(
    'calificados'
  );
  const [mostrarArchivados, setMostrarArchivados] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Modal nuevo prospecto manual
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [interes, setInteres] = useState('');
  const [estadoInicial, setEstadoInicial] =
    useState<EstadoCalificacionProspecto>('calificado');
  const [presupuesto, setPresupuesto] = useState('');
  const [formaPago, setFormaPago] = useState('');
  const [citaAgendadaInput, setCitaAgendadaInput] = useState('');
  const [documentoNombre, setDocumentoNombre] = useState('');
  const [documentoUrl, setDocumentoUrl] = useState('');
  const [asesorId, setAsesorId] = useState('');
  const [notas, setNotas] = useState('');

  const conteos = useMemo(() => {
    let calificados = 0;
    let salaEspera = 0;
    let archivados = 0;
    for (const p of prospectos) {
      if (p.estado_calificacion === 'calificado') calificados += 1;
      else if (p.estado_calificacion === 'archivado') archivados += 1;
      else salaEspera += 1;
    }
    return { calificados, salaEspera, archivados };
  }, [prospectos]);

  const prospectosFiltrados = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return prospectos.filter((p) => {
      if (activeTab === 'calificados') {
        if (p.estado_calificacion !== 'calificado') return false;
      } else if (mostrarArchivados) {
        if (p.estado_calificacion !== 'archivado') return false;
      } else if (p.estado_calificacion !== 'sala_espera') {
        return false;
      }

      if (!q) return true;
      return (
        p.nombre.toLowerCase().includes(q) ||
        p.telefono.toLowerCase().includes(q) ||
        p.interes_especifico.toLowerCase().includes(q) ||
        p.notas.toLowerCase().includes(q)
      );
    });
  }, [activeTab, mostrarArchivados, prospectos, searchTerm]);

  function openNewModal() {
    setFormError(null);
    setNombre('');
    setTelefono('');
    setInteres('');
    setEstadoInicial(
      activeTab === 'calificados' ? 'calificado' : 'sala_espera'
    );
    setPresupuesto('');
    setFormaPago('');
    setCitaAgendadaInput('');
    setDocumentoNombre('');
    setDocumentoUrl('');
    setAsesorId('');
    setNotas('');
    setModalOpen(true);
  }

  async function handleCambiarEstado(
    prospecto: Prospecto,
    nuevoEstado: EstadoCalificacionProspecto
  ) {
    if (!canOperate || prospecto.estado_calificacion === nuevoEstado) return;
    setUpdatingId(prospecto.id);
    setActionError(null);

    const { error } = await supabase
      .from('prospectos')
      .update({
        estado_calificacion: nuevoEstado,
        updated_at: new Date().toISOString(),
      })
      .eq('id', prospecto.id)
      .eq('empresa_id', empresaId);

    if (error) {
      setActionError(`No se pudo actualizar el prospecto: ${error.message}`);
    } else {
      await onRefreshData();
    }
    setUpdatingId(null);
  }

  async function handleCrearProspecto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canOperate || prospectosTableMissing) return;
    setFormError(null);

    const cleanNombre = nombre.trim();
    const cleanTelRaw = telefono.trim();
    const diez = extraerDiezDigitosMX(cleanTelRaw);
    const cleanTel = diez ?? cleanTelRaw.replace(/\D/g, '');
    const cleanInteres = interes.trim();

    if (estadoInicial === 'calificado' && (!cleanNombre || !cleanTel)) {
      setFormError(
        'Un Lead Calificado requiere al menos nombre y teléfono de contacto.'
      );
      return;
    }

    if (!cleanNombre && !cleanTel && !cleanInteres) {
      setFormError('Captura al menos un nombre, teléfono o interés.');
      return;
    }

    const docs: DocumentoProspecto[] = [];
    if (documentoNombre.trim() || documentoUrl.trim()) {
      docs.push({
        nombre: documentoNombre.trim() || 'Evidencia / Documento',
        ...(documentoUrl.trim() ? { url: documentoUrl.trim() } : {}),
        verificado: estadoInicial === 'calificado',
      });
    }

    const datosCalif: DatosCalificadosProspecto = {
      ...(presupuesto.trim() ? { presupuesto: presupuesto.trim() } : {}),
      ...(formaPago.trim() ? { forma_pago: formaPago.trim() } : {}),
      requisitos_cumplidos: estadoInicial === 'calificado',
    };

    const citaIso = citaAgendadaInput.trim()
      ? new Date(citaAgendadaInput).toISOString()
      : null;

    setSaving(true);

    const { error } = await supabase.from('prospectos').insert({
      empresa_id: empresaId,
      nombre: cleanNombre || 'Prospecto sin nombre',
      telefono: cleanTel,
      interes_especifico: cleanInteres,
      estado_calificacion: estadoInicial,
      documentos_adjuntos: docs as unknown as Json,
      datos_calificados: datosCalif as unknown as Json,
      cita_agendada_at: citaIso,
      asesor_id:
        modulosActivos.multiples_especialistas && asesorId ? asesorId : null,
      origen: 'panel',
      notas: notas.trim(),
    });

    if (error) {
      setFormError(`No se pudo guardar el prospecto: ${error.message}`);
      setSaving(false);
      return;
    }

    await onRefreshData();
    setSaving(false);
    setModalOpen(false);
  }

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Aduana de Prospectos
          </h2>
          <p className="text-sm text-slate-500">
            Filtra curiosos en sala de espera y enfoca tu cierre únicamente en leads calificados.
          </p>
        </div>

        {canOperate && (
          <button
            type="button"
            disabled={prospectosTableMissing}
            onClick={openNewModal}
            className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Registrar prospecto
          </button>
        )}
      </div>

      {prospectosTableMissing && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-bold">
              Falta crear la tabla `public.prospectos` en Supabase
            </p>
            <p className="mt-0.5 text-amber-800">
              Ejecuta el script{' '}
              <code className="font-mono font-semibold">
                supabase/fase3_operacion_leads.sql
              </code>{' '}
              en tu SQL Editor de Supabase para habilitar la Aduana de Prospectos.
            </p>
          </div>
        </div>
      )}

      {empresa.requisitos_calificacion?.trim() && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs text-sky-950">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          <div>
            <p className="font-bold">Filtro de calificación configurado:</p>
            <p className="mt-0.5 text-sky-900">
              {empresa.requisitos_calificacion}
            </p>
          </div>
        </div>
      )}

      {/* 2 Pestañas claras */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab('calificados')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition sm:text-sm ${
              activeTab === 'calificados'
                ? 'btn-brand-primary shadow-2xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Flame
              className={`h-4 w-4 ${
                activeTab === 'calificados' ? 'text-amber-300' : 'text-orange-500'
              }`}
            />
            <span>🔥 Leads Calificados (Listos para Cierre)</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
                activeTab === 'calificados'
                  ? 'bg-white/20 text-white'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {conteos.calificados}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('sala_espera')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition sm:text-sm ${
              activeTab === 'sala_espera'
                ? 'btn-brand-primary shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Hourglass className="h-4 w-4" />
            <span>Sala de Espera / Curiosos</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
                activeTab === 'sala_espera'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {conteos.salaEspera}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'sala_espera' && conteos.archivados > 0 && (
            <button
              type="button"
              onClick={() => setMostrarArchivados((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                mostrarArchivados
                  ? 'border-slate-700 bg-slate-800 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
              {mostrarArchivados
                ? 'Ver Sala de Espera'
                : `Archivados (${conteos.archivados})`}
            </button>
          )}

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar prospecto, teléfono o interés..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 outline-none focus:border-sky-500"
            />
          </div>
        </div>
      </div>

      {actionError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Listado */}
      {prospectosFiltrados.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-14 text-center shadow-xs">
          {activeTab === 'calificados' ? (
            <Flame className="mx-auto h-9 w-9 text-amber-300" />
          ) : (
            <Hourglass className="mx-auto h-9 w-9 text-slate-300" />
          )}
          <p className="mt-3 text-sm font-semibold text-slate-700">
            {activeTab === 'calificados'
              ? 'Aún no hay leads calificados listos para cierre'
              : mostrarArchivados
                ? 'No hay prospectos archivados'
                : 'No hay curiosos o conversaciones incompletas en sala de espera'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {activeTab === 'calificados'
              ? 'Solo llegan aquí quienes completan datos de contacto, requisitos, documentos o cita agendada.'
              : 'Aquí se resguardan los preguntones para mantener limpia tu vista principal.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {prospectosFiltrados.map((p) => {
            const docs = parseDocumentosAdjuntos(p.documentos_adjuntos);
            const datos = parseDatosCalificados(p.datos_calificados);
            const telDiez = extraerDiezDigitosMX(p.telefono);
            const asesor = asesoresActivos.find((a) => a.id === p.asesor_id);
            const isUpdating = updatingId === p.id;
            const waText = encodeURIComponent(
              `¡Hola ${p.nombre || ''}! Te contactamos de *${empresa.nombre}* respecto a tu interés en: ${p.interes_especifico || 'nuestras opciones'}.`
            );

            return (
              <article
                key={p.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs ${
                  activeTab === 'calificados'
                    ? 'border-emerald-200/90'
                    : 'border-slate-200'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-base font-extrabold text-slate-900">
                          {p.nombre || 'Prospecto sin nombre'}
                        </h3>
                        {p.origen === 'chat_ia' && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-fuchsia-200 bg-fuchsia-50 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-700">
                            <Bot className="h-3 w-3" />
                            Chat IA
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 font-mono text-xs font-semibold text-slate-600">
                        {p.telefono
                          ? formatearCelularMX(p.telefono)
                          : 'Teléfono pendiente'}
                      </p>
                    </div>

                    <span className="shrink-0 text-[11px] text-slate-400">
                      {formatearFechaHora(p.created_at)}
                    </span>
                  </div>

                  {p.interes_especifico && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Interés específico
                      </p>
                      <p className="mt-0.5 text-xs font-bold text-slate-900">
                        {p.interes_especifico}
                      </p>
                    </div>
                  )}

                  {p.cita_agendada_at && (
                    <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">
                      <CalendarClock className="h-4 w-4 shrink-0 text-emerald-600" />
                      <span>
                        Cita agendada: {formatearFechaHora(p.cita_agendada_at)}
                      </span>
                    </div>
                  )}

                  {datos.entries.length > 0 && (
                    <dl className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-xs">
                      {datos.entries.map((entry) => (
                        <div key={entry.key}>
                          <dt className="text-[10px] font-semibold uppercase text-slate-500">
                            {entry.label}
                          </dt>
                          <dd className="font-semibold text-slate-900">
                            {entry.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {docs.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="flex items-center gap-1 text-[11px] font-bold text-slate-600">
                        <Paperclip className="h-3.5 w-3.5" />
                        Documentos / Evidencia adjunta ({docs.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {docs.map((doc, idx) =>
                          doc.url ? (
                            <a
                              key={`${p.id}-doc-${idx}`}
                              href={doc.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                            >
                              <FileText className="h-3 w-3" />
                              {doc.nombre}
                              <ArrowUpRight className="h-3 w-3" />
                            </a>
                          ) : (
                            <span
                              key={`${p.id}-doc-${idx}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                            >
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              {doc.nombre}
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  )}

                  {asesor && (
                    <p className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700">
                      <User className="h-3 w-3" />
                      Asesor: {asesor.nombre}
                    </p>
                  )}

                  {p.notas && (
                    <p className="text-xs text-slate-600">
                      <strong>Notas:</strong> {p.notas}
                    </p>
                  )}
                </div>

                {/* Acciones por pestaña */}
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  {activeTab === 'calificados' ? (
                    <>
                      {telDiez ? (
                        <>
                          <a
                            href={`tel:+52${telDiez}`}
                            className="btn-brand-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition"
                          >
                            <Phone className="h-3.5 w-3.5" />
                            Llamar
                          </a>
                          <a
                            href={`https://wa.me/52${telDiez}?text=${waText}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            Abrir WhatsApp
                          </a>
                        </>
                      ) : (
                        <span className="flex-1 text-xs font-medium text-amber-700">
                          Sin teléfono válido para llamada directa
                        </span>
                      )}

                      {canOperate && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() =>
                            void handleCambiarEstado(p, 'archivado')
                          }
                          title="Archivar prospecto"
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  ) : (
                    canOperate && (
                      <>
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() =>
                            void handleCambiarEstado(p, 'calificado')
                          }
                          className="btn-brand-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition disabled:opacity-50"
                        >
                          {isUpdating ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <Flame className="h-3.5 w-3.5 text-amber-300" />
                              Promover a Calificado
                            </>
                          )}
                        </button>

                        {p.estado_calificacion === 'archivado' ? (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() =>
                              void handleCambiarEstado(p, 'sala_espera')
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Devolver a espera
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() =>
                              void handleCambiarEstado(p, 'archivado')
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            Archivar
                          </button>
                        )}
                      </>
                    )
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Registrar Prospecto */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4">
          <div className="my-8 w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Registrar prospecto en Aduana
                </h3>
                <p className="text-xs text-slate-500">
                  Clasifícalo como Lead Calificado o déjalo en Sala de Espera.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleCrearProspecto} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEstadoInicial('calificado')}
                  className={`rounded-xl border py-2 text-xs font-bold transition ${
                    estadoInicial === 'calificado'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  🔥 Lead Calificado
                </button>
                <button
                  type="button"
                  onClick={() => setEstadoInicial('sala_espera')}
                  className={`rounded-xl border py-2 text-xs font-bold transition ${
                    estadoInicial === 'sala_espera'
                      ? 'border-sky-500 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  ⏳ Sala de Espera
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Nombre completo *
                  </label>
                  <input
                    type="text"
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    placeholder="Ej. Carlos Mendoza"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Teléfono (10 dígitos) *
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                    placeholder="9991234567"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Interés específico (propiedad, vehículo, proyecto...)
                </label>
                <input
                  type="text"
                  value={interes}
                  onChange={(e) => setInteres(e.target.value)}
                  placeholder="Ej. Casa Residencial Norte 3 recámaras"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Presupuesto / Enganche
                  </label>
                  <input
                    type="text"
                    value={presupuesto}
                    onChange={(e) => setPresupuesto(e.target.value)}
                    placeholder="Ej. $2.8M MXN"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Forma de pago / Crédito
                  </label>
                  <input
                    type="text"
                    value={formaPago}
                    onChange={(e) => setFormaPago(e.target.value)}
                    placeholder="Ej. Crédito Infonavit / Contado"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Cita / Visita agendada (opcional)
                  </label>
                  <input
                    type="datetime-local"
                    value={citaAgendadaInput}
                    onChange={(e) => setCitaAgendadaInput(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
                  />
                </div>
                {modulosActivos.multiples_especialistas && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Asesor asignado
                    </label>
                    <select
                      value={asesorId}
                      onChange={(e) => setAsesorId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
                    >
                      <option value="">Sin asignar</option>
                      {asesoresActivos.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Documento / Evidencia adjunta
                  </label>
                  <input
                    type="text"
                    value={documentoNombre}
                    onChange={(e) => setDocumentoNombre(e.target.value)}
                    placeholder="Ej. INE y Precalificación"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Enlace de archivo (opcional)
                  </label>
                  <input
                    type="url"
                    value={documentoUrl}
                    onChange={(e) => setDocumentoUrl(e.target.value)}
                    placeholder="https://..."
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Notas
                </label>
                <textarea
                  rows={2}
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Observaciones adicionales..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-60"
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Guardando...
                    </>
                  ) : (
                    'Guardar prospecto'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
