import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { checkAuditAccessWithPlan } from '@/lib/audit/audit-auth';
import { getBusinessDayStartUTC, getBusinessTodayString, parseLocalDateToUTC } from '@/lib/timezone';

export async function GET(req: NextRequest) {
  const auth = await checkAuditAccessWithPlan(req);
  if ('error' in auth) return auth.error;

  const businessToday = getBusinessTodayString();
  const todayStart = getBusinessDayStartUTC(businessToday);
  const weekStartDay = parseLocalDateToUTC(businessToday);
  weekStartDay.setUTCDate(weekStartDay.getUTCDate() - ((weekStartDay.getUTCDay() + 6) % 7));
  const weekStart = getBusinessDayStartUTC(weekStartDay.toISOString().slice(0, 10));

  try {
    // Para no hacer N consultas pesadas o N+1, usamos Promise.all para paralelizar
    const [
      totalActions,
      activeUsersCount,
      loginSuccessCount,
      loginFailedCount,
      configChangesCount,
      roleChangesCount,
      citasCreatedCount,
      citasCancelledCount,
      citasRescheduledCount,
      exportationsCount,
      backupCount,
      restoreCount,
      blockedAccessCount,
      criticalErrorsCount,
      actionsToday,
      actionsThisWeek
    ] = await Promise.all([
      // Total acciones
      prisma.auditLog.count(),
      // Usuarios activos (últimos 7 días)
      prisma.auditLog.findMany({
        where: {
          createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
        },
        select: {
          userId: true,
          realizadoPor: true
        }
      }).then((res: any[]) => {
        const uniqueUsers = new Set();
        res.forEach((l: any) => {
          const userIdentifier = l.userId || l.realizadoPor;
          if (userIdentifier) uniqueUsers.add(userIdentifier);
        });
        return uniqueUsers.size;
      }),
      // Inicios de sesión exitosos
      prisma.auditLog.count({ where: { action: 'LOGIN_SUCCESS' } }),
      // Inicios de sesión fallidos
      prisma.auditLog.count({ where: { action: 'LOGIN_FAILED' } }),
      // Cambios de configuración
      prisma.auditLog.count({
        where: {
          OR: [
            { module: 'CONFIGURACION' },
            { entidad: 'Configuracion' }
          ]
        }
      }),
      // Cambios de roles
      prisma.auditLog.count({ where: { action: 'ROLE_CHANGED' } }),
      // Citas creadas
      prisma.auditLog.count({
        where: {
          OR: [
            { action: 'APPOINTMENT_CREATED' },
            { AND: [{ entidad: 'Cita' }, { accion: 'CREAR' }] }
          ]
        }
      }),
      // Citas canceladas
      prisma.auditLog.count({
        where: {
          OR: [
            { action: 'APPOINTMENT_CANCELLED' },
            { AND: [{ entidad: 'Cita' }, { accion: 'CANCELAR' }] }
          ]
        }
      }),
      // Citas reprogramadas
      prisma.auditLog.count({
        where: {
          OR: [
            { action: 'APPOINTMENT_RESCHEDULED' },
            { AND: [{ entidad: 'Cita' }, { accion: 'REPROGRAMADA' }] }
          ]
        }
      }),
      // Exportaciones
      prisma.auditLog.count({ where: { action: 'AUDIT_LOG_EXPORTED' } }),
      // Backups
      prisma.auditLog.count({ where: { action: 'BACKUP_COMPLETED' } }),
      // Restauraciones
      prisma.auditLog.count({ where: { action: 'BACKUP_RESTORE_COMPLETED' } }),
      // Accesos bloqueados
      prisma.auditLog.count({ where: { action: { in: ['UNAUTHORIZED_ACCESS_ATTEMPT', 'FORBIDDEN_API_ACCESS'] } } }),
      // Errores críticos
      prisma.auditLog.count({ where: { status: 'FAILED' } }),
      // Acciones hoy
      prisma.auditLog.count({ where: { createdAt: { gte: todayStart } } }),
      // Acciones esta semana
      prisma.auditLog.count({ where: { createdAt: { gte: weekStart } } })
    ]);

    return NextResponse.json({
      totalActions,
      activeUsersCount,
      loginSuccessCount,
      loginFailedCount,
      configChangesCount,
      roleChangesCount,
      citasCreatedCount,
      citasCancelledCount,
      citasRescheduledCount,
      exportationsCount,
      backupCount,
      restoreCount,
      blockedAccessCount,
      criticalErrorsCount,
      actionsToday,
      actionsThisWeek
    });
  } catch (err: any) {
    console.error('[/api/auditoria/resumen]', err);
    return NextResponse.json({ error: 'Error al generar resumen de auditoría.' }, { status: 500 });
  }
}
