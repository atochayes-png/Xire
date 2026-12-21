import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Banknote,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Landmark,
  Loader2,
  Minus,
  Package,
  Plus,
  Receipt,
  Search,
  Smartphone,
  Store,
  Trash2,
  Truck,
  UtensilsCrossed,
  Wrench,
  X,
} from 'lucide-react';
import {
  parseMediosPagoDigitales,
  type GiroMaestroId,
  type ModulosActivos,
} from '@/config/girosConfig';
import { parseDatosCobro } from '@/lib/branding';
import {
  getPrecioYVariantesItem,
  getStockMinimoItem,
  getUnidadMedidaItem,
  isControlarInventarioItem,
} from '@/lib/catalogo';
import { formatearMonedaMXN, generarFolioTicket } from '@/lib/format';
import { extraerDiezDigitosMX } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type {
  CatalogoItem,
  Empresa,
  EstatusPagoOrden,
  Json,
  MetodoPago,
  Orden,
  OrdenItemDetalle,
  PerfilUsuario,
  ProductoVariante,
  TipoEntregaOrden,
} from '@/types/database';

interface PosTactilProps {
  empresaId: string;
  empresa: Empresa;
  perfil: PerfilUsuario;
  giroMaestro: GiroMaestroId;
  modulosActivos: ModulosActivos;
  catalogo: CatalogoItem[];
  ordenesHoyCount: number;
  onRefreshData: () => Promise<void>;
  onOrderCreated?: (orden: Orden | null, folio: string) => void;
}

type MedioPagoDigitalId =
  | 'efectivo'
  | 'transferencia_spei'
  | 'billetera_digital'
  | 'tarjeta';

interface PosTicketLine {
  lineKey: string;
  item: CatalogoItem;
  varianteEtiqueta?: string;
  nota?: string;
  concepto: string;
  precioUnitario: number;
  cantidad: number;
}

interface QuickSelectState {
  item: CatalogoItem;
  variante?: ProductoVariante;
  cantidad: number;
  nota: string;
}

function mapDigitalToMetodoPago(medio: MedioPagoDigitalId): MetodoPago {
  if (medio === 'tarjeta') return 'tarjeta';
  if (medio === 'transferencia_spei' || medio === 'billetera_digital') {
    return 'transferencia';
  }
  return 'efectivo';
}

const MEDIO_PAGO_META: Record<
  MedioPagoDigitalId,
  { label: string; shortLabel: string; Icon: typeof Banknote }
> = {
  efectivo: {
    label: 'Efectivo',
    shortLabel: 'Efectivo',
    Icon: Banknote,
  },
  transferencia_spei: {
    label: 'Transferencia SPEI',
    shortLabel: 'SPEI',
    Icon: Landmark,
  },
  billetera_digital: {
    label: 'Billetera Digital',
    shortLabel: 'Billetera',
    Icon: Smartphone,
  },
  tarjeta: {
    label: 'Tarjeta',
    shortLabel: 'Tarjeta',
    Icon: CreditCard,
  },
};

export function PosTactil({
  empresaId,
  empresa,
  perfil,
  giroMaestro,
  modulosActivos,
  catalogo,
  ordenesHoyCount,
  onRefreshData,
  onOrderCreated,
}: PosTactilProps) {
  const canOperate =
    perfil.rol === 'dueno' ||
    perfil.rol === 'admin' ||
    perfil.rol === 'operativo';

  const mediosConfig = useMemo(
    () => parseMediosPagoDigitales(empresa.medios_pago_digitales),
    [empresa.medios_pago_digitales]
  );

  const datosCobro = useMemo(
    () => parseDatosCobro(empresa.datos_cobro),
    [empresa.datos_cobro]
  );

  const mediosDisponibles = useMemo(() => {
    const list: MedioPagoDigitalId[] = [];
    if (mediosConfig.efectivo) list.push('efectivo');
    if (mediosConfig.transferencia_spei) list.push('transferencia_spei');
    if (mediosConfig.billetera_digital) list.push('billetera_digital');
    if (mediosConfig.tarjeta) list.push('tarjeta');
    if (list.length === 0) list.push('efectivo');
    return list;
  }, [mediosConfig]);

  const itemsDisponibles = useMemo(
    () =>
      catalogo.filter(
        (item) => item.activo && item.disponible !== false
      ),
    [catalogo]
  );

  const categoriasConConteo = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of itemsDisponibles) {
      const cat = item.categoria?.trim() || 'General';
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    );
    return [
      { nombre: 'Todas', count: itemsDisponibles.length },
      ...sorted.map(([nombre, count]) => ({ nombre, count })),
    ];
  }, [itemsDisponibles]);

  const [categoriaActiva, setCategoriaActiva] = useState<string>('Todas');
  const [subcategoriaActiva, setSubcategoriaActiva] = useState<string>('Todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [visibleLimit, setVisibleLimit] = useState<number>(48);
  const [ticket, setTicket] = useState<Record<string, PosTicketLine>>({});
  const [quickSelect, setQuickSelect] = useState<QuickSelectState | null>(null);

  // Datos del cierre de venta
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteCelular, setClienteCelular] = useState('');
  const [medioPago, setMedioPago] = useState<MedioPagoDigitalId>(
    () => mediosDisponibles[0] ?? 'efectivo'
  );
  const [estatusPago, setEstatusPago] = useState<EstatusPagoOrden>('pagado');
  const [anticipoMonto, setAnticipoMonto] = useState('');
  const [detalleRecepcion, setDetalleRecepcion] = useState('');
  const [modalidadEntrega, setModalidadEntrega] = useState<
    'mostrador' | 'mesa' | 'delivery' | 'cita'
  >('mostrador');
  const [mesaNumero, setMesaNumero] = useState('');
  const [direccionEntrega, setDireccionEntrega] = useState('');
  const [horaProgramada, setHoraProgramada] = useState('');
  const [notasTicket, setNotasTicket] = useState('');

  const [copiedCuenta, setCopiedCuenta] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [posError, setPosError] = useState<string | null>(null);
  const [posSuccess, setPosSuccess] = useState<string | null>(null);

  const effectiveCategoria = categoriasConConteo.some(
    (c) => c.nombre === categoriaActiva
  )
    ? categoriaActiva
    : 'Todas';

  const itemsEnCategoria = useMemo(() => {
    if (effectiveCategoria === 'Todas') return itemsDisponibles;
    return itemsDisponibles.filter(
      (item) => (item.categoria?.trim() || 'General') === effectiveCategoria
    );
  }, [effectiveCategoria, itemsDisponibles]);

  const subcategoriasConConteo = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of itemsEnCategoria) {
      const sub = item.subcategoria?.trim();
      if (!sub) continue;
      counts.set(sub, (counts.get(sub) ?? 0) + 1);
    }
    if (counts.size === 0) return [];
    const sorted = Array.from(counts.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    );
    return [
      { nombre: 'Todas', count: itemsEnCategoria.length },
      ...sorted.map(([nombre, count]) => ({ nombre, count })),
    ];
  }, [itemsEnCategoria]);

  const effectiveSubcategoria = subcategoriasConConteo.some(
    (s) => s.nombre === subcategoriaActiva
  )
    ? subcategoriaActiva
    : 'Todas';

  const effectiveMedioPago = mediosDisponibles.includes(medioPago)
    ? medioPago
    : mediosDisponibles[0];

  const itemsVisibles = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return itemsEnCategoria.filter((item) => {
      const cat = item.categoria?.trim() || 'General';
      const sub = item.subcategoria?.trim() || '';
      if (effectiveSubcategoria !== 'Todas' && sub !== effectiveSubcategoria) {
        return false;
      }
      if (!q) return true;
      return (
        item.nombre.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        sub.toLowerCase().includes(q) ||
        (item.codigo_sku?.toLowerCase().includes(q) ?? false) ||
        (item.descripcion?.toLowerCase().includes(q) ?? false) ||
        (item.descripcion_ia?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [effectiveSubcategoria, itemsEnCategoria, searchTerm]);

  const itemsPaginados = useMemo(
    () => itemsVisibles.slice(0, visibleLimit),
    [itemsVisibles, visibleLimit]
  );
  const itemsRestantes = Math.max(
    0,
    itemsVisibles.length - itemsPaginados.length
  );

  const ticketLines = useMemo(
    () => Object.values(ticket).filter((line) => line.cantidad > 0),
    [ticket]
  );

  const totalTicket = useMemo(
    () =>
      Math.round(
        ticketLines.reduce(
          (acc, line) => acc + line.precioUnitario * line.cantidad,
          0
        ) * 100
      ) / 100,
    [ticketLines]
  );

  const anticipoNumerico = useMemo(() => {
    if (estatusPago === 'pagado') return totalTicket;
    if (estatusPago === 'pendiente') return 0;
    const n = Number(anticipoMonto);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(totalTicket, Math.round(n * 100) / 100);
  }, [anticipoMonto, estatusPago, totalTicket]);

  const saldoPendiente = useMemo(
    () => Math.max(0, Math.round((totalTicket - anticipoNumerico) * 100) / 100),
    [anticipoNumerico, totalTicket]
  );

  function getQtyInTicketForItem(itemId: string): number {
    let sum = 0;
    for (const line of ticketLines) {
      if (line.item.id === itemId) {
        sum += line.cantidad;
      }
    }
    return Math.round(sum * 100) / 100;
  }

  function handleOpenQuickSelect(item: CatalogoItem) {
    setPosError(null);
    setPosSuccess(null);
    const { variantes } = getPrecioYVariantesItem(item);
    setQuickSelect({
      item,
      variante: variantes[0],
      cantidad: 1,
      nota: '',
    });
  }

  function handleConfirmQuickSelect() {
    if (!quickSelect) return;
    const { item, variante, cantidad, nota } = quickSelect;
    const cleanQty = Math.round(Number(cantidad) * 100) / 100;
    if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
      setPosError('Selecciona una cantidad válida mayor a 0.');
      return;
    }

    const controlaInv = isControlarInventarioItem(item);
    if (controlaInv) {
      const yaEnTicket = getQtyInTicketForItem(item.id);
      const stockDisp = Number(item.stock_actual ?? 0);
      if (yaEnTicket + cleanQty > stockDisp) {
        setPosError(
          `Stock insuficiente para "${item.nombre}" (disponible: ${stockDisp} ${getUnidadMedidaItem(item)}).`
        );
        return;
      }
    }

    const unitPrice = variante ? variante.precio : Number(item.precio) || 0;
    const cleanNota = nota.trim();
    const lineKey = [
      item.id,
      variante?.etiqueta ?? '',
      cleanNota.toLowerCase(),
    ].join('::');

    const baseNombre = variante
      ? `${item.nombre} (${variante.etiqueta})`
      : item.nombre;
    const concepto = cleanNota ? `${baseNombre} · ${cleanNota}` : baseNombre;

    setTicket((prev) => {
      const existing = prev[lineKey];
      const nextQty =
        Math.round(((existing?.cantidad ?? 0) + cleanQty) * 100) / 100;
      return {
        ...prev,
        [lineKey]: {
          lineKey,
          item,
          varianteEtiqueta: variante?.etiqueta,
          nota: cleanNota || undefined,
          concepto,
          precioUnitario: unitPrice,
          cantidad: nextQty,
        },
      };
    });

    setQuickSelect(null);
  }

  function handleUpdateLineQty(lineKey: string, delta: number) {
    setPosError(null);
    setTicket((prev) => {
      const current = prev[lineKey];
      if (!current) return prev;
      const nextQty = Math.round((current.cantidad + delta) * 100) / 100;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[lineKey];
        return copy;
      }
      if (delta > 0 && isControlarInventarioItem(current.item)) {
        const yaEnTicket = getQtyInTicketForItem(current.item.id);
        const stockDisp = Number(current.item.stock_actual ?? 0);
        if (yaEnTicket + delta > stockDisp) {
          setPosError(
            `Solo hay ${stockDisp} ${getUnidadMedidaItem(current.item)} disponibles de "${current.item.nombre}".`
          );
          return prev;
        }
      }
      return {
        ...prev,
        [lineKey]: { ...current, cantidad: nextQty },
      };
    });
  }

  function clearTicket() {
    setTicket({});
    setQuickSelect(null);
    setClienteNombre('');
    setClienteCelular('');
    setAnticipoMonto('');
    setDetalleRecepcion('');
    setModalidadEntrega('mostrador');
    setMesaNumero('');
    setDireccionEntrega('');
    setHoraProgramada('');
    setNotasTicket('');
    setPosError(null);
  }

  const cuentaReceptoraLines = useMemo(() => {
    const lines: string[] = [];
    if (mediosConfig.detalle_cuenta.trim()) {
      lines.push(mediosConfig.detalle_cuenta.trim());
    }
    if (datosCobro.banco.trim()) {
      lines.push(`Banco: ${datosCobro.banco.trim()}`);
    }
    if (datosCobro.titular.trim()) {
      lines.push(`Titular: ${datosCobro.titular.trim()}`);
    }
    if (datosCobro.clabe.trim()) {
      lines.push(`CLABE / Cuenta: ${datosCobro.clabe.trim()}`);
    }
    return lines;
  }, [datosCobro, mediosConfig.detalle_cuenta]);

  async function handleCopyCuentaReceptora() {
    if (cuentaReceptoraLines.length === 0) return;
    try {
      await navigator.clipboard.writeText(cuentaReceptoraLines.join('\n'));
      setCopiedCuenta(true);
      setTimeout(() => setCopiedCuenta(false), 2000);
    } catch {
      // Silencioso si el navegador bloquea portapapeles
    }
  }

  async function registrarIngresoEnFinanzas(
    orden: Orden,
    montoCobrado: number,
    medioDigitalUsado: MedioPagoDigitalId
  ) {
    if (montoCobrado <= 0) return;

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

    const etiquetaMedio =
      medioDigitalUsado === 'billetera_digital'
        ? ' · Billetera Digital'
        : medioDigitalUsado === 'transferencia_spei'
          ? ' · SPEI'
          : '';
    const prefijo =
      orden.estatus_pago === 'anticipo' ? 'Anticipo' : 'Venta';
    const conceptoBase = `${prefijo} ${orden.folio_ticket}${etiquetaMedio}`;
    const concepto = orden.cliente_nombre
      ? `${conceptoBase} · ${orden.cliente_nombre}`
      : conceptoBase;

    const { error: insertMovError } = await supabase
      .from('movimientos_financieros')
      .insert({
        empresa_id: empresaId,
        orden_id: orden.id,
        tipo: 'ingreso',
        categoria_contable:
          orden.estatus_pago === 'anticipo' ? 'Anticipos' : 'Ventas',
        concepto,
        monto: montoCobrado,
        metodo: orden.metodo_pago,
        es_deducible: false,
        registrado_por: perfil.id,
      });

    if (insertMovError) {
      throw new Error(
        `Venta guardada, pero falló el registro en Finanzas: ${insertMovError.message}`
      );
    }
  }

  async function handleCobrarTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canOperate) return;

    setPosError(null);
    setPosSuccess(null);

    if (ticketLines.length === 0) {
      setPosError('Toca al menos un artículo del catálogo para armar el ticket.');
      return;
    }

    const rawCel = clienteCelular.trim();
    let cleanCel: string | null = null;
    if (rawCel.length > 0) {
      const diez = extraerDiezDigitosMX(rawCel);
      if (!diez) {
        setPosError('El celular debe tener 10 dígitos válidos.');
        return;
      }
      cleanCel = diez;
    }

    if (modalidadEntrega === 'delivery' && !direccionEntrega.trim()) {
      setPosError('Ingresa la dirección de entrega para envío a domicilio.');
      return;
    }

    if (modalidadEntrega === 'mesa' && !mesaNumero.trim()) {
      setPosError('Indica el número o nombre de la mesa.');
      return;
    }

    if (giroMaestro === 'talleres' && !detalleRecepcion.trim()) {
      setPosError(
        'Describe brevemente el equipo, prenda o falla recibida para la orden de taller.'
      );
      return;
    }

    const folioTicket = generarFolioTicket(ordenesHoyCount);
    const tipoEntregaDb: TipoEntregaOrden =
      modalidadEntrega === 'delivery'
        ? 'delivery'
        : modalidadEntrega === 'cita'
          ? 'cita'
          : 'mostrador';
    const metodoPagoDb = mapDigitalToMetodoPago(effectiveMedioPago);
    const cleanNombre = clienteNombre.trim();
    const notaMesa =
      modalidadEntrega === 'mesa' ? `Mesa ${mesaNumero.trim()}` : '';
    const notasFinal = [notaMesa, notasTicket.trim()]
      .filter(Boolean)
      .join(' · ');

    const itemsPayload: OrdenItemDetalle[] = ticketLines.map((line) => ({
      item_id: line.item.id,
      nombre: line.concepto,
      precio: line.precioUnitario,
      cantidad: line.cantidad,
      subtotal: Math.round(line.precioUnitario * line.cantidad * 100) / 100,
      ...(line.varianteEtiqueta ? { variante: line.varianteEtiqueta } : {}),
    }));

    const detallesExtra: Record<string, Json> = {
      medio_pago_digital: effectiveMedioPago,
      ...(modalidadEntrega === 'mesa' ? { mesa: mesaNumero.trim() } : {}),
      ...(giroMaestro === 'talleres'
        ? {
            detalle_recepcion: detalleRecepcion.trim(),
            anticipo_pagado: anticipoNumerico,
            saldo_pendiente: saldoPendiente,
          }
        : {}),
    };

    setSubmitting(true);

    let createdOrden: Orden | null = null;
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      'registrar_orden_y_descontar_stock',
      {
        p_empresa_id: empresaId,
        p_cliente_nombre: cleanNombre || null,
        p_cliente_celular: cleanCel,
        p_origen: 'pos',
        p_tipo_entrega: tipoEntregaDb,
        p_direccion_entrega:
          tipoEntregaDb === 'delivery' ? direccionEntrega.trim() : null,
        p_hora_programada: horaProgramada.trim() || null,
        p_metodo_pago: metodoPagoDb,
        p_estatus_pago: estatusPago,
        p_items: itemsPayload as unknown as Json,
        p_subtotal: totalTicket,
        p_total: totalTicket,
        p_notas: notasFinal || null,
        p_folio_ticket: folioTicket,
        p_detalles_json: detallesExtra as Json,
        p_creado_por: perfil.id,
      }
    );

    if (
      !rpcError &&
      rpcData &&
      typeof rpcData === 'object' &&
      !Array.isArray(rpcData)
    ) {
      const ordenId = (rpcData as Record<string, unknown>).orden_id;
      if (typeof ordenId === 'string') {
        if (giroMaestro === 'talleres' || estatusPago === 'anticipo') {
          await supabase
            .from('ordenes')
            .update({
              anticipo_pagado: anticipoNumerico,
              saldo_pendiente: saldoPendiente,
              detalle_recepcion: detalleRecepcion.trim(),
            })
            .eq('id', ordenId)
            .eq('empresa_id', empresaId);
        }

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
      // Respaldo directo si la función RPC no está disponible
      const { data: insertedOrden, error: insertError } = await supabase
        .from('ordenes')
        .insert({
          empresa_id: empresaId,
          folio_ticket: folioTicket,
          estado: 'pendiente',
          estado_estacion: 'nuevo',
          origen: 'pos',
          tipo_entrega: tipoEntregaDb,
          direccion_entrega:
            tipoEntregaDb === 'delivery' ? direccionEntrega.trim() : null,
          hora_programada: horaProgramada.trim() || null,
          cliente_nombre: cleanNombre || null,
          cliente_celular: cleanCel,
          metodo_pago: metodoPagoDb,
          estatus_pago: estatusPago,
          items: itemsPayload as unknown as Json,
          detalles_json: detallesExtra as Json,
          subtotal: totalTicket,
          total: totalTicket,
          notas: notasFinal || null,
          creado_por: perfil.id,
        })
        .select()
        .single();

      if (insertError || !insertedOrden) {
        setPosError(
          insertError?.message ??
            rpcError?.message ??
            'No se pudo registrar la venta en Supabase.'
        );
        setSubmitting(false);
        return;
      }

      createdOrden = insertedOrden;

      // Descuento directo de stock en artículos con inventario
      const qtyByItem = new Map<string, { item: CatalogoItem; qty: number }>();
      for (const line of ticketLines) {
        if (!isControlarInventarioItem(line.item)) continue;
        const prev = qtyByItem.get(line.item.id);
        qtyByItem.set(line.item.id, {
          item: line.item,
          qty: (prev?.qty ?? 0) + line.cantidad,
        });
      }
      for (const { item, qty } of qtyByItem.values()) {
        const nextStock = Math.max(
          0,
          Math.round((Number(item.stock_actual ?? 0) - qty) * 100) / 100
        );
        await supabase
          .from('catalogo_items')
          .update({ stock_actual: nextStock })
          .eq('id', item.id)
          .eq('empresa_id', empresaId);
      }
    }

    if (createdOrden && anticipoNumerico > 0) {
      try {
        await registrarIngresoEnFinanzas(
          createdOrden,
          anticipoNumerico,
          effectiveMedioPago
        );
      } catch (err) {
        setPosError(
          err instanceof Error ? err.message : 'Error al registrar ingreso.'
        );
      }
    }

    await onRefreshData();
    clearTicket();
    setPosSuccess(
      `Venta ${createdOrden?.folio_ticket ?? folioTicket} registrada por ${formatearMonedaMXN(
        totalTicket
      )}${anticipoNumerico > 0 ? ' y reflejada en Finanzas.' : '.'}`
    );
    setSubmitting(false);
    onOrderCreated?.(createdOrden, folioTicket);
  }
  async function handleCobrarConStripe() {
    if (!canOperate) return;
    setPosError(null);
    setPosSuccess(null);

    if (ticketLines.length === 0) {
      setPosError('Toca al menos un artículo del catálogo para armar el ticket.');
      return;
    }

    setSubmitting(true);
    try {
      const folioTicket = generarFolioTicket(ordenesHoyCount);
      const itemsPayload: OrdenItemDetalle[] = ticketLines.map((line) => ({
        item_id: line.item.id,
        nombre: line.concepto,
        precio: line.precioUnitario,
        cantidad: line.cantidad,
        subtotal: Math.round(line.precioUnitario * line.cantidad * 100) / 100,
        ...(line.varianteEtiqueta ? { variante: line.varianteEtiqueta } : {}),
      }));

      // 1. Crea la orden como pendiente en Supabase para tener su orden_id
      const { data: createdOrden, error: insertError } = await supabase
        .from('ordenes')
        .insert({
          empresa_id: empresaId,
          folio_ticket: folioTicket,
          estado: 'pendiente',
          estado_estacion: 'nuevo',
          origen: 'pos',
          tipo_entrega: 'mostrador',
          cliente_nombre: clienteNombre.trim() || null,
          cliente_celular: extraerDiezDigitosMX(clienteCelular.trim()) || null,
          metodo_pago: 'tarjeta',
          estatus_pago: 'pendiente',
          items: itemsPayload as unknown as Json,
          detalles_json: { medio_pago_digital: 'stripe' } as Json,
          subtotal: totalTicket,
          total: totalTicket,
          notas: notasTicket.trim() || null,
          creado_por: perfil.id,
        })
        .select()
        .single();

      if (insertError || !createdOrden) {
        throw new Error(insertError?.message ?? 'No se pudo crear la orden en Supabase.');
      }

      // 2. Llama a tu endpoint /api/stripe-checkout en Vercel
      const response = await fetch('/api/stripe-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
         
          empresa_id: empresaId,
       orden_id: createdOrden.id,
       folio_ticket: folioTicket,
       monto_mxn: totalTicket,
       items: itemsPayload,
       cliente_nombre: clienteNombre.trim() || 'Cliente XIRE',
        }),
      });

      const data = await response.json();

      if (!response.ok || !data?.url) {
        throw new Error(data?.error ?? 'No se pudo generar el link de pago de Stripe.');
      }

      // 3. Redirige a Stripe Checkout
      window.location.href = data.url;
    } catch (err) {
      setPosError(
        err instanceof Error ? err.message : 'Error al conectar con Stripe.'
      );
      setSubmitting(false);
    }
  }

  const mostrarBarraBusqueda = itemsDisponibles.length > 0;
  const showCuentaReceptora =
    effectiveMedioPago === 'transferencia_spei' ||
    effectiveMedioPago === 'billetera_digital';

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Columna Izquierda: Categorías táctiles y cuadrícula de botones clicables */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:col-span-7">
        {/* Búsqueda rápida por nombre, categoría, subcategoría o código SKU */}
        {mostrarBarraBusqueda && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setVisibleLimit(48);
              }}
              placeholder="Buscar rápido por nombre, categoría, subcategoría o SKU..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 py-2.5 pr-4 pl-10 text-sm text-slate-900 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-500/20"
            />
          </div>
        )}

        {/* Pestañas superiores grandes de Categorías */}
        {categoriasConConteo.length > 0 && (
          <div className="space-y-2">
            <div
              role="tablist"
              aria-label="Categorías del catálogo"
              className="flex gap-2 overflow-x-auto pb-1"
            >
              {categoriasConConteo.map((cat) => {
                const isSelected = effectiveCategoria === cat.nombre;
                return (
                  <button
                    key={cat.nombre}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      setCategoriaActiva(cat.nombre);
                      setSubcategoriaActiva('Todas');
                      setVisibleLimit(48);
                    }}
                    className={`inline-flex min-h-[46px] shrink-0 items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm font-bold transition active:scale-[0.98] ${
                      isSelected
                        ? 'btn-brand-primary border-transparent shadow-xs'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <span>{cat.nombre}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-white text-slate-600'
                      }`}
                    >
                      {cat.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Segunda fila dinámica de Subcategorías (se oculta si la categoría no tiene subcategorías) */}
            {subcategoriasConConteo.length > 0 && (
              <div
                role="tablist"
                aria-label="Subcategorías disponibles"
                className="flex gap-1.5 overflow-x-auto pb-1"
              >
                {subcategoriasConConteo.map((sub) => {
                  const isSubSelected = effectiveSubcategoria === sub.nombre;
                  return (
                    <button
                      key={sub.nombre}
                      type="button"
                      role="tab"
                      aria-selected={isSubSelected}
                      onClick={() => {
                        setSubcategoriaActiva(sub.nombre);
                        setVisibleLimit(48);
                      }}
                      style={
                        isSubSelected
                          ? {
                              borderColor: 'var(--brand-accent)',
                              backgroundColor: 'var(--brand-accent-soft)',
                              color: 'var(--brand-primary)',
                            }
                          : undefined
                      }
                      className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition active:scale-[0.98] ${
                        isSubSelected
                          ? 'shadow-2xs'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span>{sub.nombre}</span>
                      <span className="rounded-full bg-slate-100 px-1.5 py-0.2 text-[10px] font-bold text-slate-700">
                        {sub.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Selector en un toque (cuando el usuario presiona una tarjeta) */}
        {quickSelect && (
          <div
            style={{
              borderColor: 'var(--brand-accent)',
              backgroundColor: 'var(--brand-accent-soft)',
            }}
            className="rounded-2xl border-2 p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Agregar al ticket
                </span>
                <h4 className="truncate text-base font-extrabold text-slate-900">
                  {quickSelect.item.nombre}
                </h4>
                <p className="text-xs font-semibold text-slate-700">
                  {formatearMonedaMXN(
                    quickSelect.variante
                      ? quickSelect.variante.precio
                      : quickSelect.item.precio
                  )}{' '}
                  / {getUnidadMedidaItem(quickSelect.item)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickSelect(null)}
                className="rounded-xl bg-white/80 p-1.5 text-slate-500 hover:bg-white hover:text-slate-800"
                aria-label="Cancelar selección"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Variantes si el producto tiene presentaciones */}
            {(() => {
              const { variantes } = getPrecioYVariantesItem(quickSelect.item);
              if (variantes.length === 0) return null;
              return (
                <div className="mt-3">
                  <p className="mb-1.5 text-[11px] font-bold uppercase text-slate-600">
                    Presentación
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {variantes.map((v) => {
                      const active =
                        quickSelect.variante?.etiqueta === v.etiqueta;
                      return (
                        <button
                          key={v.etiqueta}
                          type="button"
                          onClick={() =>
                            setQuickSelect((prev) =>
                              prev ? { ...prev, variante: v } : prev
                            )
                          }
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                            active
                              ? 'btn-brand-primary border-transparent'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {v.etiqueta} · {formatearMonedaMXN(v.precio)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Cantidad rápida: 1, 2, 3, -, + */}
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {[1, 2, 3].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setQuickSelect((prev) =>
                        prev ? { ...prev, cantidad: preset } : prev
                      )
                    }
                    className={`h-11 min-w-12 rounded-xl border px-3.5 text-sm font-extrabold transition active:scale-95 ${
                      quickSelect.cantidad === preset
                        ? 'btn-brand-primary border-transparent'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {preset}
                  </button>
                ))}

                {modulosActivos.venta_granel &&
                  [0.25, 0.5].map((frac) => (
                    <button
                      key={frac}
                      type="button"
                      onClick={() =>
                        setQuickSelect((prev) =>
                          prev ? { ...prev, cantidad: frac } : prev
                        )
                      }
                      className={`h-11 rounded-xl border px-3 text-xs font-extrabold transition active:scale-95 ${
                        quickSelect.cantidad === frac
                          ? 'btn-brand-primary border-transparent'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {frac}
                    </button>
                  ))}

                <div className="ml-auto inline-flex h-11 items-center rounded-xl border border-slate-200 bg-white">
                  <button
                    type="button"
                    onClick={() =>
                      setQuickSelect((prev) =>
                        prev
                          ? {
                              ...prev,
                              cantidad: Math.max(
                                modulosActivos.venta_granel ? 0.25 : 1,
                                Math.round((prev.cantidad - 1) * 100) / 100
                              ),
                            }
                          : prev
                      )
                    }
                    className="flex h-full w-11 items-center justify-center rounded-l-xl text-slate-700 hover:bg-slate-100"
                    aria-label="Disminuir cantidad"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  {modulosActivos.venta_granel ? (
                    <input
                      type="number"
                      min="0.01"
                      step="any"
                      value={quickSelect.cantidad}
                      onChange={(e) =>
                        setQuickSelect((prev) =>
                          prev
                            ? {
                                ...prev,
                                cantidad: Math.max(0, Number(e.target.value) || 0),
                              }
                            : prev
                        )
                      }
                      className="w-16 text-center text-sm font-extrabold text-slate-900 outline-none"
                    />
                  ) : (
                    <span className="min-w-10 text-center text-sm font-extrabold text-slate-900">
                      {quickSelect.cantidad}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setQuickSelect((prev) =>
                        prev
                          ? {
                              ...prev,
                              cantidad:
                                Math.round((prev.cantidad + 1) * 100) / 100,
                            }
                          : prev
                      )
                    }
                    className="flex h-full w-11 items-center justify-center rounded-r-xl text-slate-700 hover:bg-slate-100"
                    aria-label="Aumentar cantidad"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={quickSelect.nota}
                  onChange={(e) =>
                    setQuickSelect((prev) =>
                      prev ? { ...prev, nota: e.target.value } : prev
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleConfirmQuickSelect();
                    }
                  }}
                  placeholder="Nota opcional (ej. sin cebolla, talla M, urgente)..."
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-900 outline-none focus:border-sky-500"
                />
                <button
                  type="button"
                  onClick={handleConfirmQuickSelect}
                  className="btn-brand-primary inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-bold shadow-xs transition active:scale-[0.98]"
                >
                  <Plus className="h-4 w-4" />
                  Sumar ·{' '}
                  {formatearMonedaMXN(
                    (quickSelect.variante
                      ? quickSelect.variante.precio
                      : Number(quickSelect.item.precio) || 0) *
                      quickSelect.cantidad
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Cuadrícula de Botones Clicables */}
        {itemsDisponibles.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 py-14 text-center">
            <Package className="mx-auto h-9 w-9 text-slate-300" />
            <p className="mt-2.5 text-sm font-semibold text-slate-700">
              No hay artículos disponibles en tu catálogo
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Activa productos o servicios en tu Catálogo para cobrarlos desde el POS táctil.
            </p>
          </div>
        ) : itemsVisibles.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">
            No se encontraron artículos en esta categoría o búsqueda.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {itemsPaginados.map((item) => {
                const qtyTicket = getQtyInTicketForItem(item.id);
                const controlaInv = isControlarInventarioItem(item);
                const stockNum =
                  item.stock_actual !== null && item.stock_actual !== undefined
                    ? Number(item.stock_actual)
                    : null;
                const mostrarBadgeStock =
                  stockNum !== null && (controlaInv || stockNum > 0);
                const sinStock = controlaInv && (stockNum ?? 0) <= 0;
                const stockBajo =
                  mostrarBadgeStock &&
                  !sinStock &&
                  (stockNum ?? 0) <= getStockMinimoItem(item);
                const unidad = getUnidadMedidaItem(item);
                const subcat = item.subcategoria?.trim();
                const sku = item.codigo_sku?.trim();
                const { precioBase, tieneVariantes } =
                  getPrecioYVariantesItem(item);
                const isSelectedCard = quickSelect?.item.id === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={sinStock || !canOperate}
                    onClick={() => handleOpenQuickSelect(item)}
                    style={
                      isSelectedCard || (!sinStock && qtyTicket > 0)
                        ? {
                            borderColor: 'var(--brand-accent)',
                            backgroundColor: 'var(--brand-accent-soft)',
                          }
                        : undefined
                    }
                    className={`group flex min-h-[116px] flex-col justify-between rounded-2xl border-2 p-3.5 text-left transition active:scale-[0.98] ${
                      sinStock
                        ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-55'
                        : isSelectedCard || qtyTicket > 0
                          ? 'shadow-xs'
                          : 'border-slate-200 bg-white hover:border-slate-400 hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-bold leading-snug text-slate-900">
                          {item.nombre}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] font-medium text-slate-500">
                          {item.categoria?.trim() || 'General'}
                          {subcat ? ` · ${subcat}` : ''}
                          {` · ${unidad}`}
                        </p>
                        {sku && (
                          <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                            SKU: {sku}
                          </span>
                        )}
                      </div>
                      {qtyTicket > 0 && (
                        <span className="btn-brand-accent inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-2 text-xs font-extrabold shadow-2xs">
                          {qtyTicket}
                        </span>
                      )}
                    </div>

                    <div className="mt-3 flex items-end justify-between gap-2">
                      <div>
                        {tieneVariantes && (
                          <span className="block text-[10px] font-semibold uppercase text-slate-500">
                            Desde
                          </span>
                        )}
                        <span className="text-base font-extrabold text-slate-900">
                          {formatearMonedaMXN(precioBase)}
                        </span>
                      </div>

                      {mostrarBadgeStock && (
                        <span
                          className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                            sinStock
                              ? 'bg-rose-100 text-rose-700'
                              : stockBajo
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {sinStock ? 'Agotado' : `${stockNum} ${unidad}`}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {itemsVisibles.length > 48 && (
              <div className="flex flex-col items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row">
                <p className="text-xs font-medium text-slate-600">
                  Mostrando <strong>{itemsPaginados.length}</strong> de{' '}
                  <strong>{itemsVisibles.length}</strong> artículos
                </p>
                {itemsRestantes > 0 && (
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 48)}
                    className="btn-brand-primary inline-flex min-h-[40px] items-center justify-center rounded-xl px-4 py-2 text-xs font-bold shadow-2xs transition active:scale-[0.98]"
                  >
                    Ver más ({Math.min(48, itemsRestantes)} de {itemsRestantes} restantes)
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Columna Derecha: Ticket activo y Cierre de Venta con Economía Digital */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:col-span-5">
        <form onSubmit={handleCobrarTicket} className="space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Receipt className="text-brand-accent h-5 w-5" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {giroMaestro === 'talleres'
                    ? 'Orden de Servicio y Cobro'
                    : giroMaestro === 'citas'
                      ? 'Ticket de Caja Rápida'
                      : 'Ticket Activo'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {ticketLines.length}{' '}
                  {ticketLines.length === 1 ? 'renglón' : 'renglones'}
                </p>
              </div>
            </div>
            {ticketLines.length > 0 && (
              <button
                type="button"
                onClick={clearTicket}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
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

          {ticketLines.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
              Toca cualquier botón de la izquierda para sumar productos o servicios al ticket.
            </div>
          ) : (
            <ul className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {ticketLines.map((line) => (
                <li
                  key={line.lineKey}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-slate-900">
                      {line.concepto}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {formatearMonedaMXN(line.precioUnitario)} /{' '}
                      {getUnidadMedidaItem(line.item)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                      <button
                        type="button"
                        onClick={() => handleUpdateLineQty(line.lineKey, -1)}
                        className="p-1.5 text-slate-600 hover:bg-slate-100"
                        aria-label="Restar 1"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-7 text-center text-xs font-extrabold text-slate-900">
                        {line.cantidad}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleUpdateLineQty(line.lineKey, 1)}
                        className="p-1.5 text-slate-600 hover:bg-slate-100"
                        aria-label="Sumar 1"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <span className="w-20 text-right text-xs font-extrabold text-slate-900">
                      {formatearMonedaMXN(line.precioUnitario * line.cantidad)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Campos específicos para Talleres */}
          {giroMaestro === 'talleres' && (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                <Wrench className="h-3.5 w-3.5 text-amber-700" />
                <span>Recepción del bien / falla *</span>
              </div>
              <textarea
                rows={2}
                value={detalleRecepcion}
                onChange={(e) => setDetalleRecepcion(e.target.value)}
                placeholder="Ej. iPhone 13 pantalla estrellada · Motor 1.6L afinación · Vestido ajuste bastilla..."
                className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
              />
            </div>
          )}

          {/* Cliente */}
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
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Teléfono (10 dígitos)
              </label>
              <input
                type="tel"
                inputMode="numeric"
                value={clienteCelular}
                onChange={(e) => setClienteCelular(e.target.value)}
                placeholder="Opcional"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Modalidad según giro y módulos activos */}
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Modalidad
            </label>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setModalidadEntrega('mostrador')}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  modalidadEntrega === 'mostrador'
                    ? 'border-sky-500 bg-sky-50 text-sky-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Store className="h-3.5 w-3.5" />
                Mostrador
              </button>

              {giroMaestro === 'gastronomia' && modulosActivos.mesas_meseros && (
                <button
                  type="button"
                  onClick={() => setModalidadEntrega('mesa')}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    modalidadEntrega === 'mesa'
                      ? 'border-sky-500 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <UtensilsCrossed className="h-3.5 w-3.5" />
                  Mesa
                </button>
              )}

              {modulosActivos.delivery_envios && (
                <button
                  type="button"
                  onClick={() => setModalidadEntrega('delivery')}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    modalidadEntrega === 'delivery'
                      ? 'border-sky-500 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Truck className="h-3.5 w-3.5" />
                  Delivery
                </button>
              )}

              {(giroMaestro === 'citas' || modulosActivos.agenda_citas) && (
                <button
                  type="button"
                  onClick={() => setModalidadEntrega('cita')}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    modalidadEntrega === 'cita'
                      ? 'border-sky-500 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  Cita
                </button>
              )}
            </div>
          </div>

          {modalidadEntrega === 'mesa' && (
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Número o nombre de mesa *
              </label>
              <input
                type="text"
                required
                value={mesaNumero}
                onChange={(e) => setMesaNumero(e.target.value)}
                placeholder="Ej. Mesa 4, Barra 2, Terraza..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
              />
            </div>
          )}

          {modalidadEntrega === 'delivery' && (
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Dirección de entrega *
              </label>
              <input
                type="text"
                required
                value={direccionEntrega}
                onChange={(e) => setDireccionEntrega(e.target.value)}
                placeholder="Calle, número, colonia y referencias"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
              />
            </div>
          )}

          {/* Medios de pago activos en Economía Digital */}
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Medio de pago (activos en tu negocio)
            </label>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              {mediosDisponibles.map((id) => {
                const meta = MEDIO_PAGO_META[id];
                const Icon = meta.Icon;
                const active = effectiveMedioPago === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setMedioPago(id)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                      active
                        ? 'btn-brand-primary border-transparent shadow-2xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>

            {showCuentaReceptora && (
              <div className="mt-2.5 rounded-xl border border-sky-200 bg-sky-50/80 p-3 text-xs text-sky-950">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">
                    Cuenta receptora para mostrar al cliente
                  </span>
                  {cuentaReceptoraLines.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleCopyCuentaReceptora()}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-50"
                    >
                      {copiedCuenta ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copiar
                        </>
                      )}
                    </button>
                  )}
                </div>
                {cuentaReceptoraLines.length > 0 ? (
                  <div className="mt-1.5 space-y-0.5 font-mono text-[11px] text-sky-900">
                    {cuentaReceptoraLines.map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-[11px] text-sky-800">
                    Aún no capturas tu CLABE o detalle de cuenta en Configuración → Medios de Pago Digitales.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Estatus de pago + Anticipo (clave en talleres / pedidos anticipados) */}
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Estatus del cobro
            </label>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'pagado', label: 'Pagado' },
                  { id: 'anticipo', label: 'Anticipo' },
                  { id: 'pendiente', label: 'Pendiente' },
                ] as const
              ).map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setEstatusPago(id)}
                  className={`rounded-xl border py-2 text-xs font-bold transition ${
                    estatusPago === id
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {estatusPago === 'anticipo' && (
              <div className="mt-2.5 grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Anticipo pagado (MXN)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={totalTicket || undefined}
                    step="0.01"
                    value={anticipoMonto}
                    onChange={(e) => setAnticipoMonto(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 outline-none focus:border-sky-500"
                  />
                </div>
                <div className="flex flex-col justify-center rounded-lg bg-white px-3 py-1.5 ring-1 ring-slate-200">
                  <span className="text-[10px] font-semibold uppercase text-slate-500">
                    Saldo pendiente
                  </span>
                  <span className="text-sm font-extrabold text-rose-700">
                    {formatearMonedaMXN(saldoPendiente)}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Hora entrega / cita (opcional)
              </label>
              <input
                type="text"
                value={horaProgramada}
                onChange={(e) => setHoraProgramada(e.target.value)}
                placeholder="Ej. Inmediato / 17:30"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Notas del ticket
              </label>
              <input
                type="text"
                value={notasTicket}
                onChange={(e) => setNotasTicket(e.target.value)}
                placeholder="Comentarios generales..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Total y CTA Cobrar */}
          <div className="space-y-3 border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-600">
                Total del ticket
              </span>
              <span className="text-2xl font-extrabold text-slate-900">
                {formatearMonedaMXN(totalTicket)}
              </span>
            </div>

            <button
              type="submit"
              disabled={!canOperate || submitting || ticketLines.length === 0}
              className="btn-brand-primary flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold shadow-xs transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Registrando venta...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  {estatusPago === 'pagado'
                    ? `Cobrar ${formatearMonedaMXN(totalTicket)}`
                    : estatusPago === 'anticipo'
                      ? `Registrar orden (Anticipo ${formatearMonedaMXN(anticipoNumerico)})`
                      : 'Registrar orden pendiente de pago'}
                </>
              )}
            </button><button
              type="button"
              onClick={() => void handleCobrarConStripe()}
              disabled={!canOperate || submitting || ticketLines.length === 0}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-indigo-600 bg-indigo-50 px-4 py-2.5 text-sm font-bold text-indigo-700 transition hover:bg-indigo-100 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55"
            >
              <CreditCard className="h-4 w-4" />
              Cobrar en línea con Stripe ({formatearMonedaMXN(totalTicket)})
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
