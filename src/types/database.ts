export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type RolUsuario =
  | 'master'
  | 'dueno'
  | 'admin'
  | 'operativo'
  | 'contador';

export type GiroMaestro =
  | 'gastronomia'
  | 'comercio'
  | 'citas'
  | 'talleres'
  | 'captacion';

export type EstadoOrden =
  | 'pendiente'
  | 'en_preparacion'
  | 'listo'
  | 'entregado';

export type OrigenOrden = 'chat_ia' | 'tienda' | 'pos';

export type TipoEntregaOrden = 'mostrador' | 'delivery' | 'cita';

export type EstadoEstacionOrden =
  | 'nuevo'
  | 'en_preparacion'
  | 'listo_entrega'
  | 'en_camino'
  | 'entregado'
  | 'cancelado';

export type TipoCatalogoItem = 'producto' | 'servicio' | 'paquete' | 'propiedad';

export type UnidadMedidaInventario = 'piezas' | 'litros' | 'kg';

export type MetodoPago = 'efectivo' | 'transferencia' | 'tarjeta';

export type EstatusPagoOrden = 'pagado' | 'pendiente' | 'anticipo';

export type TipoMovimientoFinanciero = 'ingreso' | 'egreso';

export interface OrdenItemDetalle {
  item_id: string;
  nombre: string;
  precio: number;
  cantidad: number;
  subtotal: number;
  variante?: string;
}

export interface ProductoVariante {
  etiqueta: string;
  precio: number;
}

export interface DatosCobroEmpresa {
  banco?: string;
  clabe?: string;
  titular?: string;
}

export interface DatosFiscalesEmpresa {
  rfc?: string;
  razon_social?: string;
  regimen?: string;
}

export type CatalogoVisualTipo = 'pdf' | 'imagen';

export interface CatalogoVisualItem {
  id: string;
  titulo: string;
  url: string;
  tipo: CatalogoVisualTipo;
  portada_url?: string;
}

export type TonoAsistente = 'elegante' | 'amigable' | 'directo';

/**
 * Día de la semana alineado con `Date.prototype.getDay()`:
 * 0 = Domingo, 1 = Lunes, 2 = Martes, 3 = Miércoles, 4 = Jueves, 5 = Viernes, 6 = Sábado.
 */
export type HorarioDiaSemana = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface HorarioDiaConfig {
  dia_semana: HorarioDiaSemana;
  abierto: boolean;
  apertura: string;
  cierre: string;
}

export interface EntrenamientoAsistente {
  activo: boolean;
  nombre_asistente: string;
  tono: TonoAsistente;
  horarios: string;
  horarios_estructurados?: HorarioDiaConfig[];
  tiene_envio: boolean;
  detalles_envio: string;
  reglas_negocio: string;
  prompt_negocio: string;
}

export interface BloquesActivosEmpresa {
  plan?: string;
  agenda_citas?: boolean;
}

export type EstadoCita = 'pendiente' | 'confirmada' | 'completada' | 'cancelada';

export type OrigenCita = 'panel' | 'tienda_publica' | 'chat_ia';

export type EstadoCalificacionProspecto =
  | 'calificado'
  | 'sala_espera'
  | 'archivado';

export type OrigenProspecto = 'panel' | 'chat_ia' | 'tienda_publica';

export interface DocumentoProspecto {
  nombre: string;
  url?: string;
  tipo?: string;
  verificado?: boolean;
}

export interface DatosCalificadosProspecto {
  presupuesto?: string;
  zona?: string;
  forma_pago?: string;
  requisitos_cumplidos?: boolean;
  resumen?: string;
  [key: string]: Json | undefined;
}

export interface IdentidadVisualEmpresa {
  logo_url?: string;
  color_primario?: string;
  color_acento?: string;
  whatsapp?: string;
  ubicacion?: string;
  maps_url?: string;
  mensaje_bienvenida?: string;
  catalogos_visuales?: CatalogoVisualItem[];
  entrenamiento_asistente?: Partial<EntrenamientoAsistente>;
}

export interface Database {
  public: {
    Tables: {
      empresas: {
        Row: {
          id: string;
          nombre: string;
          slug: string;
          giro: string | null;
          giro_maestro?: GiroMaestro;
          modulos_activos?: Json;
          requisitos_calificacion?: string | null;
          medios_pago_digitales?: Json;
          datos_cobro: Json;
          datos_fiscales: Json;
          bloques_activos: Json;
          identidad_visual: Json;
          activa: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Insert: {
          id?: string;
          nombre: string;
          slug: string;
          giro?: string | null;
          giro_maestro?: GiroMaestro;
          modulos_activos?: Json;
          requisitos_calificacion?: string | null;
          medios_pago_digitales?: Json;
          datos_cobro?: Json;
          datos_fiscales?: Json;
          bloques_activos?: Json;
          identidad_visual?: Json;
          activa?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          nombre?: string;
          slug?: string;
          giro?: string | null;
          giro_maestro?: GiroMaestro;
          modulos_activos?: Json;
          requisitos_calificacion?: string | null;
          medios_pago_digitales?: Json;
          datos_cobro?: Json;
          datos_fiscales?: Json;
          bloques_activos?: Json;
          identidad_visual?: Json;
          activa?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      perfiles_usuarios: {
        Row: {
          id: string;
          empresa_id: string | null;
          nombre: string;
          celular: string;
          rol: RolUsuario;
          debe_cambiar_password: boolean;
          activo: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Insert: {
          id: string;
          empresa_id?: string | null;
          nombre: string;
          celular: string;
          rol?: RolUsuario;
          debe_cambiar_password?: boolean;
          activo?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          empresa_id?: string | null;
          nombre?: string;
          celular?: string;
          rol?: RolUsuario;
          debe_cambiar_password?: boolean;
          activo?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'perfiles_usuarios_empresa_id_fkey';
            columns: ['empresa_id'];
            isOneToOne: false;
            referencedRelation: 'empresas';
            referencedColumns: ['id'];
          },
        ];
      };
      catalogo_items: {
        Row: {
          id: string;
          empresa_id: string;
          nombre: string;
          descripcion: string | null;
          categoria: string | null;
          subcategoria?: string | null;
          codigo_sku?: string | null;
          imagen_url: string | null;
          precio: number;
          costo_insumo: number;
          controlar_stock: boolean;
          controlar_inventario?: boolean;
          stock_actual: number;
          stock_minimo?: number;
          unidad_medida?: string;
          tipo?: TipoCatalogoItem;
          unidad?: string;
          duracion_min?: number;
          anticipo_sugerido?: number;
          descripcion_ia?: string;
          sugerencia_upsell?: string;
          disponible?: boolean;
          atributos_extra: Json | null;
          activo: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Insert: {
          id?: string;
          empresa_id: string;
          nombre: string;
          descripcion?: string | null;
          categoria?: string | null;
          subcategoria?: string | null;
          codigo_sku?: string | null;
          imagen_url?: string | null;
          precio: number;
          costo_insumo?: number;
          controlar_stock?: boolean;
          controlar_inventario?: boolean;
          stock_actual?: number | null;
          stock_minimo?: number;
          unidad_medida?: string;
          tipo?: TipoCatalogoItem;
          unidad?: string;
          duracion_min?: number;
          anticipo_sugerido?: number;
          descripcion_ia?: string;
          sugerencia_upsell?: string;
          disponible?: boolean;
          atributos_extra?: Json | null;
          activo?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          empresa_id?: string;
          nombre?: string;
          descripcion?: string | null;
          categoria?: string | null;
          subcategoria?: string | null;
          codigo_sku?: string | null;
          imagen_url?: string | null;
          precio?: number;
          costo_insumo?: number;
          controlar_stock?: boolean;
          controlar_inventario?: boolean;
          stock_actual?: number | null;
          stock_minimo?: number;
          unidad_medida?: string;
          tipo?: TipoCatalogoItem;
          unidad?: string;
          duracion_min?: number;
          anticipo_sugerido?: number;
          descripcion_ia?: string;
          sugerencia_upsell?: string;
          disponible?: boolean;
          atributos_extra?: Json | null;
          activo?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'catalogo_items_empresa_id_fkey';
            columns: ['empresa_id'];
            isOneToOne: false;
            referencedRelation: 'empresas';
            referencedColumns: ['id'];
          },
        ];
      };
      ordenes: {
        Row: {
          id: string;
          empresa_id: string;
          folio_ticket: string;
          estado: EstadoOrden;
          origen?: OrigenOrden;
          tipo_entrega?: TipoEntregaOrden;
          estado_estacion?: EstadoEstacionOrden;
          direccion_entrega?: string | null;
          hora_programada?: string | null;
          cliente_nombre: string | null;
          cliente_celular: string | null;
          metodo_pago: MetodoPago;
          estatus_pago: EstatusPagoOrden;
          facturado?: boolean | null;
          facturapi_id?: string | null;
          factura_uuid?: string | null;
          items: Json;
          detalles_json: Json;
          subtotal: number;
          total: number;
          anticipo_pagado?: number;
          saldo_pendiente?: number;
          detalle_recepcion?: string | null;
          notas: string | null;
          creado_por: string | null;
          created_at: string;
          updated_at?: string;
        };
        Insert: {
          id?: string;
          empresa_id: string;
          folio_ticket: string;
          estado?: EstadoOrden;
          origen?: OrigenOrden;
          tipo_entrega?: TipoEntregaOrden;
          estado_estacion?: EstadoEstacionOrden;
          direccion_entrega?: string | null;
          hora_programada?: string | null;
          cliente_nombre?: string | null;
          cliente_celular?: string | null;
          metodo_pago?: MetodoPago;
          estatus_pago?: EstatusPagoOrden;
          facturado?: boolean | null;
          facturapi_id?: string | null;
          factura_uuid?: string | null;
          items?: Json;
          detalles_json?: Json;
          subtotal?: number;
          total?: number;
          anticipo_pagado?: number;
          saldo_pendiente?: number;
          detalle_recepcion?: string | null;
          notas?: string | null;
          creado_por?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          empresa_id?: string;
          folio_ticket?: string;
          estado?: EstadoOrden;
          origen?: OrigenOrden;
          tipo_entrega?: TipoEntregaOrden;
          estado_estacion?: EstadoEstacionOrden;
          direccion_entrega?: string | null;
          hora_programada?: string | null;
          cliente_nombre?: string | null;
          cliente_celular?: string | null;
          metodo_pago?: MetodoPago;
          estatus_pago?: EstatusPagoOrden;
          facturado?: boolean | null;
          facturapi_id?: string | null;
          factura_uuid?: string | null;
          items?: Json;
          detalles_json?: Json;
          subtotal?: number;
          total?: number;
          anticipo_pagado?: number;
          saldo_pendiente?: number;
          detalle_recepcion?: string | null;
          notas?: string | null;
          creado_por?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'ordenes_empresa_id_fkey';
            columns: ['empresa_id'];
            isOneToOne: false;
            referencedRelation: 'empresas';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ordenes_creado_por_fkey';
            columns: ['creado_por'];
            isOneToOne: false;
            referencedRelation: 'perfiles_usuarios';
            referencedColumns: ['id'];
          },
        ];
      };
      movimientos_financieros: {
        Row: {
          id: string;
          empresa_id: string;
          orden_id: string | null;
          tipo: TipoMovimientoFinanciero;
          categoria_contable: string | null;
          concepto: string;
          monto: number;
          metodo: MetodoPago;
          es_deducible: boolean;
          registrado_por: string | null;
          fecha_movimiento?: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          empresa_id: string;
          orden_id?: string | null;
          tipo: TipoMovimientoFinanciero;
          categoria_contable?: string | null;
          concepto: string;
          monto: number;
          metodo?: MetodoPago;
          es_deducible?: boolean;
          registrado_por?: string | null;
          fecha_movimiento?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          empresa_id?: string;
          orden_id?: string | null;
          tipo?: TipoMovimientoFinanciero;
          categoria_contable?: string | null;
          concepto?: string;
          monto?: number;
          metodo?: MetodoPago;
          es_deducible?: boolean;
          registrado_por?: string | null;
          fecha_movimiento?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'movimientos_financieros_empresa_id_fkey';
            columns: ['empresa_id'];
            isOneToOne: false;
            referencedRelation: 'empresas';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'movimientos_financieros_orden_id_fkey';
            columns: ['orden_id'];
            isOneToOne: false;
            referencedRelation: 'ordenes';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'movimientos_financieros_registrado_por_fkey';
            columns: ['registrado_por'];
            isOneToOne: false;
            referencedRelation: 'perfiles_usuarios';
            referencedColumns: ['id'];
          },
        ];
      };
      citas: {
        Row: {
          id: string;
          empresa_id: string;
          folio: string;
          fecha: string;
          hora: string;
          cliente_nombre: string;
          cliente_celular: string;
          servicio_id: string | null;
          servicio_nombre: string | null;
          duracion_min?: number;
          especialista_id?: string | null;
          especialista_nombre?: string | null;
          estado: EstadoCita;
          notas: string | null;
          origen: OrigenCita;
          creado_por: string | null;
          created_at: string;
          updated_at?: string;
        };
        Insert: {
          id?: string;
          empresa_id: string;
          folio: string;
          fecha: string;
          hora: string;
          cliente_nombre: string;
          cliente_celular: string;
          servicio_id?: string | null;
          servicio_nombre?: string | null;
          duracion_min?: number;
          especialista_id?: string | null;
          especialista_nombre?: string | null;
          estado?: EstadoCita;
          notas?: string | null;
          origen?: OrigenCita;
          creado_por?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          empresa_id?: string;
          folio?: string;
          fecha?: string;
          hora?: string;
          cliente_nombre?: string;
          cliente_celular?: string;
          servicio_id?: string | null;
          servicio_nombre?: string | null;
          duracion_min?: number;
          especialista_id?: string | null;
          especialista_nombre?: string | null;
          estado?: EstadoCita;
          notas?: string | null;
          origen?: OrigenCita;
          creado_por?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'citas_empresa_id_fkey';
            columns: ['empresa_id'];
            isOneToOne: false;
            referencedRelation: 'empresas';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'citas_servicio_id_fkey';
            columns: ['servicio_id'];
            isOneToOne: false;
            referencedRelation: 'catalogo_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'citas_creado_por_fkey';
            columns: ['creado_por'];
            isOneToOne: false;
            referencedRelation: 'perfiles_usuarios';
            referencedColumns: ['id'];
          },
        ];
      };
      alertas_inventario: {
        Row: {
          id: string;
          empresa_id: string;
          item_id: string | null;
          mensaje: string;
          stock_restante: number;
          leida: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          empresa_id: string;
          item_id?: string | null;
          mensaje: string;
          stock_restante: number;
          leida?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          empresa_id?: string;
          item_id?: string | null;
          mensaje?: string;
          stock_restante?: number;
          leida?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'alertas_inventario_empresa_id_fkey';
            columns: ['empresa_id'];
            isOneToOne: false;
            referencedRelation: 'empresas';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'alertas_inventario_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'catalogo_items';
            referencedColumns: ['id'];
          },
        ];
      };
      prospectos: {
        Row: {
          id: string;
          empresa_id: string;
          nombre: string;
          telefono: string;
          interes_especifico: string;
          estado_calificacion: EstadoCalificacionProspecto;
          documentos_adjuntos: Json;
          datos_calificados: Json;
          cita_agendada_at: string | null;
          asesor_id: string | null;
          origen: OrigenProspecto;
          notas: string;
          created_at: string;
          updated_at?: string;
        };
        Insert: {
          id?: string;
          empresa_id: string;
          nombre?: string;
          telefono?: string;
          interes_especifico?: string;
          estado_calificacion?: EstadoCalificacionProspecto;
          documentos_adjuntos?: Json;
          datos_calificados?: Json;
          cita_agendada_at?: string | null;
          asesor_id?: string | null;
          origen?: OrigenProspecto;
          notas?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          empresa_id?: string;
          nombre?: string;
          telefono?: string;
          interes_especifico?: string;
          estado_calificacion?: EstadoCalificacionProspecto;
          documentos_adjuntos?: Json;
          datos_calificados?: Json;
          cita_agendada_at?: string | null;
          asesor_id?: string | null;
          origen?: OrigenProspecto;
          notas?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'prospectos_empresa_id_fkey';
            columns: ['empresa_id'];
            isOneToOne: false;
            referencedRelation: 'empresas';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'prospectos_asesor_id_fkey';
            columns: ['asesor_id'];
            isOneToOne: false;
            referencedRelation: 'perfiles_usuarios';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      crear_empresa_con_dueno: {
        Args: {
          p_nombre_empresa: string;
          p_slug: string;
          p_giro: string;
          p_datos_fiscales: Json;
          p_bloques_activos: Json;
          p_nombre_dueno: string;
          p_celular_dueno: string;
          p_password_temporal: string;
        };
        Returns: {
          empresa_id: string;
          dueno_id: string;
          slug: string;
        };
      };
      crear_empleado_empresa: {
        Args: {
          p_nombre: string;
          p_celular: string;
          p_rol: string;
        };
        Returns: {
          empleado_id: string;
          empresa_id: string;
          celular: string;
          rol: string;
          password_temporal: string;
        };
      };
      get_horas_ocupadas_publicas: {
        Args: {
          p_empresa_id: string;
          p_fecha: string;
        };
        Returns: {
          hora: string;
        }[];
      };
      get_citas_ocupadas_semana: {
        Args: {
          p_empresa_id: string;
          p_fecha_inicio?: string;
          p_dias?: number;
        };
        Returns: {
          fecha: string;
          hora: string;
        }[];
      };
      registrar_orden_y_descontar_stock: {
        Args: {
          p_empresa_id: string;
          p_cliente_nombre?: string | null;
          p_cliente_celular?: string | null;
          p_origen?: string;
          p_tipo_entrega?: string;
          p_direccion_entrega?: string | null;
          p_hora_programada?: string | null;
          p_metodo_pago?: string;
          p_estatus_pago?: string;
          p_items?: Json;
          p_subtotal?: number;
          p_total?: number;
          p_notas?: string | null;
          p_folio_ticket?: string | null;
          p_detalles_json?: Json;
          p_creado_por?: string | null;
        };
        Returns: Json;
      };
      registrar_cita_autonoma: {
        Args: {
          p_empresa_id: string;
          p_fecha: string;
          p_hora: string;
          p_cliente_nombre: string;
          p_cliente_celular?: string;
          p_servicio_id?: string | null;
          p_servicio_nombre?: string | null;
          p_notas?: string | null;
        };
        Returns: Json;
      };
    };
    Enums: {
      rol_usuario: RolUsuario;
      estado_orden: EstadoOrden;
      tipo_movimiento_financiero: TipoMovimientoFinanciero;
    };
    CompositeTypes: Record<string, never>;
  };
}

export type Empresa = Database['public']['Tables']['empresas']['Row'];
export type EmpresaInsert = Database['public']['Tables']['empresas']['Insert'];
export type PerfilUsuario = Database['public']['Tables']['perfiles_usuarios']['Row'];
export type CatalogoItem = Database['public']['Tables']['catalogo_items']['Row'];
export type Orden = Database['public']['Tables']['ordenes']['Row'];
export type MovimientoFinanciero =
  Database['public']['Tables']['movimientos_financieros']['Row'];
export type Cita = Database['public']['Tables']['citas']['Row'];
export type CitaInsert = Database['public']['Tables']['citas']['Insert'];
export type CitaUpdate = Database['public']['Tables']['citas']['Update'];
export type AlertaInventario =
  Database['public']['Tables']['alertas_inventario']['Row'];
export type Prospecto = Database['public']['Tables']['prospectos']['Row'];
export type ProspectoInsert =
  Database['public']['Tables']['prospectos']['Insert'];
export type ProspectoUpdate =
  Database['public']['Tables']['prospectos']['Update'];
