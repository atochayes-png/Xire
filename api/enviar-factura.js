import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const FACTURAPI_URL = 'https://www.facturapi.io/v2';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const { orden_id, email } = req.body;

    if (!orden_id || !email) {
      return res.status(400).json({ error: 'Faltan orden_id o el correo electrónico.' });
    }

    // 1. Buscar la orden y la llave propia de su empresa
    const { data: orden, error: ordenError } = await supabase
      .from('ordenes')
      .select('id, facturapi_id, empresas(facturapi_api_key)')
      .eq('id', orden_id)
      .single();

    if (ordenError || !orden) {
      return res.status(404).json({ error: 'Orden no encontrada.' });
    }

    if (!orden.facturapi_id) {
      return res.status(400).json({ error: 'Esta orden no tiene una factura timbrada.' });
    }

    const facturapiKey = orden.empresas?.facturapi_api_key;
    if (!facturapiKey) {
      return res.status(400).json({ error: 'El negocio no tiene configurada su llave de Facturapi.' });
    }

    // 2. Enviar el PDF y XML por correo usando Facturapi
    const response = await fetch(
      `${FACTURAPI_URL}/invoices/${orden.facturapi_id}/email`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${facturapiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: String(email).trim() }),
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return res.status(response.status).json({
        error: 'No se pudo enviar la factura por correo.',
        detalle: data,
      });
    }

    return res.status(200).json({
      ok: true,
      mensaje: `Factura enviada correctamente a ${email}.`,
    });
  } catch (err) {
    console.error('[enviar-factura] Error interno:', err);
    return res.status(500).json({ error: 'Error interno al enviar la factura.' });
  }
}
