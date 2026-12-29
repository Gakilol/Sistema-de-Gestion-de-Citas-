import { NextRequest, NextResponse } from 'next/server';
import { getUserContext } from '@/lib/auth-helpers';
import { logAudit } from './audit-logger';
import { checkFeatureGate } from '@/lib/subscriptions/entitlements';
import { FOUNDER_NEGOCIO_ID } from '@/lib/tenant/constants';

export const ALLOWED_AUDIT_ROLES = ['ADMIN', 'TECH_SUPPORT'];

export function checkAuditAuth(
  req: NextRequest,
): { error: NextResponse } | { userId: string; role: string; email: string; negocioId: string } {
  const { userId, userRole: role, userEmail: email, negocioId } = getUserContext(req);

  if (!userId || !role || !ALLOWED_AUDIT_ROLES.includes(role)) {
    const forwardedFor = req.headers.get('x-forwarded-for');
    const realIp = req.headers.get('x-real-ip');
    let ip = forwardedFor ? forwardedFor.split(',')[0].trim() : (realIp || '');
    if (ip) {
      const parts = ip.split('.');
      if (parts.length === 4) ip = `${parts[0]}.${parts[1]}.xxx.xxx`;
    }
    const userAgent = req.headers.get('user-agent') || 'desconocido';

    logAudit({
      negocioId: negocioId || null,
      action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
      module: 'AUDITORIA',
      status: 'FAILED',
      description: `Intento de acceso no autorizado a la auditoría del sistema (ruta: ${req.nextUrl.pathname})`,
      errorMessage: 'Acceso denegado: Rol o sesión no válidos',
      userId: userId || undefined,
      userRole: role || undefined,
      userEmail: email || undefined,
      ipAddress: ip || undefined,
      userAgent: userAgent || undefined,
    });

    return {
      error: NextResponse.json({ error: 'Acceso denegado. Rol no autorizado.' }, { status: 403 }),
    };
  }

  return { userId, role, email: email || '', negocioId: negocioId || FOUNDER_NEGOCIO_ID };
}

export async function checkAuditAccessWithPlan(
  req: NextRequest,
): Promise<{ error: NextResponse } | { userId: string; role: string; email: string; negocioId: string }> {
  const auth = checkAuditAuth(req);
  if ('error' in auth) return auth;
  const gate = await checkFeatureGate(auth.negocioId, 'audit');
  if (!gate.allowed) return { error: gate.response };
  return auth;
}
