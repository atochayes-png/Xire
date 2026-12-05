import type { CSSProperties } from 'react';
import { leerJsonObjeto } from '@/lib/format';
import { parseHorariosEstructuradosRaw } from '@/lib/horarios';
import { supabase } from '@/lib/supabase';
import type {
  BloquesActivosEmpresa,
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
  prompt_negocio: '',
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
    const portadaUrl =
      typeof rec.portada_url === 'string' && rec.portada_url.trim().length > 0
        ? rec.portada_url.trim()
        : undefined;

    result.push({
      id,
      titulo,
      url,
      tipo,
      ...(portadaUrl ? { portada_url: portadaUrl } : {}),
    });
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
    horarios_estructurados: parseHorariosEstructuradosRaw(
      rec.horarios_estructurados
    ),
    tiene_envio: parseBooleanSafe(
      rec.tiene_envio,
      DEFAULT_ENTRENAMIENTO_ASISTENTE.tiene_envio
    ),
    detalles_envio:
      typeof rec.detalles_envio === 'string' ? rec.detalles_envio.trim() : '',
    reglas_negocio:
      typeof rec.reglas_negocio === 'string' ? rec.reglas_negocio.trim() : '',
    prompt_negocio:
      typeof rec.prompt_negocio === 'string' ? rec.prompt_negocio.trim() : '',
  };
}

export function parseBloquesActivos(
  raw: Json | null | undefined
): BloquesActivosEmpresa {
  const rawObj = parseJsonObjectRaw(raw);
  const plan = typeof rawObj.plan === 'string' ? rawObj.plan.trim() : undefined;
  const rawAgenda =
    rawObj.agenda_citas ?? rawObj.agenda ?? rawObj.citas ?? false;
  return {
    plan,
    agenda_citas: parseBooleanSafe(rawAgenda, false),
  };
}

export function mergeBloquesActivos(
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

export async function uploadXireMediaCatalogoPortada(
  fileOrBlob: Blob,
  empresaId: string
): Promise<{ publicUrl: string | null; error: string | null }> {
  const maxBytes = 5 * 1024 * 1024;
  if (fileOrBlob.size > maxBytes) {
    return {
      publicUrl: null,
      error: 'La imagen de portada supera el límite de 5 MB.',
    };
  }

  let ext = 'png';
  let contentType = 'image/png';
  if (fileOrBlob instanceof File) {
    const resolvedExt = resolveImageExtension(fileOrBlob);
    if (!resolvedExt) {
      return {
        publicUrl: null,
        error: 'Formato de portada no compatible. Usa una imagen PNG, JPG o WEBP.',
      };
    }
    ext = resolvedExt;
    contentType =
      fileOrBlob.type || `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  } else if (fileOrBlob.type && ALLOWED_IMAGE_MIME_TYPES.has(fileOrBlob.type.toLowerCase())) {
    contentType = fileOrBlob.type.toLowerCase();
    ext = EXT_BY_MIME[contentType] ?? 'png';
  }

  const storagePath = `${empresaId}/catalogos/portada_${Date.now()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(XIRE_MEDIA_BUCKET)
    .upload(storagePath, fileOrBlob, {
      cacheControl: '3600',
      upsert: true,
      contentType,
    });

  if (uploadError) {
    return {
      publicUrl: null,
      error: `Error al subir portada a ${XIRE_MEDIA_BUCKET}: ${uploadError.message}`,
    };
  }

  const { data } = supabase.storage
    .from(XIRE_MEDIA_BUCKET)
    .getPublicUrl(storagePath);

  if (!data?.publicUrl) {
    return {
      publicUrl: null,
      error: 'No se pudo obtener la URL pública de la portada.',
    };
  }

  return { publicUrl: data.publicUrl, error: null };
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

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

function rgbToHsl(
  r: number,
  g: number,
  b: number
): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return { h, s, l };
}

function hslToRgb(
  h: number,
  s: number,
  l: number
): { r: number; g: number; b: number } {
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, h) * 255),
    b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  };
}

async function loadImageForCanvas(
  imageUrl: string
): Promise<{ img: HTMLImageElement; revoke: () => void }> {
  // Intentar primero vía fetch + ObjectURL para evitar bloqueos por caché previa sin CORS
  try {
    const response = await fetch(imageUrl, { mode: 'cors' });
    if (response.ok) {
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('No se pudo decodificar el logotipo.'));
        el.src = objectUrl;
      });
      return { img, revoke: () => URL.revokeObjectURL(objectUrl) };
    }
  } catch {
    // Fallback a carga directa con crossOrigin
  }

  const sep = imageUrl.includes('?') ? '&' : '?';
  const corsUrl = `${imageUrl}${sep}xire_palette=${Date.now()}`;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () =>
      reject(
        new Error(
          'No se pudo leer el logotipo por restricciones de origen (CORS).'
        )
      );
    el.src = corsUrl;
  });

  return { img, revoke: () => undefined };
}

/**
 * Analiza un logotipo en un `<canvas>` oculto, ignora blancos y fondos claros,
 * y extrae automáticamente el color primario y de acento más representativos.
 */
export async function extractColorsFromLogoImage(
  imageUrl: string,
  canvas: HTMLCanvasElement
): Promise<{ color_primario: string; color_acento: string }> {
  const { img, revoke } = await loadImageForCanvas(imageUrl);

  try {
    const maxDim = 96;
    const natW = img.naturalWidth || img.width || maxDim;
    const natH = img.naturalHeight || img.height || maxDim;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const width = Math.max(1, Math.round(natW * scale));
    const height = Math.max(1, Math.round(natH * scale));

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('No se pudo inicializar el contexto 2D del canvas.');
    }

    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const { data } = ctx.getImageData(0, 0, width, height);

    interface Bucket {
      count: number;
      sumR: number;
      sumG: number;
      sumB: number;
    }

    const buckets = new Map<string, Bucket>();
    let validPixels = 0;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];

      // Ignorar transparencia y fondos blancos / muy claros
      if (a < 140) continue;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (lum > 0.87 || (r > 232 && g > 232 && b > 232)) continue;

      validPixels += 1;
      const qr = Math.min(240, Math.round(r / 20) * 20);
      const qg = Math.min(240, Math.round(g / 20) * 20);
      const qb = Math.min(240, Math.round(b / 20) * 20);
      const key = `${qr}-${qg}-${qb}`;

      const prev = buckets.get(key);
      if (prev) {
        prev.count += 1;
        prev.sumR += r;
        prev.sumG += g;
        prev.sumB += b;
      } else {
        buckets.set(key, { count: 1, sumR: r, sumG: g, sumB: b });
      }
    }

    if (validPixels === 0 || buckets.size === 0) {
      return {
        color_primario: DEFAULT_BRAND_PRIMARY,
        color_acento: DEFAULT_BRAND_ACCENT,
      };
    }

    const candidates = Array.from(buckets.values())
      .map((bucket) => {
        const r = bucket.sumR / bucket.count;
        const g = bucket.sumG / bucket.count;
        const b = bucket.sumB / bucket.count;
        const { h, s, l } = rgbToHsl(r, g, b);
        const weight = bucket.count / validPixels;
        return { r, g, b, h, s, l, count: bucket.count, weight };
      })
      .filter((c) => c.weight >= 0.005 || buckets.size <= 6);

    // Primario: prioriza presencia dominante y evita grises lavados si hay color real
    const scoredPrimary = [...candidates].sort((a, b) => {
      const scoreA =
        a.weight * (1 + a.s * 1.4) * (a.l < 0.78 ? 1.15 : 0.75);
      const scoreB =
        b.weight * (1 + b.s * 1.4) * (b.l < 0.78 ? 1.15 : 0.75);
      return scoreB - scoreA;
    });

    const primary = scoredPrimary[0];
    const primaryHex = normalizeHexColor(
      rgbToHex(primary.r, primary.g, primary.b),
      DEFAULT_BRAND_PRIMARY
    );

    // Acento: color suficientemente distinto y vibrante respecto al primario
    const scoredAccent = candidates
      .map((c) => {
        const dist = Math.sqrt(
          (c.r - primary.r) ** 2 +
            (c.g - primary.g) ** 2 +
            (c.b - primary.b) ** 2
        );
        const lumScore = c.l >= 0.22 && c.l <= 0.78 ? 1.25 : 0.75;
        const satScore = 0.6 + c.s * 2.2;
        const score = dist >= 62 ? c.weight * satScore * lumScore * (dist / 120) : -1;
        return { c, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    let accentHex: string;
    if (scoredAccent.length > 0) {
      const acc = scoredAccent[0].c;
      accentHex = normalizeHexColor(
        rgbToHex(acc.r, acc.g, acc.b),
        DEFAULT_BRAND_ACCENT
      );
    } else {
      // Fallback armónico si el logo es monocromático
      const nextL =
        primary.l < 0.35 ? 0.52 : primary.l > 0.65 ? 0.38 : primary.l + 0.16;
      const nextS = Math.max(0.55, primary.s);
      const nextH = primary.s < 0.15 ? 0.61 : (primary.h + 0.08) % 1;
      const { r, g, b } = hslToRgb(nextH, nextS, Math.min(0.75, nextL));
      accentHex = normalizeHexColor(rgbToHex(r, g, b), DEFAULT_BRAND_ACCENT);
    }

    return {
      color_primario: primaryHex,
      color_acento: accentHex,
    };
  } finally {
    revoke();
  }
}
