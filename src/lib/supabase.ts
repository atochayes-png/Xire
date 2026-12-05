import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

export const isSupabaseConfigured =
  supabaseUrl.length > 0 && supabaseAnonKey.length > 0;

if (!isSupabaseConfigured && import.meta.env.DEV) {
  console.warn(
    '[XIRE] Variables VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY no configuradas. Revisa tu archivo .env.'
  );
}

/**
 * Cliente único de Supabase tipado con el esquema de XIRE 2.0.
 * Si aún no hay variables de entorno definidas, usa valores placeholder
 * para permitir que el esqueleto arranque sin errores en desarrollo.
 */
export const supabase: SupabaseClient<Database> = createClient<Database>(
  isSupabaseConfigured ? supabaseUrl : 'https://placeholder.supabase.co',
  isSupabaseConfigured ? supabaseAnonKey : 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);
