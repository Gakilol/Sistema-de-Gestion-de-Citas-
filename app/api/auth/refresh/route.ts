import { NextResponse, NextRequest } from 'next/server';
import { ACCESS_TOKEN_TTL_SECONDS, verifyRefreshToken, signToken } from '@/lib/jwt';
import { prisma } from '@/lib/db';
import { cleanupRememberedDevicesForUser } from '@/lib/remember-device';
import { FOUNDER_NEGOCIO_ID } from '@/lib/tenant/constants';

export async function POST(req: NextRequest) {
  try {
    let body: { refreshToken?: string; clientType?: string } | null = null;
    try {
      body = await req.json();
    } catch {
      body = null;
    }

    const platformHeader = req.headers.get('x-client-platform') || '';
    const isMobileClient =
      body?.clientType === 'mobile' || platformHeader.toLowerCase().startsWith('capacitor-');

    const refreshToken = req.cookies.get('refresh_token')?.value || body?.refreshToken;

    if (!refreshToken) {
      return NextResponse.json({ error: 'Refresh token requerido' }, { status: 401 });
    }

    const payload = await verifyRefreshToken(refreshToken);

    if (!payload) {
      return NextResponse.json({ error: 'Refresh token inválido' }, { status: 401 });
    }

    const empleado = await prisma.empleado.findUnique({ where: { id: payload.id } });

    if (!empleado || !empleado.activo) {
      return NextResponse.json({ error: 'Usuario no encontrado o inactivo' }, { status: 401 });
    }

    await cleanupRememberedDevicesForUser(empleado.id);

    const newAccessToken = await signToken({
      id: empleado.id,
      email: empleado.correo,
      rol: empleado.rol,
      negocioId: empleado.negocioId || FOUNDER_NEGOCIO_ID,
    });

    const response = NextResponse.json(
      isMobileClient
        ? { mensaje: 'Token renovado', accessToken: newAccessToken }
        : { mensaje: 'Token renovado' },
    );

    response.cookies.set('access_token', newAccessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: ACCESS_TOKEN_TTL_SECONDS,
      path: '/',
    });

    return response;
  } catch {
    return NextResponse.json({ error: 'Error al renovar token' }, { status: 500 });
  }
}
