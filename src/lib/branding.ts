import type { CSSProperties } from 'react';
import { leerJsonObjeto } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Json } from '@/types/database';

export const XIRE_MEDIA_BUCKET = 'xire-media';
export const DEFAULT_BRAND_PRIMARY = '#0f172a';
export const DEFAULT_BRAND_ACCENT = '#2563eb';

export interface IdentidadVisualParsed {
  logo_url: string;
  color_primario: string;
  color_acento: string;
  whatsapp: string;
  ubicacion: string;
  mensaje_bienvenida: string;
}

export const DEFAULT_IDENTIDAD_VISUAL: IdentidadVisualParsed = {
  logo_url: '',
  color_primario: DEFAULT_BRAND_PRIMARY,
  color_acento: DEFAULT_BRAND_ACCENT,
  whatsapp: '',
  ubicacion: '',
  mensaje_bienvenida: '',
};

export interface DatosCobroParsed {
  banco: string;
  clabe: string;
  titular: string;
}

export const DEFAULT_DATOS_COBRO: DatosCobroParsed = {
  banco: '',
  clabe: '',
  titular: '',
};

export interface PaletaSugerida {
  id: string;
  nombre: string;
  color_primario: string;
  color_acento: string;
}

export const PALETAS_MARCA_SUGERIDAS: PaletaSugerida[] = [
  {
    id: 'negro-dorado',
    nombre: 'Elegante Negro/Dorado',
    color_primario: '#111827',
    color_acento: '#d97706',
  },
  {
    id: 'azul-ejecutivo',
    nombre: 'Azul Ejecutivo',
    color_primario: '#0f172a',
    color_acento: '#2563eb',
  },
  {
    id: 'esmeralda',
    nombre: 'Esmeralda',
    color_primario: '#064e3b',
    color_acento: '#10b981',
  },
  {
    id: 'terracota',
    nombre: 'Terracota',
    color_primario: '#7c2d12',
    color_acento: '#ea580c',
  },
  {
    id: 'vino',
    nombre: 'Vino',
    color_primario: '#4c0519',
    color_acento: '#e11d48',
  },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(
  value: string | null | undefined,
  fallback: string
): string {
  const trimmed = (value ?? '').trim();
  if (HEX_COLOR_RE.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return fallback;
}

export function getContrastTextColor(hexColor: string): '#ffffff' | '#0f172a' {
  const clean = normalizeHexColor(hexColor, DEFAULT_BRAND_PRIMARY).slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#0f172a' : '#ffffff';
}

export function hexToRgba(hexColor: string, alpha: number): string {
  const clean = normalizeHexColor(hexColor, DEFAULT_BRAND_PRIMARY).slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function parseIdentidadVisual(
  raw: Json | null | undefined
): IdentidadVisualParsed {
  const obj = { ...DEFAULT_IDENTIDAD_VISUAL, ...leerJsonObjeto(raw) };
  return {
    logo_url: String(obj.logo_url ?? '').trim(),
    color_primario: normalizeHexColor(obj.color_primario, DEFAULT_BRAND_PRIMARY),
    color_acento: normalizeHexColor(obj.color_acento, DEFAULT_BRAND_ACCENT),
    whatsapp: String(obj.whatsapp ?? '').replace(/\D/g, ''),
    ubicacion: String(obj.ubicacion ?? '').trim(),
    mensaje_bienvenida: String(obj.mensaje_bienvenida ?? '').trim(),
  };
}

export function parseDatosCobro(
  raw: Json | null | undefined
): DatosCobroParsed {
  const obj = { ...DEFAULT_DATOS_COBRO, ...leerJsonObjeto(raw) };
  return {
    banco: String(obj.banco ?? '').trim(),
    clabe: String(obj.clabe ?? '').replace(/\D/g, ''),
    titular: String(obj.titular ?? '').trim(),
  };
}

export function getBrandCssVars(
  identidad: Pick<IdentidadVisualParsed, 'color_primario' | 'color_acento'>
): CSSProperties {
  const primary = normalizeHexColor(
    identidad.color_primario,
    DEFAULT_BRAND_PRIMARY
  );
  const accent = normalizeHexColor(
    identidad.color_acento,
    DEFAULT_BRAND_ACCENT
  );
  return {
    '--brand-primary': primary,
    '--brand-primary-fg': getContrastTextColor(primary),
    '--brand-accent': accent,
    '--brand-accent-fg': getContrastTextColor(accent),
    '--brand-accent-soft': hexToRgba(accent, 0.12),
    '--brand-primary-soft': hexToRgba(primary, 0.08),
  } as CSSProperties;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
};

export function resolveImageExtension(file: File): string | null {
  const fromMime = EXT_BY_MIME[file.type.toLowerCase()];
  if (fromMime) return fromMime;
  const nameExt = file.name.split('.').pop()?.toLowerCase();
  if (nameExt === 'png' || nameExt === 'jpg' || nameExt === 'jpeg' || nameExt === 'webp') {
    return nameExt === 'jpeg' ? 'jpg' : nameExt;
  }
  return null;
}

export async function uploadXireMediaImage(
  file: File,
  storagePath: string
): Promise<{ publicUrl: string | null; error: string | null }> {
  const ext = resolveImageExtension(file);
  if (
    !ext ||
    (file.type && !ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase()))
  ) {
    return {
      publicUrl: null,
      error: 'Formato no compatible. Usa una imagen PNG, JPG o WEBP.',
    };
  }

  const maxBytes = 5 * 1024 * 1024;
  if (file.size > maxBytes) {
    return {
      publicUrl: null,
      error: 'La imagen supera el límite de 5 MB. Comprímela antes de subirla.',
    };
  }

  const { error: uploadError } = await supabase.storage
    .from(XIRE_MEDIA_BUCKET)
    .upload(storagePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type || `image/${ext === 'jpg' ? 'jpeg' : ext}`,
    });

  if (uploadError) {
    return {
      publicUrl: null,
      error: `Error al subir imagen a ${XIRE_MEDIA_BUCKET}: ${uploadError.message}`,
    };
  }

  const { data } = supabase.storage
    .from(XIRE_MEDIA_BUCKET)
    .getPublicUrl(storagePath);

  if (!data?.publicUrl) {
    return {
      publicUrl: null,
      error: 'No se pudo obtener la URL pública de la imagen subida.',
    };
  }

  return { publicUrl: data.publicUrl, error: null };
}
