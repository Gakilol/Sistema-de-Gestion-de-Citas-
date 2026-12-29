import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { getJwtSecret } from '@/lib/security-secrets';
import { FOUNDER_NEGOCIO_ID } from '@/lib/tenant/constants';

const ALLOWED_MOBILE_ORIGINS = new Set([
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

export function getAllowedCorsOrigin(req: NextRequest): string | null {
  const origin = req.headers.get('origin');
  if (!origin) return null;
  if (origin === req.nextUrl.origin) return origin;
  if (ALLOWED_MOBILE_ORIGINS.has(origin)) return origin;
  const configured = process.env.ALLOWED_MOBILE_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean) ?? [];
  if (configured.includes(origin)) return origin;
  return null;
}

function attachCorsHeaders(res: NextResponse, origin: string | null): NextResponse {
  if (!origin) return res;
  res.headers.set('Access-Control-Allow-Origin', origin);
  res.headers.set('Access-Control-Allow-Credentials', 'true');
  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Client-Platform, X-Device-Token');
  res.headers.set('Vary', 'Origin');
  return res;
}

function readAuthToken(req: NextRequest): string | undefined {
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return req.cookies.get('access_token')?.value;
}

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const corsOrigin = path.startsWith('/api/') ? getAllowedCorsOrigin(req) : null;

  // Preflight CORS para clientes Capacitor / móviles
  if (req.method === 'OPTIONS' && path.startsWith('/api/')) {
    return attachCorsHeaders(new NextResponse(null, { status: 204 }), corsOrigin);
  }

  const token = readAuthToken(req);
  const jwtSecret = getJwtSecret();

  // Rutas y APIs públicas excluidas de protección por token
  const isPublicPath =
    path === '/' ||
    path === '/login' ||
    path === '/registro' ||
    path === '/unirse' ||
    path === '/descargar' ||
    path === '/olvide-contrasena' ||
    path === '/restablecer-contrasena' ||
    path === '/manifest.webmanifest' ||
    path === '/sw.js' ||
    path.startsWith('/invitacion/') ||
    path.startsWith('/api/auth') ||
    path.startsWith('/api/onboarding/') ||
    path.startsWith('/api/invitaciones/publica') ||
    path.startsWith('/api/invitaciones/aceptar') ||
    path.startsWith('/api/suscripcion/webhook') ||
    path.startsWith('/api/cron/') ||
    path.startsWith('/cita/calendario/') || // Página pública de calendario (protegida por HMAC)
    path.startsWith('/api/cita/calendario/') || // API pública de calendario (protegida por HMAC)
    path.startsWith('/_next') ||
    path.startsWith('/favicon.ico') ||
    path.startsWith('/logo') ||
    path.startsWith('/icon') ||
    path.startsWith('/apple-icon') ||
    path === '/icon.svg';

  if (isPublicPath) {
    if (token && (path === '/login' || path === '/') && jwtSecret) {
      try {
        await jwtVerify(token, new TextEncoder().encode(jwtSecret));
        return NextResponse.redirect(new URL('/citas', req.url));
      } catch {
        const response = NextResponse.next();
        response.cookies.delete('access_token');
        return response;
      }
    }
    return attachCorsHeaders(NextResponse.next(), corsOrigin);
  }

  if (!jwtSecret) {
    console.error('[SECURITY_CONFIGURATION] JWT_SECRET is not configured. Rejecting protected requests.');
    if (path.startsWith('/api/')) {
      return attachCorsHeaders(
        NextResponse.json({ error: 'Configuración de seguridad incorrecta' }, { status: 503 }),
        corsOrigin,
      );
    }
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('redirect', path);
    return NextResponse.redirect(loginUrl);
  }

  if (!token) {
    if (path.startsWith('/api/')) {
      return attachCorsHeaders(NextResponse.json({ error: 'No autorizado' }, { status: 401 }), corsOrigin);
    }
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('redirect', path);
    return NextResponse.redirect(loginUrl);
  }

  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(jwtSecret));
    const userRole = payload.rol as string;
    const negocioId = (payload.negocioId as string | undefined) || FOUNDER_NEGOCIO_ID;

    const allowedRoles = ['ADMIN', 'EMPLEADO', 'TECH_SUPPORT'];
    if (!allowedRoles.includes(userRole)) {
      if (path.startsWith('/api/')) {
        return attachCorsHeaders(NextResponse.json({ error: 'Rol no autorizado' }, { status: 403 }), corsOrigin);
      }
      return NextResponse.redirect(new URL('/login', req.url));
    }

    const reportesRestringidos = ['ADMIN', 'TECH_SUPPORT'];
    const isReportesPath = path.startsWith('/reportes') || path.startsWith('/api/reportes');
    if (isReportesPath && !reportesRestringidos.includes(userRole)) {
      if (path.startsWith('/api/')) {
        return attachCorsHeaders(
          NextResponse.json({ error: 'Acceso denegado. Solo ADMIN y TECH_SUPPORT pueden acceder a los reportes.' }, { status: 403 }),
          corsOrigin,
        );
      }
      return NextResponse.redirect(new URL('/dashboard', req.url));
    }

    const isAuditoriaPath = path.startsWith('/auditoria') || path.startsWith('/api/auditoria');
    if (isAuditoriaPath && !reportesRestringidos.includes(userRole)) {
      if (path.startsWith('/api/')) {
        return attachCorsHeaders(
          NextResponse.json({ error: 'Acceso denegado. Solo ADMIN y TECH_SUPPORT pueden acceder a la auditoría.' }, { status: 403 }),
          corsOrigin,
        );
      }
      return NextResponse.redirect(new URL('/dashboard', req.url));
    }

    if (path.startsWith('/api/admin') && userRole !== 'TECH_SUPPORT') {
      return attachCorsHeaders(
        NextResponse.json({ error: 'Acceso restringido a soporte técnico.' }, { status: 403 }),
        corsOrigin,
      );
    }

    // Eliminar cualquier cabecera x-user-* / x-negocio-id entrante para prevenir spoofing
    const requestHeaders = new Headers(req.headers);
    requestHeaders.delete('x-user-id');
    requestHeaders.delete('x-user-role');
    requestHeaders.delete('x-user-email');
    requestHeaders.delete('x-negocio-id');

    requestHeaders.set('x-user-id', payload.id as string);
    requestHeaders.set('x-user-role', userRole);
    requestHeaders.set('x-user-email', payload.email as string);
    requestHeaders.set('x-negocio-id', negocioId);

    return attachCorsHeaders(
      NextResponse.next({
        request: {
          headers: requestHeaders,
        },
      }),
      corsOrigin,
    );
  } catch {
    if (path.startsWith('/api/')) {
      return attachCorsHeaders(
        NextResponse.json({ error: 'Token inválido o expirado' }, { status: 401 }),
        corsOrigin,
      );
    }

    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('redirect', path);
    const response = NextResponse.redirect(loginUrl);
    response.cookies.delete('access_token');
    return response;
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
