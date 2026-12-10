import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  Check,
  ExternalLink,
  Flame,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  MoreHorizontal,
  Package,
  RefreshCw,
  Settings,
  ShoppingBag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AduanaProspectos } from '@/components/AduanaProspectos';
import { useAuth } from '@/contexts/AuthContext';
import {
  getSidebarItemsParaEmpresa,
  getSidebarVisibilityFlags,
  GIROS_CONFIG,
  parseGiroMaestro,
  parseModulosActivos,
} from '@/config/girosConfig';
import {
  getBrandCssVars,
  parseIdentidadVisual,
} from '@/lib/branding';
import { fetchAllCatalogoItems } from '@/lib/catalogo';
import { formatearCelularMX } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type {
  AlertaInventario,
  CatalogoItem,
  Cita,
  Empresa,
  MovimientoFinanciero,
  Orden,
  PerfilUsuario,
  Prospecto,
} from '@/types/database';
import { AgendaSection } from './AgendaSection';
import { CatalogoSection } from './CatalogoSection';
import { ConfiguracionSection } from './ConfiguracionSection';
import { EquipoSection } from './EquipoSection';
import { FinanzasSection } from './FinanzasSection';
import { InicioSection } from './InicioSection';
import { OrdenesSection } from './OrdenesSection';
import {
  canAccessSection,
  PANEL_NAV_ITEMS,
  ROL_LABELS,
  type PanelSectionId,
} from './types';

const SECTION_ICONS: Record<PanelSectionId, typeof LayoutDashboard> = {
  inicio: LayoutDashboard,
  prospectos: Flame,
  ordenes: ShoppingBag,
  agenda: CalendarDays,
  catalogo: Package,
  finanzas: Wallet,
  equipo: Users,
  configuracion: Settings,
};

export function PanelPage() {
  const { perfil, signOut } = useAuth();

  const [activeSection, setActiveSection] = useState<PanelSectionId>('inicio');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [logoLoadError, setLogoLoadError] = useState(false);

  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [catalogo, setCatalogo] = useState<CatalogoItem[]>([]);
  const [ordenes, setOrdenes] = useState<Orden[]>([]);
  const [citas, setCitas] = useState<Cita[]>([]);
  const [citasTableMissing, setCitasTableMissing] = useState(false);
  const [prospectos, setProspectos] = useState<Prospecto[]>([]);
  const [prospectosTableMissing, setProspectosTableMissing] = useState(false);
  const [alertasInventario, setAlertasInventario] = useState<AlertaInventario[]>([]);
  const [dismissingAlertaId, setDismissingAlertaId] = useState<string | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [movimientos, setMovimientos] = useState<MovimientoFinanciero[]>([]);
  const [equipo, setEquipo] = useState<PerfilUsuario[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const realtimeDebounceRef = useRef<number | null>(null);

  const empresaId = perfil?.empresa_id ?? null;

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

  const sidebarFlags = useMemo(
    () => getSidebarVisibilityFlags(giroMaestro, modulosActivos),
    [giroMaestro, modulosActivos]
  );

  const navItems = useMemo(() => {
    if (!perfil) return [];
    return getSidebarItemsParaEmpresa(giroMaestro, modulosActivos, perfil.rol);
  }, [giroMaestro, modulosActivos, perfil]);

  const identidad = useMemo(
    () => parseIdentidadVisual(empresa?.identidad_visual),
    [empresa?.identidad_visual]
  );

  const brandCssVars = useMemo(() => getBrandCssVars(identidad), [identidad]);

  useEffect(() => {
    if (perfil && !canAccessSection(perfil.rol, activeSection)) {
      setActiveSection('inicio');
      return;
    }
    if (empresa && activeSection === 'agenda' && !sidebarFlags.agenda) {
      setActiveSection('inicio');
      return;
    }
    if (empresa && activeSection === 'ordenes' && !sidebarFlags.posMostrador) {
      setActiveSection('inicio');
      return;
    }
    if (
      empresa &&
      activeSection === 'prospectos' &&
      !sidebarFlags.aduanaProspectos
    ) {
      setActiveSection('inicio');
      return;
    }
    if (
      empresa &&
      activeSection === 'finanzas' &&
      giroMaestro === 'captacion'
    ) {
      setActiveSection('inicio');
    }
  }, [
    activeSection,
    empresa,
    giroMaestro,
    perfil,
    sidebarFlags.aduanaProspectos,
    sidebarFlags.agenda,
    sidebarFlags.posMostrador,
  ]);

  useEffect(() => {
    setLogoLoadError(false);
  }, [identidad.logo_url]);

  const loadPanelData = useCallback(
    async (isBackgroundRefresh = false) => {
      if (!empresaId) {
        setLoading(false);
        return;
      }

      if (isBackgroundRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);

      const [
        empresaRes,
        catalogoRes,
        ordenesRes,
        movimientosRes,
        equipoRes,
        citasRes,
        alertasRes,
        prospectosRes,
      ] = await Promise.all([
        supabase
          .from('empresas')
          .select('*')
          .eq('id', empresaId)
          .single(),
        fetchAllCatalogoItems(empresaId, {
          onlyActive: false,
          orderByCategoria: false,
        }),
        supabase
          .from('ordenes')
          .select('*')
          .eq('empresa_id', empresaId)
          .order('created_at', { ascending: false }),
        supabase
          .from('movimientos_financieros')
          .select('*')
          .eq('empresa_id', empresaId)
          .order('created_at', { ascending: false }),
        supabase
          .from('perfiles_usuarios')
          .select('*')
          .eq('empresa_id', empresaId)
          .order('created_at', { ascending: true }),
        supabase
          .from('citas')
          .select('*')
          .eq('empresa_id', empresaId)
          .order('fecha', { ascending: true })
          .order('hora', { ascending: true }),
        supabase
          .from('alertas_inventario')
          .select('*')
          .eq('empresa_id', empresaId)
          .eq('leida', false)
          .order('created_at', { ascending: false }),
        supabase
          .from('prospectos')
          .select('*')
          .eq('empresa_id', empresaId)
          .order('created_at', { ascending: false }),
      ]);

      const errors: string[] = [];

      if (empresaRes.error) {
        errors.push(`Empresa: ${empresaRes.error.message}`);
      } else {
        setEmpresa(empresaRes.data);
      }

      if (catalogoRes.error) {
        errors.push(`Catálogo: ${catalogoRes.error}`);
      } else {
        setCatalogo(catalogoRes.data ?? []);
      }

      if (ordenesRes.error) {
        errors.push(`Órdenes: ${ordenesRes.error.message}`);
      } else {
        setOrdenes(ordenesRes.data ?? []);
      }

      if (movimientosRes.error) {
        errors.push(`Finanzas: ${movimientosRes.error.message}`);
      } else {
        setMovimientos(movimientosRes.data ?? []);
      }

      if (!equipoRes.error) {
        setEquipo(equipoRes.data ?? []);
      }

      if (citasRes.error) {
        const msg = citasRes.error.message.toLowerCase();
        if (
          msg.includes('does not exist') ||
          msg.includes('schema cache') ||
          msg.includes('citas')
        ) {
          setCitasTableMissing(true);
          setCitas([]);
        } else {
          errors.push(`Agenda: ${citasRes.error.message}`);
        }
      } else {
        setCitasTableMissing(false);
        setCitas(citasRes.data ?? []);
      }

      if (!alertasRes.error) {
        setAlertasInventario(alertasRes.data ?? []);
      }

      if (prospectosRes.error) {
        const msg = prospectosRes.error.message.toLowerCase();
        if (
          msg.includes('does not exist') ||
          msg.includes('schema cache') ||
          msg.includes('prospectos')
        ) {
          setProspectosTableMissing(true);
          setProspectos([]);
        } else {
          errors.push(`Prospectos: ${prospectosRes.error.message}`);
        }
      } else {
        setProspectosTableMissing(false);
        setProspectos(prospectosRes.data ?? []);
      }

      if (errors.length > 0) {
        setErrorMsg(errors.join(' · '));
      }

      setLoading(false);
      setRefreshing(false);
    },
    [empresaId]
  );

  useEffect(() => {
    void loadPanelData(false);
  }, [loadPanelData]);

  useEffect(() => {
    if (!empresaId) return;

    const triggerRefresh = () => {
      if (realtimeDebounceRef.current) {
        window.clearTimeout(realtimeDebounceRef.current);
      }
      realtimeDebounceRef.current = window.setTimeout(() => {
        void loadPanelData(true);
      }, 250);
    };

    const channel = supabase
      .channel(`xire-panel-live-${empresaId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'ordenes',
          filter: `empresa_id=eq.${empresaId}`,
        },
        triggerRefresh
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'alertas_inventario',
          filter: `empresa_id=eq.${empresaId}`,
        },
        triggerRefresh
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'catalogo_items',
          filter: `empresa_id=eq.${empresaId}`,
        },
        triggerRefresh
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'citas',
          filter: `empresa_id=eq.${empresaId}`,
        },
        triggerRefresh
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'prospectos',
          filter: `empresa_id=eq.${empresaId}`,
        },
        triggerRefresh
      )
      .subscribe((status) => {
        setRealtimeConnected(status === 'SUBSCRIBED');
      });

    return () => {
      if (realtimeDebounceRef.current) {
        window.clearTimeout(realtimeDebounceRef.current);
      }
      void supabase.removeChannel(channel);
      setRealtimeConnected(false);
    };
  }, [empresaId, loadPanelData]);

  async function handleDismissAlerta(alertaId: string) {
    if (!empresaId || dismissingAlertaId) return;
    setDismissingAlertaId(alertaId);
    const { error } = await supabase
      .from('alertas_inventario')
      .update({ leida: true })
      .eq('id', alertaId)
      .eq('empresa_id', empresaId);

    if (!error) {
      setAlertasInventario((prev) => prev.filter((a) => a.id !== alertaId));
    }
    setDismissingAlertaId(null);
  }

  function handleNavigate(section: PanelSectionId) {
    setActiveSection(section);
    setDrawerOpen(false);
  }

  if (!perfil) {
    return null;
  }

  if (!perfil.activo) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-4 text-lg font-bold text-slate-900">
            Acceso desactivado
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Tu usuario se encuentra suspendido temporalmente. Contacta al dueño de tu empresa.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <LogOut className="h-4 w-4" />
            Cerrar sesión
          </button>
        </section>
      </main>
    );
  }

  if (!empresaId) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <AlertCircle className="mx-auto h-10 w-10 text-amber-500" />
          <h1 className="mt-4 text-lg font-bold text-slate-900">
            Sin empresa asignada
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Tu cuenta no está vinculada a ninguna empresa en XIRE. Contacta al administrador.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <LogOut className="h-4 w-4" />
            Cerrar sesión
          </button>
        </section>
      </main>
    );
  }

  if (loading && !empresa) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
          <span>Cargando panel operativo...</span>
        </div>
      </main>
    );
  }

  const publicHref = empresa ? `/negocio/${empresa.slug}` : '#';
  const mobileBottomItems = navItems.slice(0, 4);
  const brandLogoSrc =
    identidad.logo_url && !logoLoadError ? identidad.logo_url : '/xire-logo.png';

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="brand-top-strip h-1.5 w-full shrink-0" />
      {/* Brand + Empresa */}
      <div className="border-b border-slate-200 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex h-11 max-w-[160px] items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-2xs">
            <img
              src={brandLogoSrc}
              alt={empresa?.nombre ?? 'XIRE'}
              onError={() => setLogoLoadError(true)}
              className="max-h-full max-w-full w-auto object-contain"
            />
          </div>
          <span className="badge-brand-accent shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
            XIRE 2.0
          </span>
        </div>

        <div className="mt-2.5 min-w-0">
          <h1 className="truncate text-sm font-bold text-slate-900">
            {empresa?.nombre ?? 'Mi Negocio'}
          </h1>
          <p className="truncate text-[11px] text-slate-500">
            {empresa?.giro?.trim() || GIROS_CONFIG[giroMaestro].nombre}
          </p>
        </div>

        {empresa && (
          <a
            href={publicHref}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              backgroundColor: 'var(--brand-accent-soft)',
              borderColor: 'var(--brand-accent)',
              color: 'var(--brand-primary)',
            }}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition hover:brightness-95"
          >
            <ExternalLink className="text-brand-accent h-3.5 w-3.5" />
            Abrir tienda pública
          </a>
        )}
      </div>

      {/* Navegación */}
      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {navItems.map((item) => {
          const Icon = SECTION_ICONS[item.id];
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              style={
                isActive
                  ? { borderLeft: '4px solid var(--brand-accent)' }
                  : undefined
              }
              className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                isActive
                  ? 'btn-brand-primary shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive ? '' : 'text-slate-400'
                }`}
                style={
                  isActive ? { color: 'var(--brand-primary-fg)' } : undefined
                }
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Usuario y Salir */}
      <div className="border-t border-slate-200 p-4">
        <div className="rounded-xl bg-slate-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs font-bold text-slate-900">
              {perfil.nombre}
            </p>
            <span className="shrink-0 rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200">
              {ROL_LABELS[perfil.rol]}
            </span>
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
            {formatearCelularMX(perfil.celular)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void signOut()}
          className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <LogOut className="h-3.5 w-3.5" />
          Cerrar sesión
        </button>
      </div>
    </div>
  );

  return (
    <div style={brandCssVars} className="min-h-screen bg-slate-50 pb-20 lg:pb-0">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-200">
        {sidebarContent}
      </aside>

      {/* Header Móvil */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white lg:hidden">
        <div className="brand-top-strip h-1 w-full" />
        <div className="flex items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-xl border border-slate-200 p-2 text-slate-700 hover:bg-slate-50"
              aria-label="Abrir menú"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex h-9 max-w-[120px] shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-white p-1">
              <img
                src={brandLogoSrc}
                alt={empresa?.nombre ?? 'XIRE'}
                onError={() => setLogoLoadError(true)}
                className="max-h-full max-w-full w-auto object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900">
                {empresa?.nombre ?? 'XIRE 2.0'}
              </p>
              <p className="text-[10px] font-medium text-slate-500">
                {ROL_LABELS[perfil.rol]}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadPanelData(true)}
              disabled={refreshing}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              aria-label="Actualizar datos"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
            {empresa && (
              <a
                href={publicHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-brand-primary inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Tienda
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Drawer Móvil */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="absolute top-3 right-3 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Cerrar menú"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Contenido Principal */}
      <div className="lg:pl-64">
        {/* Barra superior desktop */}
        <div className="hidden border-b border-slate-200 bg-white/95 lg:block">
          <div className="brand-top-strip h-1.5 w-full" />
          <div className="flex items-center justify-between px-6 py-2.5">
            <div className="flex items-center gap-2.5">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: 'var(--brand-accent)' }}
              />
              <p className="text-xs font-medium text-slate-500">
                Panel Operativo ·{' '}
                <span className="font-bold text-slate-900">
                  {navItems.find((i) => i.id === activeSection)?.label ??
                    PANEL_NAV_ITEMS.find((i) => i.id === activeSection)?.label}
                </span>
              </p>
              {realtimeConnected && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  En vivo
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void loadPanelData(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              Actualizar datos
            </button>
          </div>
        </div>

        <main className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:px-6 lg:py-6">
          {empresa && !empresa.activa && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Tu empresa se encuentra suspendida temporalmente. Contacta al equipo de XIRE para reactivar tu servicio.
              </span>
            </div>
          )}

          {alertasInventario.length > 0 && (
            <section
              aria-label="Alertas de inventario crítico"
              className="space-y-2.5 rounded-2xl border border-amber-300 bg-amber-50/95 p-4 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-950">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <h3 className="text-xs font-bold uppercase tracking-wide">
                    Alertas de inventario crítico ({alertasInventario.length})
                  </h3>
                </div>
                {canAccessSection(perfil.rol, 'catalogo') &&
                  activeSection !== 'catalogo' && (
                    <button
                      type="button"
                      onClick={() => handleNavigate('catalogo')}
                      className="text-xs font-semibold text-amber-900 underline decoration-amber-400 underline-offset-2 hover:text-amber-950"
                    >
                      Ir a Catálogo
                    </button>
                  )}
              </div>

              <ul className="space-y-2">
                {alertasInventario.map((alerta) => (
                  <li
                    key={alerta.id}
                    className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <p className="text-xs font-semibold text-slate-900">
                      {alerta.mensaje}
                    </p>
                    <button
                      type="button"
                      disabled={dismissingAlertaId === alerta.id}
                      onClick={() => void handleDismissAlerta(alerta.id)}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-950 transition hover:bg-amber-200 disabled:opacity-60"
                    >
                      {dismissingAlertaId === alerta.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      Entendido / Reabastecer
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {errorMsg && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadPanelData(true)}
                className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-50"
              >
                Reintentar
              </button>
            </div>
          )}

          {empresa && activeSection === 'inicio' && (
            <InicioSection
              empresa={empresa}
              perfil={perfil}
              ordenes={ordenes}
              movimientos={movimientos}
              prospectos={prospectos}
              citas={citas}
              onNavigate={handleNavigate}
            />
          )}

          {empresa &&
            activeSection === 'prospectos' &&
            sidebarFlags.aduanaProspectos && (
              <AduanaProspectos
                empresaId={empresaId}
                empresa={empresa}
                perfil={perfil}
                prospectos={prospectos}
                equipo={equipo}
                prospectosTableMissing={prospectosTableMissing}
                onRefreshData={() => loadPanelData(true)}
              />
            )}

          {empresa && activeSection === 'ordenes' && sidebarFlags.posMostrador && (
            <OrdenesSection
              empresaId={empresaId}
              empresa={empresa}
              perfil={perfil}
              catalogo={catalogo}
              ordenes={ordenes}
              onRefreshData={() => loadPanelData(true)}
            />
          )}

          {empresa && activeSection === 'agenda' && sidebarFlags.agenda && (
            <AgendaSection
              empresaId={empresaId}
              empresa={empresa}
              perfil={perfil}
              catalogo={catalogo}
              citas={citas}
              equipo={equipo}
              citasTableMissing={citasTableMissing}
              onRefreshData={() => loadPanelData(true)}
            />
          )}

          {activeSection === 'catalogo' && (
            <CatalogoSection
              empresaId={empresaId}
              empresa={empresa}
              perfil={perfil}
              catalogo={catalogo}
              onRefreshData={() => loadPanelData(true)}
            />
          )}

          {activeSection === 'finanzas' && giroMaestro !== 'captacion' && (
            <FinanzasSection
              empresaId={empresaId}
              perfil={perfil}
              movimientos={movimientos}
              onRefreshData={() => loadPanelData(true)}
            />
          )}

          {empresa && activeSection === 'equipo' && (
            <EquipoSection
              empresa={empresa}
              perfil={perfil}
              equipo={equipo}
              onRefreshData={() => loadPanelData(true)}
            />
          )}

          {empresa && activeSection === 'configuracion' && (
            <ConfiguracionSection
              empresa={empresa}
              perfil={perfil}
              catalogo={catalogo}
              onRefreshData={() => loadPanelData(true)}
            />
          )}
        </main>
      </div>

      {/* Menú inferior móvil */}
      <nav
        aria-label="Navegación móvil"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-xs lg:hidden"
      >
        <div
          className="grid"
          style={{
            gridTemplateColumns: `repeat(${mobileBottomItems.length + 1}, minmax(0, 1fr))`,
          }}
        >
          {mobileBottomItems.map((item) => {
            const Icon = SECTION_ICONS[item.id];
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 border-t-2 py-2 text-[11px] font-medium ${
                  isActive
                    ? 'border-brand-accent text-brand-accent font-semibold'
                    : 'border-transparent text-slate-500'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate">{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className={`flex flex-col items-center justify-center gap-0.5 border-t-2 py-2 text-[11px] font-medium ${
              activeSection === 'equipo' ||
              activeSection === 'configuracion' ||
              activeSection === 'finanzas'
                ? 'border-brand-accent text-brand-accent font-semibold'
                : 'border-transparent text-slate-500'
            }`}
          >
            <MoreHorizontal className="h-4 w-4" />
            <span>Más</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
