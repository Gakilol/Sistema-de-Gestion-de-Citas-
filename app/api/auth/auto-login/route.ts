import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  signToken,
  signRefreshToken,
} from '@/lib/jwt';
import { hashRememberToken, generateRememberToken, parseUserAgent } from '@/lib/remember-device';
import { logAudit, getClientIp } from '@/lib/audit/audit-logger';
import { FOUNDER_NEGOCIO_ID } from '@/lib/tenant/constants';

export async function POST(req: NextRequest) {
  const ipAddress = getClientIp(req.headers);
  const userAgent = req.headers.get('user-agent') || 'desconocido';
  const platformHeader = req.headers.get('x-client-platform') || '';

  let body: { rememberToken?: string; clientType?: string } | null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }

  const isMobileClient =
    body?.clientType === 'mobile' || platformHeader.toLowerCase().startsWith('capacitor-');
  const token =
    req.cookies.get('remember_token')?.value ||
    body?.rememberToken ||
    req.headers.get('x-device-token');

  if (!token) {
    return NextResponse.json({ error: 'Token de dispositivo no encontrado' }, { status: 401 });
  }

  try {
    const tokenHash = hashRememberToken(token);

    const deviceRecord = await prisma.dispositivoRecordado.findUnique({
      where: { tokenHash },
      include: { empleado: true },
    });

    if (!deviceRecord) {
      return handleInvalidToken(ipAddress, userAgent, 'Dispositivo no encontrado en base de datos');
    }

    if (deviceRecord.revokedAt !== null) {
      return handleInvalidToken(ipAddress, userAgent, 'El acceso de este dispositivo ha sido revocado');
    }

    if (deviceRecord.expiresAt < new Date()) {
      return handleInvalidToken(ipAddress, userAgent, 'El token de dispositivo ha expirado');
    }

    const empleado = deviceRecord.empleado;
    if (!empleado || !empleado.activo) {
      return handleInvalidToken(ipAddress, userAgent, 'La cuenta de usuario no existe o está inactiva');
    }

    const allowedRoles = ['ADMIN', 'EMPLEADO', 'TECH_SUPPORT'];
    if (!allowedRoles.includes(empleado.rol)) {
      return handleInvalidToken(ipAddress, userAgent, 'Rol de usuario no válido');
    }

    const negocioId = empleado.negocioId || FOUNDER_NEGOCIO_ID;
    const tokenPayload = {
      id: empleado.id,
      email: empleado.correo,
      rol: empleado.rol,
      negocioId,
    };

    const accessToken = await signToken(tokenPayload);
    const refreshToken = await signRefreshToken({ id: empleado.id });

    const newToken = generateRememberToken();
    const newTokenHash = hashRememberToken(newToken);
    const newExpiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

    await prisma.dispositivoRecordado.update({
      where: { id: deviceRecord.id },
      data: {
        tokenHash: newTokenHash,
        lastUsedAt: new Date(),
        expiresAt: newExpiresAt,
        ipAddress,
        userAgent,
        deviceName: isMobileClient
          ? `NovaCita App (${platformHeader || 'Móvil'})`
          : parseUserAgent(userAgent),
      },
    });

    const responseBody: Record<string, unknown> = {
      mensaje: 'Autenticación automática exitosa',
      usuario: {
        id: empleado.id,
        nombre: empleado.nombre,
        email: empleado.correo,
        rol: empleado.rol,
        negocioId,
      },
    };

    if (isMobileClient) {
      responseBody.accessToken = accessToken;
      responseBody.refreshToken = refreshToken;
      responseBody.rememberToken = newToken;
    }

    const response = NextResponse.json(responseBody);

    response.cookies.set('access_token', accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: ACCESS_TOKEN_TTL_SECONDS,
      path: '/',
    });

    response.cookies.set('refresh_token', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: REFRESH_TOKEN_TTL_SECONDS,
      path: '/api/auth/refresh',
    });

    response.cookies.set('remember_token', newToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 24 * 60 * 60,
      path: '/',
    });

    await logAudit({
      negocioId,
      action: 'AUTO_LOGIN_SUCCESS',
      module: 'AUTH',
      status: 'SUCCESS',
      userId: empleado.id,
      userName: empleado.nombre,
      userEmail: empleado.correo,
      userRole: empleado.rol,
      description: `Autologin exitoso para ${empleado.correo} en dispositivo ${deviceRecord.deviceName || 'desconocido'}`,
      ipAddress,
      userAgent,
      metadata: { dispositivoId: deviceRecord.id },
    });

    return response;
  } catch (error: any) {
    console.error('[AUTO_LOGIN_ERROR]', error);
    return NextResponse.json({ error: 'Error interno del servidor durante el inicio automático' }, { status: 500 });
  }
}

async function handleInvalidToken(ipAddress: string, userAgent: string, reason: string) {
  const response = NextResponse.json({ error: reason }, { status: 401 });

  response.cookies.set('remember_token', '', { path: '/', maxAge: 0 });
  response.cookies.set('access_token', '', { path: '/', maxAge: 0 });
  response.cookies.set('refresh_token', '', { path: '/api/auth/refresh', maxAge: 0 });

  await logAudit({
    action: 'AUTO_LOGIN_FAILED',
    module: 'AUTH',
    status: 'FAILED',
    description: `Intento de autologin fallido. Motivo: ${reason}`,
    ipAddress,
    userAgent,
    metadata: { reason },
  });

  return response;
}
