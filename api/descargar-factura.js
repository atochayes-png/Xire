import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const FACTURAPI_URL = 'https://www.facturapi.io/v2';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const { orden_id, formato } = req.query;

    if (!orden_id || !['pdf', 'xml'].includes(String(formato))) {
      return res.status(400).json({ error: 'Parámetros inválidos. Usa orden_id y formato=pdf|xml.' });
    }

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

    // 2. Pedir el archivo (PDF o XML) a Facturapi
    const response = await fetch(
      `${FACTURAPI_URL}/invoices/${orden.facturapi_id}/${formato}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${facturapiKey}`,
        },
      }
    );

    if (!response.ok) {
      const detalle = await response.text().catch(() => '');
      return res.status(response.status).json({
        error: `No se pudo descargar el ${String(formato).toUpperCase()} de Facturapi.`,
        detalle,
      });
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const folio = orden.folio_ticket || orden.id;
    const contentType = formato === 'pdf' ? 'application/pdf' : 'application/xml';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="Factura-${folio}.${formato}"`);
    return res.status(200).send(buffer);
  } catch (err) {
    console.error('[descargar-factura] Error interno:', err);
    return res.status(500).json({ error: 'Error interno al descargar la factura.' });
  }
}
