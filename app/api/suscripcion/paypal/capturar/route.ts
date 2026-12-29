import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireTenantContext } from '@/lib/auth-helpers';
import { capturePayPalOrder } from '@/lib/subscriptions/paypal';
import { activatePaidPlanForBusiness } from '@/lib/subscriptions/entitlements';
import { getClientIp, logAudit } from '@/lib/audit/audit-logger';

const CaptureSchema = z.object({
  orderId: z.string().min(4).max(120),
});

export async function POST(req: NextRequest) {
  const ctx = requireTenantContext(req);
  if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (ctx.userRole !== 'ADMIN' && ctx.userRole !== 'TECH_SUPPORT') {
    return NextResponse.json({ error: 'Solo el administrador del local puede confirmar pagos.' }, { status: 403 });
  }

  const parsed = CaptureSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'ID de orden PayPal inválido.' }, { status: 400 });
  }

  const pago = await prisma.pagoSuscripcion.findFirst({
    where: {
      externalOrderId: parsed.data.orderId,
      negocioId: ctx.negocioId,
    },
  });

  if (!pago) {
    return NextResponse.json({ error: 'Orden de pago no encontrada para este local.' }, { status: 404 });
  }

  if (pago.estado === 'APROBADO') {
    return NextResponse.json({ mensaje: 'Tu Plan Pro ya está activo para todo el equipo.', alreadyActivated: true });
  }

  try {
    const capture = await capturePayPalOrder(parsed.data.orderId);
    const completed =
      capture.status === 'COMPLETED' ||
      capture.purchase_units?.[0]?.payments?.captures?.[0]?.status === 'COMPLETED';

    if (!completed) {
      return NextResponse.json(
        { error: 'PayPal aún no confirmó el pago. Verifica tu tarjeta o intenta de nuevo.' },
        { status: 402 },
      );
    }

    const plan = pago.planSolicitado === 'PRO_ANUAL' ? 'PRO_ANUAL' : 'PRO_MENSUAL';

    await prisma.pagoSuscripcion.update({
      where: { id: pago.id },
      data: {
        estado: 'APROBADO',
        aprobadoAt: new Date(),
        metadata: { captureStatus: capture.status },
      },
    });

    const suscripcion = await activatePaidPlanForBusiness({
      negocioId: ctx.negocioId,
      plan,
      proveedor: 'PAYPAL',
    });

    await logAudit({
      negocioId: ctx.negocioId,
      action: 'SUBSCRIPTION_ACTIVATED_PAYPAL',
      module: 'SUSCRIPCION',
      status: 'SUCCESS',
      userId: ctx.userId,
      userRole: ctx.userRole,
      userEmail: ctx.userEmail,
      entityType: 'SuscripcionNegocio',
      entityId: suscripcion.id,
      entityName: plan,
      description: `Plan ${plan} activado vía PayPal para todo el local.`,
      ipAddress: getClientIp(req.headers),
      userAgent: req.headers.get('user-agent') || undefined,
    });

    return NextResponse.json({
      mensaje: '¡Pago confirmado! Tu Plan Pro ya cubre a todo tu equipo.',
      suscripcion,
    });
  } catch (error) {
    console.error('[PAYPAL_CAPTURE_ERROR]', error);
    return NextResponse.json({ error: 'No se pudo capturar el pago de PayPal.' }, { status: 502 });
  }
}
