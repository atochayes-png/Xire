import { LayoutDashboard, LogOut } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { formatearCelularMX } from '@/lib/phone';

export function PanelPage() {
  const { perfil, signOut } = useAuth();

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-slate-900">
            <LayoutDashboard className="h-6 w-6 text-sky-600" />
            <h1 className="text-xl font-semibold">Panel Operativo</h1>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Salir
          </button>
        </div>
        <p className="mt-3 text-sm text-slate-600">
          Esqueleto base del panel dinámico para Dueño, Admin, Operativo y
          Contador.
        </p>
        {perfil && (
          <div className="mt-4 rounded-xl bg-slate-100 p-3.5 text-xs text-slate-700">
            <p>
              <span className="font-semibold">Usuario:</span> {perfil.nombre}
            </p>
            <p className="mt-1">
              <span className="font-semibold">Rol:</span> {perfil.rol} ·{' '}
              <span className="font-semibold">Celular:</span>{' '}
              {formatearCelularMX(perfil.celular)}
            </p>
          </div>
        )}
      </section>
    </main>
  );
}
