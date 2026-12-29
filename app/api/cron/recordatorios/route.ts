import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getBusinessNowTime, getBusinessTodayString, parseLocalDateToUTC } from '@/lib/timezone';
import {
  buildAppointmentReminderPayload,
  isUpcomingReminderWindow,
  sendPushToEmployee,
} from '@/lib/push/web-push';

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  return req.headers.get('authorization') === `Bearer ${secret}`;
}

export async function POST(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const todayStr = getBusinessTodayString();
  const nowTime = getBusinessNowTime();
  const todayUtc = parseLocalDateToUTC(todayStr);

  const candidates = await prisma.cita.findMany({
    where: {
      fecha: todayUtc,
      estado: { in: ['PENDIENTE', 'CONFIRMADA', 'REPROGRAMADA'] },
      push_reminder_sent: false,
    },
    include: {
      servicio: { select: { nombre: true } },
      negocio: { select: { nombre: true } },
    },
    take: 200,
  });

  let processed = 0;
  let notified = 0;

  for (const cita of candidates) {
    const citaDateStr = cita.fecha.toISOString().slice(0, 10);
    if (!isUpcomingReminderWindow(citaDateStr, cita.hora, todayStr, nowTime, 1, 30)) {
      continue;
    }

    processed++;
    const result = await sendPushToEmployee({
      negocioId: cita.negocioId,
      empleadoId: cita.empleado_id,
      payload: buildAppointmentReminderPayload({
        citaId: cita.id,
        clienteNombre: cita.cliente_nombre,
        servicioNombre: cita.servicio?.nombre ?? null,
        hora: cita.hora,
        businessName: cita.negocio?.nombre ?? null,
      }),
    });

    if (result.sent > 0) {
      notified += result.sent;
      await prisma.cita.update({
        where: { id: cita.id },
        data: {
          push_reminder_sent: true,
          push_reminder_sent_at: new Date(),
        },
      });
    }
  }

  return NextResponse.json({
    ok: true,
    today: todayStr,
    nowTime,
    checked: candidates.length,
    inWindow: processed,
    notified,
  });
}
