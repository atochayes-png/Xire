import { Store } from 'lucide-react';
import { useParams } from 'react-router-dom';

export function PublicoPage() {
  const { slug } = useParams<{ slug: string }>();

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3 text-slate-900">
          <Store className="h-6 w-6 text-sky-600" />
          <h1 className="text-xl font-semibold">Portal Público</h1>
        </div>
        <p className="mt-3 text-sm text-slate-600">
          Esqueleto base para el enlace público del cliente final.
        </p>
        <p className="mt-4 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
          Empresa (slug): <span className="font-mono font-medium">{slug}</span>
        </p>
      </section>
    </main>
  );
}
