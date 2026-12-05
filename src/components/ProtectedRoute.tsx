import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import type { RolUsuario } from '@/types/database';

interface ProtectedRouteProps {
  allowedRoles: RolUsuario[];
  children: ReactNode;
}

export function ProtectedRoute({
  allowedRoles,
  children,
}: ProtectedRouteProps) {
  const { session, perfil, loading } = useAuth();

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
          <span>Verificando sesión...</span>
        </div>
      </main>
    );
  }

  if (!session || !perfil) {
    return <Navigate to="/auth" replace />;
  }

  if (perfil.debe_cambiar_password) {
    return <Navigate to="/auth" replace />;
  }

  if (!allowedRoles.includes(perfil.rol)) {
    const fallbackRoute = perfil.rol === 'master' ? '/master' : '/panel';
    return <Navigate to={fallbackRoute} replace />;
  }

  return <>{children}</>;
}
