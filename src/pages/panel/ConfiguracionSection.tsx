import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Landmark,
  Loader2,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { leerJsonObjeto } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Empresa, Json, PerfilUsuario } from '@/types/database';

interface ConfiguracionSectionProps {
  empresa: Empresa;
  perfil: PerfilUsuario;
  onRefreshData: () => Promise<void>;
}

const REGIMENES_FISCALES_MX = [
  '626 - Régimen Simplificado de Confianza (RESICO)',
  '612 - Personas Físicas con Actividades Empresariales y Profesionales',
  '601 - General de Ley Personas Morales',
  '625 - Actividades Empresariales con ingresos a través de Plataformas Tecnológicas',
  '621 - Incorporación Fiscal',
  'Otro',
];

export function ConfiguracionSection({
  empresa,
  perfil,
  onRefreshData,
}: ConfiguracionSectionProps) {
  const esDueno = perfil.rol === 'dueno';

  const [banco, setBanco] = useState('');
  const [clabe, setClabe] = useState('');
  const [titular, setTitular] = useState('');

  const [rfc, setRfc] = useState('');
  const [razonSocial, setRazonSocial] = useState('');
  const [regimen, setRegimen] = useState('');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const cobro = leerJsonObjeto(empresa.datos_cobro);
    const fiscales = leerJsonObjeto(empresa.datos_fiscales);

    setBanco(cobro.banco ?? '');
    setClabe(cobro.clabe ?? '');
    setTitular(cobro.titular ?? '');

    setRfc(fiscales.rfc ?? '');
    setRazonSocial(fiscales.razon_social ?? '');
    setRegimen(fiscales.regimen ?? '');
  }, [empresa]);

  async function handleSaveConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!esDueno) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanClabe = clabe.replace(/\D/g, '');
    if (cleanClabe.length > 0 && cleanClabe.length !== 18) {
      setErrorMsg('La CLABE interbancaria debe tener exactamente 18 dígitos.');
      return;
    }

    const cleanRfc = rfc.trim().toUpperCase();
    if (cleanRfc.length > 0 && (cleanRfc.length < 12 || cleanRfc.length > 13)) {
      setErrorMsg('El RFC debe tener 12 caracteres (moral) o 13 (física).');
      return;
    }

    const existingCobro = leerJsonObjeto(empresa.datos_cobro);
    const existingFiscales = leerJsonObjeto(empresa.datos_fiscales);

    const nextDatosCobro: Json = {
      ...existingCobro,
      banco: banco.trim(),
      clabe: cleanClabe,
      titular: titular.trim(),
    };

    const nextDatosFiscales: Json = {
      ...existingFiscales,
      rfc: cleanRfc,
      razon_social: razonSocial.trim(),
      regimen: regimen.trim(),
    };

    setSaving(true);

    const { error } = await supabase
      .from('empresas')
      .update({
        datos_cobro: nextDatosCobro,
        datos_fiscales: nextDatosFiscales,
      })
      .eq('id', empresa.id);

    if (error) {
      setErrorMsg(`No se pudo guardar la configuración: ${error.message}`);
      setSaving(false);
      return;
    }

    await onRefreshData();
    setSaving(false);
    setSuccessMsg('Datos de cobro y fiscales actualizados correctamente.');
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900">
          Configuración de Empresa
        </h2>
        <p className="text-sm text-slate-500">
          Administra los datos bancarios para cobros por transferencia y tu información fiscal.
        </p>
      </div>

      {!esDueno && (
        <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-800">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Estás viendo la configuración en modo lectura. Solo el dueño puede modificar estos datos.
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSaveConfig} className="grid gap-6 lg:grid-cols-2">
        {/* Datos de cobro */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Landmark className="h-4 w-4 text-sky-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Datos de cobro (Transferencias)
              </h3>
              <p className="text-xs text-slate-500">
                Cuenta destino para pagos de tus clientes por SPEI.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Banco o institución
            </label>
            <input
              type="text"
              disabled={!esDueno}
              value={banco}
              onChange={(e) => setBanco(e.target.value)}
              placeholder="Ej. BBVA, Santander, NU, Mercado Pago"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              CLABE interbancaria (18 dígitos)
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={18}
              disabled={!esDueno}
              value={clabe}
              onChange={(e) => setClabe(e.target.value.replace(/\D/g, ''))}
              placeholder="012180001234567890"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Nombre del titular
            </label>
            <input
              type="text"
              disabled={!esDueno}
              value={titular}
              onChange={(e) => setTitular(e.target.value)}
              placeholder="Nombre completo o razón social titular"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>
        </section>

        {/* Datos fiscales */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Building2 className="h-4 w-4 text-sky-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Datos fiscales (SAT)
              </h3>
              <p className="text-xs text-slate-500">
                Información fiscal de {empresa.nombre}.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              RFC
            </label>
            <input
              type="text"
              maxLength={13}
              disabled={!esDueno}
              value={rfc}
              onChange={(e) => setRfc(e.target.value.toUpperCase())}
              placeholder="XAXX010101000"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm uppercase text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Razón social
            </label>
            <input
              type="text"
              disabled={!esDueno}
              value={razonSocial}
              onChange={(e) => setRazonSocial(e.target.value)}
              placeholder="Ej. Taquería El Sol S.A. de C.V."
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Régimen fiscal
            </label>
            <input
              type="text"
              list="xire-regimenes-sat"
              disabled={!esDueno}
              value={regimen}
              onChange={(e) => setRegimen(e.target.value)}
              placeholder="Ej. 626 - RESICO"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-50 disabled:text-slate-500"
            />
            <datalist id="xire-regimenes-sat">
              {REGIMENES_FISCALES_MX.map((reg) => (
                <option key={reg} value={reg} />
              ))}
            </datalist>
          </div>
        </section>

        {esDueno && (
          <div className="flex justify-end lg:col-span-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Guardando cambios...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  Guardar configuración
                </>
              )}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
