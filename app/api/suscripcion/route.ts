import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireTenantContext } from '@/lib/auth-helpers';
import { PLAN_DEFINITIONS } from '@/lib/subscriptions/plans';
import {
  ensureBusinessSubscriptionRecord,
  getBusinessSubscriptionOverview,
} from '@/lib/subscriptions/entitlements';
import {
  createPayPalOrder,
  createPayPalSubscription,
  getPayPalSubscriptionPlanId,
  isPayPalConfigured,
} from '@/lib/subscriptions/paypal';
import { getClientIp, logAudit } from '@/lib/audit/audit-logger';

const CheckoutSchema = z.object({
  plan: z.enum(['PRO_MENSUAL', 'PRO_ANUAL']),
  modo: z.enum(['PAYPAL_ORDER', 'PAYPAL_SUBSCRIPTION', 'MANUAL_REQUEST']).default('PAYPAL_ORDER'),
  comprobanteNota: z.string().max(500).trim().optional(),
});

export async function GET(req: NextRequest) {
  const ctx = requireTenantContext(req);
  if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const [overview, pagos, negocio] = await Promise.all([
    getBusinessSubscriptionOverview(ctx.negocioId),
    prisma.pagoSuscripcion.findMany({
      where: { negocioId: ctx.negocioId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        planSolicitado: true,
        proveedor: true,
        estado: true,
        montoCentavos: true,
        moneda: true,
        referencia: true,
        createdAt: true,
        aprobadoAt: true,
      },
    }),
    prisma.negocio.findUnique({
      where: { id: ctx.negocioId },
      select: { id: true, nombre: true, esFundador: true },
    }),
  ]);

  return NextResponse.json({
    negocio,
    overview,
    pagos,
    planes: [
      PLAN_DEFINITIONS.FREE,
      PLAN_DEFINITIONS.PRO_MENSUAL,
      PLAN_DEFINITIONS.PRO_ANUAL,
    ],
    billing: {
      paypalConfigured: isPayPalConfigured(),
      paypalRecurringMonthlyReady: Boolean(getPayPalSubscriptionPlanId('PRO_MENSUAL')),
      paypalRecurringAnnualReady: Boolean(getPayPalSubscriptionPlanId('PRO_ANUAL')),
      supportWhatsapp: process.env.NEXT_PUBLIC_BILLING_WHATSAPP?.trim() || null,
      paypalMeUrl: process.env.NEXT_PUBLIC_PAYPAL_ME_URL?.trim() || null,
    },
    canManageBilling: ctx.userRole === 'ADMIN' || ctx.userRole === 'TECH_SUPPORT',
  });
}

export async function POST(req: NextRequest) {
  const ctx = requireTenantContext(req);
  if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (ctx.userRole !== 'ADMIN' && ctx.userRole !== 'TECH_SUPPORT') {
    return NextResponse.json(
      { error: 'Solo el dueño o administrador del local puede contratar el Plan Pro (que cubre a todo el equipo).' },
      { status: 403 },
    );
  }

  const parsed = CheckoutSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Plan o modo de pago inválido.' }, { status: 400 });
  }

  const { plan, modo, comprobanteNota } = parsed.data;
  const planDef = PLAN_DEFINITIONS[plan];
  const suscripcion = await ensureBusinessSubscriptionRecord(ctx.negocioId);
  const negocio = await prisma.negocio.findUnique({
    where: { id: ctx.negocioId },
    select: { nombre: true, slug: true },
  });

  const reference = `NC-${(negocio?.slug || 'LOC').slice(0, 6).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '') || req.nextUrl.origin;

  if (modo === 'PAYPAL_ORDER') {
    if (!isPayPalConfigured()) {
      return NextResponse.json(
        {
          error: 'El pago automático con PayPal aún no está configurado en el servidor. Usa la solicitud asistida o contacta a soporte.',
          code: 'PAYPAL_NOT_CONFIGURED',
        },
        { status: 503 },
      );
    }

    try {
      const order = await createPayPalOrder({
        plan,
        negocioId: ctx.negocioId,
        businessName: negocio?.nombre || 'Mi Local',
        reference,
        returnUrl: `${baseUrl}/planes?paypal=return&ref=${encodeURIComponent(reference)}`,
        cancelUrl: `${baseUrl}/planes?paypal=cancel`,
      });

      const pago = await prisma.pagoSuscripcion.create({
        data: {
          suscripcionId: suscripcion.id,
          negocioId: ctx.negocioId,
          planSolicitado: plan,
          proveedor: 'PAYPAL',
          estado: 'PENDIENTE',
          montoCentavos: planDef.priceUsdCents,
          moneda: 'USD',
          referencia: reference,
          externalOrderId: order.orderId,
          metadata: { mode: 'ORDER_V2' },
        },
      });

      return NextResponse.json({
        pagoId: pago.id,
        orderId: order.orderId,
        approveUrl: order.approveUrl,
        referencia: reference,
      });
    } catch (error) {
      console.error('[PAYPAL_ORDER_CREATE_ERROR]', error);
      return NextResponse.json({ error: 'No se pudo iniciar el pago con PayPal. Intenta de nuevo.' }, { status: 502 });
    }
  }

  if (modo === 'PAYPAL_SUBSCRIPTION') {
    if (!isPayPalConfigured() || !getPayPalSubscriptionPlanId(plan)) {
      return NextResponse.json(
        { error: 'La suscripción automática recurrente no está habilitada para este plan. Usa el pago con tarjeta/PayPal.' },
        { status: 503 },
      );
    }

    try {
      const sub = await createPayPalSubscription({
        plan,
        negocioId: ctx.negocioId,
        returnUrl: `${baseUrl}/planes?paypal=sub_return&ref=${encodeURIComponent(reference)}`,
        cancelUrl: `${baseUrl}/planes?paypal=cancel`,
      });

      const pago = await prisma.pagoSuscripcion.create({
        data: {
          suscripcionId: suscripcion.id,
          negocioId: ctx.negocioId,
          planSolicitado: plan,
          proveedor: 'PAYPAL',
          estado: 'PENDIENTE',
          montoCentavos: planDef.priceUsdCents,
          moneda: 'USD',
          referencia: reference,
          externalOrderId: sub.subscriptionId,
          metadata: { mode: 'SUBSCRIPTION' },
        },
      });

      return NextResponse.json({
        pagoId: pago.id,
        subscriptionId: sub.subscriptionId,
        approveUrl: sub.approveUrl,
        referencia: reference,
      });
    } catch (error) {
      console.error('[PAYPAL_SUB_CREATE_ERROR]', error);
      return NextResponse.json({ error: 'No se pudo crear la suscripción con PayPal.' }, { status: 502 });
    }
  }

  // MANUAL_REQUEST (ej. PayPal.me o transferencia regional BAC/LAFISE con comprobante por WhatsApp)
  const pago = await prisma.pagoSuscripcion.create({
    data: {
      suscripcionId: suscripcion.id,
      negocioId: ctx.negocioId,
      planSolicitado: plan,
      proveedor: 'MANUAL_TRANSFER',
      estado: 'PENDIENTE',
      montoCentavos: planDef.priceUsdCents,
      moneda: 'USD',
      referencia: reference,
      comprobanteNota: comprobanteNota || null,
    },
  });

  await logAudit({
    negocioId: ctx.negocioId,
    action: 'SUBSCRIPTION_PAYMENT_REQUESTED',
    module: 'SUSCRIPCION',
    status: 'SUCCESS',
    userId: ctx.userId,
    userRole: ctx.userRole,
    userEmail: ctx.userEmail,
    entityType: 'PagoSuscripcion',
    entityId: pago.id,
    entityName: reference,
    description: `Solicitud de activación ${planDef.nombre} ($${planDef.priceUsdCents / 100} USD).`,
    ipAddress: getClientIp(req.headers),
    userAgent: req.headers.get('user-agent') || undefined,
  });

  return NextResponse.json(
    {
      pago,
      referencia: reference,
      mensaje: 'Solicitud registrada. Envía tu comprobante por WhatsApp y activaremos tu Plan Pro para todo el local.',
    },
    { status: 201 },
  );
}
