import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  MessageCircle,
  Phone,
  Plus,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { extraerDiezDigitosMX, formatearCelularMX } from '@/lib/phone';
import { supabase } from '@/lib/supabase';
import type { Empresa, PerfilUsuario } from '@/types/database';
import { ROL_LABELS } from './types';

interface EquipoSectionProps {
  empresa: Empresa;
  perfil: PerfilUsuario;
  equipo: PerfilUsuario[];
  onRefreshData: () => Promise<void>;
}

type RolEmpleado = 'admin' | 'operativo' | 'contador';

interface AltaEmpleadoResumen {
  nombre: string;
  celular: string;
  rol: RolEmpleado;
  passwordTemporal: string;
}

const ROLES_EMPLEADO: { id: RolEmpleado; label: string; desc: string }[] = [
  {
    id: 'operativo',
    label: 'Operativo',
    desc: 'POS, órdenes y catálogo del día a día.',
  },
  {
    id: 'admin',
    label: 'Administrador',
    desc: 'Órdenes, catálogo, finanzas y supervisión general.',
  },
  {
    id: 'contador',
    label: 'Contador',
    desc: 'Finanzas, deducibles, consulta de órdenes y datos fiscales.',
  },
];

function construirMensajeWhatsAppEmpleado(
  resumen: AltaEmpleadoResumen,
  empresaNombre: string,
  origin: string
): string {
  return [
    `¡Hola ${resumen.nombre}! Ya tienes acceso al equipo de *${empresaNombre}* en XIRE 2.0.`,
    '',
    `👤 *Rol:* ${ROL_LABELS[resumen.rol]}`,
    `📱 *Celular:* ${resumen.celular}`,
    `🔑 *Contraseña temporal:* ${resumen.passwordTemporal}`,
    '',
    `Ingresa en ${origin}/auth para cambiar tu contraseña al entrar.`,
  ].join('\n');
}

export function EquipoSection({
  empresa,
  perfil,
  equipo,
  onRefreshData,
}: EquipoSectionProps) {
  const esDueno = perfil.rol === 'dueno';

  const [modalOpen, setModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [nombre, setNombre] = useState('');
  const [celular, setCelular] = useState('');
  const [rol, setRol] = useState<RolEmpleado>('operativo');
  const [altaResumen, setAltaResumen] = useState<AltaEmpleadoResumen | null>(null);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);

  const cleanCelPreview = extraerDiezDigitosMX(celular);
  const passwordPreview = cleanCelPreview
    ? `XIRE${cleanCelPreview.slice(-4)}`
    : 'XIRE + últimos 4 dígitos';

  function openNewModal() {
    setFormError(null);
    setAltaResumen(null);
    setCopiedWhatsApp(false);
    setNombre('');
    setCelular('');
    setRol('operativo');
    setModalOpen(true);
  }

  function closeModal() {
    if (creating) return;
    setModalOpen(false);
    setFormError(null);
    setAltaResumen(null);
  }

  async function handleCreateEmpleado(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!esDueno) return;
    setFormError(null);

    const cleanNombre = nombre.trim();
    const cleanCelular =
      extraerDiezDigitosMX(celular) ?? celular.replace(/\D/g, '');

    if (!cleanNombre) {
      setFormError('El nombre completo del empleado es obligatorio.');
      return;
    }

    if (!/^\d{10}$/.test(cleanCelular)) {
      setFormError(
        'Ingresa un número celular válido de exactamente 10 dígitos.'
      );
      return;
    }

    setCreating(true);

    const passwordTemporal = `XIRE${cleanCelular.slice(-4)}`;

    const { error: rpcError } = await supabase.rpc('crear_empleado_empresa', {
      p_nombre: cleanNombre,
      p_celular: cleanCelular,
      p_rol: rol,
    });

    if (rpcError) {
      setFormError(rpcError.message);
      setCreating(false);
      return;
    }

    await onRefreshData();
    setAltaResumen({
      nombre: cleanNombre,
      celular: cleanCelular,
      rol,
      passwordTemporal,
    });
    setCreating(false);
  }

  async function handleToggleActivo(miembro: PerfilUsuario) {
    if (!esDueno || miembro.id === perfil.id) return;
    setTogglingId(miembro.id);
    setErrorMsg(null);

    const { error } = await supabase
      .from('perfiles_usuarios')
      .update({ activo: !miembro.activo })
      .eq('id', miembro.id)
      .eq('empresa_id', empresa.id);

    if (error) {
      setErrorMsg(`No se pudo actualizar a ${miembro.nombre}: ${error.message}`);
    } else {
      await onRefreshData();
    }

    setTogglingId(null);
  }

  async function handleCopyWhatsApp() {
    if (!altaResumen) return;
    const text = construirMensajeWhatsAppEmpleado(
      altaResumen,
      empresa.nombre,
      window.location.origin
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhatsApp(true);
      setTimeout(() => setCopiedWhatsApp(false), 2500);
    } catch {
      setFormError('No se pudo copiar automáticamente al portapapeles.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Equipo de Trabajo
          </h2>
          <p className="text-sm text-slate-500">
            Gestiona los accesos de tu personal en{' '}
            <span className="font-medium text-slate-700">{empresa.nombre}</span>.
          </p>
        </div>

        {esDueno && (
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            Agregar empleado
          </button>
        )}
      </div>

      {!esDueno && (
        <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-800">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Solo el dueño de la empresa puede dar de alta o suspender cuentas del equipo.
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {equipo.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-14 text-center shadow-xs">
          <Users className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-medium text-slate-700">
            Sin integrantes registrados
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3">Nombre</th>
                  <th className="px-5 py-3">Celular</th>
                  <th className="px-5 py-3">Rol</th>
                  <th className="px-5 py-3">Contraseña</th>
                  <th className="px-5 py-3">Estado</th>
                  {esDueno && <th className="px-5 py-3 text-right">Acceso</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {equipo.map((miembro) => {
                  const isSelf = miembro.id === perfil.id;
                  return (
                    <tr key={miembro.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {miembro.nombre}
                          {isSelf && (
                            <span className="ml-2 rounded-md bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">
                              Tú
                            </span>
                          )}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-slate-700">
                        {formatearCelularMX(miembro.celular)}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                          {ROL_LABELS[miembro.rol] ?? miembro.rol}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        {miembro.debe_cambiar_password ? (
                          <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-700">
                            Temporal pendiente
                          </span>
                        ) : (
                          <span className="text-slate-500">Actualizada</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {miembro.activo ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Activo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                            <XCircle className="h-3.5 w-3.5" />
                            Inactivo
                          </span>
                        )}
                      </td>
                      {esDueno && (
                        <td className="px-5 py-3.5 text-right">
                          {isSelf ? (
                            <span className="text-xs text-slate-400">
                              Cuenta actual
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={togglingId === miembro.id}
                              onClick={() => void handleToggleActivo(miembro)}
                              className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                            >
                              {togglingId === miembro.id
                                ? 'Guardando...'
                                : miembro.activo
                                  ? 'Suspender'
                                  : 'Reactivar'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Alta Empleado */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4">
          <div className="my-8 w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {altaResumen ? 'Empleado registrado' : 'Dar de alta empleado'}
                </h3>
                <p className="text-xs text-slate-500">
                  {altaResumen
                    ? 'Comparte las credenciales de acceso con tu colaborador.'
                    : 'Se creará sin cerrar tu sesión actual.'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={creating}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {altaResumen ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
                  <div className="mb-2.5 flex items-center gap-2 font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Cuenta lista para primer ingreso</span>
                  </div>
                  <dl className="space-y-1.5 text-slate-700">
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Nombre:</dt>
                      <dd className="font-semibold text-slate-900">
                        {altaResumen.nombre}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Rol:</dt>
                      <dd className="font-semibold text-slate-900">
                        {ROL_LABELS[altaResumen.rol]}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Celular:</dt>
                      <dd className="font-mono font-semibold text-slate-900">
                        {altaResumen.celular}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Contraseña temporal:</dt>
                      <dd className="font-mono font-bold text-slate-900">
                        {altaResumen.passwordTemporal}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyWhatsApp()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      {copiedWhatsApp ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copiar mensaje
                        </>
                      )}
                    </button>

                    <a
                      href={`https://wa.me/52${altaResumen.celular}?text=${encodeURIComponent(
                        construirMensajeWhatsAppEmpleado(
                          altaResumen,
                          empresa.nombre,
                          window.location.origin
                        )
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp
                    </a>
                  </div>

                  <button
                    type="button"
                    onClick={closeModal}
                    className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateEmpleado} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Nombre completo *
                  </label>
                  <input
                    type="text"
                    required
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    placeholder="Ej. Ana López"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Celular (10 dígitos) *
                  </label>
                  <div className="relative mt-1">
                    <Phone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="tel"
                      inputMode="numeric"
                      required
                      value={celular}
                      onChange={(e) => setCelular(e.target.value)}
                      placeholder="9991234567"
                      className="w-full rounded-xl border border-slate-300 py-2 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Rol dentro de la empresa *
                  </label>
                  <div className="mt-1.5 space-y-2">
                    {ROLES_EMPLEADO.map((item) => (
                      <label
                        key={item.id}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                          rol === item.id
                            ? 'border-sky-500 bg-sky-50/50'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name="rol-empleado"
                          value={item.id}
                          checked={rol === item.id}
                          onChange={() => setRol(item.id)}
                          className="mt-0.5 text-sky-600 focus:ring-sky-500"
                        />
                        <div>
                          <p className="text-xs font-semibold text-slate-900">
                            {item.label}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {item.desc}
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                  <KeyRound className="h-4 w-4 shrink-0 text-sky-600" />
                  <span>
                    Contraseña temporal automática:{' '}
                    <strong className="font-mono text-slate-900">
                      {passwordPreview}
                    </strong>{' '}
                    (se le pedirá cambiarla al ingresar).
                  </span>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={closeModal}
                    disabled={creating}
                    className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {creating ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Creando cuenta...
                      </>
                    ) : (
                      'Crear empleado'
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
