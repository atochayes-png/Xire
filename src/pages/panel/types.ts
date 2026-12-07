import {
  ROLES_POR_SECCION,
  type PanelSectionKey,
} from '@/config/girosConfig';
import type { RolUsuario } from '@/types/database';

export type PanelSectionId = PanelSectionKey;

export interface PanelNavItem {
  id: PanelSectionId;
  label: string;
  shortLabel: string;
  allowedRoles: RolUsuario[];
  requiresAgenda?: boolean;
}

export const PANEL_NAV_ITEMS: PanelNavItem[] = [
  {
    id: 'inicio',
    label: 'Inicio',
    shortLabel: 'Inicio',
    allowedRoles: ROLES_POR_SECCION.inicio,
  },
  {
    id: 'prospectos',
    label: 'Aduana de Prospectos',
    shortLabel: 'Prospectos',
    allowedRoles: ROLES_POR_SECCION.prospectos,
  },
  {
    id: 'ordenes',
    label: 'Órdenes y POS',
    shortLabel: 'Órdenes',
    allowedRoles: ROLES_POR_SECCION.ordenes,
  },
  {
    id: 'agenda',
    label: 'Agenda / Citas',
    shortLabel: 'Agenda',
    allowedRoles: ROLES_POR_SECCION.agenda,
    requiresAgenda: true,
  },
  {
    id: 'catalogo',
    label: 'Catálogo',
    shortLabel: 'Catálogo',
    allowedRoles: ROLES_POR_SECCION.catalogo,
  },
  {
    id: 'finanzas',
    label: 'Finanzas',
    shortLabel: 'Finanzas',
    allowedRoles: ROLES_POR_SECCION.finanzas,
  },
  {
    id: 'equipo',
    label: 'Equipo',
    shortLabel: 'Equipo',
    allowedRoles: ROLES_POR_SECCION.equipo,
  },
  {
    id: 'configuracion',
    label: 'Configuración',
    shortLabel: 'Config.',
    allowedRoles: ROLES_POR_SECCION.configuracion,
  },
];

export const ROL_LABELS: Record<RolUsuario, string> = {
  master: 'Master',
  dueno: 'Dueño',
  admin: 'Administrador',
  operativo: 'Operativo',
  contador: 'Contador',
};

export function canAccessSection(
  rol: RolUsuario,
  section: PanelSectionId
): boolean {
  const allowed = ROLES_POR_SECCION[section];
  return allowed ? allowed.includes(rol) : false;
}
