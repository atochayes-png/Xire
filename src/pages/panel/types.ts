import type { RolUsuario } from '@/types/database';

export type PanelSectionId =
  | 'inicio'
  | 'ordenes'
  | 'agenda'
  | 'catalogo'
  | 'finanzas'
  | 'equipo'
  | 'configuracion';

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
    allowedRoles: ['dueno', 'admin', 'operativo', 'contador'],
  },
  {
    id: 'ordenes',
    label: 'Órdenes y POS',
    shortLabel: 'Órdenes',
    allowedRoles: ['dueno', 'admin', 'operativo', 'contador'],
  },
  {
    id: 'agenda',
    label: 'Agenda / Citas',
    shortLabel: 'Agenda',
    allowedRoles: ['dueno', 'admin', 'operativo', 'contador'],
    requiresAgenda: true,
  },
  {
    id: 'catalogo',
    label: 'Catálogo',
    shortLabel: 'Catálogo',
    allowedRoles: ['dueno', 'admin', 'operativo'],
  },
  {
    id: 'finanzas',
    label: 'Finanzas',
    shortLabel: 'Finanzas',
    allowedRoles: ['dueno', 'admin', 'contador'],
  },
  {
    id: 'equipo',
    label: 'Equipo',
    shortLabel: 'Equipo',
    allowedRoles: ['dueno', 'admin'],
  },
  {
    id: 'configuracion',
    label: 'Configuración',
    shortLabel: 'Config.',
    allowedRoles: ['dueno', 'admin', 'contador'],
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
  const found = PANEL_NAV_ITEMS.find((item) => item.id === section);
  return found ? found.allowedRoles.includes(rol) : false;
}
