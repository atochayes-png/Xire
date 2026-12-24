import { useState, useEffect } from 'react';
import { supabase } from '../supabaseClient'; // Ajusta la ruta si tu cliente de Supabase está en otro archivo

const REGIMENES = [
  { codigo: '601', label: '601 - General de Ley Personas Morales' },
  { codigo: '612', label: '612 - Personas Físicas con Actividades Empresariales y Profesionales' },
  { codigo: '626', label: '626 - Régimen Simplificado de Confianza (RESICO)' },
  { codigo: '605', label: '605 - Sueldos y Salarios e Ingresos Asimilados' },
  { codigo: '621', label: '621 - Incorporación Fiscal' },
];

export default function ConfiguracionFiscal({ empresaId }) {
  const [form, setForm] = useState({
    nombre_comercial: '',
    razon_social: '',
    rfc: '',
    regimen_fiscal: '601',
    codigo_postal: '',
    email: '',
  });
  const [estado, setEstado] = useState({
    cargando: true,
    guardando: false,
    orgId: null,
    mensaje: '',
    error: '',
  });

  useEffect(() => {
    if (!empresaId) return;
    const cargarDatos = async () => {
      const { data } = await supabase
        .from('empresas')
        .select('nombre, facturapi_org_id, datos_fiscales')
        .eq('id', empresaId)
        .single();

      if (data) {
        setForm({
          nombre_comercial: data.nombre || '',
          razon_social: data.datos_fiscales?.razon_social || '',
          rfc: data.datos_fiscales?.rfc || '',
          regimen_fiscal: data.datos_fiscales?.regimen_fiscal || '601',
          codigo_postal: data.datos_fiscales?.codigo_postal || '',
          email: data.datos_fiscales?.email || '',
        });
        setEstado((prev) => ({ ...prev, orgId: data.facturapi_org_id || null, cargando: false }));
      } else {
        setEstado((prev) => ({ ...prev, cargando: false }));
      }
    };
    cargarDatos();
  }, [empresaId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setEstado((prev) => ({ ...prev, guardando: true, mensaje: '', error: '' }));

    try {
      const res = await fetch('/api/crear-organizacion-facturapi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empresa_id: empresaId, ...form }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo activar la facturación.');

      setEstado((prev) => ({
        ...prev,
        guardando: false,
        orgId: data.facturapi_org_id,
        mensaje: data.mensaje || 'Facturación activada correctamente.',
      }));
    } catch (err) {
      setEstado((prev) => ({
        ...prev,
        guardando: false,
        error: err.message,
      }));
    }
  };

  if (estado.cargando) {
    return <p className="text-sm text-gray-500">Cargando configuración fiscal...</p>;
  }

  return (
    <div className="max-w-xl rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-gray-900">Configuración Fiscal (CFDI 4.0)</h2>
      <p className="mt-1 text-sm text-gray-500">
        Registra los datos fiscales de tu negocio para emitir facturas con tu propio RFC.
      </p>

      {estado.orgId && (
        <div className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-800">
          <strong>Facturación activa.</strong> Organización ID: <code>{estado.orgId}</code>
        </div>
      )}

      {estado.error && (
        <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{estado.error}</div>
      )}

      {estado.mensaje && (
        <div className="mt-4 rounded-lg bg-blue-50 p-3 text-sm text-blue-700">{estado.mensaje}</div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700">Nombre comercial</label>
          <input
            type="text"
            required
            value={form.nombre_comercial}
            onChange={(e) => setForm({ ...form, nombre_comercial: e.target.value })}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700">Razón social (sin régimen societario)</label>
          <input
            type="text"
            required
            value={form.razon_social}
            onChange={(e) => setForm({ ...form, razon_social: e.target.value.toUpperCase() })}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm uppercase"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-gray-700">RFC</label>
            <input
              type="text"
              required
              maxLength={13}
              value={form.rfc}
              onChange={(e) => setForm({ ...form, rfc: e.target.value.toUpperCase() })}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm uppercase"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">Código Postal</label>
            <input
              type="text"
              required
              maxLength={5}
              value={form.codigo_postal}
              onChange={(e) => setForm({ ...form, codigo_postal: e.target.value })}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700">Régimen Fiscal</label>
          <select
            value={form.regimen_fiscal}
            onChange={(e) => setForm({ ...form, regimen_fiscal: e.target.value })}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          >
            {REGIMENES.map((r) => (
              <option key={r.codigo} value={r.codigo}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700">Correo electrónico</label>
          <input
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={estado.guardando || Boolean(estado.orgId)}
          className="w-full rounded-lg bg-black px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {estado.guardando
            ? 'Activando...'
            : estado.orgId
              ? 'Facturación ya activada'
              : 'Activar facturación'}
        </button>
      </form>
    </div>
  );
}
