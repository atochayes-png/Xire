import type { GiroMaestro, Json, RolUsuario } from '@/types/database';

export type GiroMaestroId = GiroMaestro;

export type ModuloOperativoKey =
  | 'mesas_meseros'
  | 'cocina_comandas'
  | 'delivery_envios'
  | 'pedidos_anticipados'
  | 'control_inventario'
  | 'venta_granel'
  | 'agenda_citas'
  | 'multiples_especialistas'
  | 'ordenes_trabajo'
  | 'filtro_leads_documentos';

export type ModulosActivos = Record<ModuloOperativoKey, boolean>;

export interface MediosPagoDigitales {
  efectivo: boolean;
  transferencia_spei: boolean;
  tarjeta: boolean;
  billetera_digital: boolean;
  detalle_cuenta: string;
}

export type PanelSectionKey =
  | 'inicio'
  | 'prospectos'
  | 'ordenes'
  | 'agenda'
  | 'catalogo'
  | 'finanzas'
  | 'equipo'
  | 'configuracion';

export interface SidebarEtiqueta {
  label: string;
  shortLabel: string;
}

export interface SidebarTabConfig {
  id: PanelSectionKey;
  label: string;
  shortLabel: string;
  visible: boolean;
  allowedRoles: RolUsuario[];
}

export interface SidebarVisibilityFlags {
  posMostrador: boolean;
  cocinaComandas: boolean;
  mesasMeseros: boolean;
  agenda: boolean;
  aduanaProspectos: boolean;
  ordenesTrabajo: boolean;
  inventario: boolean;
  deliveryEnvios: boolean;
}

export interface ModuloOperativoMeta {
  key: ModuloOperativoKey;
  pregunta: string;
  tituloCorto: string;
  descripcion: string;
}

export interface GiroMaestroConfig {
  id: GiroMaestroId;
  nombre: string;
  subtitulo: string;
  descripcion: string;
  ejemplos: string[];
  badge: string;
  mostrarPosMostrador: boolean;
  modulosDefault: ModulosActivos;
  modulosSugeridos: ModuloOperativoKey[];
  etiquetasSidebar: Record<PanelSectionKey, SidebarEtiqueta>;
}

export const DEFAULT_MODULOS_VACIOS: ModulosActivos = {
  mesas_meseros: false,
  cocina_comandas: false,
  delivery_envios: false,
  pedidos_anticipados: false,
  control_inventario: false,
  venta_granel: false,
  agenda_citas: false,
  multiples_especialistas: false,
  ordenes_trabajo: false,
  filtro_leads_documentos: false,
};

export const DEFAULT_MEDIOS_PAGO_DIGITALES: MediosPagoDigitales = {
  efectivo: true,
  transferencia_spei: true,
  tarjeta: false,
  billetera_digital: false,
  detalle_cuenta: '',
};

export const MODULOS_OPERATIVOS_META: ModuloOperativoMeta[] = [
  {
    key: 'mesas_meseros',
    pregunta: '¿Atiendes servicio en mesa con meseros?',
    tituloCorto: 'Mesas y Meseros',
    descripcion: 'Habilita el control de mesas abiertas, comensales y atención por mesero.',
  },
  {
    key: 'cocina_comandas',
    pregunta: '¿Usas pantalla de cocina / preparación?',
    tituloCorto: 'Cocina y Comandas',
    descripcion: 'Envía comandas en vivo a cocina o barra y muestra su avance de preparación.',
  },
  {
    key: 'delivery_envios',
    pregunta: '¿Haces envíos a domicilio?',
    tituloCorto: 'Delivery y Envíos',
    descripcion: 'Activa captura de dirección de entrega, zonas, costo de envío y ruta.',
  },
  {
    key: 'pedidos_anticipados',
    pregunta: '¿Aceptas pedidos anticipados o por encargo?',
    tituloCorto: 'Pedidos Anticipados',
    descripcion: 'Permite apartados con fecha/hora programada o entrega posterior.',
  },
  {
    key: 'control_inventario',
    pregunta: '¿Controlas inventario y alertas de stock?',
    tituloCorto: 'Control de Inventario',
    descripcion: 'Descuenta existencias automáticamente al vender y alerta por stock bajo.',
  },
  {
    key: 'venta_granel',
    pregunta: '¿Vendes productos a granel (kilos, litros o fracciones)?',
    tituloCorto: 'Venta a Granel',
    descripcion: 'Admite cantidades decimales y unidades de medida por peso o volumen.',
  },
  {
    key: 'agenda_citas',
    pregunta: '¿Manejas agenda de citas o reservaciones?',
    tituloCorto: 'Agenda de Citas',
    descripcion: 'Activa el calendario de horarios disponibles en tu panel y tienda pública.',
  },
  {
    key: 'multiples_especialistas',
    pregunta: '¿Atienden múltiples especialistas o asesores?',
    tituloCorto: 'Múltiples Especialistas',
    descripcion: 'Permite asignar citas o prospectos a distintos miembros de tu equipo.',
  },
  {
    key: 'ordenes_trabajo',
    pregunta: '¿Trabajas con órdenes de trabajo o reparación?',
    tituloCorto: 'Órdenes de Trabajo',
    descripcion: 'Gestiona folios de servicio técnico, diagnóstico, anticipos y entrega.',
  },
  {
    key: 'filtro_leads_documentos',
    pregunta: '¿Filtras prospectos y solicitas requisitos previos?',
    tituloCorto: 'Aduana de Prospectos',
    descripcion: 'Precalifica clientes con requisitos o documentos antes de agendar visita.',
  },
];

export const GIROS_CONFIG: Record<GiroMaestroId, GiroMaestroConfig> = {
  gastronomia: {
    id: 'gastronomia',
    nombre: 'Gastronomía y Alimentos',
    subtitulo: 'Restaurantes, pizzerías, taquerías, cocinas económicas, cafeterías y reposterías',
    descripcion: 'Flujo ágil para comandas, preparación en cocina, servicio en mesa y envíos a domicilio.',
    ejemplos: ['Restaurantes', 'Pizzerías', 'Taquerías', 'Cafeterías', 'Reposterías'],
    badge: 'Comandas y Cocina',
    mostrarPosMostrador: true,
    modulosDefault: {
      ...DEFAULT_MODULOS_VACIOS,
      cocina_comandas: true,
      mesas_meseros: false,
      delivery_envios: true,
      pedidos_anticipados: false,
    },
    modulosSugeridos: [
      'cocina_comandas',
      'mesas_meseros',
      'delivery_envios',
      'pedidos_anticipados',
      'agenda_citas',
      'control_inventario',
    ],
    etiquetasSidebar: {
      inicio: { label: 'Inicio', shortLabel: 'Inicio' },
      prospectos: { label: 'Aduana de Prospectos', shortLabel: 'Prospectos' },
      ordenes: { label: 'POS y Comandas', shortLabel: 'POS' },
      agenda: { label: 'Reservaciones', shortLabel: 'Reservas' },
      catalogo: { label: 'Menú / Platillos', shortLabel: 'Menú' },
      finanzas: { label: 'Finanzas y Corte', shortLabel: 'Finanzas' },
      equipo: { label: 'Equipo', shortLabel: 'Equipo' },
      configuracion: { label: 'Configuración', shortLabel: 'Config.' },
    },
  },
  comercio: {
    id: 'comercio',
    nombre: 'Comercio y Retail',
    subtitulo: 'Perfumerías, limpieza a granel, abarrotes, ferreterías y boutiques',
    descripcion: 'Punto de venta rápido de mostrador, control de existencias y venta por unidad o granel.',
    ejemplos: ['Perfumerías', 'Limpieza a granel', 'Abarrotes', 'Ferreterías', 'Boutiques'],
    badge: 'POS e Inventario',
    mostrarPosMostrador: true,
    modulosDefault: {
      ...DEFAULT_MODULOS_VACIOS,
      control_inventario: true,
      delivery_envios: false,
      venta_granel: false,
      cocina_comandas: false,
      mesas_meseros: false,
    },
    modulosSugeridos: [
      'control_inventario',
      'venta_granel',
      'delivery_envios',
      'pedidos_anticipados',
    ],
    etiquetasSidebar: {
      inicio: { label: 'Inicio', shortLabel: 'Inicio' },
      prospectos: { label: 'Aduana de Prospectos', shortLabel: 'Prospectos' },
      ordenes: { label: 'Punto de Venta (POS)', shortLabel: 'POS' },
      agenda: { label: 'Agenda / Citas', shortLabel: 'Agenda' },
      catalogo: { label: 'Catálogo e Inventario', shortLabel: 'Catálogo' },
      finanzas: { label: 'Finanzas y Corte', shortLabel: 'Finanzas' },
      equipo: { label: 'Equipo', shortLabel: 'Equipo' },
      configuracion: { label: 'Configuración', shortLabel: 'Config.' },
    },
  },
  citas: {
    id: 'citas',
    nombre: 'Citas y Servicios Profesionales',
    subtitulo: 'Barberías, estéticas, médicos, dentistas, psicólogos y spas',
    descripcion: 'Agenda inteligente para reservaciones, atención por especialistas y cobro de servicios.',
    ejemplos: ['Barberías', 'Estéticas', 'Médicos', 'Dentistas', 'Psicólogos', 'Spas'],
    badge: 'Agenda Inteligente',
    mostrarPosMostrador: true,
    modulosDefault: {
      ...DEFAULT_MODULOS_VACIOS,
      agenda_citas: true,
      multiples_especialistas: false,
      pedidos_anticipados: false,
    },
    modulosSugeridos: [
      'agenda_citas',
      'multiples_especialistas',
      'pedidos_anticipados',
      'control_inventario',
    ],
    etiquetasSidebar: {
      inicio: { label: 'Inicio', shortLabel: 'Inicio' },
      prospectos: { label: 'Aduana de Prospectos', shortLabel: 'Prospectos' },
      ordenes: { label: 'Caja Rápida', shortLabel: 'Caja' },
      agenda: { label: 'Agenda de Citas', shortLabel: 'Citas' },
      catalogo: { label: 'Servicios y Tarifas', shortLabel: 'Servicios' },
      finanzas: { label: 'Finanzas', shortLabel: 'Finanzas' },
      equipo: { label: 'Equipo', shortLabel: 'Equipo' },
      configuracion: { label: 'Configuración', shortLabel: 'Config.' },
    },
  },
  talleres: {
    id: 'talleres',
    nombre: 'Talleres y Órdenes de Trabajo',
    subtitulo: 'Talleres mecánicos, celulares, modistas, lavanderías y carpinterías',
    descripcion: 'Seguimiento por orden de servicio, entregas programadas, anticipos y estatus técnico.',
    ejemplos: ['Mecánicos', 'Celulares', 'Modistas', 'Lavanderías', 'Carpinterías'],
    badge: 'Órdenes de Servicio',
    mostrarPosMostrador: true,
    modulosDefault: {
      ...DEFAULT_MODULOS_VACIOS,
      ordenes_trabajo: true,
      control_inventario: false,
      pedidos_anticipados: true,
    },
    modulosSugeridos: [
      'ordenes_trabajo',
      'pedidos_anticipados',
      'control_inventario',
      'delivery_envios',
      'agenda_citas',
    ],
    etiquetasSidebar: {
      inicio: { label: 'Inicio', shortLabel: 'Inicio' },
      prospectos: { label: 'Aduana de Prospectos', shortLabel: 'Prospectos' },
      ordenes: { label: 'Órdenes de Servicio', shortLabel: 'Órdenes' },
      agenda: { label: 'Citas de Recepción', shortLabel: 'Citas' },
      catalogo: { label: 'Servicios y Refacciones', shortLabel: 'Servicios' },
      finanzas: { label: 'Finanzas', shortLabel: 'Finanzas' },
      equipo: { label: 'Equipo', shortLabel: 'Equipo' },
      configuracion: { label: 'Configuración', shortLabel: 'Config.' },
    },
  },
  captacion: {
    id: 'captacion',
    nombre: 'Bienes Raíces y Captación Comercial',
    subtitulo: 'Inmobiliarias, autos seminuevos, salones de eventos y créditos / B2B',
    descripcion: 'Sin POS de mostrador: enfocado en filtrar prospectos, pedir requisitos y agendar citas calificadas.',
    ejemplos: ['Inmobiliarias', 'Autos seminuevos', 'Salones de eventos', 'Créditos / B2B'],
    badge: 'Aduana de Prospectos',
    mostrarPosMostrador: false,
    modulosDefault: {
      ...DEFAULT_MODULOS_VACIOS,
      filtro_leads_documentos: true,
      agenda_citas: true,
    },
    modulosSugeridos: [
      'filtro_leads_documentos',
      'agenda_citas',
      'multiples_especialistas',
    ],
    etiquetasSidebar: {
      inicio: { label: 'Inicio', shortLabel: 'Inicio' },
      prospectos: { label: 'Aduana de Prospectos', shortLabel: 'Prospectos' },
      ordenes: { label: 'POS Oculto', shortLabel: 'POS' },
      agenda: { label: 'Agenda de Visitas / Llamadas', shortLabel: 'Visitas' },
      catalogo: { label: 'Propiedades / Proyectos', shortLabel: 'Propiedades' },
      finanzas: { label: 'Finanzas', shortLabel: 'Finanzas' },
      equipo: { label: 'Equipo / Asesores', shortLabel: 'Asesores' },
      configuracion: { label: 'Configuración', shortLabel: 'Config.' },
    },
  },
};

export const GIROS_MAESTROS_LIST: GiroMaestroConfig[] = [
  GIROS_CONFIG.gastronomia,
  GIROS_CONFIG.comercio,
  GIROS_CONFIG.citas,
  GIROS_CONFIG.talleres,
  GIROS_CONFIG.captacion,
];

export const ROLES_POR_SECCION: Record<PanelSectionKey, RolUsuario[]> = {
  inicio: ['dueno', 'admin', 'operativo', 'contador'],
  prospectos: ['dueno', 'admin', 'operativo', 'contador'],
  ordenes: ['dueno', 'admin', 'operativo', 'contador'],
  agenda: ['dueno', 'admin', 'operativo', 'contador'],
  catalogo: ['dueno', 'admin', 'operativo'],
  finanzas: ['dueno', 'admin', 'contador'],
  equipo: ['dueno', 'admin'],
  configuracion: ['dueno', 'admin', 'contador'],
};

export const ORDEN_SECCIONES_SIDEBAR: PanelSectionKey[] = [
  'inicio',
  'prospectos',
  'ordenes',
  'agenda',
  'catalogo',
  'finanzas',
  'equipo',
  'configuracion',
];

function isGiroMaestroId(value: unknown): value is GiroMaestroId {
  return (
    value === 'gastronomia' ||
    value === 'comercio' ||
    value === 'citas' ||
    value === 'talleres' ||
    value === 'captacion'
  );
}

function normalizarTexto(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function parseBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase();
    if (clean === 'true') return true;
    if (clean === 'false') return false;
  }
  return fallback;
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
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

/**
 * Mapea un texto legado de `empresas.giro` hacia uno de los 5 Giros Maestros.
 */
export function inferirGiroMaestroDesdeLegacy(
  giroLegacy: string | null | undefined
): GiroMaestroId {
  const norm = normalizarTexto(giroLegacy ?? '');
  if (!norm) return 'comercio';

  if (
    /(gastronom|alimento|comida|bebida|restaur|taquer|pizz|cafe|cafeter|cocina|fonda|repost|panad|pastel|sushi|hamburg|antoj|marisc|helad|loncher|bar)/.test(
      norm
    )
  ) {
    return 'gastronomia';
  }

  if (
    /(taller|mecan|celular|modist|lavand|carpint|repar|manten|sastr|herrer|electron)/.test(
      norm
    )
  ) {
    return 'talleres';
  }

  if (
    /(inmobil|bienes raic|real estate|seminuev|lote de aut|venta de aut|agencia de aut|concesionar|salon de event|eventos|credit|b2b|captacion|hipotec|asegur|construct)/.test(
      norm
    )
  ) {
    return 'captacion';
  }

  if (
    /(cita|salud|belleza|barber|estetic|medic|dent|odont|psicolog|spa|clinic|consult|veterin|masaje|gym)/.test(
      norm
    )
  ) {
    return 'citas';
  }

  return 'comercio';
}

export function parseGiroMaestro(
  raw: unknown,
  giroLegacy?: string | null
): GiroMaestroId {
  if (isGiroMaestroId(raw)) {
    return raw;
  }
  if (typeof raw === 'string') {
    const clean = normalizarTexto(raw);
    if (isGiroMaestroId(clean)) {
      return clean;
    }
  }
  return inferirGiroMaestroDesdeLegacy(giroLegacy);
}

export function getDefaultModulosParaGiro(giro: GiroMaestroId): ModulosActivos {
  return { ...GIROS_CONFIG[giro].modulosDefault };
}

export function parseModulosActivos(
  raw: unknown,
  giro: GiroMaestroId,
  legacyBloques?: Json | null,
  legacyIdentidad?: Json | null
): ModulosActivos {
  const defaults = getDefaultModulosParaGiro(giro);
  const obj = parseJsonObject(raw);
  const hasExplicitKeys = Object.keys(obj).length > 0;

  if (!hasExplicitKeys) {
    const bloquesObj = parseJsonObject(legacyBloques);
    const identidadObj = parseJsonObject(legacyIdentidad);
    const asistenteObj = parseJsonObject(identidadObj.entrenamiento_asistente);
    const legacyAgenda = parseBool(
      bloquesObj.agenda_citas ?? bloquesObj.agenda ?? bloquesObj.citas,
      defaults.agenda_citas
    );
    const legacyEnvio = parseBool(
      asistenteObj.tiene_envio,
      defaults.delivery_envios
    );
    return {
      ...defaults,
      agenda_citas: defaults.agenda_citas || legacyAgenda,
      delivery_envios: defaults.delivery_envios || legacyEnvio,
    };
  }

  return {
    mesas_meseros: parseBool(obj.mesas_meseros, defaults.mesas_meseros),
    cocina_comandas: parseBool(obj.cocina_comandas, defaults.cocina_comandas),
    delivery_envios: parseBool(obj.delivery_envios, defaults.delivery_envios),
    pedidos_anticipados: parseBool(
      obj.pedidos_anticipados,
      defaults.pedidos_anticipados
    ),
    control_inventario: parseBool(
      obj.control_inventario,
      defaults.control_inventario
    ),
    venta_granel: parseBool(obj.venta_granel, defaults.venta_granel),
    agenda_citas: parseBool(obj.agenda_citas, defaults.agenda_citas),
    multiples_especialistas: parseBool(
      obj.multiples_especialistas,
      defaults.multiples_especialistas
    ),
    ordenes_trabajo: parseBool(obj.ordenes_trabajo, defaults.ordenes_trabajo),
    filtro_leads_documentos: parseBool(
      obj.filtro_leads_documentos,
      defaults.filtro_leads_documentos
    ),
  };
}

export function parseMediosPagoDigitales(raw: unknown): MediosPagoDigitales {
  const obj = parseJsonObject(raw);
  return {
    efectivo: parseBool(obj.efectivo, DEFAULT_MEDIOS_PAGO_DIGITALES.efectivo),
    transferencia_spei: parseBool(
      obj.transferencia_spei,
      DEFAULT_MEDIOS_PAGO_DIGITALES.transferencia_spei
    ),
    tarjeta: parseBool(obj.tarjeta, DEFAULT_MEDIOS_PAGO_DIGITALES.tarjeta),
    billetera_digital: parseBool(
      obj.billetera_digital,
      DEFAULT_MEDIOS_PAGO_DIGITALES.billetera_digital
    ),
    detalle_cuenta:
      typeof obj.detalle_cuenta === 'string' ? obj.detalle_cuenta : '',
  };
}

/**
 * Devuelve qué sub-módulos y pestañas operativas deben mostrarse según el giro
 * maestro y los interruptores activos del negocio.
 */
export function getSidebarVisibilityFlags(
  giro: GiroMaestroId,
  modulos: ModulosActivos
): SidebarVisibilityFlags {
  const config = GIROS_CONFIG[giro];
  const posMostrador = config.mostrarPosMostrador;

  return {
    posMostrador,
    cocinaComandas: posMostrador && modulos.cocina_comandas,
    mesasMeseros: posMostrador && modulos.mesas_meseros,
    agenda:
      giro === 'captacion'
        ? modulos.agenda_citas || modulos.filtro_leads_documentos
        : modulos.agenda_citas,
    aduanaProspectos:
      giro === 'captacion' || modulos.filtro_leads_documentos,
    ordenesTrabajo: modulos.ordenes_trabajo,
    inventario: modulos.control_inventario,
    deliveryEnvios: modulos.delivery_envios,
  };
}

/**
 * Resuelve las etiquetas dinámicas y visibilidad de cada sección del sidebar
 * según el Giro Maestro, interruptores activos y (opcionalmente) rol de usuario.
 */
export function getSidebarConfigParaGiro(
  giro: GiroMaestroId,
  modulos: ModulosActivos
): SidebarTabConfig[] {
  const config = GIROS_CONFIG[giro];
  const flags = getSidebarVisibilityFlags(giro, modulos);

  const ordenSecciones: PanelSectionKey[] =
    giro === 'citas'
      ? [
          'inicio',
          'agenda',
          'ordenes',
          'prospectos',
          'catalogo',
          'finanzas',
          'equipo',
          'configuracion',
        ]
      : ORDEN_SECCIONES_SIDEBAR;

  return ordenSecciones.map((id) => {
    let etiqueta = config.etiquetasSidebar[id];

    // Ajuste dinámico en Gastronomía si apaga cocina y mesas
    if (giro === 'gastronomia' && id === 'ordenes') {
      if (!flags.cocinaComandas && !flags.mesasMeseros && !flags.deliveryEnvios) {
        etiqueta = { label: 'Punto de Venta (POS)', shortLabel: 'POS' };
      }
    }

    // Ajuste dinámico en Comercio si apaga inventario
    if (giro === 'comercio' && id === 'catalogo' && !flags.inventario) {
      etiqueta = { label: 'Catálogo', shortLabel: 'Catálogo' };
    }

    let visible = true;
    if (id === 'ordenes') {
      visible = flags.posMostrador;
    } else if (id === 'agenda') {
      visible = flags.agenda;
    } else if (id === 'prospectos') {
      visible = flags.aduanaProspectos;
    } else if (id === 'finanzas') {
      visible = giro !== 'captacion';
    }

    return {
      id,
      label: etiqueta.label,
      shortLabel: etiqueta.shortLabel,
      visible,
      allowedRoles: ROLES_POR_SECCION[id],
    };
  });
}

export function getSidebarItemsParaEmpresa(
  giro: GiroMaestroId,
  modulos: ModulosActivos,
  rol?: RolUsuario
): SidebarTabConfig[] {
  return getSidebarConfigParaGiro(giro, modulos).filter(
    (item) => item.visible && (!rol || item.allowedRoles.includes(rol))
  );
}
