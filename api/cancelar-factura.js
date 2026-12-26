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
    const { orden_id, motivo = '02' } = req.body;

    if (!orden_id) {
      return res.status(400).json({ error: 'Falta orden_id.' });
    }

    const motivosValidos = ['01', '02', '03', '04'];
    const motiveCode = motivosValidos.includes(String(motivo)) ? String(motivo) : '02';

    // 1. Buscar la orden y la llave propia de su empresa
    const { data: orden, error: ordenError } = await supabase
      .from('ordenes')
      .select('id, folio_ticket, facturapi_id, empresas(facturapi_api_key)')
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

    // 2. Cancelar la factura en Facturapi
    const response = await fetch(
      `${FACTURAPI_URL}/invoices/${orden.facturapi_id}?motive=${motiveCode}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${facturapiKey}`,
        },
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return res.status(response.status).json({
        error: 'No se pudo cancelar la factura en Facturapi.',
        detalle: data,
      });
    }

    // 3. Liberar la orden en Supabase para permitir refacturar si se necesita
    await supabase
      .from('ordenes')
      .update({
        facturado: false,
        estatus_factura: 'cancelada',
        facturapi_id: null,
        factura_uuid: null,
        factura_pdf_url: null,
        factura_xml_url: null,
      })
      .eq('id', orden_id);

    return res.status(200).json({
      ok: true,
      mensaje: `Factura ${orden.folio_ticket || orden.id} cancelada correctamente.`,
      detalle: data,
    });
  } catch (err) {
    console.error('[cancelar-factura] Error interno:', err);
    return res.status(500).json({ error: 'Error interno al cancelar la factura.' });
  }
}
