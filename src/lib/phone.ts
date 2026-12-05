/**
 * Extrae los 10 dígitos locales de un número celular mexicano.
 * Acepta formatos como: "9993351889", "999 335 1889", "529993351889", "+529993351889", "5219993351889".
 */
export function extraerDiezDigitosMX(input: string): string | null {
  const digits = input.replace(/\D/g, '');

  if (digits.length === 10) {
    return digits;
  }

  if (digits.length === 12 && digits.startsWith('52')) {
    return digits.slice(2);
  }

  if (digits.length === 13 && digits.startsWith('521')) {
    return digits.slice(3);
  }

  return null;
}

/**
 * Convierte un número mexicano a formato E.164 (+52XXXXXXXXXX) requerido por Supabase Auth.
 */
export function normalizarCelularE164MX(input: string): string | null {
  const local = extraerDiezDigitosMX(input);
  return local ? `+52${local}` : null;
}

/**
 * Formatea 10 dígitos para visualización amigable: 999 335 1889.
 */
export function formatearCelularMX(input: string): string {
  const local = extraerDiezDigitosMX(input);
  if (!local) return input;
  return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
}
