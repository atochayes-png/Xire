import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  FileCheck2,
  Loader2,
  Plus,
  Search,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  esHoyLocal,
  fechaLocalHoyInput,
  formatearFechaHora,
  formatearMonedaMXN,
} from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type {
  MetodoPago,
  MovimientoFinanciero,
  PerfilUsuario,
  TipoMovimientoFinanciero,
} from '@/types/database';

interface FinanzasSectionProps {
  empresaId: string;
  perfil: PerfilUsuario;
  movimientos: MovimientoFinanciero[];
  onRefreshData: () => Promise<void>;
}

const CATEGORIAS_INGRESO = ['Ventas', 'Servicios', 'Anticipos', 'Otros ingresos'];
const CATEGORIAS_EGRESO = [
  'Insumos / Mercancía',
  'Renta',
  'Servicios (Luz / Agua / Internet)',
  'Nómina',
  'Publicidad / Marketing',
  'Impuestos',
  'Mantenimiento',
  'Otros gastos',
];

const METODO_LABELS: Record<MetodoPago, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
};

export function FinanzasSection({
  empresaId,
  perfil,
  movimientos,
  onRefreshData,
}: FinanzasSectionProps) {
  const canCreate =
    perfil.rol === 'dueno' ||
    perfil.rol === 'admin' ||
    perfil.rol === 'contador';

  const [tipoFiltro, setTipoFiltro] = useState<'todos' | TipoMovimientoFinanciero>('todos');
  const [metodoFiltro, setMetodoFiltro] = useState<'todos' | MetodoPago>('todos');
  const [deducibleFiltro, setDeducibleFiltro] = useState<'todos' | 'deducibles'>('todos');
  const [periodoFiltro, setPeriodoFiltro] = useState<'hoy' | '7d' | 'mes' | 'todos'>('mes');
  const [searchTerm, setSearchTerm] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [tipo, setTipo] = useState<TipoMovimientoFinanciero>('egreso');
  const [categoriaContable, setCategoriaContable] = useState(CATEGORIAS_EGRESO[0]);
  const [concepto, setConcepto] = useState('');
  const [monto, setMonto] = useState('');
  const [metodo, setMetodo] = useState<MetodoPago>('efectivo');
  const [esDeducible, setEsDeducible] = useState(false);
  const [fechaMovimiento, setFechaMovimiento] = useState(fechaLocalHoyInput);

  const movimientosFiltrados = useMemo(() => {
    const now = new Date();
    const q = searchTerm.trim().toLowerCase();

    return movimientos.filter((mov) => {
      if (tipoFiltro !== 'todos' && mov.tipo !== tipoFiltro) return false;
      if (metodoFiltro !== 'todos' && mov.metodo !== metodoFiltro) return false;
      if (deducibleFiltro === 'deducibles' && !mov.es_deducible) return false;

      const fechaStr = mov.fecha_movimiento ?? mov.created_at;
      const fecha = new Date(fechaStr);
      if (!Number.isNaN(fecha.getTime())) {
        if (periodoFiltro === 'hoy' && !esHoyLocal(fechaStr)) return false;
        if (periodoFiltro === '7d') {
          const hace7 = new Date(now);
          hace7.setDate(now.getDate() - 7);
          hace7.setHours(0, 0, 0, 0);
          if (fecha < hace7) return false;
        }
        if (periodoFiltro === 'mes') {
          if (
            fecha.getFullYear() !== now.getFullYear() ||
            fecha.getMonth() !== now.getMonth()
          ) {
            return false;
          }
        }
      }

      if (!q) return true;
      return (
        mov.concepto.toLowerCase().includes(q) ||
        (mov.categoria_contable?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [
    deducibleFiltro,
    metodoFiltro,
    movimientos,
    periodoFiltro,
    searchTerm,
    tipoFiltro,
  ]);

  const resumen = useMemo(() => {
    let ingresos = 0;
    let egresos = 0;
    let deducibles = 0;

    for (const mov of movimientosFiltrados) {
      const m = Number(mov.monto) || 0;
      if (mov.tipo === 'ingreso') {
        ingresos += m;
      } else {
        egresos += m;
        if (mov.es_deducible) {
          deducibles += m;
        }
      }
    }

    return {
      ingresos,
      egresos,
      utilidadNeta: ingresos - egresos,
      deducibles,
    };
  }, [movimientosFiltrados]);

  function openModal(initialTipo: TipoMovimientoFinanciero) {
    setFormError(null);
    setTipo(initialTipo);
    setCategoriaContable(
      initialTipo === 'ingreso' ? CATEGORIAS_INGRESO[0] : CATEGORIAS_EGRESO[0]
    );
    setConcepto('');
    setMonto('');
    setMetodo('efectivo');
    setEsDeducible(initialTipo === 'egreso');
    setFechaMovimiento(fechaLocalHoyInput());
    setModalOpen(true);
  }

  function handleChangeTipo(nextTipo: TipoMovimientoFinanciero) {
    setTipo(nextTipo);
    setCategoriaContable(
      nextTipo === 'ingreso' ? CATEGORIAS_INGRESO[0] : CATEGORIAS_EGRESO[0]
    );
    if (nextTipo === 'ingreso') {
      setEsDeducible(false);
    }
  }

  async function handleSaveMovimiento(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate) return;
    setFormError(null);

    const cleanConcepto = concepto.trim();
    const cleanCategoria = categoriaContable.trim() || 'General';
    const numMonto = Number(monto);

    if (!cleanConcepto) {
      setFormError('El concepto del movimiento es obligatorio.');
      return;
    }

    if (!Number.isFinite(numMonto) || numMonto <= 0) {
      setFormError('Ingresa un monto válido mayor a 0.');
      return;
    }

    setSaving(true);

    const now = new Date();
    const [y, m, d] = fechaMovimiento.split('-').map(Number);
    const fechaIso =
      y && m && d
        ? new Date(
            y,
            m - 1,
            d,
            now.getHours(),
            now.getMinutes(),
            now.getSeconds()
          ).toISOString()
        : now.toISOString();

    const { error } = await supabase.from('movimientos_financieros').insert({
      empresa_id: empresaId,
      orden_id: null,
      tipo,
      categoria_contable: cleanCategoria,
      concepto: cleanConcepto,
      monto: numMonto,
      metodo,
      es_deducible: tipo === 'egreso' ? esDeducible : false,
      registrado_por: perfil.id,
      fecha_movimiento: fechaIso,
    });

    if (error) {
      setFormError(error.message);
      setSaving(false);
      return;
    }

    await onRefreshData();
    setSaving(false);
    setModalOpen(false);
  }

  const categoriasSugeridas =
    tipo === 'ingreso' ? CATEGORIAS_INGRESO : CATEGORIAS_EGRESO;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Finanzas y Flujo de Caja
          </h2>
          <p className="text-sm text-slate-500">
            Controla ingresos, egresos operativos y gastos deducibles de tu negocio.
          </p>
        </div>

        {canCreate && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openModal('ingreso')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
            >
              <Plus className="h-4 w-4" />
              Registrar ingreso
            </button>
            <button
              type="button"
              onClick={() => openModal('egreso')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Registrar egreso
            </button>
          </div>
        )}
      </div>

      {/* KPIs */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Ingresos (filtro)
            </span>
            <ArrowUpRight className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            {formatearMonedaMXN(resumen.ingresos)}
          </p>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Gastos / Egresos
            </span>
            <ArrowDownRight className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-rose-700">
            {formatearMonedaMXN(resumen.egresos)}
          </p>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Utilidad neta
            </span>
            <TrendingUp className="h-4 w-4 text-sky-600" />
          </div>
          <p
            className={`mt-2 text-2xl font-bold ${
              resumen.utilidadNeta >= 0 ? 'text-slate-900' : 'text-rose-700'
            }`}
          >
            {formatearMonedaMXN(resumen.utilidadNeta)}
          </p>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Gastos deducibles
            </span>
            <FileCheck2 className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {formatearMonedaMXN(resumen.deducibles)}
          </p>
        </article>
      </section>

      {/* Filtros */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar concepto o categoría..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={periodoFiltro}
            onChange={(e) =>
              setPeriodoFiltro(e.target.value as 'hoy' | '7d' | 'mes' | 'todos')
            }
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-sky-500"
          >
            <option value="hoy">Hoy</option>
            <option value="7d">Últimos 7 días</option>
            <option value="mes">Este mes</option>
            <option value="todos">Todo el historial</option>
          </select>

          <select
            value={tipoFiltro}
            onChange={(e) =>
              setTipoFiltro(e.target.value as 'todos' | TipoMovimientoFinanciero)
            }
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-sky-500"
          >
            <option value="todos">Tipo: Todos</option>
            <option value="ingreso">Solo Ingresos</option>
            <option value="egreso">Solo Egresos</option>
          </select>

          <select
            value={metodoFiltro}
            onChange={(e) =>
              setMetodoFiltro(e.target.value as 'todos' | MetodoPago)
            }
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-sky-500"
          >
            <option value="todos">Método: Todos</option>
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
            <option value="tarjeta">Tarjeta</option>
          </select>

          <button
            type="button"
            onClick={() =>
              setDeducibleFiltro((prev) =>
                prev === 'todos' ? 'deducibles' : 'todos'
              )
            }
            className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              deducibleFiltro === 'deducibles'
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            Solo deducibles
          </button>
        </div>
      </section>

      {/* Tabla */}
      {movimientosFiltrados.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-14 text-center shadow-xs">
          <Wallet className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-medium text-slate-700">
            No hay movimientos financieros para los filtros seleccionados
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Los pagos de órdenes POS y registros manuales aparecerán aquí.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Fecha</th>
                  <th className="px-5 py-3">Tipo</th>
                  <th className="px-5 py-3">Concepto</th>
                  <th className="px-5 py-3">Categoría contable</th>
                  <th className="px-5 py-3">Método</th>
                  <th className="px-5 py-3">Fiscal</th>
                  <th className="px-5 py-3 text-right">Monto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movimientosFiltrados.map((mov) => {
                  const esIngreso = mov.tipo === 'ingreso';
                  return (
                    <tr key={mov.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-5 py-3.5 text-xs text-slate-500">
                        {formatearFechaHora(mov.fecha_movimiento ?? mov.created_at)}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            esIngreso
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {esIngreso ? (
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowDownRight className="h-3.5 w-3.5" />
                          )}
                          {esIngreso ? 'Ingreso' : 'Egreso'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-900">
                          {mov.concepto}
                        </p>
                        {mov.orden_id && (
                          <span className="mt-0.5 inline-block rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                            Vinculado a orden POS
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        {mov.categoria_contable || 'General'}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        {METODO_LABELS[mov.metodo] ?? mov.metodo}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        {mov.es_deducible ? (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
                            Deducible
                          </span>
                        ) : (
                          <span className="text-slate-400">No deducible</span>
                        )}
                      </td>
                      <td
                        className={`whitespace-nowrap px-5 py-3.5 text-right font-bold ${
                          esIngreso ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {esIngreso ? '+' : '-'}
                        {formatearMonedaMXN(mov.monto)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal nuevo movimiento */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4">
          <div className="my-8 w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Registrar movimiento financiero
                </h3>
                <p className="text-xs text-slate-500">
                  Captura manual de ingresos o egresos operativos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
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

            <form onSubmit={handleSaveMovimiento} className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleChangeTipo('ingreso')}
                  className={`rounded-xl border py-2 text-xs font-semibold transition ${
                    tipo === 'ingreso'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Ingreso
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeTipo('egreso')}
                  className={`rounded-xl border py-2 text-xs font-semibold transition ${
                    tipo === 'egreso'
                      ? 'border-rose-500 bg-rose-50 text-rose-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Egreso / Gasto
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Categoría contable *
                </label>
                <input
                  type="text"
                  list="xire-cat-contable"
                  required
                  value={categoriaContable}
                  onChange={(e) => setCategoriaContable(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                />
                <datalist id="xire-cat-contable">
                  {categoriasSugeridas.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Concepto *
                </label>
                <input
                  type="text"
                  required
                  value={concepto}
                  onChange={(e) => setConcepto(e.target.value)}
                  placeholder={
                    tipo === 'ingreso'
                      ? 'Ej. Venta directa o cobro de evento'
                      : 'Ej. Compra de insumos semanales'
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Monto (MXN) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={monto}
                    onChange={(e) => setMonto(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Fecha
                  </label>
                  <input
                    type="date"
                    value={fechaMovimiento}
                    onChange={(e) => setFechaMovimiento(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Método
                </label>
                <select
                  value={metodo}
                  onChange={(e) => setMetodo(e.target.value as MetodoPago)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                >
                  <option value="efectivo">Efectivo</option>
                  <option value="transferencia">Transferencia</option>
                  <option value="tarjeta">Tarjeta</option>
                </select>
              </div>

              {tipo === 'egreso' && (
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Gasto deducible de impuestos
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Cuentas con factura (CFDI) o aplica como gasto deducible.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={esDeducible}
                    onChange={(e) => setEsDeducible(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                </label>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => !saving && setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Guardando...
                    </>
                  ) : (
                    'Guardar movimiento'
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
