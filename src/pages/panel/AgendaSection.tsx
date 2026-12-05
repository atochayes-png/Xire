import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Loader2,
  MessageCircle,
  Phone,
  Plus,
  Search,
  User,
  XCircle,
} from 'lucide-react';
import { parseIdentidadVisual } from '@/lib/branding';
import { fechaLocalHoyInput, formatearFechaCorta } from '@/lib/format';
import {
  formatearHora12,
  generarFolioCita,
  obtenerDisponibilidadFecha,
} from '@/lib/horarios';
import { extraerDiezDigitosMX, formatearCelularMX } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type {
  CatalogoItem,
  Cita,
  Empresa,
  EstadoCita,
  PerfilUsuario,
} from '@/types/database';

interface AgendaSectionProps {
  empresaId: string;
  empresa: Empresa;
  perfil: PerfilUsuario;
  catalogo: CatalogoItem[];
  citas: Cita[];
  citasTableMissing: boolean;
  onRefreshData: () => Promise<void>;
}

const ESTADO_CITA_BADGE: Record<
  EstadoCita,
  { label: string; className: string }
> = {
  pendiente: {
    label: 'Pendiente',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  confirmada: {
    label: 'Confirmada',
    className: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  completada: {
    label: 'Completada',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  cancelada: {
    label: 'Cancelada',
    className: 'border-slate-200 bg-slate-100 text-slate-500',
  },
};

export function AgendaSection({
  empresaId,
  empresa,
  perfil,
  catalogo,
  citas,
  citasTableMissing,
  onRefreshData,
}: AgendaSectionProps) {
  const canOperate =
    perfil.rol === 'dueno' ||
    perfil.rol === 'admin' ||
    perfil.rol === 'operativo';

  const hoyIso = fechaLocalHoyInput();

  // Formulario nueva cita
  const [fechaCita, setFechaCita] = useState(hoyIso);
  const [horaCita, setHoraCita] = useState('');
  const [servicioId, setServicioId] = useState('');
  const [servicioNombreCustom, setServicioNombreCustom] = useState('');
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteCelular, setClienteCelular] = useState('');
  const [notas, setNotas] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Filtros de listado
  const [filtroFechaModo, setFiltroFechaModo] = useState<
    'seleccionada' | 'hoy' | 'todas'
  >('seleccionada');
  const [filtroEstado, setFiltroEstado] = useState<'todas' | EstadoCita>('todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const identidad = useMemo(
    () => parseIdentidadVisual(empresa.identidad_visual),
    [empresa.identidad_visual]
  );

  const horariosEstructurados =
    identidad.entrenamiento_asistente.horarios_estructurados;

  const horasOcupadasFecha = useMemo(
    () =>
      citas
        .filter((c) => c.fecha === fechaCita && c.estado !== 'cancelada')
        .map((c) => c.hora),
    [citas, fechaCita]
  );

  const disponibilidad = useMemo(
    () =>
      obtenerDisponibilidadFecha(
        fechaCita,
        horariosEstructurados,
        horasOcupadasFecha,
        { bloquearHorasPasadasHoy: false }
      ),
    [fechaCita, horariosEstructurados, horasOcupadasFecha]
  );

  useEffect(() => {
    if (!disponibilidad.abierto) {
      setHoraCita('');
      return;
    }
    const stillAvailable = disponibilidad.slots.some(
      (s) => s.hora === horaCita && s.disponible
    );
    if (!stillAvailable) {
      const firstOpen = disponibilidad.slots.find((s) => s.disponible);
      setHoraCita(firstOpen ? firstOpen.hora : '');
    }
  }, [disponibilidad, horaCita]);

  const itemsActivos = useMemo(
    () => catalogo.filter((i) => i.activo),
    [catalogo]
  );

  const citasHoyCount = useMemo(
    () => citas.filter((c) => c.fecha === hoyIso).length,
    [citas, hoyIso]
  );

  const citasActivasFechaCount = useMemo(
    () =>
      citas.filter((c) => c.fecha === fechaCita && c.estado !== 'cancelada')
        .length,
    [citas, fechaCita]
  );

  const citasFiltradas = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return citas
      .filter((cita) => {
        if (filtroFechaModo === 'seleccionada' && cita.fecha !== fechaCita) {
          return false;
        }
        if (filtroFechaModo === 'hoy' && cita.fecha !== hoyIso) {
          return false;
        }
        if (filtroEstado !== 'todas' && cita.estado !== filtroEstado) {
          return false;
        }
        if (!q) return true;
        return (
          cita.folio.toLowerCase().includes(q) ||
          cita.cliente_nombre.toLowerCase().includes(q) ||
          cita.cliente_celular.includes(q) ||
          (cita.servicio_nombre?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        const cmpFecha = a.fecha.localeCompare(b.fecha);
        if (cmpFecha !== 0) return cmpFecha;
        return a.hora.localeCompare(b.hora);
      });
  }, [citas, fechaCita, filtroEstado, filtroFechaModo, hoyIso, searchTerm]);

  async function handleCrearCita(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canOperate || citasTableMissing) return;

    setFormError(null);
    setFormSuccess(null);

    if (!disponibilidad.fechaValida) {
      setFormError('Selecciona una fecha válida para la cita.');
      return;
    }

    if (!disponibilidad.abierto) {
      setFormError(
        disponibilidad.mensajeCerrado ??
          'Negocio cerrado este día según tu horario configurado'
      );
      return;
    }

    const slotSelected = disponibilidad.slots.find((s) => s.hora === horaCita);
    if (!slotSelected || !slotSelected.disponible) {
      setFormError('Selecciona un horario disponible para agendar la cita.');
      return;
    }

    const cleanNombre = clienteNombre.trim();
    if (!cleanNombre) {
      setFormError('Ingresa el nombre del cliente.');
      return;
    }

    const cleanCel = extraerDiezDigitosMX(clienteCelular);
    if (!cleanCel) {
      setFormError('Ingresa un celular válido de 10 dígitos.');
      return;
    }

    const selectedItem = itemsActivos.find((i) => i.id === servicioId) ?? null;
    const servicioNombreFinal = selectedItem
      ? selectedItem.nombre
      : servicioNombreCustom.trim() || null;

    const folio = generarFolioCita(citasHoyCount);
    setSubmitting(true);

    const { error } = await supabase.from('citas').insert({
      empresa_id: empresaId,
      folio,
      fecha: fechaCita,
      hora: slotSelected.hora,
      cliente_nombre: cleanNombre,
      cliente_celular: cleanCel,
      servicio_id: selectedItem ? selectedItem.id : null,
      servicio_nombre: servicioNombreFinal,
      estado: 'confirmada',
      notas: notas.trim() || null,
      origen: 'panel',
      creado_por: perfil.id,
    });

    if (error) {
      if (error.code === '23505') {
        setFormError(
          'Ese horario ya tiene una cita activa registrada. Selecciona otro horario.'
        );
      } else {
        setFormError(`No se pudo registrar la cita: ${error.message}`);
      }
      setSubmitting(false);
      return;
    }

    setClienteNombre('');
    setClienteCelular('');
    setServicioId('');
    setServicioNombreCustom('');
    setNotas('');
    await onRefreshData();
    setSubmitting(false);
    setFormSuccess(
      `Cita ${folio} agendada para el ${formatearFechaCorta(`${fechaCita}T12:00:00`)} a las ${formatearHora12(slotSelected.hora)}.`
    );
  }

  async function handleUpdateEstado(cita: Cita, nextEstado: EstadoCita) {
    if (!canOperate || cita.estado === nextEstado) return;
    setUpdatingId(cita.id);
    setListError(null);

    const { error } = await supabase
      .from('citas')
      .update({ estado: nextEstado, updated_at: new Date().toISOString() })
      .eq('id', cita.id)
      .eq('empresa_id', empresaId);

    if (error) {
      if (error.code === '23505') {
        setListError(
          'No se puede reactivar esta cita porque ese horario ya fue ocupado por otra cita.'
        );
      } else {
        setListError(`No se pudo actualizar la cita: ${error.message}`);
      }
    } else {
      await onRefreshData();
    }

    setUpdatingId(null);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Agenda y Citas
          </h2>
          <p className="text-sm text-slate-500">
            Horarios disponibles sincronizados automáticamente con tu configuración de atención.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 shadow-2xs">
            Hoy: {citasHoyCount} {citasHoyCount === 1 ? 'cita' : 'citas'}
          </span>
          <span className="badge-brand-accent rounded-xl px-3 py-1.5 font-semibold">
            Total registradas: {citas.length}
          </span>
        </div>
      </div>

      {citasTableMissing && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-bold">Falta inicializar la tabla de citas en Supabase</p>
            <p className="mt-0.5 text-amber-800">
              Ejecuta el script <code className="font-mono font-semibold">supabase/agenda_citas_setup.sql</code> en tu SQL Editor de Supabase para comenzar a guardar y consultar citas.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Formulario para agendar cita */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Plus className="text-brand-accent h-4 w-4" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Agendar nueva cita
              </h3>
              <p className="text-xs text-slate-500">
                Bloquea días cerrados y horarios ya ocupados.
              </p>
            </div>
          </div>

          {!canOperate ? (
            <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              Tu rol actual es de solo lectura en Agenda / Citas.
            </p>
          ) : (
            <form onSubmit={handleCrearCita} className="mt-4 space-y-4">
              {formError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {formSuccess && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formSuccess}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Fecha de la cita *
                </label>
                <input
                  type="date"
                  required
                  value={fechaCita}
                  onChange={(e) => setFechaCita(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              {/* Estado de horario del día seleccionado */}
              {disponibilidad.fechaValida && !disponibilidad.abierto ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div>
                    <p className="font-bold">
                      {disponibilidad.mensajeCerrado}
                    </p>
                    <p className="mt-0.5 text-[11px] text-rose-700">
                      El día {disponibilidad.diaNombre} está marcado como cerrado. Elige otra fecha o actualiza tus horarios en Configuración.
                    </p>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Horarios disponibles ({disponibilidad.diaNombre}) *
                    </label>
                    {disponibilidad.aperturaLabel && disponibilidad.cierreLabel && (
                      <span className="text-[11px] font-medium text-slate-500">
                        {disponibilidad.aperturaLabel} – {disponibilidad.cierreLabel}
                      </span>
                    )}
                  </div>

                  {disponibilidad.slots.length === 0 ? (
                    <p className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                      No hay intervalos disponibles para esta fecha.
                    </p>
                  ) : (
                    <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                      {disponibilidad.slots.map((slot) => {
                        const selected = horaCita === slot.hora;
                        return (
                          <button
                            key={slot.hora}
                            type="button"
                            disabled={!slot.disponible}
                            onClick={() => setHoraCita(slot.hora)}
                            className={`rounded-xl border px-2 py-2 text-center text-[11px] font-semibold transition ${
                              slot.ocupado
                                ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through'
                                : selected
                                  ? 'btn-brand-primary border-transparent shadow-xs'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
                            }`}
                            title={
                              slot.ocupado ? 'Horario ya ocupado' : slot.label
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
                  Servicio / Motivo
                </label>
                {itemsActivos.length > 0 && (
                  <select
                    value={servicioId}
                    onChange={(e) => setServicioId(e.target.value)}
                    disabled={!disponibilidad.abierto}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 disabled:bg-slate-100"
                  >
                    <option value="">Otro motivo / servicio personalizado</option>
                    {itemsActivos.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.nombre}
                      </option>
                    ))}
                  </select>
                )}
                {!servicioId && (
                  <input
                    type="text"
                    disabled={!disponibilidad.abierto}
                    value={servicioNombreCustom}
                    onChange={(e) => setServicioNombreCustom(e.target.value)}
                    placeholder="Ej. Consulta general, corte, valoración..."
                    className="mt-2 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 disabled:bg-slate-100"
                  />
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Nombre del cliente *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!disponibilidad.abierto}
                    value={clienteNombre}
                    onChange={(e) => setClienteNombre(e.target.value)}
                    placeholder="Ej. Sofía Hernández"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Celular (10 dígitos) *
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    required
                    disabled={!disponibilidad.abierto}
                    value={clienteCelular}
                    onChange={(e) => setClienteCelular(e.target.value)}
                    placeholder="9991234567"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Notas (opcional)
                </label>
                <textarea
                  rows={2}
                  disabled={!disponibilidad.abierto}
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Indicaciones o detalles adicionales..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 disabled:bg-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={
                  submitting ||
                  citasTableMissing ||
                  !disponibilidad.abierto ||
                  !horaCita
                }
                className="btn-brand-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Guardando cita...
                  </>
                ) : (
                  <>
                    <CalendarDays className="h-4 w-4" />
                    Confirmar cita
                  </>
                )}
              </button>
            </form>
          )}
        </section>

        {/* Lista / Tablero de citas */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Citas programadas
              </h3>
              <p className="text-xs text-slate-500">
                {filtroFechaModo === 'seleccionada'
                  ? `${citasActivasFechaCount} activas el ${formatearFechaCorta(`${fechaCita}T12:00:00`)}`
                  : filtroFechaModo === 'hoy'
                    ? 'Mostrando citas de hoy'
                    : 'Mostrando todas las citas'}
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
              {(
                [
                  { id: 'seleccionada', label: 'Fecha elegida' },
                  { id: 'hoy', label: 'Hoy' },
                  { id: 'todas', label: 'Todas' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFiltroFechaModo(tab.id)}
                  className={`rounded-lg px-3 py-1 font-semibold transition ${
                    filtroFechaModo === tab.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por cliente, folio, celular o servicio..."
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-sky-500"
              />
            </div>

            <select
              value={filtroEstado}
              onChange={(e) =>
                setFiltroEstado(e.target.value as 'todas' | EstadoCita)
              }
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-sky-500"
            >
              <option value="todas">Todos los estados</option>
              <option value="pendiente">Pendientes</option>
              <option value="confirmada">Confirmadas</option>
              <option value="completada">Completadas</option>
              <option value="cancelada">Canceladas</option>
            </select>
          </div>

          {listError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{listError}</span>
            </div>
          )}

          {citasFiltradas.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 py-14 text-center">
              <CalendarDays className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-2.5 text-sm font-semibold text-slate-700">
                No hay citas en esta vista
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Las reservas creadas desde tu panel o desde tu tienda pública aparecerán aquí.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {citasFiltradas.map((cita) => {
                const badge = ESTADO_CITA_BADGE[cita.estado];
                const isUpdating = updatingId === cita.id;
                const waHref = `https://wa.me/52${cita.cliente_celular}?text=${encodeURIComponent(
                  `¡Hola ${cita.cliente_nombre}! Te recordamos tu cita en *${empresa.nombre}* (${cita.folio}) el ${formatearFechaCorta(`${cita.fecha}T12:00:00`)} a las *${formatearHora12(cita.hora)}*.`
                )}`;

                return (
                  <article
                    key={cita.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 transition hover:bg-white"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900">
                            {cita.folio}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            {cita.origen === 'tienda_publica'
                              ? 'Reserva Web'
                              : 'Panel'}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
                          <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                            <Clock className="text-brand-accent h-3.5 w-3.5" />
                            {formatearFechaCorta(`${cita.fecha}T12:00:00`)} ·{' '}
                            {formatearHora12(cita.hora)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <User className="h-3.5 w-3.5 text-slate-400" />
                            {cita.cliente_nombre}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600">
                            <Phone className="h-3 w-3 text-slate-400" />
                            {formatearCelularMX(cita.cliente_celular)}
                          </span>
                        </div>

                        {cita.servicio_nombre && (
                          <p className="mt-1.5 text-xs font-medium text-slate-700">
                            Servicio: <strong>{cita.servicio_nombre}</strong>
                          </p>
                        )}
                        {cita.notas && (
                          <p className="mt-1 text-xs text-slate-500">
                            Nota: {cita.notas}
                          </p>
                        )}
                      </div>

                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                      </a>
                    </div>

                    {canOperate && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-200/70 pt-3">
                        {cita.estado === 'pendiente' && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() =>
                              void handleUpdateEstado(cita, 'confirmada')
                            }
                            className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                          >
                            Confirmar
                          </button>
                        )}
                        {(cita.estado === 'pendiente' ||
                          cita.estado === 'confirmada') && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() =>
                              void handleUpdateEstado(cita, 'completada')
                            }
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            Completar
                          </button>
                        )}
                        {cita.estado !== 'cancelada' &&
                          cita.estado !== 'completada' && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() =>
                                void handleUpdateEstado(cita, 'cancelada')
                              }
                              className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                            >
                              Cancelar
                            </button>
                          )}
                        {cita.estado === 'cancelada' && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() =>
                              void handleUpdateEstado(cita, 'confirmada')
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                          >
                            Reabrir
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
