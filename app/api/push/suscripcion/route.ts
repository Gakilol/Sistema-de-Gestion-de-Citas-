import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireTenantContext } from '@/lib/auth-helpers';
import { isWebPushConfigured } from '@/lib/push/web-push';
import { checkFeatureGate } from '@/lib/subscriptions/entitlements';

const SubscribeSchema = z.object({
  plataforma: z.enum(['WEB_PUSH', 'ANDROID_FCM', 'IOS_APNS']).default('WEB_PUSH'),
  endpointOrToken: z.string().min(10).max(2048),
  p256dh: z.string().max(512).optional().nullable(),
  auth: z.string().max(512).optional().nullable(),
  deviceLabel: z.string().max(120).optional().nullable(),
});

export async function GET(req: NextRequest) {
  const ctx = requireTenantContext(req);
  if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const activeCount = await prisma.suscripcionPush.count({
    where: {
      negocioId: ctx.negocioId,
      empleadoId: ctx.userId,
      activo: true,
    },
  });

  return NextResponse.json({
    configured: isWebPushConfigured(),
    vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null,
    activeSubscriptions: activeCount,
  });
}

export async function POST(req: NextRequest) {
  const ctx = requireTenantContext(req);
  if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const gate = await checkFeatureGate(ctx.negocioId, 'pushReminders');
  if (!gate.allowed) return gate.response;

  const parsed = SubscribeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Suscripción push inválida.' }, { status: 400 });
  }

  const data = parsed.data;
  const record = await prisma.suscripcionPush.upsert({
    where: { endpointOrToken: data.endpointOrToken },
    create: {
      negocioId: ctx.negocioId,
      empleadoId: ctx.userId,
      plataforma: data.plataforma,
      endpointOrToken: data.endpointOrToken,
      p256dh: data.p256dh || null,
      auth: data.auth || null,
      deviceLabel: data.deviceLabel || null,
      activo: true,
      lastUsedAt: new Date(),
    },
    update: {
      negocioId: ctx.negocioId,
      empleadoId: ctx.userId,
      plataforma: data.plataforma,
      p256dh: data.p256dh || null,
      auth: data.auth || null,
      deviceLabel: data.deviceLabel || null,
      activo: true,
      lastUsedAt: new Date(),
    },
    select: { id: true, plataforma: true, activo: true },
  });

  return NextResponse.json({ suscripcion: record, mensaje: 'Notificaciones Push activadas en este dispositivo.' }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const ctx = requireTenantContext(req);
  if (!ctx) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const body = await req.json().catch(() => null);
  const endpointOrToken = typeof body?.endpointOrToken === 'string' ? body.endpointOrToken : null;

  await prisma.suscripcionPush.updateMany({
    where: {
      negocioId: ctx.negocioId,
      empleadoId: ctx.userId,
      ...(endpointOrToken ? { endpointOrToken } : {}),
    },
    data: { activo: false },
  });

  return NextResponse.json({ mensaje: 'Notificaciones Push desactivadas en este dispositivo.' });
}
