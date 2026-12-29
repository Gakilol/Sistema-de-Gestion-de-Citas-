import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { verifyPayPalWebhookSignature } from '@/lib/subscriptions/paypal';
import { activatePaidPlanForBusiness } from '@/lib/subscriptions/entitlements';

export async function POST(req: NextRequest) {
  let event: any;
  try {
    event = await req.json();
  } catch {
    return NextResponse.json({ error: 'Payload inválido' }, { status: 400 });
  }

  const valid = await verifyPayPalWebhookSignature(req.headers, event);
  if (!valid) {
    return NextResponse.json({ error: 'Firma de webhook inválida' }, { status: 401 });
  }

  const eventType = String(event?.event_type || '');
  const resource = event?.resource || {};

  try {
    if (eventType === 'PAYMENT.CAPTURE.COMPLETED') {
      const orderId = resource?.supplementary_data?.related_ids?.order_id || resource?.id;
      if (orderId) {
        const pago = await prisma.pagoSuscripcion.findFirst({
          where: { externalOrderId: orderId },
        });
        if (pago && pago.estado !== 'APROBADO') {
          const plan = pago.planSolicitado === 'PRO_ANUAL' ? 'PRO_ANUAL' : 'PRO_MENSUAL';
          await prisma.pagoSuscripcion.update({
            where: { id: pago.id },
            data: { estado: 'APROBADO', aprobadoAt: new Date() },
          });
          await activatePaidPlanForBusiness({
            negocioId: pago.negocioId,
            plan,
            proveedor: 'PAYPAL',
          });
        }
      }
    } else if (
      eventType === 'BILLING.SUBSCRIPTION.ACTIVATED' ||
      eventType === 'PAYMENT.SALE.COMPLETED'
    ) {
      const subId = resource?.billing_agreement_id || resource?.id;
      let negocioId: string | null = null;
      let plan: 'PRO_MENSUAL' | 'PRO_ANUAL' = 'PRO_MENSUAL';

      if (resource?.custom_id) {
        try {
          const parsed = JSON.parse(resource.custom_id);
          negocioId = parsed.negocioId || null;
          if (parsed.plan === 'PRO_ANUAL') plan = 'PRO_ANUAL';
        } catch {}
      }

      if (!negocioId && subId) {
        const pago = await prisma.pagoSuscripcion.findFirst({
          where: { externalOrderId: subId },
        });
        if (pago) {
          negocioId = pago.negocioId;
          plan = pago.planSolicitado === 'PRO_ANUAL' ? 'PRO_ANUAL' : 'PRO_MENSUAL';
        }
      }

      if (negocioId) {
        await activatePaidPlanForBusiness({
          negocioId,
          plan,
          proveedor: 'PAYPAL',
          paypalSubscriptionId: subId || undefined,
        });
      }
    } else if (eventType === 'BILLING.SUBSCRIPTION.CANCELLED') {
      const subId = resource?.id;
      if (subId) {
        await prisma.suscripcionNegocio.updateMany({
          where: { paypalSubscriptionId: subId },
          data: { estado: 'CANCELADA', cancelAtPeriodEnd: true },
        });
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('[PAYPAL_WEBHOOK_ERROR]', error);
    return NextResponse.json({ error: 'Error procesando webhook' }, { status: 500 });
  }
}
