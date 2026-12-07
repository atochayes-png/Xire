import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Hourglass,
  MessageCircle,
  Plus,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  getSidebarConfigParaGiro,
  getSidebarVisibilityFlags,
  parseGiroMaestro,
  parseModulosActivos,
} from '@/config/girosConfig';
import {
  esHoyLocal,
  fechaLocalHoyInput,
  formatearFechaHora,
  formatearMonedaMXN,
} from '@/lib/format';
import type {
  Cita,
  Empresa,
  MovimientoFinanciero,
  Orden,
  PerfilUsuario,
  Prospecto,
} from '@/types/database';
import type { PanelSectionId } from './types';

interface InicioSectionProps {
  empresa: Empresa;
  perfil: PerfilUsuario;
  ordenes: Orden[];
  movimientos: MovimientoFinanciero[];
  prospectos?: Prospecto[];
  citas?: Cita[];
  onNavigate: (section: PanelSectionId) => void;
}

const ESTADO_BADGE: Record<Orden['estado'], { label: string; className: string }> = {
  pendiente: {
    label: 'Pendiente',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  en_preparacion: {
    label: 'En preparación',
    className: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  listo: {
    label: 'Listo',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  entregado: {
    label: 'Entregado',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

export function InicioSection({
  empresa,
  perfil,
  ordenes,
  movimientos,
  prospectos = [],
  citas = [],
  onNavigate,
}: InicioSectionProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);

  const publicPath = `/negocio/${empresa.slug}`;
  const publicUrl = `${window.location.origin}${publicPath}`;

  const kpis = useMemo(() => {
    let ventasDia = 0;
    let egresosDia = 0;

    for (const mov of movimientos) {
      const fechaRef = mov.fecha_movimiento ?? mov.created_at;
      if (!esHoyLocal(fechaRef)) continue;
      const monto = Number(mov.monto) || 0;
      if (mov.tipo === 'ingreso') {
        ventasDia += monto;
      } else if (mov.tipo === 'egreso') {
        egresosDia += monto;
      }
    }

    const ordenesActivas = ordenes.filter((o) => o.estado !== 'entregado');
    const ordenesHoyCount = ordenes.filter((o) => esHoyLocal(o.created_at)).length;

    return {
      ventasDia,
      egresosDia,
      balanceNeto: ventasDia - egresosDia,
      ordenesActivasCount: ordenesActivas.length,
      ordenesActivasPreview: ordenesActivas.slice(0, 5),
      ordenesHoyCount,
    };
  }, [movimientos, ordenes]);

  async function handleCopyUrl() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback silencioso si el navegador restringe el portapapeles
    }
  }

  const whatsappShareHref = `https://wa.me/?text=${encodeURIComponent(
    `¡Hola! Conoce el catálogo y haz tu pedido en *${empresa.nombre}* aquí:\n${publicUrl}`
  )}`;

  const giroMaestro = parseGiroMaestro(empresa.giro_maestro, empresa.giro);
  const modulosActivos = parseModulosActivos(
    empresa.modulos_activos,
    giroMaestro,
    empresa.bloques_activos,
    empresa.identidad_visual
  );
  const sidebarFlags = getSidebarVisibilityFlags(giroMaestro, modulosActivos);
  const sidebarConfig = getSidebarConfigParaGiro(giroMaestro, modulosActivos);
  const ordenesLabel =
    sidebarConfig.find((item) => item.id === 'ordenes')?.label ??
    'Nueva orden / POS';
  const agendaLabel =
    sidebarConfig.find((item) => item.id === 'agenda')?.label ??
    'Agenda / Citas';
  const prospectosLabel =
    sidebarConfig.find((item) => item.id === 'prospectos')?.label ??
    'Aduana de Prospectos';
  const agendaActiva = sidebarFlags.agenda;
  const esCaptacion = giroMaestro === 'captacion';
  const puedeVerFinanzas =
    !esCaptacion &&
    (perfil.rol === 'dueno' ||
      perfil.rol === 'admin' ||
      perfil.rol === 'contador');

  const hoyIso = fechaLocalHoyInput();
  const leadsCalificados = useMemo(
    () =>
      prospectos.filter((p) => p.estado_calificacion === 'calificado'),
    [prospectos]
  );
  const leadsSalaEsperaCount = useMemo(
    () =>
      prospectos.filter((p) => p.estado_calificacion === 'sala_espera').length,
    [prospectos]
  );
  const citasHoyActivas = useMemo(
    () =>
      citas.filter((c) => c.fecha === hoyIso && c.estado !== 'cancelada')
        .length,
    [citas, hoyIso]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Hola, {perfil.nombre.split(' ')[0]}
          </h2>
          <p className="text-sm text-slate-500">
            Resumen operativo de hoy en{' '}
            <span className="font-medium text-slate-700">{empresa.nombre}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sidebarFlags.aduanaProspectos && (
            <button
              type="button"
              onClick={() => onNavigate('prospectos')}
              className={
                sidebarFlags.posMostrador
                  ? 'inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50'
                  : 'btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition'
              }
            >
              <Flame
                className={
                  sidebarFlags.posMostrador ? 'h-4 w-4 text-orange-500' : 'h-4 w-4'
                }
              />
              {prospectosLabel}
            </button>
          )}
          {sidebarFlags.posMostrador && (
            <button
              type="button"
              onClick={() => onNavigate('ordenes')}
              className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition"
            >
              <Plus className="h-4 w-4" />
              {ordenesLabel}
            </button>
          )}
          {agendaActiva && (
            <button
              type="button"
              onClick={() => onNavigate('agenda')}
              className={
                sidebarFlags.posMostrador || sidebarFlags.aduanaProspectos
                  ? 'inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50'
                  : 'btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition'
              }
            >
              <CalendarDays
                className={
                  sidebarFlags.posMostrador || sidebarFlags.aduanaProspectos
                    ? 'text-brand-accent h-4 w-4'
                    : 'h-4 w-4'
                }
              />
              {agendaLabel}
            </button>
          )}
          {puedeVerFinanzas && (
            <button
              type="button"
              onClick={() => onNavigate('finanzas')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Wallet className="text-brand-accent h-4 w-4" />
              Finanzas
            </button>
          )}
        </div>
      </div>

      {/* KPIs */}
      {esCaptacion ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <article
            style={{ borderTop: '3px solid var(--brand-primary)' }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Leads calificados
              </span>
              <span className="rounded-lg bg-orange-50 p-1.5 text-orange-600">
                <Flame className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold text-slate-900">
              {leadsCalificados.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Listos para llamada o cierre
            </p>
          </article>

          <article
            style={{ borderTop: '3px solid var(--brand-accent)' }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Sala de espera
              </span>
              <span className="rounded-lg bg-slate-100 p-1.5 text-slate-600">
                <Hourglass className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold text-slate-900">
              {leadsSalaEsperaCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Conversaciones incompletas o curiosos
            </p>
          </article>

          <article
            style={{ borderTop: '3px solid var(--brand-accent)' }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Visitas / llamadas hoy
              </span>
              <span className="bg-brand-primary-soft text-brand-primary rounded-lg p-1.5">
                <CalendarDays className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold text-slate-900">
              {citasHoyActivas}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Citas programadas para hoy
            </p>
          </article>
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <article
            style={{ borderTop: '3px solid var(--brand-primary)' }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Ventas del día
              </span>
              <span className="rounded-lg bg-emerald-50 p-1.5 text-emerald-600">
                <ArrowUpRight className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold text-slate-900">
              {formatearMonedaMXN(kpis.ventasDia)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {kpis.ordenesHoyCount}{' '}
              {kpis.ordenesHoyCount === 1 ? 'orden' : 'órdenes'} registradas hoy
            </p>
          </article>

          <article
            style={{ borderTop: '3px solid var(--brand-primary)' }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Egresos del día
              </span>
              <span className="rounded-lg bg-rose-50 p-1.5 text-rose-600">
                <ArrowDownRight className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold text-slate-900">
              {formatearMonedaMXN(kpis.egresosDia)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Gastos y salidas de hoy</p>
          </article>

          <article
            style={{ borderTop: '3px solid var(--brand-accent)' }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Balance neto (hoy)
              </span>
              <span className="bg-brand-accent-soft text-brand-accent rounded-lg p-1.5">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
            <p
              className={`mt-3 text-2xl font-bold ${
                kpis.balanceNeto >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatearMonedaMXN(kpis.balanceNeto)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Ingresos menos egresos</p>
          </article>

          <article
            style={{ borderTop: '3px solid var(--brand-accent)' }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Órdenes activas
              </span>
              <span className="bg-brand-primary-soft text-brand-primary rounded-lg p-1.5">
                <Clock className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold text-slate-900">
              {kpis.ordenesActivasCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Pendientes, en preparación o listas
            </p>
          </article>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Tarjeta rápida de enlace público */}
        <section
          style={{ borderTop: '4px solid var(--brand-accent)' }}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="badge-brand-accent inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold">
                Tu tienda pública
              </span>
              <h3 className="mt-2 text-base font-bold text-slate-900">
                Comparte tu enlace XIRE
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Envía tu catálogo digital por WhatsApp para recibir pedidos y mostrar tus productos.
              </p>
            </div>
          </div>

          <div
            style={{ backgroundColor: 'var(--brand-primary-soft)' }}
            className="mt-4 rounded-xl border border-slate-200 px-3.5 py-2.5"
          >
            <p className="text-brand-primary truncate font-mono text-xs font-semibold">
              {publicPath}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              className="btn-brand-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition"
            >
              {copiedUrl ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Enlace copiado
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copiar enlace
                </>
              )}
            </button>

            <a
              href={whatsappShareHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              WhatsApp
            </a>

            <a
              href={publicPath}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              title="Abrir en pestaña nueva"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir
            </a>
          </div>
        </section>

        {/* Tarjeta derecha: Leads calificados (en captación) u Órdenes activas recientes */}
        {esCaptacion ? (
          <section
            style={{ borderTop: '4px solid var(--brand-primary)' }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-3"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-orange-500" />
                <h3 className="text-base font-bold text-slate-900">
                  Últimos leads calificados
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('prospectos')}
                className="text-brand-accent text-xs font-semibold hover:opacity-80"
              >
                Abrir Aduana
              </button>
            </div>

            {leadsCalificados.length === 0 ? (
              <div className="mt-6 rounded-xl border border-dashed border-slate-200 py-8 text-center">
                <p className="text-sm font-medium text-slate-600">
                  Aún no hay leads calificados listos para cierre
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Cuando un prospecto complete sus requisitos aparecerá aquí.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {leadsCalificados.slice(0, 5).map((lead) => (
                  <li
                    key={lead.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {lead.nombre || 'Prospecto'}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {lead.interes_especifico || 'Interés por confirmar'} ·{' '}
                        {formatearFechaHora(lead.created_at)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                      Calificado
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <section
            style={{ borderTop: '4px solid var(--brand-primary)' }}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-3"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShoppingBag className="text-brand-accent h-4 w-4" />
                <h3 className="text-base font-bold text-slate-900">
                  Órdenes activas en curso
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('ordenes')}
                className="text-brand-accent text-xs font-semibold hover:opacity-80"
              >
                Ver todas
              </button>
            </div>

            {kpis.ordenesActivasPreview.length === 0 ? (
              <div className="mt-6 rounded-xl border border-dashed border-slate-200 py-8 text-center">
                <p className="text-sm font-medium text-slate-600">
                  No hay órdenes pendientes en este momento
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Crea una venta rápida desde {ordenesLabel}.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-slate-100">
                {kpis.ordenesActivasPreview.map((orden) => {
                  const badge =
                    ESTADO_BADGE[orden.estado] ?? ESTADO_BADGE.pendiente;
                  return (
                    <li
                      key={orden.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900">
                            {orden.folio_ticket}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          {orden.cliente_nombre || 'Cliente mostrador'} ·{' '}
                          {formatearFechaHora(orden.created_at)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-slate-900">
                          {formatearMonedaMXN(orden.total)}
                        </p>
                        <p className="text-[11px] capitalize text-slate-500">
                          {orden.estatus_pago} · {orden.metodo_pago}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
