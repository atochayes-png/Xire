import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { formatearCelularMX } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type { Empresa } from '@/types/database';

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function MasterPage() {
  const { perfil, signOut } = useAuth();

  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [totalUsuarios, setTotalUsuarios] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [rfc, setRfc] = useState('');
  const [telefono, setTelefono] = useState('');
  const [plan, setPlan] = useState('basico');

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);

    const [empresasRes, usuariosRes] = await Promise.all([
      supabase
        .from('empresas')
        .select('*')
        .order('created_at', { ascending: false }),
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
      const matchNombre = empresa.nombre.toLowerCase().includes(query);
      const matchSlug = empresa.slug.toLowerCase().includes(query);
      const matchRfc = empresa.rfc?.toLowerCase().includes(query) ?? false;
      return matchNombre || matchSlug || matchRfc;
    });
  }, [empresas, searchTerm]);

  const empresasActivas = useMemo(
    () => empresas.filter((e) => e.activa).length,
    [empresas]
  );

  function handleNombreChange(value: string) {
    setNombre(value);
    if (!slugTouched) {
      setSlug(slugify(value));
    }
  }

  function resetModal() {
    setModalOpen(false);
    setCreateError(null);
    setNombre('');
    setSlug('');
    setSlugTouched(false);
    setRfc('');
    setTelefono('');
    setPlan('basico');
  }

  async function handleCreateEmpresa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);

    const cleanNombre = nombre.trim();
    const cleanSlug = slugify(slug || cleanNombre);

    if (!cleanNombre || !cleanSlug) {
      setCreateError('El nombre comercial y el slug son obligatorios.');
      return;
    }

    setCreating(true);
    const { data, error } = await supabase
      .from('empresas')
      .insert({
        nombre: cleanNombre,
        slug: cleanSlug,
        rfc: rfc.trim() ? rfc.trim().toUpperCase() : null,
        telefono: telefono.trim() ? telefono.trim() : null,
        plan: plan.trim() || 'basico',
        activa: true,
      })
      .select('*')
      .single();

    if (error) {
      setCreateError(error.message);
      setCreating(false);
      return;
    }

    if (data) {
      setEmpresas((prev) => [data, ...prev]);
    }

    setCreating(false);
    resetModal();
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

  async function handleCopyPublicUrl(empresaSlug: string) {
    const url = `${window.location.origin}/${empresaSlug}`;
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
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-sky-400">
              <Shield className="h-5 w-5" />
            </div>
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
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar empresa, slug o RFC..."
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
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                Nueva empresa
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
                Crea la primera microempresa para generar su enlace público.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Empresa</th>
                    <th className="px-5 py-3">Slug público</th>
                    <th className="px-5 py-3">RFC</th>
                    <th className="px-5 py-3">Estado</th>
                    <th className="px-5 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {empresasFiltradas.map((empresa) => (
                    <tr key={empresa.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {empresa.nombre}
                        </p>
                        {empresa.telefono && (
                          <p className="text-xs text-slate-500">
                            {formatearCelularMX(empresa.telefono)}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <code className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                            /{empresa.slug}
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
                            to={`/${empresa.slug}`}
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
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-600">
                        {empresa.rfc ?? '—'}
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
                            Inactiva
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          disabled={togglingId === empresa.id}
                          onClick={() => void handleToggleActiva(empresa)}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                        >
                          {togglingId === empresa.id
                            ? 'Guardando...'
                            : empresa.activa
                              ? 'Suspender'
                              : 'Activar'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Registrar empresa
              </h2>
              <button
                type="button"
                onClick={resetModal}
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

            <form onSubmit={handleCreateEmpresa} className="mt-5 space-y-4">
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
                  value={nombre}
                  onChange={(e) => handleNombreChange(e.target.value)}
                  placeholder="Ej. Taquería El Sol"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <div>
                <label
                  htmlFor="empresa-slug"
                  className="block text-sm font-medium text-slate-700"
                >
                  Slug del enlace público *
                </label>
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
                  className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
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
                    onChange={(e) => setRfc(e.target.value)}
                    placeholder="XAXX010101000"
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm uppercase text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="empresa-telefono"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Celular (opcional)
                  </label>
                  <input
                    id="empresa-telefono"
                    type="tel"
                    inputMode="numeric"
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                    placeholder="9993351889"
                    className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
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
                  <option value="basico">Básico</option>
                  <option value="pro">Pro</option>
                  <option value="empresarial">Empresarial</option>
                </select>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={resetModal}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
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
          </div>
        </div>
      )}
    </div>
  );
}
