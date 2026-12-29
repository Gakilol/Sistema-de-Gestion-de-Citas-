import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireTenantContext } from '@/lib/auth-helpers';
import { activatePaidPlanForBusiness } from '@/lib/subscriptions/entitlements';
import { getClientIp, logAudit } from '@/lib/audit/audit-logger';

const AdminActionSchema = z.discriminatedUnion('accion', [
  z.object({
    accion: z.literal('APROBAR_PAGO'),
    pagoId: z.string().uuid(),
  }),
  z.object({
    accion: z.literal('RECHAZAR_PAGO'),
    pagoId: z.string().uuid(),
    motivo: z.string().max(300).optional(),
  }),
  z.object({
    accion: z.literal('ASIGNAR_PLAN'),
    negocioId: z.string().uuid(),
    plan: z.enum(['FREE', 'PRO_MENSUAL', 'PRO_ANUAL', 'FOUNDER']),
    notasInternas: z.string().max(300).optional(),
  }),
]);

export async function GET(req: NextRequest) {
  const ctx = requireTenantContext(req);
  if (!ctx || ctx.userRole !== 'TECH_SUPPORT') {
    return NextResponse.json({ error: 'Acceso restringido a soporte técnico.' }, { status: 403 });
  }

  const [negocios, pagosPendientes] = await Promise.all([
    prisma.negocio.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        suscripcion: true,
        _count: { select: { empleados: true, citas: true, clientes: true } },
      },
    }),
    prisma.pagoSuscripcion.findMany({
      where: { estado: 'PENDIENTE' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        negocio: { select: { id: true, nombre: true, slug: true, telefonoWhatsapp: true } },
      },
    }),
  ]);

  return NextResponse.json({ negocios, pagosPendientes });
}

export async function POST(req: NextRequest) {
  const ctx = requireTenantContext(req);
  if (!ctx || ctx.userRole !== 'TECH_SUPPORT') {
    return NextResponse.json({ error: 'Acceso restringido a soporte técnico.' }, { status: 403 });
  }

  const parsed = AdminActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Solicitud administrativa inválida.' }, { status: 400 });
  }

  const data = parsed.data;
  const ipAddress = getClientIp(req.headers);
  const userAgent = req.headers.get('user-agent') || undefined;

  if (data.accion === 'APROBAR_PAGO') {
    const pago = await prisma.pagoSuscripcion.findUnique({ where: { id: data.pagoId } });
    if (!pago) return NextResponse.json({ error: 'Pago no encontrado.' }, { status: 404 });

    const plan = pago.planSolicitado === 'PRO_ANUAL' ? 'PRO_ANUAL' : 'PRO_MENSUAL';

    await prisma.pagoSuscripcion.update({
      where: { id: pago.id },
      data: {
        estado: 'APROBADO',
        aprobadoPorId: ctx.userId,
        aprobadoAt: new Date(),
      },
    });

    const suscripcion = await activatePaidPlanForBusiness({
      negocioId: pago.negocioId,
      plan,
      proveedor: pago.proveedor,
    });

    await logAudit({
      negocioId: pago.negocioId,
      action: 'SUBSCRIPTION_PAYMENT_APPROVED',
      module: 'SUSCRIPCION',
      status: 'SUCCESS',
      userId: ctx.userId,
      userRole: ctx.userRole,
      userEmail: ctx.userEmail,
      entityType: 'PagoSuscripcion',
      entityId: pago.id,
      entityName: pago.referencia,
      description: `Pago ${pago.referencia} aprobado. Plan ${plan} activado para todo el local.`,
      ipAddress,
      userAgent,
    });

    return NextResponse.json({ mensaje: 'Pago aprobado y Plan Pro activado.', suscripcion });
  }

  if (data.accion === 'RECHAZAR_PAGO') {
    const pago = await prisma.pagoSuscripcion.findUnique({ where: { id: data.pagoId } });
    if (!pago) return NextResponse.json({ error: 'Pago no encontrado.' }, { status: 404 });

    await prisma.pagoSuscripcion.update({
      where: { id: pago.id },
      data: {
        estado: 'RECHAZADO',
        comprobanteNota: data.motivo ? `[RECHAZADO] ${data.motivo}` : pago.comprobanteNota,
      },
    });

    return NextResponse.json({ mensaje: 'Solicitud de pago marcada como rechazada.' });
  }

  // ASIGNAR_PLAN
  if (data.plan === 'PRO_MENSUAL' || data.plan === 'PRO_ANUAL') {
    const suscripcion = await activatePaidPlanForBusiness({
      negocioId: data.negocioId,
      plan: data.plan,
      proveedor: 'MANUAL_TRANSFER',
      notasInternas: data.notasInternas,
    });
    return NextResponse.json({ mensaje: `Plan ${data.plan} activado para el local.`, suscripcion });
  }

  const suscripcion = await prisma.suscripcionNegocio.upsert({
    where: { negocioId: data.negocioId },
    create: {
      negocioId: data.negocioId,
      plan: data.plan,
      estado: 'ACTIVA',
      proveedor: 'MANUAL_TRANSFER',
      notasInternas: data.notasInternas || null,
    },
    update: {
      plan: data.plan,
      estado: 'ACTIVA',
      finPeriodo: null,
      finGracia: null,
      notasInternas: data.notasInternas || null,
    },
  });

  return NextResponse.json({ mensaje: `Plan actualizado a ${data.plan}.`, suscripcion });
}
