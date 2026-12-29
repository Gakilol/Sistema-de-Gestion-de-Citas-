import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthService } from '@/lib/services/auth-service';
import { logAudit, getClientIp } from '@/lib/audit/audit-logger';
import { checkLoginRateLimit } from '@/lib/audit/rate-limiter';
import { prisma } from '@/lib/db';
import { cleanupRememberedDevicesForUser, generateRememberToken, hashRememberToken, parseUserAgent } from '@/lib/remember-device';
import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_SECONDS } from '@/lib/jwt';

const LoginInputSchema = z.object({
  email: z.string().email('Correo electrónico no válido').max(254),
  password: z.string().min(1, 'La contraseña es obligatoria').max(128),
  rememberDevice: z.boolean().optional(),
  clientType: z.enum(['web', 'mobile']).optional(),
});

export async function POST(req: NextRequest) {
  let body: any = {};
  const ipAddress = getClientIp(req.headers);
  const userAgent = req.headers.get('user-agent') || 'desconocido';
  const platformHeader = req.headers.get('x-client-platform') || '';

  try {
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Cuerpo de la solicitud inválido' }, { status: 400 });
    }

    const attemptedEmail = (body.correo || body.email || '').toString().trim().toLowerCase().slice(0, 254);

    const rateLimitCheck = await checkLoginRateLimit(ipAddress, attemptedEmail, userAgent);
    if (rateLimitCheck.blocked) {
      await logAudit({
        action: 'LOGIN_BLOCKED_RATE_LIMIT',
        module: 'AUTH',
        status: 'FAILED',
        description: 'Intento de login bloqueado por rate limit',
        ipAddress,
        userAgent,
        metadata: {
          email: attemptedEmail,
          blockedUntil: rateLimitCheck.blockedUntil?.toISOString(),
        },
      });

      return NextResponse.json(
        { error: 'Demasiados intentos fallidos. Por seguridad, el acceso ha sido bloqueado temporalmente. Intente nuevamente más tarde.' },
        {
          status: 429,
          headers: { 'Retry-After': '900' },
        },
      );
    }

    const isMobileClient =
      body.clientType === 'mobile' || platformHeader.toLowerCase().startsWith('capacitor-');

    const parseResult = LoginInputSchema.safeParse({
      email: body.correo || body.email,
      password: body.password,
      rememberDevice: !!(body.rememberDevice || body.recordarDispositivo || isMobileClient),
      clientType: isMobileClient ? 'mobile' : 'web',
    });

    if (!parseResult.success) {
      return NextResponse.json({ error: 'Credenciales inválidas' }, { status: 401 });
    }

    const result = await AuthService.login({
      email: parseResult.data.email,
      password: parseResult.data.password,
    });

    await cleanupRememberedDevicesForUser(result.usuario.id);

    let rememberTokenForMobile: string | undefined;

    if (parseResult.data.rememberDevice) {
      const token = generateRememberToken();
      const tokenHash = hashRememberToken(token);
      const expiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
      const deviceName = isMobileClient
        ? `NovaCita App (${platformHeader || 'Móvil'})`
        : parseUserAgent(userAgent);

      await prisma.dispositivoRecordado.create({
        data: {
          userId: result.usuario.id,
          tokenHash,
          userAgent,
          ipAddress,
          deviceName,
          expiresAt,
          lastUsedAt: new Date(),
        },
      });

      rememberTokenForMobile = token;
    }

    const responsePayload: Record<string, unknown> = {
      mensaje: 'Login exitoso',
      usuario: result.usuario,
      negocio: result.negocio,
    };

    if (isMobileClient) {
      responsePayload.accessToken = result.accessToken;
      responsePayload.refreshToken = result.refreshToken;
      if (rememberTokenForMobile) {
        responsePayload.rememberToken = rememberTokenForMobile;
      }
    }

    const response = NextResponse.json(responsePayload, { status: 200 });

    response.cookies.set('access_token', result.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: ACCESS_TOKEN_TTL_SECONDS,
      path: '/',
    });

    response.cookies.set('refresh_token', result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: REFRESH_TOKEN_TTL_SECONDS,
      path: '/api/auth/refresh',
    });

    if (rememberTokenForMobile) {
      response.cookies.set('remember_token', rememberTokenForMobile, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 60 * 24 * 60 * 60,
        path: '/',
      });
    } else {
      response.cookies.set('remember_token', '', { path: '/', maxAge: 0 });
    }

    await logAudit({
      negocioId: result.negocioId,
      action: 'LOGIN_SUCCESS',
      module: 'AUTH',
      status: 'SUCCESS',
      userId: result.usuario.id,
      userName: result.usuario.nombre,
      userEmail: result.usuario.email,
      userRole: result.usuario.rol,
      description: `Inicio de sesión exitoso para ${result.usuario.email}`,
      ipAddress,
      userAgent,
      metadata: { email: result.usuario.email, clientType: isMobileClient ? 'mobile' : 'web' },
    });

    return response;
  } catch (error: any) {
    console.error('[LOGIN_ERROR]', error);
    const attemptedEmail = body.correo || body.email || 'desconocido';
    await logAudit({
      action: 'LOGIN_FAILED',
      module: 'AUTH',
      status: 'FAILED',
      description: `Intento de inicio de sesión fallido para ${attemptedEmail}`,
      errorMessage: error.message || 'Credenciales inválidas',
      ipAddress,
      userAgent,
      userEmail: typeof attemptedEmail === 'string' ? attemptedEmail : undefined,
      metadata: { email: attemptedEmail, internalError: error.message || String(error) },
    });

    return NextResponse.json({ error: 'Credenciales inválidas' }, { status: 401 });
  }
}
