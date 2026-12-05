import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  Bot,
  CalendarClock,
  CheckCircle2,
  ChefHat,
  CreditCard,
  Landmark,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  Phone,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  esHoyLocal,
  formatearFechaHora,
  formatearMonedaMXN,
  generarFolioTicket,
} from '@/lib/format';
import {
  getPrecioYVariantesItem,
  getUnidadMedidaItem,
  isControlarInventarioItem,
} from '@/lib/catalogo';
import { extraerDiezDigitosMX, formatearCelularMX } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type {
  CatalogoItem,
  EstadoEstacionOrden,
  EstadoOrden,
  EstatusPagoOrden,
  Json,
  MetodoPago,
  Orden,
  OrdenItemDetalle,
  OrigenOrden,
  PerfilUsuario,
  ProductoVariante,
  TipoEntregaOrden,
} from '@/types/database';

interface OrdenesSectionProps {
  empresaId: string;
  perfil: PerfilUsuario;
  catalogo: CatalogoItem[];
  ordenes: Orden[];
  onRefreshData: () => Promise<void>;
}

type EstacionTab = 'caja' | 'cocina' | 'delivery';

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

const ESTATUS_PAGO_BADGE: Record<EstatusPagoOrden, { label: string; className: string }> = {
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

interface PosCartEntry {
  itemId: string;
  varianteEtiqueta?: string;
  precio: number;
  cantidad: number;
}

function getPosCartKey(itemId: string, varianteEtiqueta?: string): string {
  return varianteEtiqueta ? `${itemId}::${varianteEtiqueta}` : itemId;
}

function getTotalQtyInPosCart(
  cart: Record<string, PosCartEntry>,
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

export function OrdenesSection({
  empresaId,
  perfil,
  catalogo,
  ordenes,
  onRefreshData,
}: OrdenesSectionProps) {
  const canOperate =
    perfil.rol === 'dueno' ||
    perfil.rol === 'admin' ||
    perfil.rol === 'operativo';

  const [activeTab, setActiveTab] = useState<'pos' | 'tablero'>(
    canOperate ? 'pos' : 'tablero'
  );

  // POS state
  const [searchCatalogo, setSearchCatalogo] = useState('');
  const [categoriaFiltro, setCategoriaFiltro] = useState('Todas');
  const [carrito, setCarrito] = useState<Record<string, PosCartEntry>>({});
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteCelular, setClienteCelular] = useState('');
  const [metodoPago, setMetodoPago] = useState<MetodoPago>('efectivo');
  const [estatusPago, setEstatusPago] = useState<EstatusPagoOrden>('pagado');
  const [tipoEntregaPos, setTipoEntregaPos] =
    useState<TipoEntregaOrden>('mostrador');
  const [direccionEntregaPos, setDireccionEntregaPos] = useState('');
  const [horaProgramadaPos, setHoraProgramadaPos] = useState('');
  const [notas, setNotas] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [posError, setPosError] = useState<string | null>(null);
  const [posSuccess, setPosSuccess] = useState<string | null>(null);

  // Board / Multi-Station Orders list state
  const [estacionTab, setEstacionTab] = useState<EstacionTab>('caja');
  const [estadoFiltro, setEstadoFiltro] = useState<
    'todas' | EstadoEstacionOrden
  >('todas');
  const [deliverySoloActivas, setDeliverySoloActivas] = useState(true);
  const [searchOrdenes, setSearchOrdenes] = useState('');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);

  const itemsActivos = useMemo(
    () => catalogo.filter((item) => item.activo),
    [catalogo]
  );

  const categoriasDisponibles = useMemo(() => {
    const set = new Set<string>();
    for (const item of itemsActivos) {
      if (item.categoria?.trim()) {
        set.add(item.categoria.trim());
      }
    }
    return ['Todas', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [itemsActivos]);

  const catalogoFiltrado = useMemo(() => {
    const q = searchCatalogo.trim().toLowerCase();
    return itemsActivos.filter((item) => {
      const matchCat =
        categoriaFiltro === 'Todas' ||
        (item.categoria?.trim() || 'General') === categoriaFiltro;
      if (!matchCat) return false;
      if (!q) return true;
      return (
        item.nombre.toLowerCase().includes(q) ||
        (item.descripcion?.toLowerCase().includes(q) ?? false) ||
        (item.categoria?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [categoriaFiltro, itemsActivos, searchCatalogo]);

  const carritoDetalle = useMemo(() => {
    const rows: {
      cartKey: string;
      item: CatalogoItem;
      varianteEtiqueta?: string;
      variantes: ProductoVariante[];
      concepto: string;
      precioUnitario: number;
      cantidad: number;
      subtotal: number;
    }[] = [];
    for (const [cartKey, entry] of Object.entries(carrito)) {
      if (entry.cantidad <= 0) continue;
      const found = itemsActivos.find((i) => i.id === entry.itemId);
      if (!found) continue;
      const { variantes } = getPrecioYVariantesItem(found);
      const concepto = entry.varianteEtiqueta
        ? `${found.nombre} (${entry.varianteEtiqueta})`
        : found.nombre;
      rows.push({
        cartKey,
        item: found,
        varianteEtiqueta: entry.varianteEtiqueta,
        variantes,
        concepto,
        precioUnitario: entry.precio,
        cantidad: entry.cantidad,
        subtotal: entry.precio * entry.cantidad,
      });
    }
    return rows;
  }, [carrito, itemsActivos]);

  const totalCarrito = useMemo(
    () => carritoDetalle.reduce((acc, row) => acc + row.subtotal, 0),
    [carritoDetalle]
  );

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
    let cocinaPendientes = 0;
    let deliveryActivas = 0;
    for (const ord of ordenes) {
      const est = resolveEstadoEstacion(ord);
      counts[est] += 1;
      if (est === 'nuevo' || est === 'en_preparacion') {
        cocinaPendientes += 1;
      }
      if (
        resolveTipoEntrega(ord) === 'delivery' &&
        est !== 'entregado' &&
        est !== 'cancelado'
      ) {
        deliveryActivas += 1;
      }
    }
    return { ...counts, cocinaPendientes, deliveryActivas };
  }, [ordenes]);

  const ordenesFiltradas = useMemo(() => {
    const q = searchOrdenes.trim().toLowerCase();
    return ordenes.filter((ord) => {
      const est = resolveEstadoEstacion(ord);
      const tipo = resolveTipoEntrega(ord);

      if (estacionTab === 'cocina') {
        if (est !== 'nuevo' && est !== 'en_preparacion') return false;
      } else if (estacionTab === 'delivery') {
        if (tipo !== 'delivery') return false;
        if (
          deliverySoloActivas &&
          est !== 'listo_entrega' &&
          est !== 'en_camino'
        ) {
          return false;
        }
      } else {
        if (estadoFiltro !== 'todas' && est !== estadoFiltro) return false;
      }

      if (!q) return true;
      return (
        ord.folio_ticket.toLowerCase().includes(q) ||
        (ord.cliente_nombre?.toLowerCase().includes(q) ?? false) ||
        (ord.cliente_celular?.includes(q) ?? false) ||
        (ord.direccion_entrega?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [deliverySoloActivas, estacionTab, estadoFiltro, ordenes, searchOrdenes]);

  function addItemToCart(item: CatalogoItem, variante?: ProductoVariante) {
    setPosError(null);
    setPosSuccess(null);
    const key = getPosCartKey(item.id, variante?.etiqueta);
    const unitPrice = variante ? variante.precio : Number(item.precio) || 0;

    setCarrito((prev) => {
      const totalItemQty = getTotalQtyInPosCart(prev, item.id);
      if (isControlarInventarioItem(item) && totalItemQty + 1 > item.stock_actual) {
        setPosError(
          `Stock insuficiente para "${item.nombre}" (disponible: ${item.stock_actual} ${getUnidadMedidaItem(item)}).`
        );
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

  function updateCartQty(cartKey: string, item: CatalogoItem, delta: number) {
    setPosError(null);
    setCarrito((prev) => {
      const existing = prev[cartKey];
      if (!existing) return prev;
      const nextQty = existing.cantidad + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[cartKey];
        return copy;
      }
      if (delta > 0 && isControlarInventarioItem(item)) {
        const totalItemQty = getTotalQtyInPosCart(prev, item.id);
        if (totalItemQty + delta > item.stock_actual) {
          setPosError(
            `Solo hay ${item.stock_actual} ${getUnidadMedidaItem(item)} disponibles de "${item.nombre}".`
          );
          return prev;
        }
      }
      return {
        ...prev,
        [cartKey]: { ...existing, cantidad: nextQty },
      };
    });
  }

  function switchCartVariant(
    oldCartKey: string,
    item: CatalogoItem,
    nextVariante: ProductoVariante
  ) {
    setPosError(null);
    const nextKey = getPosCartKey(item.id, nextVariante.etiqueta);
    if (nextKey === oldCartKey) return;

    setCarrito((prev) => {
      const current = prev[oldCartKey];
      if (!current) return prev;
      const copy = { ...prev };
      delete copy[oldCartKey];
      const existingTarget = copy[nextKey];
      copy[nextKey] = {
        itemId: item.id,
        varianteEtiqueta: nextVariante.etiqueta,
        precio: nextVariante.precio,
        cantidad: (existingTarget?.cantidad ?? 0) + current.cantidad,
      };
      return copy;
    });
  }

  function clearCart() {
    setCarrito({});
    setClienteNombre('');
    setClienteCelular('');
    setTipoEntregaPos('mostrador');
    setDireccionEntregaPos('');
    setHoraProgramadaPos('');
    setNotas('');
    setPosError(null);
  }

  async function registrarIngresoSiNoExiste(orden: Orden) {
    const { data: existente, error: checkError } = await supabase
      .from('movimientos_financieros')
      .select('id')
      .eq('empresa_id', empresaId)
      .eq('orden_id', orden.id)
      .eq('tipo', 'ingreso')
      .maybeSingle();

    if (checkError) {
      throw new Error(
        `No se pudo verificar el movimiento financiero: ${checkError.message}`
      );
    }

    if (existente) return;

    const conceptoBase = `Venta ${orden.folio_ticket}`;
    const concepto = orden.cliente_nombre
      ? `${conceptoBase} · ${orden.cliente_nombre}`
      : conceptoBase;

    const { error: insertMovError } = await supabase
      .from('movimientos_financieros')
      .insert({
        empresa_id: empresaId,
        orden_id: orden.id,
        tipo: 'ingreso',
        categoria_contable: 'Ventas',
        concepto,
        monto: Number(orden.total) || 0,
        metodo: orden.metodo_pago,
        es_deducible: false,
        registrado_por: perfil.id,
      });

    if (insertMovError) {
      throw new Error(
        `Orden guardada, pero falló el registro automático en finanzas: ${insertMovError.message}`
      );
    }
  }

  async function handleCreateOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canOperate) return;

    setPosError(null);
    setPosSuccess(null);

    if (carritoDetalle.length === 0) {
      setPosError('Agrega al menos un producto o servicio del catálogo.');
      return;
    }

    const cleanNombre = clienteNombre.trim();
    const rawCel = clienteCelular.trim();
    let cleanCel: string | null = null;
    if (rawCel.length > 0) {
      const diez = extraerDiezDigitosMX(rawCel);
      if (!diez) {
        setPosError(
          'Si capturas el celular del cliente, ingresa 10 dígitos válidos.'
        );
        return;
      }
      cleanCel = diez;
    }

    if (tipoEntregaPos === 'delivery' && !direccionEntregaPos.trim()) {
      setPosError('Ingresa la dirección de entrega para pedidos Delivery.');
      return;
    }

    const folioTicket = generarFolioTicket(ordenesHoyCount);
    const itemsPayload: OrdenItemDetalle[] = carritoDetalle.map((row) => ({
      item_id: row.item.id,
      nombre: row.concepto,
      precio: row.precioUnitario,
      cantidad: row.cantidad,
      subtotal: row.subtotal,
      ...(row.varianteEtiqueta ? { variante: row.varianteEtiqueta } : {}),
    }));

    setSubmittingOrder(true);

    let createdOrden: Orden | null = null;
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      'registrar_orden_y_descontar_stock',
      {
        p_empresa_id: empresaId,
        p_cliente_nombre: cleanNombre || null,
        p_cliente_celular: cleanCel,
        p_origen: 'pos',
        p_tipo_entrega: tipoEntregaPos,
        p_direccion_entrega:
          tipoEntregaPos === 'delivery' ? direccionEntregaPos.trim() : null,
        p_hora_programada: horaProgramadaPos.trim() || null,
        p_metodo_pago: metodoPago,
        p_estatus_pago: estatusPago,
        p_items: itemsPayload as unknown as Json,
        p_subtotal: totalCarrito,
        p_total: totalCarrito,
        p_notas: notas.trim() || null,
        p_folio_ticket: folioTicket,
        p_creado_por: perfil.id,
      }
    );

    if (!rpcError && rpcData && typeof rpcData === 'object' && !Array.isArray(rpcData)) {
      const ordenId = (rpcData as Record<string, unknown>).orden_id;
      if (typeof ordenId === 'string') {
        const { data: fetched } = await supabase
          .from('ordenes')
          .select('*')
          .eq('id', ordenId)
          .single();
        if (fetched) {
          createdOrden = fetched;
        }
      }
    } else {
      // Respaldo directo si la migración RPC aún no se ejecuta
      const { data: insertedOrden, error: insertError } = await supabase
        .from('ordenes')
        .insert({
          empresa_id: empresaId,
          folio_ticket: folioTicket,
          estado: 'pendiente',
          cliente_nombre: cleanNombre || null,
          cliente_celular: cleanCel,
          metodo_pago: metodoPago,
          estatus_pago: estatusPago,
          items: itemsPayload as unknown as Json,
          total: totalCarrito,
          notas: notas.trim() || null,
          creado_por: perfil.id,
        })
        .select()
        .single();

      if (insertError || !insertedOrden) {
        setPosError(
          insertError?.message ??
            rpcError?.message ??
            'No se pudo registrar la orden en Supabase.'
        );
        setSubmittingOrder(false);
        return;
      }

      createdOrden = insertedOrden;

      const qtyByItemId = new Map<string, { item: CatalogoItem; qty: number }>();
      for (const row of carritoDetalle) {
        if (!isControlarInventarioItem(row.item)) continue;
        const prev = qtyByItemId.get(row.item.id);
        qtyByItemId.set(row.item.id, {
          item: row.item,
          qty: (prev?.qty ?? 0) + row.cantidad,
        });
      }
      for (const { item, qty } of qtyByItemId.values()) {
        const nextStock = Math.max(0, Number(item.stock_actual) - qty);
        await supabase
          .from('catalogo_items')
          .update({ stock_actual: nextStock })
          .eq('id', item.id)
          .eq('empresa_id', empresaId);
      }
    }

    if (!createdOrden) {
      await onRefreshData();
      clearCart();
      setPosSuccess(`Orden ${folioTicket} creada por ${formatearMonedaMXN(totalCarrito)}.`);
      setSubmittingOrder(false);
      return;
    }

    // Registrar ingreso automático en finanzas cuando la orden nace pagada
    if (createdOrden.estatus_pago === 'pagado') {
      try {
        await registrarIngresoSiNoExiste(createdOrden);
      } catch (err) {
        setPosError(err instanceof Error ? err.message : 'Error al registrar ingreso.');
      }
    }

    await onRefreshData();
    clearCart();
    setPosSuccess(
      `Orden ${createdOrden.folio_ticket} creada por ${formatearMonedaMXN(
        createdOrden.total
      )}${
        createdOrden.estatus_pago === 'pagado'
          ? ' e ingreso registrado en Finanzas.'
          : '.'
      }`
    );
    setSubmittingOrder(false);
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

  async function handleMarcarPagado(orden: Orden) {
    if (!canOperate || orden.estatus_pago === 'pagado') return;
    setUpdatingOrderId(orden.id);
    setBoardError(null);

    const { data: updated, error } = await supabase
      .from('ordenes')
      .update({ estatus_pago: 'pagado' })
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

    try {
      await registrarIngresoSiNoExiste(updated);
    } catch (err) {
      setBoardError(err instanceof Error ? err.message : 'Error en Finanzas.');
    }

    await onRefreshData();
    setUpdatingOrderId(null);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Órdenes y Punto de Venta
          </h2>
          <p className="text-sm text-slate-500">
            Captura ventas rápidas y controla el avance operativo de cada pedido.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
          {canOperate && (
            <button
              type="button"
              onClick={() => setActiveTab('pos')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === 'pos'
                  ? 'btn-brand-primary'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              Nueva orden (POS)
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('tablero')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'tablero'
                ? 'btn-brand-primary'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            Tablero de órdenes ({ordenes.length})
          </button>
        </div>
      </div>

      {activeTab === 'pos' && canOperate ? (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Selector de productos */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:col-span-7">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchCatalogo}
                  onChange={(e) => setSearchCatalogo(e.target.value)}
                  placeholder="Buscar producto o servicio..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
            </div>

            {categoriasDisponibles.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {categoriasDisponibles.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoriaFiltro(cat)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      categoriaFiltro === cat
                        ? 'btn-brand-accent'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            {itemsActivos.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center">
                <Package className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-medium text-slate-700">
                  No hay productos activos en tu catálogo
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Agrega productos en la sección Catálogo para vender desde aquí.
                </p>
              </div>
            ) : catalogoFiltrado.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">
                No se encontraron productos con ese filtro.
              </p>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {catalogoFiltrado.map((item) => {
                  const qtyInCart = getTotalQtyInPosCart(carrito, item.id);
                  const controlaInv = isControlarInventarioItem(item);
                  const sinStock = controlaInv && item.stock_actual <= 0;
                  const unidad = getUnidadMedidaItem(item);
                  const { precioBase, tieneVariantes, variantes } =
                    getPrecioYVariantesItem(item);

                  if (tieneVariantes) {
                    return (
                      <div
                        key={item.id}
                        style={
                          !sinStock && qtyInCart > 0
                            ? {
                                borderColor: 'var(--brand-accent)',
                                backgroundColor: 'var(--brand-accent-soft)',
                              }
                            : undefined
                        }
                        className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition ${
                          sinStock
                            ? 'border-slate-200 bg-slate-50 opacity-60'
                            : qtyInCart > 0
                              ? 'shadow-2xs'
                              : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            {item.imagen_url && (
                              <img
                                src={item.imagen_url}
                                alt={item.nombre}
                                className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover"
                              />
                            )}
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900">
                                {item.nombre}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {item.categoria || 'General'} · Desde{' '}
                                <span className="font-semibold text-slate-700">
                                  {formatearMonedaMXN(precioBase)}
                                </span>
                              </p>
                            </div>
                          </div>
                          {qtyInCart > 0 && (
                            <span className="btn-brand-accent inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold">
                              {qtyInCart}
                            </span>
                          )}
                        </div>

                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {variantes.map((v) => {
                            const vKey = getPosCartKey(item.id, v.etiqueta);
                            const vQty = carrito[vKey]?.cantidad ?? 0;
                            return (
                              <button
                                key={v.etiqueta}
                                type="button"
                                disabled={sinStock}
                                onClick={() => addItemToCart(item, v)}
                                style={
                                  vQty > 0
                                    ? {
                                        borderColor: 'var(--brand-accent)',
                                        backgroundColor: 'var(--brand-accent-soft)',
                                        color: 'var(--brand-primary)',
                                      }
                                    : undefined
                                }
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed ${
                                  vQty > 0
                                    ? 'shadow-2xs'
                                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <span>{v.etiqueta}</span>
                                <span className="font-bold text-slate-900">
                                  {formatearMonedaMXN(v.precio)}
                                </span>
                                {vQty > 0 && (
                                  <span className="badge-brand-accent rounded px-1 text-[10px] font-bold">
                                    {vQty}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {controlaInv && (
                          <div className="mt-2 flex justify-end">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                                sinStock
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {sinStock
                                ? 'Agotado'
                                : `Stock: ${item.stock_actual} ${unidad}`}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  }

                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={sinStock}
                      onClick={() => addItemToCart(item)}
                      className={`group flex flex-col justify-between rounded-xl border p-3.5 text-left transition ${
                        sinStock
                          ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60'
                          : qtyInCart > 0
                            ? 'border-sky-400 bg-sky-50/50 ring-1 ring-sky-400/40'
                            : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {item.imagen_url && (
                            <img
                              src={item.imagen_url}
                              alt={item.nombre}
                              className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {item.nombre}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {item.categoria || 'General'}
                            </p>
                          </div>
                        </div>
                        {qtyInCart > 0 && (
                          <span className="btn-brand-accent inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold">
                            {qtyInCart}
                          </span>
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {formatearMonedaMXN(item.precio)}
                        </span>
                        {controlaInv && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                              sinStock
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {sinStock
                              ? 'Agotado'
                              : `Stock: ${item.stock_actual} ${unidad}`}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Ticket / Carrito */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:col-span-5">
            <form onSubmit={handleCreateOrder} className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Receipt className="text-brand-accent h-4 w-4" />
                  <h3 className="text-base font-bold text-slate-900">
                    Ticket de venta
                  </h3>
                </div>
                {carritoDetalle.length > 0 && (
                  <button
                    type="button"
                    onClick={clearCart}
                    className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Limpiar
                  </button>
                )}
              </div>

              {posError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{posError}</span>
                </div>
              )}

              {posSuccess && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{posSuccess}</span>
                </div>
              )}

              {carritoDetalle.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                  Selecciona productos de la izquierda para armar la orden.
                </div>
              ) : (
                <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {carritoDetalle.map(
                    ({
                      cartKey,
                      item,
                      varianteEtiqueta,
                      variantes,
                      concepto,
                      precioUnitario,
                      cantidad,
                      subtotal,
                    }) => (
                      <li
                        key={cartKey}
                        className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-slate-900">
                            {concepto}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {formatearMonedaMXN(precioUnitario)} c/u
                          </p>
                          {variantes.length > 0 && (
                            <select
                              aria-label={`Cambiar presentación de ${item.nombre}`}
                              value={varianteEtiqueta ?? ''}
                              onChange={(e) => {
                                const nextVar = variantes.find(
                                  (v) => v.etiqueta === e.target.value
                                );
                                if (nextVar) {
                                  switchCartVariant(cartKey, item, nextVar);
                                }
                              }}
                              className="mt-1 max-w-full rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 outline-none focus:border-sky-500"
                            >
                              {variantes.map((v) => (
                                <option key={v.etiqueta} value={v.etiqueta}>
                                  {v.etiqueta} · {formatearMonedaMXN(v.precio)}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                            <button
                              type="button"
                              onClick={() => updateCartQty(cartKey, item, -1)}
                              className="p-1 text-slate-600 hover:bg-slate-100"
                              aria-label="Disminuir cantidad"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="min-w-6 text-center text-xs font-bold text-slate-900">
                              {cantidad}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(cartKey, item, 1)}
                              className="p-1 text-slate-600 hover:bg-slate-100"
                              aria-label="Aumentar cantidad"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                          <span className="w-20 text-right text-xs font-bold text-slate-900">
                            {formatearMonedaMXN(subtotal)}
                          </span>
                        </div>
                      </li>
                    )
                  )}
                </ul>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Cliente (opcional)
                  </label>
                  <input
                    type="text"
                    value={clienteNombre}
                    onChange={(e) => setClienteNombre(e.target.value)}
                    placeholder="Nombre del cliente"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Celular (opcional)
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={clienteCelular}
                    onChange={(e) => setClienteCelular(e.target.value)}
                    placeholder="10 dígitos"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Método de pago
                </label>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'efectivo', label: 'Efectivo', Icon: Banknote },
                      { id: 'transferencia', label: 'Transfer.', Icon: Landmark },
                      { id: 'tarjeta', label: 'Tarjeta', Icon: CreditCard },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setMetodoPago(id)}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition ${
                        metodoPago === id
                          ? 'border-sky-500 bg-sky-50 text-sky-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Estatus de pago
                </label>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'pagado', label: 'Pagado' },
                      { id: 'pendiente', label: 'Pendiente' },
                      { id: 'anticipo', label: 'Anticipo' },
                    ] as const
                  ).map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEstatusPago(id)}
                      className={`rounded-xl border py-2 text-xs font-semibold transition ${
                        estatusPago === id
                          ? 'btn-brand-primary border-transparent'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {estatusPago === 'pagado' && (
                  <p className="mt-1.5 text-[11px] text-emerald-700">
                    Al guardar como pagado se registrará el ingreso automático en Finanzas.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Modalidad de entrega
                </label>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'mostrador', label: 'Mostrador', Icon: Store },
                      { id: 'delivery', label: 'Delivery', Icon: Truck },
                      { id: 'cita', label: 'Cita', Icon: CalendarClock },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTipoEntregaPos(id)}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold transition ${
                        tipoEntregaPos === id
                          ? 'border-sky-500 bg-sky-50 text-sky-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {tipoEntregaPos === 'delivery' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Dirección de entrega *
                  </label>
                  <input
                    type="text"
                    required
                    value={direccionEntregaPos}
                    onChange={(e) => setDireccionEntregaPos(e.target.value)}
                    placeholder="Calle, número, colonia y referencias"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Hora programada (opcional)
                  </label>
                  <input
                    type="text"
                    value={horaProgramadaPos}
                    onChange={(e) => setHoraProgramadaPos(e.target.value)}
                    placeholder="Ej. 14:30 o Inmediato"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Notas de la orden (opcional)
                  </label>
                  <input
                    type="text"
                    value={notas}
                    onChange={(e) => setNotas(e.target.value)}
                    placeholder="Ej. Sin cebolla, tocar timbre..."
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 pt-3">
                <span className="text-sm font-semibold text-slate-600">
                  Total a cobrar
                </span>
                <span className="text-xl font-bold text-slate-900">
                  {formatearMonedaMXN(totalCarrito)}
                </span>
              </div>

              <button
                type="submit"
                disabled={submittingOrder || carritoDetalle.length === 0}
                className="btn-brand-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submittingOrder ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generando ticket...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Crear orden y generar folio
                  </>
                )}
              </button>
            </form>
          </section>
        </div>
      ) : (
        /* Tablero multi-estación de órdenes */
        <section className="space-y-4">
          {/* Selector de Estación */}
          <div className="grid gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => setEstacionTab('caja')}
              className={`flex items-center justify-between rounded-2xl border p-3.5 text-left transition ${
                estacionTab === 'caja'
                  ? 'btn-brand-primary border-transparent shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Receipt className="h-4.5 w-4.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold">Caja / Todas</p>
                  <p
                    className={`text-[11px] ${
                      estacionTab === 'caja' ? 'opacity-85' : 'text-slate-500'
                    }`}
                  >
                    Cobro y control completo
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                  estacionTab === 'caja'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {conteosPorEstacion.todas}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setEstacionTab('cocina')}
              className={`flex items-center justify-between rounded-2xl border p-3.5 text-left transition ${
                estacionTab === 'cocina'
                  ? 'btn-brand-primary border-transparent shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <ChefHat className="h-4.5 w-4.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold">Cocina / Preparación</p>
                  <p
                    className={`text-[11px] ${
                      estacionTab === 'cocina' ? 'opacity-85' : 'text-slate-500'
                    }`}
                  >
                    Vista limpia sin precios
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                  estacionTab === 'cocina'
                    ? 'bg-white/20 text-white'
                    : conteosPorEstacion.cocinaPendientes > 0
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {conteosPorEstacion.cocinaPendientes}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setEstacionTab('delivery')}
              className={`flex items-center justify-between rounded-2xl border p-3.5 text-left transition ${
                estacionTab === 'delivery'
                  ? 'btn-brand-primary border-transparent shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Truck className="h-4.5 w-4.5 shrink-0" />
                <div>
                  <p className="text-xs font-bold">Delivery / Reparto</p>
                  <p
                    className={`text-[11px] ${
                      estacionTab === 'delivery' ? 'opacity-85' : 'text-slate-500'
                    }`}
                  >
                    Dirección y monto a cobrar
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                  estacionTab === 'delivery'
                    ? 'bg-white/20 text-white'
                    : conteosPorEstacion.deliveryActivas > 0
                      ? 'bg-orange-100 text-orange-800'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {conteosPorEstacion.deliveryActivas}
              </span>
            </button>
          </div>

          {/* Barra de filtros contextual según estación */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
            {estacionTab === 'caja' && (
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

            {estacionTab === 'cocina' && (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <ChefHat className="h-4 w-4 text-sky-600" />
                <span>
                  Mostrando órdenes <strong>Nuevas</strong> ({conteosPorEstacion.nuevo}) y{' '}
                  <strong>En preparación</strong> ({conteosPorEstacion.en_preparacion}). Listas para entrega:{' '}
                  <strong>{conteosPorEstacion.listo_entrega}</strong>.
                </span>
              </div>
            )}

            {estacionTab === 'delivery' && (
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
                  Listas y en camino ({conteosPorEstacion.listo_entrega + conteosPorEstacion.en_camino})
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
                  Ver todo Delivery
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
                className="w-full rounded-xl border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
              />
            </div>
          </div>

          {boardError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{boardError}</span>
            </div>
          )}

          {ordenesFiltradas.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white py-14 text-center shadow-xs">
              <Receipt className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">
                No hay órdenes en esta estación
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {estacionTab === 'cocina'
                  ? 'Las órdenes nuevas o en preparación aparecerán aquí en tiempo real sin precios.'
                  : estacionTab === 'delivery'
                    ? 'Aquí verás los pedidos con entrega a domicilio listos para reparto o en camino.'
                    : 'Las órdenes del POS, tienda pública y chat IA aparecerán aquí en vivo.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {ordenesFiltradas.map((orden) => {
                const estacionActual = resolveEstadoEstacion(orden);
                const origenOrden = resolveOrigenOrden(orden);
                const tipoEntrega = resolveTipoEntrega(orden);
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
                if (estacionTab === 'cocina') {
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
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${entregaMeta.className}`}
                          >
                            {entregaMeta.label}
                          </span>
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

                // VISTA DELIVERY / REPARTO Y VISTA CAJA / TODAS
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
                            {orden.direccion_entrega || 'Dirección pendiente de confirmar'}
                          </span>
                        </div>
                      )}

                      {estacionTab === 'delivery' && (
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
                              onClick={() => void handleMarcarPagado(orden)}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Marcar pagado
                            </button>
                          )}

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
    </div>
  );
}
