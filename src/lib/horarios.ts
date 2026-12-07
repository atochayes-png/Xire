import type { HorarioDiaConfig, HorarioDiaSemana } from '@/types/database';

/**
 * Orden visual estándar de Lunes (1) a Domingo (0).
 */
export const DIAS_SEMANA_ORDEN: HorarioDiaSemana[] = [1, 2, 3, 4, 5, 6, 0];

export const DIAS_SEMANA_LABELS: Record<HorarioDiaSemana, string> = {
  0: 'Domingo',
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
};

export const DIAS_SEMANA_CORTOS: Record<HorarioDiaSemana, string> = {
  0: 'Dom',
  1: 'Lun',
  2: 'Mar',
  3: 'Mié',
  4: 'Jue',
  5: 'Vie',
  6: 'Sáb',
};

export interface OpcionHora30Min {
  value: string;
  label: string;
  minutes: number;
}

export const MIN_HORA_MINUTOS = 6 * 60; // 06:00 AM
export const MAX_HORA_MINUTOS = 23 * 60 + 30; // 11:30 PM

export function minutosAHora24(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function hora24AMinutos(hora24: string | null | undefined): number | null {
  if (!hora24) return null;
  const clean = hora24.trim().toUpperCase();

  // Formato 12h opcional (ej. "09:00 AM" / "07:30 PM")
  const match12 = clean.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (match12) {
    let h = Number(match12[1]);
    const m = Number(match12[2]);
    const period = match12[3];
    if (h < 1 || h > 12 || m < 0 || m > 59) return null;
    if (period === 'AM' && h === 12) h = 0;
    if (period === 'PM' && h !== 12) h += 12;
    return h * 60 + m;
  }

  // Formato 24h ("09:00", "19:30")
  const match24 = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (!match24) return null;
  const h = Number(match24[1]);
  const m = Number(match24[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function formatearHora12(hora24: string): string {
  const mins = hora24AMinutos(hora24);
  if (mins === null) return hora24;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export const OPCIONES_HORA_30_MIN: OpcionHora30Min[] = (() => {
  const options: OpcionHora30Min[] = [];
  for (let mins = MIN_HORA_MINUTOS; mins <= MAX_HORA_MINUTOS; mins += 30) {
    const value = minutosAHora24(mins);
    options.push({
      value,
      label: formatearHora12(value),
      minutes: mins,
    });
  }
  return options;
})();

function normalizarHoraEnRango(
  rawHora: unknown,
  fallback24: string
): string {
  const mins = typeof rawHora === 'string' ? hora24AMinutos(rawHora) : null;
  if (mins === null) return fallback24;
  const snapped = Math.round(mins / 30) * 30;
  const clamped = Math.max(MIN_HORA_MINUTOS, Math.min(MAX_HORA_MINUTOS, snapped));
  return minutosAHora24(clamped);
}

/**
 * Horario predeterminado cuando un negocio aún no personaliza `horarios_estructurados`:
 * Lunes a Sábado 09:00 AM – 07:00 PM, Domingo cerrado.
 */
export function buildDefaultHorariosEstructurados(): HorarioDiaConfig[] {
  return DIAS_SEMANA_ORDEN.map((dia) => ({
    dia_semana: dia,
    abierto: dia !== 0,
    apertura: '09:00',
    cierre: '19:00',
  }));
}

export function parseHorariosEstructuradosRaw(
  raw: unknown
): HorarioDiaConfig[] | undefined {
  let source: unknown = raw;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return undefined;
    try {
      source = JSON.parse(trimmed) as unknown;
    } catch {
      return undefined;
    }
  }

  if (!Array.isArray(source) || source.length === 0) {
    return undefined;
  }

  const byDay = new Map<HorarioDiaSemana, HorarioDiaConfig>();
  for (const entry of source) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const rawDia = Number(rec.dia_semana);
    if (!Number.isInteger(rawDia) || rawDia < 0 || rawDia > 6) continue;
    const dia = rawDia as HorarioDiaSemana;

    const abierto =
      typeof rec.abierto === 'boolean'
        ? rec.abierto
        : String(rec.abierto).toLowerCase() === 'true';

    const apertura = normalizarHoraEnRango(rec.apertura, '09:00');
    let cierre = normalizarHoraEnRango(rec.cierre, '19:00');

    const apMin = hora24AMinutos(apertura) ?? 9 * 60;
    const ciMin = hora24AMinutos(cierre) ?? 19 * 60;
    if (ciMin <= apMin) {
      const nextMin = Math.min(MAX_HORA_MINUTOS, apMin + 30);
      cierre = minutosAHora24(nextMin);
    }

    byDay.set(dia, {
      dia_semana: dia,
      abierto,
      apertura,
      cierre,
    });
  }

  if (byDay.size === 0) return undefined;

  const defaults = buildDefaultHorariosEstructurados();
  return DIAS_SEMANA_ORDEN.map((dia) => {
    const found = byDay.get(dia);
    if (found) return found;
    return (
      defaults.find((d) => d.dia_semana === dia) ?? {
        dia_semana: dia,
        abierto: false,
        apertura: '09:00',
        cierre: '19:00',
      }
    );
  });
}

export function getHorariosEfectivos(
  horariosConfigurados?: HorarioDiaConfig[] | null
): {
  horarios: HorarioDiaConfig[];
  esPersonalizado: boolean;
} {
  const parsed = parseHorariosEstructuradosRaw(horariosConfigurados);
  if (parsed) {
    return { horarios: parsed, esPersonalizado: true };
  }
  return {
    horarios: buildDefaultHorariosEstructurados(),
    esPersonalizado: false,
  };
}

export interface HorarioDiaDesglose {
  dia_semana: HorarioDiaSemana;
  nombre: string;
  nombreCorto: string;
  abierto: boolean;
  apertura: string;
  cierre: string;
  textoHorario: string;
}

export function generarDesgloseHorariosPorDia(
  horariosInput?: HorarioDiaConfig[] | null
): HorarioDiaDesglose[] {
  const { horarios } = getHorariosEfectivos(horariosInput);
  const map = new Map<HorarioDiaSemana, HorarioDiaConfig>();
  for (const h of horarios) {
    map.set(h.dia_semana, h);
  }

  return DIAS_SEMANA_ORDEN.map((dia) => {
    const item = map.get(dia) ?? {
      dia_semana: dia,
      abierto: false,
      apertura: '09:00',
      cierre: '19:00',
    };
    return {
      dia_semana: dia,
      nombre: DIAS_SEMANA_LABELS[dia],
      nombreCorto: DIAS_SEMANA_CORTOS[dia],
      abierto: item.abierto,
      apertura: item.apertura,
      cierre: item.cierre,
      textoHorario: item.abierto
        ? `${formatearHora12(item.apertura)} - ${formatearHora12(item.cierre)}`
        : 'Cerrado',
    };
  });
}

export function generarTextoResumenHorarios(
  horariosInput: HorarioDiaConfig[]
): string {
  const desglose = generarDesgloseHorariosPorDia(horariosInput);

  interface Grupo {
    dias: HorarioDiaDesglose[];
    abierto: boolean;
    clave: string;
    textoHorario: string;
  }

  const grupos: Grupo[] = [];
  for (const dia of desglose) {
    const clave = dia.abierto
      ? `A:${dia.apertura}-${dia.cierre}`
      : 'CERRADO';
    const prev = grupos[grupos.length - 1];
    if (prev && prev.clave === clave) {
      prev.dias.push(dia);
    } else {
      grupos.push({
        dias: [dia],
        abierto: dia.abierto,
        clave,
        textoHorario: dia.abierto
          ? `${formatearHora12(dia.apertura)} a ${formatearHora12(dia.cierre)}`
          : 'Cerrado',
      });
    }
  }

  return grupos
    .map((g) => {
      if (g.dias.length === 1) {
        return `${g.dias[0].nombre}: ${g.textoHorario}`;
      }
      if (g.dias.length === 2) {
        return `${g.dias[0].nombreCorto} y ${g.dias[1].nombreCorto}: ${g.textoHorario}`;
      }
      return `${g.dias[0].nombreCorto} a ${g.dias[g.dias.length - 1].nombreCorto}: ${g.textoHorario}`;
    })
    .join(' · ');
}

export interface EstadoHorarioEnVivo {
  abiertoAhora: boolean;
  mensajeCorto: string;
  emoji: '🟢' | '🔴';
  etiquetaEstado: 'Abierto ahora' | 'Cerrado ahora';
  detalleEstado: string;
  desgloseDias: HorarioDiaDesglose[];
}

export function obtenerEstadoHorarioEnVivo(
  horariosInput?: HorarioDiaConfig[] | null,
  now: Date = new Date()
): EstadoHorarioEnVivo {
  const { horarios } = getHorariosEfectivos(horariosInput);
  const desgloseDias = generarDesgloseHorariosPorDia(horarios);
  const byDay = new Map<HorarioDiaSemana, HorarioDiaConfig>();
  for (const h of horarios) {
    byDay.set(h.dia_semana, h);
  }

  const hoyIdx = now.getDay() as HorarioDiaSemana;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const hoyConfig = byDay.get(hoyIdx);

  if (hoyConfig && hoyConfig.abierto) {
    const apMin = hora24AMinutos(hoyConfig.apertura);
    const ciMin = hora24AMinutos(hoyConfig.cierre);
    if (
      apMin !== null &&
      ciMin !== null &&
      ciMin > apMin &&
      currentMinutes >= apMin &&
      currentMinutes < ciMin
    ) {
      const cierreLabel = formatearHora12(hoyConfig.cierre);
      const detalleEstado = `Cierra a las ${cierreLabel}`;
      return {
        abiertoAhora: true,
        emoji: '🟢',
        etiquetaEstado: 'Abierto ahora',
        detalleEstado,
        mensajeCorto: `🟢 Abierto ahora · ${detalleEstado}`,
        desgloseDias,
      };
    }

    // Aún no abre hoy
    if (apMin !== null && ciMin !== null && ciMin > apMin && currentMinutes < apMin) {
      const aperturaLabel = formatearHora12(hoyConfig.apertura);
      const detalleEstado = `Abre hoy a las ${aperturaLabel}`;
      return {
        abiertoAhora: false,
        emoji: '🔴',
        etiquetaEstado: 'Cerrado ahora',
        detalleEstado,
        mensajeCorto: `🔴 Cerrado ahora · ${detalleEstado}`,
        desgloseDias,
      };
    }
  }

  // Buscar el próximo día abierto (offset 1..7)
  for (let offset = 1; offset <= 7; offset += 1) {
    const nextIdx = ((hoyIdx + offset) % 7) as HorarioDiaSemana;
    const nextConfig = byDay.get(nextIdx);
    if (!nextConfig || !nextConfig.abierto) continue;
    const apMin = hora24AMinutos(nextConfig.apertura);
    const ciMin = hora24AMinutos(nextConfig.cierre);
    if (apMin === null || ciMin === null || ciMin <= apMin) continue;

    const aperturaLabel = formatearHora12(nextConfig.apertura);
    const diaTexto =
      offset === 1
        ? `mañana (${DIAS_SEMANA_LABELS[nextIdx].toLowerCase()})`
        : offset === 7
          ? `el próximo ${DIAS_SEMANA_LABELS[nextIdx].toLowerCase()}`
          : `el ${DIAS_SEMANA_LABELS[nextIdx].toLowerCase()}`;
    const detalleEstado = `Abre ${diaTexto} a las ${aperturaLabel}`;
    return {
      abiertoAhora: false,
      emoji: '🔴',
      etiquetaEstado: 'Cerrado ahora',
      detalleEstado,
      mensajeCorto: `🔴 Cerrado ahora · ${detalleEstado}`,
      desgloseDias,
    };
  }

  return {
    abiertoAhora: false,
    emoji: '🔴',
    etiquetaEstado: 'Cerrado ahora',
    detalleEstado: 'Cerrado temporalmente',
    mensajeCorto: '🔴 Cerrado ahora · Cerrado temporalmente',
    desgloseDias,
  };
}

export const MENSAJE_NEGOCIO_CERRADO_DIA =
  'Negocio cerrado este día según tu horario configurado';

export interface CitaOcupadaBloque {
  hora: string;
  duracion_min?: number | null;
}

export interface SlotHorarioCita {
  hora: string;
  label: string;
  ocupado: boolean;
  pasado: boolean;
  sinEspacioDuracion: boolean;
  disponible: boolean;
}

export interface DisponibilidadFechaResult {
  fechaValida: boolean;
  diaSemana: HorarioDiaSemana | null;
  diaNombre: string;
  abierto: boolean;
  mensajeCerrado: string | null;
  aperturaLabel: string | null;
  cierreLabel: string | null;
  slots: SlotHorarioCita[];
}

export function parseFechaIsoLocal(fechaIso: string): Date | null {
  const match = fechaIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return dt;
}

export function formatDateToIsoLocal(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getSemanaFechasIso(fechaIso: string): string[] {
  const base = parseFechaIsoLocal(fechaIso) ?? new Date();
  const day = base.getDay(); // 0=Dom..6=Sab
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(base);
  monday.setDate(base.getDate() + diffToMonday);
  const result: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    result.push(formatDateToIsoLocal(d));
  }
  return result;
}

export function obtenerDisponibilidadFecha(
  fechaIso: string,
  horariosInput: HorarioDiaConfig[] | null | undefined,
  horasOcupadas: string[] | CitaOcupadaBloque[],
  options?: {
    bloquearHorasPasadasHoy?: boolean;
    now?: Date;
    duracionMin?: number;
  }
): DisponibilidadFechaResult {
  const dateObj = parseFechaIsoLocal(fechaIso);
  if (!dateObj) {
    return {
      fechaValida: false,
      diaSemana: null,
      diaNombre: '',
      abierto: false,
      mensajeCerrado: null,
      aperturaLabel: null,
      cierreLabel: null,
      slots: [],
    };
  }

  const { horarios } = getHorariosEfectivos(horariosInput);
  const diaSemana = dateObj.getDay() as HorarioDiaSemana;
  const diaNombre = DIAS_SEMANA_LABELS[diaSemana];
  const config = horarios.find((h) => h.dia_semana === diaSemana);

  if (!config || !config.abierto) {
    return {
      fechaValida: true,
      diaSemana,
      diaNombre,
      abierto: false,
      mensajeCerrado: MENSAJE_NEGOCIO_CERRADO_DIA,
      aperturaLabel: null,
      cierreLabel: null,
      slots: [],
    };
  }

  const apMin = hora24AMinutos(config.apertura);
  const ciMin = hora24AMinutos(config.cierre);
  if (apMin === null || ciMin === null || ciMin <= apMin) {
    return {
      fechaValida: true,
      diaSemana,
      diaNombre,
      abierto: false,
      mensajeCerrado: MENSAJE_NEGOCIO_CERRADO_DIA,
      aperturaLabel: null,
      cierreLabel: null,
      slots: [],
    };
  }

  const occupiedMinutesSet = new Set<number>();
  for (const entry of horasOcupadas) {
    const horaStr = typeof entry === 'string' ? entry : entry.hora;
    const durMin =
      typeof entry === 'string'
        ? 30
        : Math.max(30, Number(entry.duracion_min ?? 30) || 30);
    const startMins = hora24AMinutos(horaStr);
    if (startMins === null) continue;
    const blocks = Math.max(1, Math.ceil(durMin / 30));
    for (let k = 0; k < blocks; k += 1) {
      occupiedMinutesSet.add(startMins + k * 30);
    }
  }

  const requestedDur = Math.max(30, Number(options?.duracionMin ?? 30) || 30);
  const requestedBlocks = Math.max(1, Math.ceil(requestedDur / 30));

  const now = options?.now ?? new Date();
  const isToday =
    dateObj.getFullYear() === now.getFullYear() &&
    dateObj.getMonth() === now.getMonth() &&
    dateObj.getDate() === now.getDate();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const blockPast = Boolean(options?.bloquearHorasPasadasHoy) && isToday;

  const slots: SlotHorarioCita[] = [];
  for (let mins = apMin; mins < ciMin; mins += 30) {
    const hora = minutosAHora24(mins);
    const ocupado = occupiedMinutesSet.has(mins);
    const pasado = blockPast && mins <= nowMinutes;

    let sinEspacioDuracion = false;
    if (!ocupado && requestedBlocks > 1) {
      for (let k = 1; k < requestedBlocks; k += 1) {
        const nextMin = mins + k * 30;
        if (nextMin >= ciMin || occupiedMinutesSet.has(nextMin)) {
          sinEspacioDuracion = true;
          break;
        }
      }
    }

    slots.push({
      hora,
      label: formatearHora12(hora),
      ocupado,
      pasado,
      sinEspacioDuracion,
      disponible: !ocupado && !pasado && !sinEspacioDuracion,
    });
  }

  return {
    fechaValida: true,
    diaSemana,
    diaNombre,
    abierto: true,
    mensajeCerrado: null,
    aperturaLabel: formatearHora12(config.apertura),
    cierreLabel: formatearHora12(config.cierre),
    slots,
  };
}

export function generarFolioCita(cantidadExistenteHoy: number): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const seq = String(cantidadExistenteHoy + 1).padStart(3, '0');
  const rand = Math.floor(10 + Math.random() * 90);
  return `CIT-${yy}${mm}${dd}-${seq}${rand}`;
}
