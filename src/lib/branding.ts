import type { CSSProperties } from 'react';
import { leerJsonObjeto } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type {
  CatalogoVisualItem,
  CatalogoVisualTipo,
  EntrenamientoAsistente,
  Json,
  TonoAsistente,
} from '@/types/database';

export const XIRE_MEDIA_BUCKET = 'xire-media';
export const DEFAULT_BRAND_PRIMARY = '#0f172a';
export const DEFAULT_BRAND_ACCENT = '#2563eb';
export const DEFAULT_ASISTENTE_NOMBRE = 'Xire';

export const DEFAULT_ENTRENAMIENTO_ASISTENTE: EntrenamientoAsistente = {
  activo: true,
  nombre_asistente: DEFAULT_ASISTENTE_NOMBRE,
  tono: 'amigable',
  horarios: '',
  tiene_envio: false,
  detalles_envio: '',
  reglas_negocio: '',
};

export interface IdentidadVisualParsed {
  logo_url: string;
  color_primario: string;
  color_acento: string;
  whatsapp: string;
  ubicacion: string;
  maps_url: string;
  mensaje_bienvenida: string;
  catalogos_visuales: CatalogoVisualItem[];
  entrenamiento_asistente: EntrenamientoAsistente;
}

export const DEFAULT_IDENTIDAD_VISUAL: IdentidadVisualParsed = {
  logo_url: '',
  color_primario: DEFAULT_BRAND_PRIMARY,
  color_acento: DEFAULT_BRAND_ACCENT,
  whatsapp: '',
  ubicacion: '',
  maps_url: '',
  mensaje_bienvenida: '',
  catalogos_visuales: [],
  entrenamiento_asistente: DEFAULT_ENTRENAMIENTO_ASISTENTE,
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

export function parseJsonObjectRaw(
  raw: Json | null | undefined
): Record<string, Json | undefined> {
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
  return { ...(source as Record<string, Json | undefined>) };
}

export function mergeIdentidadVisual(
  existingRaw: Json | null | undefined,
  patch: Record<string, Json | undefined>
): Json {
  const base = parseJsonObjectRaw(existingRaw);
  const next: Record<string, Json | undefined> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) {
      next[key] = value;
    }
  }
  return next as Json;
}

export function parseCatalogosVisuales(raw: unknown): CatalogoVisualItem[] {
  if (!Array.isArray(raw)) return [];
  const result: CatalogoVisualItem[] = [];

  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const url = typeof rec.url === 'string' ? rec.url.trim() : '';
    if (!url) continue;

    const titulo =
      typeof rec.titulo === 'string' && rec.titulo.trim().length > 0
        ? rec.titulo.trim()
        : `Catálogo ${i + 1}`;
    const id =
      typeof rec.id === 'string' && rec.id.trim().length > 0
        ? rec.id.trim()
        : `cat-${i}-${url.slice(-8)}`;
    const rawTipo = typeof rec.tipo === 'string' ? rec.tipo.toLowerCase() : '';
    const tipo: CatalogoVisualTipo =
      rawTipo === 'pdf' || (rawTipo !== 'imagen' && /\.pdf(?:$|[?#])/i.test(url))
        ? 'pdf'
        : 'imagen';

    result.push({ id, titulo, url, tipo });
  }

  return result;
}

function parseBooleanSafe(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const clean = value.trim().toLowerCase();
    if (clean === 'true') return true;
    if (clean === 'false') return false;
  }
  return fallback;
}

export function parseEntrenamientoAsistente(
  raw: unknown
): EntrenamientoAsistente {
  let source: unknown = raw;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return { ...DEFAULT_ENTRENAMIENTO_ASISTENTE };
    try {
      source = JSON.parse(trimmed) as unknown;
    } catch {
      return { ...DEFAULT_ENTRENAMIENTO_ASISTENTE };
    }
  }

  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return { ...DEFAULT_ENTRENAMIENTO_ASISTENTE };
  }

  const rec = source as Record<string, unknown>;
  const rawTono = typeof rec.tono === 'string' ? rec.tono.trim().toLowerCase() : '';
  const tono: TonoAsistente =
    rawTono === 'elegante' || rawTono === 'amigable' || rawTono === 'directo'
      ? rawTono
      : DEFAULT_ENTRENAMIENTO_ASISTENTE.tono;

  const nombreRaw =
    typeof rec.nombre_asistente === 'string' ? rec.nombre_asistente.trim() : '';

  return {
    activo: parseBooleanSafe(rec.activo, DEFAULT_ENTRENAMIENTO_ASISTENTE.activo),
    nombre_asistente: nombreRaw || DEFAULT_ASISTENTE_NOMBRE,
    tono,
    horarios: typeof rec.horarios === 'string' ? rec.horarios.trim() : '',
    tiene_envio: parseBooleanSafe(
      rec.tiene_envio,
      DEFAULT_ENTRENAMIENTO_ASISTENTE.tiene_envio
    ),
    detalles_envio:
      typeof rec.detalles_envio === 'string' ? rec.detalles_envio.trim() : '',
    reglas_negocio:
      typeof rec.reglas_negocio === 'string' ? rec.reglas_negocio.trim() : '',
  };
}

export function buildLocationMapsHref(
  ubicacion: string,
  mapsUrl?: string
): string | null {
  const cleanMaps = (mapsUrl ?? '').trim();
  if (/^https?:\/\//i.test(cleanMaps)) {
    return cleanMaps;
  }
  const cleanUbicacion = ubicacion.trim();
  if (!cleanUbicacion) return null;
  if (/^https?:\/\//i.test(cleanUbicacion)) {
    return cleanUbicacion;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanUbicacion)}`;
}

export function parseIdentidadVisual(
  raw: Json | null | undefined
): IdentidadVisualParsed {
  const rawObj = parseJsonObjectRaw(raw);
  const strObj = { ...DEFAULT_IDENTIDAD_VISUAL, ...leerJsonObjeto(raw) };
  return {
    logo_url: String(strObj.logo_url ?? '').trim(),
    color_primario: normalizeHexColor(strObj.color_primario, DEFAULT_BRAND_PRIMARY),
    color_acento: normalizeHexColor(strObj.color_acento, DEFAULT_BRAND_ACCENT),
    whatsapp: String(strObj.whatsapp ?? '').replace(/\D/g, ''),
    ubicacion: String(strObj.ubicacion ?? '').trim(),
    maps_url:
      typeof rawObj.maps_url === 'string'
        ? rawObj.maps_url.trim()
        : String(strObj.maps_url ?? '').trim(),
    mensaje_bienvenida: String(strObj.mensaje_bienvenida ?? '').trim(),
    catalogos_visuales: parseCatalogosVisuales(rawObj.catalogos_visuales),
    entrenamiento_asistente: parseEntrenamientoAsistente(
      rawObj.entrenamiento_asistente
    ),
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

export function resolveCatalogoVisualFile(
  file: File
): { ext: string; tipo: CatalogoVisualTipo; contentType: string } | null {
  const mime = file.type.toLowerCase();
  const nameExt = file.name.split('.').pop()?.toLowerCase() ?? '';

  if (mime === 'application/pdf' || (!mime && nameExt === 'pdf') || nameExt === 'pdf') {
    if (mime && mime !== 'application/pdf') return null;
    return { ext: 'pdf', tipo: 'pdf', contentType: 'application/pdf' };
  }

  const imageExt = resolveImageExtension(file);
  if (
    imageExt &&
    (!mime || ALLOWED_IMAGE_MIME_TYPES.has(mime))
  ) {
    return {
      ext: imageExt,
      tipo: 'imagen',
      contentType: mime || `image/${imageExt === 'jpg' ? 'jpeg' : imageExt}`,
    };
  }

  return null;
}

export async function uploadXireMediaCatalogoVisual(
  file: File,
  empresaId: string
): Promise<{
  publicUrl: string | null;
  tipo: CatalogoVisualTipo | null;
  error: string | null;
}> {
  const resolved = resolveCatalogoVisualFile(file);
  if (!resolved) {
    return {
      publicUrl: null,
      tipo: null,
      error: 'Formato no compatible. Sube archivos .pdf, .jpg, .png o .webp.',
    };
  }

  const maxBytes = 20 * 1024 * 1024;
  if (file.size > maxBytes) {
    return {
      publicUrl: null,
      tipo: null,
      error: 'El archivo supera el límite de 20 MB.',
    };
  }

  const storagePath = `${empresaId}/catalogos/${Date.now()}.${resolved.ext}`;

  const { error: uploadError } = await supabase.storage
    .from(XIRE_MEDIA_BUCKET)
    .upload(storagePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: resolved.contentType,
    });

  if (uploadError) {
    return {
      publicUrl: null,
      tipo: null,
      error: `Error al subir archivo a ${XIRE_MEDIA_BUCKET}: ${uploadError.message}`,
    };
  }

  const { data } = supabase.storage
    .from(XIRE_MEDIA_BUCKET)
    .getPublicUrl(storagePath);

  if (!data?.publicUrl) {
    return {
      publicUrl: null,
      tipo: null,
      error: 'No se pudo obtener la URL pública del archivo subido.',
    };
  }

  return { publicUrl: data.publicUrl, tipo: resolved.tipo, error: null };
}

export function extractXireMediaStoragePath(publicUrl: string): string | null {
  const trimmed = publicUrl.trim();
  if (!trimmed) return null;

  const markers = [
    `/storage/v1/object/public/${XIRE_MEDIA_BUCKET}/`,
    `/${XIRE_MEDIA_BUCKET}/`,
  ];

  for (const marker of markers) {
    const idx = trimmed.indexOf(marker);
    if (idx !== -1) {
      const rawPath = trimmed.slice(idx + marker.length).split(/[?#]/)[0];
      if (!rawPath) return null;
      try {
        return decodeURIComponent(rawPath);
      } catch {
        return rawPath;
      }
    }
  }

  return null;
}

export async function deleteXireMediaFileByUrl(
  publicUrl: string,
  empresaId: string
): Promise<{ error: string | null }> {
  const storagePath = extractXireMediaStoragePath(publicUrl);
  if (!storagePath || !storagePath.startsWith(`${empresaId}/`)) {
    return { error: null };
  }

  const { error } = await supabase.storage
    .from(XIRE_MEDIA_BUCKET)
    .remove([storagePath]);

  if (error) {
    return { error: `No se pudo borrar el archivo en ${XIRE_MEDIA_BUCKET}: ${error.message}` };
  }

  return { error: null };
}
