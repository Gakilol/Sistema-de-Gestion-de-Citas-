import { prisma } from '@/lib/db';
import { formatTime12Hour } from '@/lib/time-utils';
import { getBusinessEntitlements } from '@/lib/subscriptions/entitlements';

export interface PushNotificationPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  badge?: string;
  icon?: string;
}

export function isWebPushConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(
    env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() && env.VAPID_PRIVATE_KEY?.trim(),
  );
}

export function isUpcomingReminderWindow(
  appointmentDate: string,
  appointmentTime: string,
  todayDate: string,
  nowTime: string,
  minAheadMinutes = 1,
  maxAheadMinutes = 30,
): boolean {
  if (appointmentDate !== todayDate) return false;
  const [ah, am] = appointmentTime.split(':').map(Number);
  const [nh, nm] = nowTime.split(':').map(Number);
  if ([ah, am, nh, nm].some((v) => Number.isNaN(v))) return false;
  const diff = ah * 60 + am - (nh * 60 + nm);
  return diff >= minAheadMinutes && diff <= maxAheadMinutes;
}

export function buildAppointmentReminderPayload(params: {
  citaId: string;
  clienteNombre: string;
  servicioNombre?: string | null;
  hora: string;
  businessName?: string | null;
}): PushNotificationPayload {
  const hora12 = formatTime12Hour(params.hora);
  const servicePart = params.servicioNombre ? ` · ${params.servicioNombre}` : '';
  return {
    title: `⏰ Próxima cita (${hora12})`,
    body: `${params.clienteNombre}${servicePart}${params.businessName ? ` — ${params.businessName}` : ''}`,
    url: `/citas?cita=${encodeURIComponent(params.citaId)}`,
    tag: `cita-reminder-${params.citaId}`,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
  };
}

export function buildAppointmentCreatedPayload(params: {
  citaId: string;
  clienteNombre: string;
  servicioNombre?: string | null;
  fecha: string;
  hora: string;
}): PushNotificationPayload {
  const hora12 = formatTime12Hour(params.hora);
  return {
    title: '📅 Nueva cita agendada',
    body: `${params.clienteNombre}${params.servicioNombre ? ` (${params.servicioNombre})` : ''} — ${params.fecha} a las ${hora12}`,
    url: `/citas?fecha=${encodeURIComponent(params.fecha)}&cita=${encodeURIComponent(params.citaId)}`,
    tag: `cita-new-${params.citaId}`,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
  };
}

/**
 * Sends push notifications to all active subscriptions of an employee within a business.
 * Respects business plan entitlements (Pro/Founder) and deactivates gone/410 subscriptions automatically.
 */
export async function sendPushToEmployee(params: {
  negocioId: string;
  empleadoId: string;
  payload: PushNotificationPayload;
}): Promise<{ sent: number; failed: number; skippedReason?: string }> {
  if (process.env.DISABLE_NOTIFICATIONS === 'true') {
    return { sent: 0, failed: 0, skippedReason: 'NOTIFICATIONS_DISABLED' };
  }

  const entitlements = await getBusinessEntitlements(params.negocioId);
  if (!entitlements.features.pushReminders) {
    return { sent: 0, failed: 0, skippedReason: 'PLAN_FREE' };
  }

  const subscriptions = await prisma.suscripcionPush.findMany({
    where: {
      negocioId: params.negocioId,
      empleadoId: params.empleadoId,
      activo: true,
    },
  });

  if (subscriptions.length === 0) {
    return { sent: 0, failed: 0, skippedReason: 'NO_SUBSCRIPTIONS' };
  }

  const webPushReady = isWebPushConfigured();
  let webpushMod: typeof import('web-push') | null = null;

  if (webPushReady) {
    webpushMod = await import('web-push');
    const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:soporte@novacita.app';
    webpushMod.setVapidDetails(
      subject,
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!.trim(),
      process.env.VAPID_PRIVATE_KEY!.trim(),
    );
  }

  let sent = 0;
  let failed = 0;

  for (const sub of subscriptions) {
    if (sub.plataforma === 'WEB_PUSH') {
      if (!webpushMod || !sub.p256dh || !sub.auth) continue;
      try {
        await webpushMod.sendNotification(
          {
            endpoint: sub.endpointOrToken,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          JSON.stringify(params.payload),
          { TTL: 3600 },
        );
        sent++;
      } catch (err: any) {
        failed++;
        const statusCode = err?.statusCode ?? err?.status;
        if (statusCode === 404 || statusCode === 410) {
          await prisma.suscripcionPush
            .update({ where: { id: sub.id }, data: { activo: false } })
            .catch(() => {});
        }
      }
    }
  }

  return { sent, failed };
}
