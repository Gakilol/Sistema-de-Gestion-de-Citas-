import { NextRequest, NextResponse } from 'next/server';
import { logAudit, getClientIp } from '@/lib/audit/audit-logger';
import { prisma } from '@/lib/db';
import { cleanupRememberedDevicesForUser, hashRememberToken } from '@/lib/remember-device';
import { getUserContext } from '@/lib/auth-helpers';

export async function POST(req: NextRequest) {
  const response = NextResponse.json({ mensaje: 'Sesión cerrada exitosamente' });

  let body: { rememberToken?: string } | null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }

  const { userId, userRole, userEmail, negocioId } = getUserContext(req);
  const ipAddress = getClientIp(req.headers);
  const userAgent = req.headers.get('user-agent') || 'desconocido';

  const rememberToken =
    req.cookies.get('remember_token')?.value ||
    body?.rememberToken ||
    req.headers.get('x-device-token');

  if (rememberToken) {
    try {
      const tokenHash = hashRememberToken(rememberToken);
      await prisma.dispositivoRecordado.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } catch (dbError) {
      console.error('[LOGOUT_DB_ERROR] Error al revocar dispositivo recordado:', dbError);
    }
  }

  if (userId) {
    await cleanupRememberedDevicesForUser(userId);
  }

  if (userId && userEmail) {
    await logAudit({
      negocioId,
      action: 'LOGOUT',
      module: 'AUTH',
      status: 'SUCCESS',
      userId,
      userRole,
      userEmail,
      description: `Cierre de sesión exitoso para ${userEmail}`,
      ipAddress,
      userAgent,
    });
  }

  response.cookies.delete('access_token');
  response.cookies.set('refresh_token', '', { path: '/api/auth/refresh', maxAge: 0 });
  response.cookies.set('remember_token', '', { path: '/', maxAge: 0 });

  return response;
}
