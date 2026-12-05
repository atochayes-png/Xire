import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { normalizarCelularE164MX } from '@/lib/phone';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { PerfilUsuario } from '@/types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  perfil: PerfilUsuario | null;
  loading: boolean;
  authError: string | null;
  signInWithPhone: (
    celular: string,
    password: string
  ) => Promise<{ error: string | null }>;
  updateTemporaryPassword: (
    newPassword: string
  ) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshPerfil: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

async function fetchPerfilUsuario(
  userId: string
): Promise<{ data: PerfilUsuario | null; error: string | null }> {
  const { data, error } = await supabase
    .from('perfiles_usuarios')
    .select('id, empresa_id, nombre, celular, rol, debe_cambiar_password, activo')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    return { data: null, error: error.message };
  }

  return { data: data ?? null, error: null };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<PerfilUsuario | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadSessionAndProfile = useCallback(async (nextSession: Session | null) => {
    setSession(nextSession);

    if (!nextSession?.user) {
      setPerfil(null);
      setLoading(false);
      return;
    }

    const { data, error } = await fetchPerfilUsuario(nextSession.user.id);
    if (error) {
      setAuthError(
        `No se pudo cargar tu perfil de usuario (${error}). Verifica tus políticas RLS en perfiles_usuarios.`
      );
      setPerfil(null);
    } else if (!data) {
      setAuthError(
        'Tu cuenta no tiene un perfil asignado en perfiles_usuarios. Contacta al administrador.'
      );
      setPerfil(null);
    } else {
      setAuthError(null);
      setPerfil(data);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        setAuthError(error.message);
        setLoading(false);
        return;
      }
      void loadSessionAndProfile(data.session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      void loadSessionAndProfile(nextSession);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadSessionAndProfile]);

  const refreshPerfil = useCallback(async () => {
    if (!session?.user) return;
    const { data, error } = await fetchPerfilUsuario(session.user.id);
    if (!error && data) {
      setPerfil(data);
      setAuthError(null);
    }
  }, [session]);

  const signInWithPhone = useCallback(
    async (celular: string, password: string): Promise<{ error: string | null }> => {
      if (!isSupabaseConfigured) {
        return { error: 'Las credenciales de Supabase no están configuradas.' };
      }

      const phoneE164 = normalizarCelularE164MX(celular);
      if (!phoneE164) {
        return { error: 'Ingresa un número celular válido de 10 dígitos.' };
      }

      setAuthError(null);
      const { data, error } = await supabase.auth.signInWithPassword({
        phone: phoneE164,
        password,
      });

      if (error) {
        const message =
          error.message.toLowerCase().includes('invalid login') ||
          error.message.toLowerCase().includes('invalid credentials')
            ? 'Número celular o contraseña incorrectos.'
            : error.message;
        return { error: message };
      }

      if (data.session) {
        await loadSessionAndProfile(data.session);
      }

      return { error: null };
    },
    [loadSessionAndProfile]
  );

  const updateTemporaryPassword = useCallback(
    async (newPassword: string): Promise<{ error: string | null }> => {
      if (!session?.user) {
        return { error: 'No hay una sesión activa.' };
      }

      const { error: authUpdateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (authUpdateError) {
        return { error: authUpdateError.message };
      }

      const { error: profileError } = await supabase
        .from('perfiles_usuarios')
        .update({ debe_cambiar_password: false })
        .eq('id', session.user.id);

      if (profileError) {
        return {
          error: `Contraseña actualizada, pero no se pudo actualizar tu perfil: ${profileError.message}`,
        };
      }

      await refreshPerfil();
      return { error: null };
    },
    [refreshPerfil, session]
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setSession(null);
    setPerfil(null);
    setAuthError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        perfil,
        loading,
        authError,
        signInWithPhone,
        updateTemporaryPassword,
        signOut,
        refreshPerfil,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider');
  }
  return ctx;
}
