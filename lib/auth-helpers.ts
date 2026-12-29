// lib/auth-helpers.ts
import { NextRequest } from 'next/server';
import { verifyJwtSync } from '@/lib/jwt';
import { FOUNDER_NEGOCIO_ID } from '@/lib/tenant/constants';

export interface UserContext {
  userId: string | null;
  userRole: string | null;
  userEmail: string | null;
  negocioId: string | null;
}

export interface AuthenticatedTenantContext {
  userId: string;
  userRole: string;
  userEmail: string | null;
  negocioId: string;
}

export function extractRequestToken(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return req.cookies.get('access_token')?.value ?? null;
}

/**
 * Obtiene el contexto del usuario autenticado desde la solicitud.
 *
 * SEGURIDAD:
 * 1. Lee las cabeceras x-user-* y x-negocio-id inyectadas por el middleware (que ya verificó el JWT).
 * 2. Si las cabeceras no están (ej. rutas /api/auth/* que son públicas), como fallback
 *    verifica criptográficamente el JWT (Bearer o cookie) usando HMAC-SHA256.
 * 3. NUNCA confía en datos enviados directamente por el cliente sin verificación.
 *    Las cabeceras son eliminadas del cliente en middleware antes de inyectar las propias.
 */
export function getUserContext(req: NextRequest): UserContext {
  const userId = req.headers.get('x-user-id');
  const userRole = req.headers.get('x-user-role');
  const userEmail = req.headers.get('x-user-email');
  const negocioId = req.headers.get('x-negocio-id');

  if (userId && userRole) {
    return {
      userId,
      userRole,
      userEmail,
      negocioId: negocioId || FOUNDER_NEGOCIO_ID,
    };
  }

  const token = extractRequestToken(req);
  if (token) {
    const payload = verifyJwtSync(token);
    if (payload) {
      return {
        userId: payload.id,
        userRole: payload.rol,
        userEmail: payload.email,
        negocioId: payload.negocioId || FOUNDER_NEGOCIO_ID,
      };
    }
  }

  return {
    userId: null,
    userRole: null,
    userEmail: null,
    negocioId: null,
  };
}

export function requireTenantContext(req: NextRequest): AuthenticatedTenantContext | null {
  const ctx = getUserContext(req);
  if (!ctx.userId || !ctx.userRole || !ctx.negocioId) return null;
  return {
    userId: ctx.userId,
    userRole: ctx.userRole,
    userEmail: ctx.userEmail,
    negocioId: ctx.negocioId,
  };
}

export function getScopedAppointmentWhere(
  userId: string,
  role: string,
  scope?: string | null,
  filterEmpleadoId?: string | null,
  negocioId?: string | null,
) {
  const tenantFilter = negocioId ? { negocioId } : {};

  if (role === 'EMPLEADO') {
    return { ...tenantFilter, empleado_id: userId };
  }

  // Si se pide explícitamente ver sólo 'mine' (Mi agenda)
  if (scope === 'mine') {
    return { ...tenantFilter, empleado_id: userId };
  }

  // Para ADMIN y TECH_SUPPORT por defecto es agenda global ('all'), opcionalmente filtrada por empleado_id
  if (filterEmpleadoId && filterEmpleadoId !== '') {
    return { ...tenantFilter, empleado_id: filterEmpleadoId };
  }

  return { ...tenantFilter };
}

export function getDefaultAppointmentScope(role: string): 'mine' | 'all' {
  return role === 'EMPLEADO' ? 'mine' : 'all';
}
