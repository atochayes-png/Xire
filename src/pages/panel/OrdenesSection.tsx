import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChefHat,
  Loader2,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Truck,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';
import { PosTactil } from '@/components/PosTactil';
import {
  GIROS_CONFIG,
  parseGiroMaestro,
  parseModulosActivos,
} from '@/config/girosConfig';
import {
  esHoyLocal,
  formatearFechaHora,
  formatearMonedaMXN,
  leerJsonObjeto,
} from '@/lib/format';
import { extraerDiezDigitosMX, formatearCelularMX } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type {
  CatalogoItem,
  Empresa,
  EstadoEstacionOrden,
  EstadoOrden,
  EstatusPagoOrden,
  Json,
  MetodoPago,
  Orden,
  OrdenItemDetalle,
  OrigenOrden,
  PerfilUsuario,
  TipoEntregaOrden,
} from '@/types/database';

interface OrdenesSectionProps {
  empresaId: string;
  empresa: Empresa;
  perfil: PerfilUsuario;
  catalogo: CatalogoItem[];
  ordenes: Orden[];
  onRefreshData: () => Promise<void>;
}

type OrdenesVistaTab =
  | 'pos'
  | 'caja'
  | 'cocina'
  | 'mesas'
  | 'delivery'
  | 'taller';

const ESTACIONES_FLUJO: {
  id: EstadoEstacionOrden;
  label: string;
  badge: string;
}[] = [
  {
    id: 'nuevo',
    label: 'Nuevo',
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  {
    id: 'en_preparacion',
    label: 'En preparación',
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    id: 'listo_entrega',
    label: 'Listo entrega',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    id: 'en_camino',
    label: 'En camino',
    badge: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  {
    id: 'entregado',
    label: 'Entregado',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    id: 'cancelado',
    label: 'Cancelado',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
  },
];

const ORIGEN_BADGE: Record<OrigenOrden, { label: string; className: string }> = {
  chat_ia: {
    label: 'Chat IA',
    className: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200',
  },
  tienda: {
    label: 'Tienda Web',
    className: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  pos: {
    label: 'POS',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

const ENTREGA_BADGE: Record<
  TipoEntregaOrden,
  { label: string; className: string }
> = {
  mostrador: {
    label: 'Mostrador',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  delivery: {
    label: 'Delivery',
    className: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  cita: {
    label: 'Cita / Servicio',
    className: 'bg-teal-50 text-teal-700 border-teal-200',
  },
};

const ESTATUS_PAGO_BADGE: Record<
  EstatusPagoOrden,
  { label: string; className: string }
> = {
  pagado: {
    label: 'Pagado',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  pendiente: {
    label: 'Pago pendiente',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  anticipo: {
    label: 'Anticipo',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
};

const METODO_LABELS: Record<MetodoPago, string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
};

function resolveEstadoEstacion(orden: Orden): EstadoEstacionOrden {
  const raw = orden.estado_estacion;
  if (
    raw === 'nuevo' ||
    raw === 'en_preparacion' ||
    raw === 'listo_entrega' ||
    raw === 'en_camino' ||
    raw === 'entregado' ||
    raw === 'cancelado'
  ) {
    return raw;
  }
  switch (orden.estado) {
    case 'en_preparacion':
      return 'en_preparacion';
    case 'listo':
      return 'listo_entrega';
    case 'entregado':
      return 'entregado';
    default:
      return 'nuevo';
  }
}

function resolveOrigenOrden(orden: Orden): OrigenOrden {
  if (orden.origen === 'chat_ia' || orden.origen === 'pos') {
    return orden.origen;
  }
  return 'tienda';
}

function resolveTipoEntrega(orden: Orden): TipoEntregaOrden {
  if (orden.tipo_entrega === 'delivery' || orden.tipo_entrega === 'cita') {
    return orden.tipo_entrega;
  }
  return 'mostrador';
}

function mapEstacionToEstadoOrden(
  estacion: EstadoEstacionOrden,
  fallback: EstadoOrden
): EstadoOrden {
  switch (estacion) {
    case 'nuevo':
      return 'pendiente';
    case 'en_preparacion':
      return 'en_preparacion';
    case 'listo_entrega':
    case 'en_camino':
      return 'listo';
    case 'entregado':
      return 'entregado';
    case 'cancelado':
    default:
      return fallback;
  }
}

function getSiguienteEstacion(
  orden: Orden,
  estacionActual: EstadoEstacionOrden
): { next: EstadoEstacionOrden; cta: string } | null {
  const tipo = resolveTipoEntrega(orden);
  switch (estacionActual) {
    case 'nuevo':
      return { next: 'en_preparacion', cta: 'Iniciar preparación' };
    case 'en_preparacion':
      return { next: 'listo_entrega', cta: 'Marcar listo' };
    case 'listo_entrega':
      return tipo === 'delivery'
        ? { next: 'en_camino', cta: 'Salir a reparto' }
        : { next: 'entregado', cta: 'Marcar entregado' };
    case 'en_camino':
      return { next: 'entregado', cta: 'Marcar entregado' };
    default:
      return null;
  }
}

function parseOrdenItems(raw: Json): OrdenItemDetalle[] {
  if (!Array.isArray(raw)) return [];
  const parsed: OrdenItemDetalle[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, Json | undefined>;
    const nombre = typeof obj.nombre === 'string' ? obj.nombre : 'Producto';
    const itemId = typeof obj.item_id === 'string' ? obj.item_id : '';
    const precio = Number(obj.precio) || 0;
    const cantidad = Number(obj.cantidad) || 1;
    const subtotal = Number(obj.subtotal) || precio * cantidad;
    parsed.push({ item_id: itemId, nombre, precio, cantidad, subtotal });
  }
  return parsed;
}

function getMesaDeOrden(orden: Orden): string {
  const detalles = leerJsonObjeto(orden.detalles_json);
  if (detalles.mesa && detalles.mesa.trim()) {
    return detalles.mesa.trim();
  }
  const match = (orden.notas ?? '').match(/mesa\s+([^\s·,]+)/i);
  return match ? match[1] : '';
}

function getTallerMontos(orden: Orden): {
  detalleBien: string;
  total: number;
  anticipoPagado: number;
  saldoPendiente: number;
} {
  const detalles = leerJsonObjeto(orden.detalles_json);
  const total = Math.max(0, Number(orden.total) || 0);
  const rawAnticipo =
    orden.anticipo_pagado !== undefined && orden.anticipo_pagado !== null
      ? Number(orden.anticipo_pagado)
      : Number(detalles.anticipo_pagado ?? 0);
  const anticipoBase =
    orden.estatus_pago === 'pagado'
      ? total
      : Number.isFinite(rawAnticipo) && rawAnticipo > 0
        ? Math.min(total, rawAnticipo)
        : 0;
  const rawSaldo =
    orden.saldo_pendiente !== undefined && orden.saldo_pendiente !== null
      ? Number(orden.saldo_pendiente)
      : Math.max(0, total - anticipoBase);
  const saldoPendiente =
    orden.estatus_pago === 'pagado'
      ? 0
      : Math.max(0, Math.round(rawSaldo * 100) / 100);
  const detalleBien =
    orden.detalle_recepcion?.trim() ||
    detalles.detalle_recepcion?.trim() ||
    orden.notas?.trim() ||
    '';

  return {
    detalleBien,
    total,
    anticipoPagado: Math.round(anticipoBase * 100) / 100,
    saldoPendiente,
  };
}

export function OrdenesSection({
  empresaId,
  empresa,
  perfil,
  catalogo,
  ordenes,
  onRefreshData,
}: OrdenesSectionProps) {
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

  const tabsDisponibles = useMemo(() => {
    const tabs: {
      id: OrdenesVistaTab;
      label: string;
      badge?: number;
      Icon: typeof ShoppingCart;
    }[] = [];

    if (giroMaestro === 'talleres') {
      const activasTaller = ordenes.filter((o) => {
        const est = resolveEstadoEstacion(o);
        return est !== 'entregado' && est !== 'cancelado';
      }).length;
      tabs.push({
        id: 'taller',
        label: 'Tablero de Taller',
        badge: activasTaller,
        Icon: Wrench,
      });
      if (canOperate) {
        tabs.push({
          id: 'pos',
          label: 'Nueva Orden / Cobro',
          Icon: Plus,
        });
      }
      return tabs;
    }

    if (canOperate) {
      tabs.push({
        id: 'pos',
        label:
          giroMaestro === 'citas'
            ? 'Caja Rápida'
            : giroMaestro === 'comercio'
              ? 'Punto de Venta (POS)'
              : 'POS Táctil',
        Icon: ShoppingCart,
      });
    }

    if (giroMaestro === 'gastronomia') {
      tabs.push({
        id: 'caja',
        label: 'Caja / Mostrador',
        badge: ordenes.length,
        Icon: Receipt,
      });
      if (modulosActivos.cocina_comandas) {
        const cocinaCount = ordenes.filter((o) => {
          const est = resolveEstadoEstacion(o);
          return est === 'nuevo' || est === 'en_preparacion';
        }).length;
        tabs.push({
          id: 'cocina',
          label: 'Cocina / Preparación',
          badge: cocinaCount,
          Icon: ChefHat,
        });
      }
      if (modulosActivos.mesas_meseros) {
        const mesasCount = ordenes.filter((o) => {
          const est = resolveEstadoEstacion(o);
          return (
            est !== 'entregado' &&
            est !== 'cancelado' &&
            Boolean(getMesaDeOrden(o))
          );
        }).length;
        tabs.push({
          id: 'mesas',
          label: 'Mesas',
          badge: mesasCount,
          Icon: UtensilsCrossed,
        });
      }
      if (modulosActivos.delivery_envios) {
        const delivCount = ordenes.filter((o) => {
          const est = resolveEstadoEstacion(o);
          return (
            resolveTipoEntrega(o) === 'delivery' &&
            est !== 'entregado' &&
            est !== 'cancelado'
          );
        }).length;
        tabs.push({
          id: 'delivery',
          label: 'Delivery',
          badge: delivCount,
          Icon: Truck,
        });
      }
      return tabs;
    }

    if (giroMaestro === 'comercio') {
      tabs.push({
        id: 'caja',
        label: 'Ventas y Tickets',
        badge: ordenes.length,
        Icon: Receipt,
      });
      if (modulosActivos.delivery_envios) {
        const surtirCount = ordenes.filter((o) => {
          const est = resolveEstadoEstacion(o);
          return (
            (resolveTipoEntrega(o) === 'delivery' || est === 'nuevo') &&
            est !== 'entregado' &&
            est !== 'cancelado'
          );
        }).length;
        tabs.push({
          id: 'delivery',
          label: 'Por Surtir / Envío',
          badge: surtirCount,
          Icon: Package,
        });
      }
      return tabs;
    }

    // citas
    tabs.push({
      id: 'caja',
      label: 'Historial de Cobros',
      badge: ordenes.length,
      Icon: Receipt,
    });
    return tabs;
  }, [canOperate, giroMaestro, modulosActivos, ordenes]);

  const [activeTab, setActiveTab] = useState<OrdenesVistaTab>(() =>
    giroMaestro === 'talleres' ? 'taller' : canOperate ? 'pos' : 'caja'
  );
  const [estadoFiltro, setEstadoFiltro] = useState<
    'todas' | EstadoEstacionOrden
  >('todas');
  const [deliverySoloActivas, setDeliverySoloActivas] = useState(true);
  const [searchOrdenes, setSearchOrdenes] = useState('');
  const [mostrarCerradasTaller, setMostrarCerradasTaller] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [facturandoOrderId, setFacturandoOrderId] = useState<string | null>(null);
  const [boardSuccess, setBoardSuccess] = useState<string | null>(null);
  const [ordenAFacturar, setOrdenAFacturar] = useState<Orden | null>(null);
  const [datosFactura, setDatosFactura] = useState({
    razon_social: 'PUBLICO EN GENERAL',
    rfc: 'XAXX010101000',
    regimen_fiscal: '616',
    codigo_postal: '',
    email: '',
    uso_cfdi: 'S01',
  });
  

  useEffect(() => {
    if (!tabsDisponibles.some((t) => t.id === activeTab)) {
      setActiveTab(tabsDisponibles[0]?.id ?? 'caja');
    }
  }, [activeTab, tabsDisponibles]);

  const ordenesHoyCount = useMemo(
    () => ordenes.filter((o) => esHoyLocal(o.created_at)).length,
    [ordenes]
  );

  const conteosPorEstacion = useMemo(() => {
    const counts: Record<'todas' | EstadoEstacionOrden, number> = {
      todas: ordenes.length,
      nuevo: 0,
      en_preparacion: 0,
      listo_entrega: 0,
      en_camino: 0,
      entregado: 0,
      cancelado: 0,
    };
    for (const ord of ordenes) {
      const est = resolveEstadoEstacion(ord);
      counts[est] += 1;
    }
    return counts;
  }, [ordenes]);

  const ordenesFiltradas = useMemo(() => {
    const q = searchOrdenes.trim().toLowerCase();
    return ordenes.filter((ord) => {
      const est = resolveEstadoEstacion(ord);
      const tipo = resolveTipoEntrega(ord);

      if (activeTab === 'cocina') {
        if (est !== 'nuevo' && est !== 'en_preparacion') return false;
      } else if (activeTab === 'mesas') {
        if (est === 'entregado' || est === 'cancelado') return false;
        if (!getMesaDeOrden(ord) && tipo !== 'mostrador') return false;
      } else if (activeTab === 'delivery') {
        if (giroMaestro === 'comercio') {
          if (tipo !== 'delivery' && est !== 'nuevo') return false;
        } else if (tipo !== 'delivery') {
          return false;
        }
        if (
          deliverySoloActivas &&
          (est === 'entregado' || est === 'cancelado')
        ) {
          return false;
        }
      } else if (activeTab === 'caja') {
        if (estadoFiltro !== 'todas' && est !== estadoFiltro) return false;
      }

      if (!q) return true;
      return (
        ord.folio_ticket.toLowerCase().includes(q) ||
        (ord.cliente_nombre?.toLowerCase().includes(q) ?? false) ||
        (ord.cliente_celular?.includes(q) ?? false) ||
        (ord.direccion_entrega?.toLowerCase().includes(q) ?? false) ||
        (ord.detalle_recepcion?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [
    activeTab,
    deliverySoloActivas,
    estadoFiltro,
    giroMaestro,
    ordenes,
    searchOrdenes,
  ]);

  const tallerColumnas = useMemo(() => {
    const q = searchOrdenes.trim().toLowerCase();
    const recibido: Orden[] = [];
    const enProceso: Orden[] = [];
    const listoEntrega: Orden[] = [];
    const cerradas: Orden[] = [];

    for (const ord of ordenes) {
      if (q) {
        const match =
          ord.folio_ticket.toLowerCase().includes(q) ||
          (ord.cliente_nombre?.toLowerCase().includes(q) ?? false) ||
          (ord.cliente_celular?.includes(q) ?? false) ||
          (ord.detalle_recepcion?.toLowerCase().includes(q) ?? false) ||
          (ord.notas?.toLowerCase().includes(q) ?? false);
        if (!match) continue;
      }

      const est = resolveEstadoEstacion(ord);
      if (est === 'nuevo') recibido.push(ord);
      else if (est === 'en_preparacion') enProceso.push(ord);
      else if (est === 'listo_entrega' || est === 'en_camino') {
        listoEntrega.push(ord);
      } else {
        cerradas.push(ord);
      }
    }

    return { recibido, enProceso, listoEntrega, cerradas };
  }, [ordenes, searchOrdenes]);

  async function registrarIngresoSiNoExiste(
    orden: Orden,
    montoIngreso: number,
    conceptoExtra?: string
  ) {
    if (montoIngreso <= 0) return;

    const conceptoBase = conceptoExtra
      ? `${conceptoExtra} ${orden.folio_ticket}`
      : `Venta ${orden.folio_ticket}`;
    const concepto = orden.cliente_nombre
      ? `${conceptoBase} · ${orden.cliente_nombre}`
      : conceptoBase;

    const { error } = await supabase.from('movimientos_financieros').insert({
      empresa_id: empresaId,
      orden_id: orden.id,
      tipo: 'ingreso',
      categoria_contable: 'Ventas',
      concepto,
      monto: montoIngreso,
      metodo: orden.metodo_pago,
      es_deducible: false,
      registrado_por: perfil.id,
    });

    if (error) {
      throw new Error(
        `Orden actualizada, pero falló el registro en Finanzas: ${error.message}`
      );
    }
  }

  async function handleChangeEstacion(
    orden: Orden,
    nextEstacion: EstadoEstacionOrden
  ) {
    if (!canOperate || resolveEstadoEstacion(orden) === nextEstacion) return;
    setUpdatingOrderId(orden.id);
    setBoardError(null);

    const nextEstado = mapEstacionToEstadoOrden(nextEstacion, orden.estado);

    const { error } = await supabase
      .from('ordenes')
      .update({
        estado_estacion: nextEstacion,
        estado: nextEstado,
      })
      .eq('id', orden.id)
      .eq('empresa_id', empresaId);

    if (error) {
      setBoardError(`No se pudo actualizar la orden: ${error.message}`);
    } else {
      await onRefreshData();
    }

    setUpdatingOrderId(null);
  }

  async function handleMarcarPagadoYLiquidar(orden: Orden) {
    if (!canOperate || orden.estatus_pago === 'pagado') return;
    setUpdatingOrderId(orden.id);
    setBoardError(null);

    const { saldoPendiente } = getTallerMontos(orden);
    const { data: existente } = await supabase
      .from('movimientos_financieros')
      .select('id, monto')
      .eq('empresa_id', empresaId)
      .eq('orden_id', orden.id)
      .eq('tipo', 'ingreso');

    const yaRegistrado = (existente ?? []).reduce(
      (sum, m) => sum + (Number(m.monto) || 0),
      0
    );
    const totalOrden = Number(orden.total) || 0;
    const montoPorRegistrar = Math.max(
      0,
      Math.round(
        (saldoPendiente > 0
          ? Math.min(saldoPendiente, Math.max(0, totalOrden - yaRegistrado))
          : Math.max(0, totalOrden - yaRegistrado)) * 100
      ) / 100
    );

    const { data: updated, error } = await supabase
      .from('ordenes')
      .update({
        estatus_pago: 'pagado',
        anticipo_pagado: totalOrden,
        saldo_pendiente: 0,
      })
      .eq('id', orden.id)
      .eq('empresa_id', empresaId)
      .select()
      .single();

    if (error || !updated) {
      setBoardError(
        error?.message ?? 'No se pudo actualizar el estatus de pago.'
      );
      setUpdatingOrderId(null);
      return;
    }

    if (montoPorRegistrar > 0) {
      try {
        await registrarIngresoSiNoExiste(
          updated,
          montoPorRegistrar,
          yaRegistrado > 0 ? 'Liquidación' : 'Venta'
        );
      } catch (err) {
        setBoardError(err instanceof Error ? err.message : 'Error en Finanzas.');
      }
    }

    await onRefreshData();
    setUpdatingOrderId(null);
  }
function abrirModalFactura(orden: Orden) {
    if (!canOperate || orden.estatus_pago !== 'pagado') return;
    setBoardError(null);
    setBoardSuccess(null);
    setDatosFactura({
      razon_social: orden.cliente_nombre
        ? orden.cliente_nombre.toUpperCase()
        : 'PUBLICO EN GENERAL',
      rfc: 'XAXX010101000',
      regimen_fiscal: '616',
      codigo_postal: '',
      email: '',
      uso_cfdi: 'S01',
    });
    setOrdenAFacturar(orden);
  }
async function handleEnviarFacturaCorreo(orden: Orden) {
    const email = window.prompt(
      `Ingresa el correo para enviar la factura ${orden.folio_ticket}:`
    );
    if (!email || !email.trim()) return;

    setBoardError(null);
    setBoardSuccess(null);

    try {
      const res = await fetch('/api/enviar-factura', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orden_id: orden.id,
          email: email.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo enviar el correo.');
      }

      setBoardSuccess(`Factura ${orden.folio_ticket} enviada a ${email.trim()}.`);
    } catch (err) {
      setBoardError(
        err instanceof Error ? err.message : 'Error al enviar la factura.'
      );
    }
  }
  async function handleCancelarFactura(orden: Orden) {
    const confirmar = window.confirm(
      `¿Seguro que deseas cancelar la factura de ${orden.folio_ticket}? (Se usará motivo SAT 02 - Comprobante emitido con errores sin relación)`
    );
    if (!confirmar) return;

    setBoardError(null);
    setBoardSuccess(null);

    try {
      const res = await fetch('/api/cancelar-factura', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orden_id: orden.id,
          motivo: '02',
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo cancelar la factura.');
      }

      setBoardSuccess(`Factura de ${orden.folio_ticket} cancelada correctamente.`);
      await onRefreshData();
    } catch (err) {
      setBoardError(
        err instanceof Error ? err.message : 'Error al cancelar la factura.'
      );
    }
  }
  async function handleFacturarOrden(e: React.FormEvent) {
    e.preventDefault();
    if (!ordenAFacturar) return;

    setFacturandoOrderId(ordenAFacturar.id);
    setBoardError(null);
    setBoardSuccess(null);

    try {
      const res = await fetch('/api/facturar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orden_id: ordenAFacturar.id,
          cliente: {
            razon_social: datosFactura.razon_social,
            rfc: datosFactura.rfc,
            regimen_fiscal: datosFactura.regimen_fiscal,
            codigo_postal: datosFactura.codigo_postal,
            email: datosFactura.email || undefined,
            uso_cfdi: datosFactura.uso_cfdi,
          },
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.error || data?.message || 'No se pudo emitir la factura.'
        );
      }

      setBoardSuccess(
        `Factura generada correctamente para ${ordenAFacturar.folio_ticket}.`
      );
      setOrdenAFacturar(null);
      await onRefreshData();
    } catch (err) {
      setBoardError(
        err instanceof Error
          ? err.message
          : 'Error inesperado al facturar la orden.'
      );
    } finally {
      setFacturandoOrderId(null);
    }
  }
  const headerTitulo = GIROS_CONFIG[giroMaestro].etiquetasSidebar.ordenes.label;

  return (
    <div className="space-y-5">
      {/* Encabezado y pestañas mutantes */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            {headerTitulo}
          </h2>
          <p className="text-sm text-slate-500">
            {giroMaestro === 'talleres'
              ? 'Seguimiento por estación técnica, anticipos pagados y saldo pendiente.'
              : giroMaestro === 'gastronomia'
                ? 'Cobro rápido en mostrador, preparación en cocina y control de entregas.'
                : giroMaestro === 'citas'
                  ? 'Cobro ágil de servicios, productos adicionales y seguimiento de caja.'
                  : 'Punto de venta táctil, control de tickets y surtido de envíos.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs">
          {tabsDisponibles.map((tab) => {
            const Icon = tab.Icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? 'btn-brand-primary shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {typeof tab.badge === 'number' && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pestaña POS Táctil */}
      {activeTab === 'pos' && canOperate && (
        <PosTactil
          empresaId={empresaId}
          empresa={empresa}
          perfil={perfil}
          giroMaestro={giroMaestro}
          modulosActivos={modulosActivos}
          catalogo={catalogo}
          ordenesHoyCount={ordenesHoyCount}
          onRefreshData={onRefreshData}
          onOrderCreated={() => {
            if (giroMaestro === 'talleres') {
              setActiveTab('taller');
            }
          }}
        />
      )}

      {/* Pestaña Tablero de 3 Columnas para Giro Talleres */}
      {activeTab === 'taller' && giroMaestro === 'talleres' && (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchOrdenes}
                onChange={(e) => setSearchOrdenes(e.target.value)}
                placeholder="Buscar folio, cliente, equipo o falla..."
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 outline-none focus:border-sky-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMostrarCerradasTaller((prev) => !prev)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {mostrarCerradasTaller
                  ? 'Ocultar entregadas'
                  : `Ver entregadas / cerradas (${tallerColumnas.cerradas.length})`}
              </button>
              {canOperate && (
                <button
                  type="button"
                  onClick={() => setActiveTab('pos')}
                  className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nueva orden
                </button>
              )}
            </div>
          </div>

          {boardError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{boardError}</span>
            </div>
          )}

          {/* 3 Columnas de Taller */}
          <div className="grid gap-4 lg:grid-cols-3">
            {(
              [
                {
                  id: 'recibido',
                  titulo: 'Recibido / Diagnóstico',
                  dot: 'bg-amber-500',
                  border: 'border-amber-200/80',
                  items: tallerColumnas.recibido,
                  nextEst: 'en_preparacion' as EstadoEstacionOrden,
                  nextLabel: 'Pasar a En Proceso',
                },
                {
                  id: 'proceso',
                  titulo: 'En Proceso',
                  dot: 'bg-sky-500',
                  border: 'border-sky-200/80',
                  items: tallerColumnas.enProceso,
                  nextEst: 'listo_entrega' as EstadoEstacionOrden,
                  nextLabel: 'Marcar Listo para Entrega',
                },
                {
                  id: 'listo',
                  titulo: 'Listo para Entrega',
                  dot: 'bg-emerald-500',
                  border: 'border-emerald-200/80',
                  items: tallerColumnas.listoEntrega,
                  nextEst: 'entregado' as EstadoEstacionOrden,
                  nextLabel: 'Marcar Entregado',
                },
              ] as const
            ).map((col) => (
              <div
                key={col.id}
                className={`flex flex-col rounded-2xl border bg-slate-50/70 p-3.5 ${col.border}`}
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-full ${col.dot}`} />
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {col.titulo}
                    </h3>
                  </div>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200">
                    {col.items.length}
                  </span>
                </div>

                {col.items.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-white/60 py-10 text-center text-xs text-slate-400">
                    Sin órdenes en esta etapa
                  </div>
                ) : (
                  <div className="space-y-3">
                    {col.items.map((orden) => {
                      const montos = getTallerMontos(orden);
                      const items = parseOrdenItems(orden.items);
                      const isUpdating = updatingOrderId === orden.id;
                      const telClean = extraerDiezDigitosMX(
                        orden.cliente_celular ?? ''
                      );

                      return (
                        <article
                          key={orden.id}
                          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="font-mono text-sm font-extrabold text-slate-900">
                                {orden.folio_ticket}
                              </span>
                              <p className="text-[11px] text-slate-500">
                                {formatearFechaHora(orden.created_at)}
                              </p>
                            </div>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                orden.estatus_pago === 'pagado'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : orden.estatus_pago === 'anticipo'
                                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                                    : 'border-rose-200 bg-rose-50 text-rose-700'
                              }`}
                            >
                              {orden.estatus_pago === 'pagado'
                                ? 'Liquidado'
                                : orden.estatus_pago === 'anticipo'
                                  ? 'Con anticipo'
                                  : 'Sin anticipo'}
                            </span>
                          </div>

                          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                              Bien recibido / Falla
                            </p>
                            <p className="mt-0.5 text-xs font-semibold text-slate-900">
                              {montos.detalleBien || 'Sin descripción registrada'}
                            </p>
                          </div>

                          <div className="text-xs text-slate-700">
                            <p className="font-bold text-slate-900">
                              {orden.cliente_nombre || 'Cliente mostrador'}
                            </p>
                            {telClean && (
                              <div className="mt-1 flex items-center gap-3">
                                <a
                                  href={`tel:+52${telClean}`}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline"
                                >
                                  <Phone className="h-3 w-3" />
                                  Llamar
                                </a>
                                <a
                                  href={`https://wa.me/52${telClean}?text=${encodeURIComponent(
                                    `Hola ${orden.cliente_nombre || ''}, te escribimos sobre tu orden ${orden.folio_ticket} en ${empresa.nombre}.`
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                                >
                                  <MessageCircle className="h-3 w-3" />
                                  WhatsApp
                                </a>
                              </div>
                            )}
                          </div>

                          {items.length > 0 && (
                            <ul className="space-y-1 text-[11px] text-slate-600">
                              {items.map((it, idx) => (
                                <li
                                  key={`${orden.id}-t-${idx}`}
                                  className="flex justify-between gap-2"
                                >
                                  <span className="truncate">
                                    <strong>{it.cantidad}x</strong> {it.nombre}
                                  </span>
                                  <span className="shrink-0 font-semibold text-slate-800">
                                    {formatearMonedaMXN(it.subtotal)}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}

                          {/* Desglose Total / Anticipo / Saldo */}
                          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-50 p-2 text-center">
                            <div>
                              <p className="text-[10px] font-semibold text-slate-500">
                                Total
                              </p>
                              <p className="text-xs font-extrabold text-slate-900">
                                {formatearMonedaMXN(montos.total)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-slate-500">
                                Anticipo
                              </p>
                              <p className="text-xs font-extrabold text-emerald-700">
                                {formatearMonedaMXN(montos.anticipoPagado)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-semibold text-slate-500">
                                Saldo
                              </p>
                              <p
                                className={`text-xs font-extrabold ${
                                  montos.saldoPendiente > 0
                                    ? 'text-rose-700'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {formatearMonedaMXN(montos.saldoPendiente)}
                              </p>
                            </div>
                          </div>

                          {canOperate && (
                            <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
                              {montos.saldoPendiente > 0 && (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() =>
                                    void handleMarcarPagadoYLiquidar(orden)
                                  }
                                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Liquidar
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() =>
                                  void handleChangeEstacion(orden, col.nextEst)
                                }
                                className="btn-brand-primary inline-flex flex-1 items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-60"
                              >
                                {isUpdating ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <>
                                    <span>{col.nextLabel}</span>
                                    <ArrowRight className="h-3 w-3" />
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>

          {mostrarCerradasTaller && tallerColumnas.cerradas.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <h4 className="mb-3 text-sm font-bold text-slate-900">
                Órdenes entregadas o canceladas ({tallerColumnas.cerradas.length})
              </h4>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {tallerColumnas.cerradas.map((orden) => {
                  const montos = getTallerMontos(orden);
                  return (
                    <div
                      key={orden.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">
                          {orden.folio_ticket}
                        </span>
                        <span className="font-bold text-emerald-700">
                          {formatearMonedaMXN(montos.total)}
                        </span>
                      </div>
                      <p className="mt-1 font-medium text-slate-700">
                        {orden.cliente_nombre || 'Cliente mostrador'}
                      </p>
                      {montos.detalleBien && (
                        <p className="mt-0.5 text-slate-500">
                          {montos.detalleBien}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Estaciones de Caja / Cocina / Mesas / Delivery */}
      {activeTab !== 'pos' && activeTab !== 'taller' && (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
            {activeTab === 'caja' && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setEstadoFiltro('todas')}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    estadoFiltro === 'todas'
                      ? 'btn-brand-primary'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Todas ({conteosPorEstacion.todas})
                </button>
                {ESTACIONES_FLUJO.map((est) => (
                  <button
                    key={est.id}
                    type="button"
                    onClick={() => setEstadoFiltro(est.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      estadoFiltro === est.id
                        ? 'btn-brand-accent'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {est.label} ({conteosPorEstacion[est.id]})
                  </button>
                ))}
              </div>
            )}

            {activeTab === 'cocina' && (
              <div className="flex items-center gap-2 text-xs text-slate-700">
                <ChefHat className="h-4 w-4 text-sky-600" />
                <span>
                  Comandas en preparación (vista limpia <strong>sin precios</strong>):{' '}
                  <strong>{conteosPorEstacion.nuevo}</strong> nuevas y{' '}
                  <strong>{conteosPorEstacion.en_preparacion}</strong> en cocina.
                </span>
              </div>
            )}

            {activeTab === 'mesas' && (
              <div className="flex items-center gap-2 text-xs text-slate-700">
                <UtensilsCrossed className="h-4 w-4 text-sky-600" />
                <span>
                  Mesas y comensales activos en servicio.
                </span>
              </div>
            )}

            {activeTab === 'delivery' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDeliverySoloActivas(true)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    deliverySoloActivas
                      ? 'btn-brand-primary'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Pendientes / En camino
                </button>
                <button
                  type="button"
                  onClick={() => setDeliverySoloActivas(false)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    !deliverySoloActivas
                      ? 'btn-brand-accent'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Ver historial completo
                </button>
              </div>
            )}

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchOrdenes}
                onChange={(e) => setSearchOrdenes(e.target.value)}
                placeholder="Buscar folio, cliente o dirección..."
                className="w-full rounded-xl border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-xs text-slate-900 outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {boardError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{boardError}</span>
            </div>
          )}
{boardSuccess && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{boardSuccess}</span>
            </div>
          )}
          {ordenesFiltradas.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white py-14 text-center shadow-xs">
              <Receipt className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">
                No hay órdenes en esta estación
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {activeTab === 'cocina'
                  ? 'Las comandas nuevas aparecerán aquí automáticamente sin precios.'
                  : activeTab === 'mesas'
                    ? 'Cuando captures un pedido indicando una mesa aparecerá aquí.'
                    : activeTab === 'delivery'
                      ? 'Los pedidos a domicilio o por surtir aparecerán aquí.'
                      : 'Las ventas del POS, tienda pública y chat IA aparecerán aquí.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {ordenesFiltradas.map((orden) => {
                const estacionActual = resolveEstadoEstacion(orden);
                const origenOrden = resolveOrigenOrden(orden);
                const tipoEntrega = resolveTipoEntrega(orden);
                const mesaLabel = getMesaDeOrden(orden);
                const estadoMeta =
                  ESTACIONES_FLUJO.find((e) => e.id === estacionActual) ??
                  ESTACIONES_FLUJO[0];
                const origenMeta = ORIGEN_BADGE[origenOrden];
                const entregaMeta = ENTREGA_BADGE[tipoEntrega];
                const pagoMeta =
                  ESTATUS_PAGO_BADGE[orden.estatus_pago] ??
                  ESTATUS_PAGO_BADGE.pendiente;
                const siguiente = getSiguienteEstacion(orden, estacionActual);
                const items = parseOrdenItems(orden.items);
                const isUpdating = updatingOrderId === orden.id;
                const montoACobrar =
                  orden.estatus_pago === 'pagado' ? 0 : Number(orden.total) || 0;
                const telClean = extraerDiezDigitosMX(orden.cliente_celular ?? '');

                // VISTA COCINA / PREPARACIÓN (limpia y SIN PRECIOS)
                if (activeTab === 'cocina') {
                  return (
                    <article
                      key={orden.id}
                      className="flex flex-col justify-between rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-xs"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-mono text-base font-extrabold text-slate-900">
                              {orden.folio_ticket}
                            </span>
                            <p className="text-[11px] text-slate-500">
                              {formatearFechaHora(orden.created_at)}
                            </p>
                          </div>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${estadoMeta.badge}`}
                          >
                            {estadoMeta.label}
                          </span>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {mesaLabel ? (
                            <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                              Mesa {mesaLabel}
                            </span>
                          ) : (
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${entregaMeta.className}`}
                            >
                              {entregaMeta.label}
                            </span>
                          )}
                          {orden.hora_programada && (
                            <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                              🕒 {orden.hora_programada}
                            </span>
                          )}
                          <span className="text-xs font-semibold text-slate-700">
                            · {orden.cliente_nombre || 'Cliente mostrador'}
                          </span>
                        </div>

                        <ul className="mt-3 space-y-1.5 rounded-xl bg-slate-50 p-3 text-sm text-slate-900">
                          {items.map((it, idx) => (
                            <li
                              key={`${orden.id}-cocina-${idx}`}
                              className="flex items-baseline gap-2 font-medium"
                            >
                              <span className="inline-flex min-w-7 justify-center rounded-md bg-slate-900 px-1.5 py-0.5 text-xs font-extrabold text-white">
                                {it.cantidad}x
                              </span>
                              <span>{it.nombre}</span>
                            </li>
                          ))}
                        </ul>

                        {orden.notas && (
                          <p className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950">
                            📝 {orden.notas}
                          </p>
                        )}
                      </div>

                      {canOperate && (
                        <div className="mt-4 border-t border-slate-100 pt-3">
                          {estacionActual === 'nuevo' ? (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() =>
                                void handleChangeEstacion(orden, 'en_preparacion')
                              }
                              className="btn-brand-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition disabled:opacity-60"
                            >
                              {isUpdating ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <>
                                  Iniciar preparación
                                  <ArrowRight className="h-4 w-4" />
                                </>
                              )}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() =>
                                void handleChangeEstacion(orden, 'listo_entrega')
                              }
                              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                            >
                              {isUpdating ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <>
                                  <CheckCircle2 className="h-4 w-4" />
                                  Listo para entrega
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                }

                // VISTA CAJA / MESAS / DELIVERY
                return (
                  <article
                    key={orden.id}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-sm font-bold text-slate-900">
                              {orden.folio_ticket}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${origenMeta.className}`}
                            >
                              {origenOrden === 'chat_ia' && (
                                <Bot className="h-2.5 w-2.5" />
                              )}
                              {origenMeta.label}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {formatearFechaHora(orden.created_at)}
                          </p>
                        </div>

                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${estadoMeta.badge}`}
                        >
                          {estadoMeta.label}
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {mesaLabel && (
                          <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                            Mesa {mesaLabel}
                          </span>
                        )}
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${entregaMeta.className}`}
                        >
                          {entregaMeta.label}
                        </span>
                        {orden.hora_programada && (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            🕒 {orden.hora_programada}
                          </span>
                        )}
                      </div>

                      <div className="mt-3 text-xs text-slate-700">
                        <p className="font-semibold text-slate-900">
                          {orden.cliente_nombre || 'Cliente mostrador'}
                        </p>
                        {orden.cliente_celular && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] text-slate-500">
                              {formatearCelularMX(orden.cliente_celular)}
                            </span>
                            {telClean && (
                              <>
                                <a
                                  href={`tel:+52${telClean}`}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:underline"
                                >
                                  <Phone className="h-3 w-3" />
                                  Llamar
                                </a>
                                <a
                                  href={`https://wa.me/52${telClean}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
                                >
                                  <MessageCircle className="h-3 w-3" />
                                  WhatsApp
                                </a>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {tipoEntrega === 'delivery' && (
                        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-orange-200 bg-orange-50/70 p-2.5 text-xs text-orange-950">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" />
                          <span>
                            {orden.direccion_entrega ||
                              'Dirección pendiente de confirmar'}
                          </span>
                        </div>
                      )}

                      {activeTab === 'delivery' && (
                        <div className="mt-2.5 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                          <span className="font-semibold text-slate-600">
                            Monto a cobrar al entregar:
                          </span>
                          <span
                            className={`text-sm font-extrabold ${
                              montoACobrar > 0
                                ? 'text-rose-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {montoACobrar > 0
                              ? formatearMonedaMXN(montoACobrar)
                              : '$0.00 (Ya pagado)'}
                          </span>
                        </div>
                      )}

                      {items.length > 0 && (
                        <ul className="mt-3 space-y-1 rounded-xl bg-slate-50 p-2.5 text-xs text-slate-700">
                          {items.map((it, idx) => (
                            <li
                              key={`${orden.id}-it-${idx}`}
                              className="flex justify-between gap-2"
                            >
                              <span className="truncate">
                                <span className="font-semibold">
                                  {it.cantidad}x
                                </span>{' '}
                                {it.nombre}
                              </span>
                              <span className="shrink-0 font-medium text-slate-900">
                                {formatearMonedaMXN(it.subtotal)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {orden.notas && (
                        <p className="mt-2 rounded-lg bg-amber-50/60 px-2.5 py-1.5 text-[11px] text-amber-900">
                          Nota: {orden.notas}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${pagoMeta.className}`}
                          >
                            {pagoMeta.label}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {METODO_LABELS[orden.metodo_pago] ?? orden.metodo_pago}
                          </span>
                        </div>
                        <span className="text-base font-bold text-slate-900">
                          {formatearMonedaMXN(orden.total)}
                        </span>
                      </div>

                      {canOperate && (
                        <div className="flex flex-wrap items-center gap-2">
                          {orden.estatus_pago !== 'pagado' && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() =>
                                void handleMarcarPagadoYLiquidar(orden)
                              }
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Marcar pagado
                            </button>
                          )}
{orden.estatus_pago === 'pagado' &&
                            (orden.facturado ? (
                             <div className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                <span>Facturado</span>
                                <a
                                  href={`/api/descargar-factura?orden_id=${orden.id}&formato=pdf`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="ml-1 rounded-md bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100"
                                >
                                  PDF
                                </a>
                                <a
                                  href={`/api/descargar-factura?orden_id=${orden.id}&formato=xml`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100"
                                >
                                  XML
                                </a>
                               <button
                                  type="button"
                                  onClick={() => void handleEnviarFacturaCorreo(orden)}
                                  className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100"
                                >
                                  Correo
                                </button>
                               <button
                                  type="button"
                                  onClick={() => void handleCancelarFactura(orden)}
                                  className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={facturandoOrderId === orden.id}
                                onClick={() => abrirModalFactura(orden)}
                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 transition hover:bg-sky-100 disabled:opacity-60"
                              >
                                {facturandoOrderId === orden.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <>
                                    <Receipt className="h-3.5 w-3.5" />
                                    Facturar
                                  </>
                                )}
                              </button>
                            ))}
                          {siguiente && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() =>
                                void handleChangeEstacion(orden, siguiente.next)
                              }
                              className="btn-brand-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition disabled:opacity-60"
                            >
                              {isUpdating ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <>
                                  {siguiente.cta}
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </>
                              )}
                            </button>
                          )}

                          <select
                            aria-label={`Cambiar estación de ${orden.folio_ticket}`}
                            disabled={isUpdating}
                            value={estacionActual}
                            onChange={(e) =>
                              void handleChangeEstacion(
                                orden,
                                e.target.value as EstadoEstacionOrden
                              )
                            }
                            className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-sky-500"
                          >
                            {ESTACIONES_FLUJO.map((est) => (
                              <option key={est.id} value={est.id}>
                                {est.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
      {ordenAFacturar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">
              Facturar {ordenAFacturar.folio_ticket}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Total: <strong>{formatearMonedaMXN(ordenAFacturar.total)}</strong>
            </p>

            <form onSubmit={(e) => void handleFacturarOrden(e)} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  RFC
                </label>
                <input
                  type="text"
                  required
                  value={datosFactura.rfc}
                  onChange={(e) =>
                    setDatosFactura((prev) => ({
                      ...prev,
                      rfc: e.target.value.toUpperCase(),
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Razón Social / Nombre
                </label>
                <input
                  type="text"
                  required
                  value={datosFactura.razon_social}
                  onChange={(e) =>
                    setDatosFactura((prev) => ({
                      ...prev,
                      razon_social: e.target.value.toUpperCase(),
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-sky-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Código Postal
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={5}
                    placeholder="Ej. 97000"
                    value={datosFactura.codigo_postal}
                    onChange={(e) =>
                      setDatosFactura((prev) => ({
                        ...prev,
                        codigo_postal: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Régimen Fiscal
                  </label>
                 <select
                    required
                    value={datosFactura.regimen_fiscal}
                    onChange={(e) =>
                      setDatosFactura((prev) => ({
                        ...prev,
                        regimen_fiscal: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500"
                  >
                    <option value="616">616 - Sin obligaciones fiscales</option>
                    <option value="601">601 - General de Ley Personas Morales</option>
                    <option value="612">612 - Personas Físicas con Actividad Empresarial</option>
                    <option value="626">626 - Régimen Simplificado de Confianza (RESICO)</option>
                    <option value="605">605 - Sueldos y Salarios</option>
                    <option value="606">606 - Arrendamiento</option>
                    <option value="625">625 - Plataformas Tecnológicas</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Uso CFDI
                  </label>
                  <select
                  
                    required
                    value={datosFactura.uso_cfdi}
                    onChange={(e) =>
                      setDatosFactura((prev) => ({
                        ...prev,
                        uso_cfdi: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500"
                  >
                    <option value="S01">S01 - Sin efectos fiscales</option>
                    <option value="G03">G03 - Gastos en general</option>
                    <option value="G01">G01 - Adquisición de mercancías</option>
                    <option value="G02">G02 - Devoluciones, descuentos o bonificaciones</option>
                    <option value="CP01">CP01 - Pagos</option>
                  </select>
                </div>
              
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Correo (opcional)
                  </label>
                  <input
                    type="email"
                    placeholder="cliente@correo.com"
                    value={datosFactura.email}
                    onChange={(e) =>
                      setDatosFactura((prev) => ({
                        ...prev,
                        email: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div className="mt-5 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOrdenAFacturar(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={facturandoOrderId === ordenAFacturar.id}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-60"
                >
                  {facturandoOrderId === ordenAFacturar.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    'Emitir factura'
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
