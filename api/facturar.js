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
    const { orden_id, cliente } = req.body;

    if (!orden_id || !cliente) {
      return res.status(400).json({ error: 'Faltan orden_id o datos del cliente.' });
    }

    // 1. Buscar la orden y su empresa en Supabase
    const { data: orden, error: ordenError } = await supabase
      .from('ordenes')
      .select('*, empresas(id, nombre, facturapi_api_key)')
      .eq('id', orden_id)
      .single();

    if (ordenError || !orden) {
      return res.status(404).json({ error: 'Orden no encontrada.' });
    }

    if (orden.estatus_pago !== 'pagado') {
      return res.status(400).json({ error: 'Solo se pueden facturar órdenes con estatus_pago = pagado.' });
    }

    if (orden.facturado && orden.facturapi_id) {
      return res.status(200).json({
        mensaje: 'Esta orden ya fue facturada.',
        facturapi_id: orden.facturapi_id,
        uuid: orden.factura_uuid,
        pdf_url: orden.factura_pdf_url,
        xml_url: orden.factura_xml_url,
      });
    }

    const montoTotal = Number(orden.total || 0);
    if (montoTotal <= 0) {
      return res.status(400).json({ error: 'El total de la orden debe ser mayor a 0.' });
    }

    // Aislamiento fiscal: solo se factura usando la llave propia de la empresa
    const facturapiKey = orden.empresas?.facturapi_api_key;

    if (!facturapiKey) {
      return res.status(400).json({
        error: 'Este negocio aún no ha configurado sus datos fiscales para facturar.',
      });
    }

    // 2. Mapear forma de pago según lo guardado en ordenes.metodo_pago
    const metodo = String(orden.metodo_pago || '').toLowerCase();
    let paymentForm = '04'; // Tarjeta de crédito por defecto
    if (metodo.includes('efectivo')) paymentForm = '01';
    else if (metodo.includes('transferencia')) paymentForm = '03';
    else if (metodo.includes('debito') || metodo.includes('débito')) paymentForm = '28';

   // 3. Desglosar productos reales si existen en la orden; si no, usar concepto genérico
    const rawItems = Array.isArray(orden.items)
      ? orden.items
      : Array.isArray(orden.detalles)
      ? orden.detalles
      : [];

    const invoiceItems =
      rawItems.length > 0
        ? rawItems.map((item) => {
            const cantidad = Number(item.cantidad || item.quantity || 1);
            const precioUnitario = Number(
              item.precio_unitario ?? item.precio ?? item.price ?? 0
            );
            const ivaRate =
              typeof item.iva_rate === 'number' ? item.iva_rate : 0.16;

            return {
              quantity: cantidad > 0 ? cantidad : 1,
              product: {
                description: String(
                  item.nombre || item.descripcion || item.description || `Producto ${folio}`
                ).trim(),
                product_key: String(item.clave_prod_serv || '01010101').trim(),
                price: precioUnitario > 0 ? precioUnitario : montoTotal,
                tax_included: true,
                taxes: [
                  {
                    type: 'IVA',
                    rate: ivaRate,
                  },
                ],
              },
            };
          })
        : [
            {
              quantity: 1,
              product: {
                description: `Consumo / Pedido ${folio}`,
                product_key: '01010101',
                price: montoTotal,
                tax_included: true,
                taxes: [
                  {
                    type: 'IVA',
                    rate: 0.16,
                  },
                ],
              },
            },
          ];

    const invoicePayload = {
      customer: {
        legal_name: String(cliente.razon_social || '').toUpperCase().trim(),
        tax_id: String(cliente.rfc || '').toUpperCase().trim(),
        tax_system: String(cliente.regimen_fiscal || '616'),
        email: cliente.email || undefined,
        address: {
          zip: String(cliente.codigo_postal || '').trim(),
        },
      },
      items: invoiceItems,
      use: cliente.uso_cfdi || 'S01',
      payment_form: paymentForm,
      payment_method: 'PUE',
    };

    // 4. Llamar a Facturapi (Test Mode según la API Key)
    const response = await fetch(`${FACTURAPI_URL}/invoices`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${facturapiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(invoicePayload),
    });

    const data = await response.json();

    if (!response.ok) {
      await supabase
        .from('ordenes')
        .update({ estatus_factura: 'error' })
        .eq('id', orden_id);

      return res.status(response.status).json({
        error: 'Error al timbrar en Facturapi',
        detalle: data,
      });
    }

    const pdfUrl = `${FACTURAPI_URL}/invoices/${data.id}/pdf`;
    const xmlUrl = `${FACTURAPI_URL}/invoices/${data.id}/xml`;

    // 5. Guardar resultado en Supabase (actualizando tu columna `facturado`)
    await supabase
      .from('ordenes')
      .update({
        facturado: true,
        estatus_factura: 'timbrada',
        facturapi_id: data.id,
        factura_uuid: data.uuid,
        factura_pdf_url: pdfUrl,
        factura_xml_url: xmlUrl,
      })
      .eq('id', orden_id);

    return res.status(200).json({
      ok: true,
      facturapi_id: data.id,
      uuid: data.uuid,
      pdf_url: pdfUrl,
      xml_url: xmlUrl,
    });
  } catch (err) {
    console.error('[facturar] Error interno:', err);
    return res.status(500).json({ error: 'Error interno al procesar la factura.' });
  }
}
