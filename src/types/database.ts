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

export type TipoCatalogoItem = 'producto' | 'servicio';

export type EstadoOrden =
  | 'pendiente'
  | 'en_proceso'
  | 'lista'
  | 'entregada'
  | 'cancelada';

export type TipoMovimientoFinanciero = 'ingreso' | 'egreso';

export interface Database {
  public: {
    Tables: {
      empresas: {
        Row: {
          id: string;
          nombre: string;
          slug: string;
          giro: string | null;
          datos_fiscales: Json;
          bloques_activos: Json;
          activa: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Insert: {
          id?: string;
          nombre: string;
          slug: string;
          giro?: string | null;
          datos_fiscales?: Json;
          bloques_activos?: Json;
          activa?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          nombre?: string;
          slug?: string;
          giro?: string | null;
          datos_fiscales?: Json;
          bloques_activos?: Json;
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
          tipo: TipoCatalogoItem;
          codigo: string | null;
          nombre: string;
          descripcion: string | null;
          precio_unitario: number;
          tasa_iva: number;
          unidad: string | null;
          stock: number | null;
          activo: boolean;
          metadata: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          empresa_id: string;
          tipo?: TipoCatalogoItem;
          codigo?: string | null;
          nombre: string;
          descripcion?: string | null;
          precio_unitario: number;
          tasa_iva?: number;
          unidad?: string | null;
          stock?: number | null;
          activo?: boolean;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          empresa_id?: string;
          tipo?: TipoCatalogoItem;
          codigo?: string | null;
          nombre?: string;
          descripcion?: string | null;
          precio_unitario?: number;
          tasa_iva?: number;
          unidad?: string | null;
          stock?: number | null;
          activo?: boolean;
          metadata?: Json;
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
          folio: string;
          estado: EstadoOrden;
          cliente_nombre: string | null;
          cliente_celular: string | null;
          items: Json;
          subtotal: number;
          iva: number;
          total: number;
          notas: string | null;
          creado_por: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          empresa_id: string;
          folio: string;
          estado?: EstadoOrden;
          cliente_nombre?: string | null;
          cliente_celular?: string | null;
          items?: Json;
          subtotal?: number;
          iva?: number;
          total?: number;
          notas?: string | null;
          creado_por?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          empresa_id?: string;
          folio?: string;
          estado?: EstadoOrden;
          cliente_nombre?: string | null;
          cliente_celular?: string | null;
          items?: Json;
          subtotal?: number;
          iva?: number;
          total?: number;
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
          concepto: string;
          categoria: string | null;
          metodo_pago: string | null;
          monto: number;
          iva_incluido: boolean;
          comprobante_url: string | null;
          registrado_por: string | null;
          fecha_movimiento: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          empresa_id: string;
          orden_id?: string | null;
          tipo: TipoMovimientoFinanciero;
          concepto: string;
          categoria?: string | null;
          metodo_pago?: string | null;
          monto: number;
          iva_incluido?: boolean;
          comprobante_url?: string | null;
          registrado_por?: string | null;
          fecha_movimiento?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          empresa_id?: string;
          orden_id?: string | null;
          tipo?: TipoMovimientoFinanciero;
          concepto?: string;
          categoria?: string | null;
          metodo_pago?: string | null;
          monto?: number;
          iva_incluido?: boolean;
          comprobante_url?: string | null;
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
    };
    Enums: {
      rol_usuario: RolUsuario;
      tipo_catalogo_item: TipoCatalogoItem;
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
