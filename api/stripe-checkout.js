import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const supabase = createClient(
  process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const {
      empresa_id,
      orden_id,
      titulo = 'Pago en XIRE',
      monto_mxn,
      success_url,
      cancel_url,
    } = req.body || {};

    if (!empresa_id || !monto_mxn || Number(monto_mxn) <= 0) {
      return res.status(400).json({ error: 'Faltan empresa_id o monto_mxn válido' });
    }

    // 1. Obtener datos de Stripe Connect de la empresa en Supabase
    const { data: empresa, error: dbError } = await supabase
      .from('empresas')
      .select('stripe_account_id, stripe_onboarding_completo, comision_xire_pct, nombre')
      .eq('id', empresa_id)
      .single();

    if (dbError || !empresa) {
      return res.status(404).json({ error: 'Empresa no encontrada en Supabase' });
    }

    if (!empresa.stripe_account_id || !empresa.stripe_onboarding_completo) {
      return res.status(400).json({ error: 'La empresa aún no completa su alta en Stripe Connect' });
    }

    // 2. Calcular monto en centavos (MXN) y comisión de XIRE
    const amountInCents = Math.round(Number(monto_mxn) * 100);
    const comisionPct = Number(empresa.comision_xire_pct ?? 1);
    const applicationFeeAmount = Math.round(amountInCents * (comisionPct / 100));

    // 3. Crear la sesión de Stripe Checkout en la cuenta conectada
    const origin = req.headers.origin || 'https://xire-vert.vercel.app';
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'mxn',
            product_data: {
              name: titulo,
              description: empresa.nombre ? `Cobro de ${empresa.nombre}` : undefined,
            },
            unit_amount: amountInCents,
          },
          quantity: 1,
        },
      ],
      payment_intent_data: {
        application_fee_amount: applicationFeeAmount,
        transfer_data: {
          destination: empresa.stripe_account_id,
        },
      },
      metadata: {
        empresa_id: String(empresa_id),
        ...(orden_id ? { orden_id: String(orden_id) } : {}),
      },
      success_url: success_url || `${origin}/?pago=exitoso`,
      cancel_url: cancel_url || `${origin}/?pago=cancelado`,
    });

    return res.status(200).json({ url: session.url, sessionId: session.id });
  } catch (err) {
    console.error('Error en stripe-checkout:', err);
    return res.status(500).json({ error: err.message || 'Error interno al crear la sesión de pago' });
  }
}
