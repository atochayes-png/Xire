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
    const {
      empresa_id,
      nombre_comercial,
      razon_social,
      rfc,
      regimen_fiscal,
      codigo_postal,
      email,
    } = req.body;

    if (!empresa_id || !razon_social || !rfc || !regimen_fiscal || !codigo_postal) {
      return res.status(400).json({
        error: 'Faltan datos obligatorios: empresa_id, razon_social, rfc, regimen_fiscal y codigo_postal.',
      });
    }

    const userKey = process.env.FACTURAPI_USER_KEY || process.env.FACTURAPI_API_KEY;
    if (!userKey) {
      return res.status(500).json({ error: 'Falta la llave maestra de Facturapi en Vercel.' });
    }

    // 1. Verificar que la empresa exista en Supabase
    const { data: empresa, error: empError } = await supabase
      .from('empresas')
      .select('id, nombre, facturapi_org_id, facturapi_api_key')
      .eq('id', empresa_id)
      .single();

    if (empError || !empresa) {
      return res.status(404).json({ error: 'Empresa no encontrada en Supabase.' });
    }

    if (empresa.facturapi_org_id && empresa.facturapi_api_key) {
      return res.status(200).json({
        ok: true,
        mensaje: 'Esta empresa ya cuenta con una organización en Facturapi.',
        facturapi_org_id: empresa.facturapi_org_id,
      });
    }

    // 2. Crear la Organización hija en Facturapi
    const createOrgRes = await fetch(`${FACTURAPI_URL}/organizations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${userKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: nombre_comercial || empresa.nombre || razon_social,
      }),
    });

    const orgData = await createOrgRes.json();
    if (!createOrgRes.ok) {
      return res.status(createOrgRes.status).json({
        error: 'Error al crear la organización en Facturapi.',
        detalle: orgData,
      });
    }

    const orgId = orgData.id;

    // 3. Configurar los datos fiscales legales de esa organización
    const legalRes = await fetch(`${FACTURAPI_URL}/organizations/${orgId}/legal`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${userKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: String(nombre_comercial || razon_social).trim(),
        legal_name: String(razon_social).toUpperCase().trim(),
        tax_id: String(rfc).toUpperCase().trim(),
        tax_system: String(regimen_fiscal).trim(),
        address: {
          zip: String(codigo_postal).trim(),
        },
        email: email || undefined,
      }),
    });

    if (!legalRes.ok) {
      const legalErr = await legalRes.json();
      return res.status(legalRes.status).json({
        error: 'Organización creada, pero falló al guardar datos fiscales.',
        facturapi_org_id: orgId,
        detalle: legalErr,
      });
    }

    // 4. Obtener la API Key de pruebas (TEST) propia de esta organización hija
    const keyRes = await fetch(`${FACTURAPI_URL}/organizations/${orgId}/apikeys/test`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${userKey}`,
      },
    });

    let orgTestKey = null;
    if (keyRes.ok) {
      const keyData = await keyRes.json();
      orgTestKey = keyData.secret_key || keyData.key || keyData;
    }

    // 5. Guardar org_id, api_key y datos_fiscales en la tabla `empresas`
    await supabase
      .from('empresas')
      .update({
        facturapi_org_id: orgId,
        facturapi_api_key: typeof orgTestKey === 'string' ? orgTestKey : null,
        datos_fiscales: {
          razon_social: String(razon_social).toUpperCase().trim(),
          rfc: String(rfc).toUpperCase().trim(),
          regimen_fiscal: String(regimen_fiscal).trim(),
          codigo_postal: String(codigo_postal).trim(),
          email: email || null,
        },
      })
      .eq('id', empresa_id);

    return res.status(200).json({
      ok: true,
      facturapi_org_id: orgId,
      tiene_api_key: Boolean(orgTestKey),
      mensaje: 'Organización creada y vinculada a la empresa en Supabase.',
    });
  } catch (err) {
    console.error('[crear-organizacion-facturapi] Error:', err);
    return res.status(500).json({ error: 'Error interno al crear la organización fiscal.' });
  }
}
