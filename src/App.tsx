import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { AuthPage } from '@/pages/auth';
import { MasterPage } from '@/pages/master';
import { PanelPage } from '@/pages/panel';
import { PublicoPage } from '@/pages/publico';

function RootRedirect() {
  const { session, perfil, loading } = useAuth();

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-6 w-6 animate-spin text-sky-600" />
      </main>
    );
  }

  if (!session || !perfil || perfil.debe_cambiar_password) {
    return <Navigate to="/auth" replace />;
  }

  return (
    <Navigate to={perfil.rol === 'master' ? '/master' : '/panel'} replace />
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route
            path="/master"
            element={
              <ProtectedRoute allowedRoles={['master']}>
                <MasterPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/panel"
            element={
              <ProtectedRoute
                allowedRoles={['dueno', 'admin', 'operativo', 'contador']}
              >
                <PanelPage />
              </ProtectedRoute>
            }
          />
          <Route path="/negocio/:slug" element={<PublicoPage />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
