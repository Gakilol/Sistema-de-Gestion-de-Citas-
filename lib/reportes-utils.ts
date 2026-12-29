/**
 * lib/reportes-utils.ts
 * Shared utilities for the Analytics & Reporting module.
 * Validates query parameters, builds date ranges, checks authorization, tenant scope, and Pro plan entitlements.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getBusinessTodayString, isValidBusinessDateString, parseLocalDateToUTC } from '@/lib/timezone';
import { getUserContext } from '@/lib/auth-helpers';
import { FOUNDER_NEGOCIO_ID } from '@/lib/tenant/constants';
import { checkFeatureGate } from '@/lib/subscriptions/entitlements';

export const ALLOWED_ROLES = ['ADMIN', 'TECH_SUPPORT'] as const;
export const MAX_DATE_RANGE_DAYS = 366;
const DAY_MS = 86_400_000;

function parseReportDate(value: string): Date | null {
  return isValidBusinessDateString(value) ? parseLocalDateToUTC(value) : null;
}

export interface ReportFilters {
  from: Date;
  to: Date;
  fromPrev: Date;
  toPrev: Date;
  rawFrom: string;
  rawTo: string;
  empleadoId?: string;
  servicioId?: string;
  clienteId?: string;
  estado?: string;
  compare: boolean;
}

export function requireReporteRole(req: NextRequest): NextResponse | null {
  const { userRole } = getUserContext(req);
  if (!userRole || !ALLOWED_ROLES.includes(userRole as any)) {
    return NextResponse.json(
      { error: 'Acceso denegado. Solo ADMIN y TECH_SUPPORT pueden acceder a los reportes.' },
      { status: 403 },
    );
  }
  return null;
}

export async function requireReporteAccess(
  req: NextRequest,
  feature: 'reports' | 'reportsExport' = 'reports',
): Promise<{ error: NextResponse } | { negocioId: string; userId: string; userRole: string }> {
  const roleError = requireReporteRole(req);
  if (roleError) return { error: roleError };
  const ctx = getUserContext(req);
  const negocioId = ctx.negocioId || FOUNDER_NEGOCIO_ID;
  const gate = await checkFeatureGate(negocioId, feature);
  if (!gate.allowed) return { error: gate.response };
  return { negocioId, userId: ctx.userId || '', userRole: ctx.userRole || 'ADMIN' };
}

export function parseReportFilters(req: NextRequest): { filters: ReportFilters } | { error: NextResponse } {
  const sp = req.nextUrl.searchParams;
  const rawFrom = sp.get('from') || sp.get('desde') || '';
  const rawTo = sp.get('to') || sp.get('hasta') || '';

  const today = parseReportDate(getBusinessTodayString())!;
  const fromDay = rawFrom ? parseReportDate(rawFrom) : new Date(today.getTime() - 29 * DAY_MS);
  const toDay = rawTo ? parseReportDate(rawTo) : today;

  if (!fromDay || !toDay) {
    return { error: NextResponse.json({ error: 'Fechas inválidas. Use el formato YYYY-MM-DD.' }, { status: 400 }) };
  }

  if (fromDay > toDay) {
    return { error: NextResponse.json({ error: 'La fecha de inicio no puede ser mayor a la fecha de fin.' }, { status: 400 }) };
  }

  const rangeDays = (toDay.getTime() - fromDay.getTime()) / DAY_MS;
  if (rangeDays > MAX_DATE_RANGE_DAYS) {
    return { error: NextResponse.json({ error: `El rango de fechas no puede superar los ${MAX_DATE_RANGE_DAYS} días.` }, { status: 400 }) };
  }

  const fromDate = fromDay;
  const toDate = new Date(toDay.getTime() + DAY_MS - 1);
  const toPrev = new Date(fromDay.getTime() - 1);
  const fromPrev = new Date(fromDay.getTime() - (rangeDays + 1) * DAY_MS);

  const empleadoId = sanitizeId(sp.get('empleadoId') || sp.get('professionalId') || '');
  const servicioId = sanitizeId(sp.get('servicioId') || sp.get('serviceId') || '');
  const clienteId = sanitizeId(sp.get('clienteId') || sp.get('clientId') || '');
  const estado = sanitizeEstado(sp.get('estado') || sp.get('status') || '');
  const compare = sp.get('compare') === 'true';

  return {
    filters: {
      from: fromDate,
      to: toDate,
      fromPrev,
      toPrev,
      rawFrom: rawFrom || fromDate.toISOString().split('T')[0],
      rawTo: rawTo || toDate.toISOString().split('T')[0],
      empleadoId: empleadoId || undefined,
      servicioId: servicioId || undefined,
      clienteId: clienteId || undefined,
      estado: estado || undefined,
      compare,
    },
  };
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 36);
}

const VALID_ESTADOS = ['PENDIENTE', 'CONFIRMADA', 'EN_PROGRESO', 'COMPLETADA', 'CANCELADA', 'NO_SHOW', 'REPROGRAMADA'];
function sanitizeEstado(s: string): string {
  return VALID_ESTADOS.includes(s) ? s : '';
}

export function safeRate(numerator: number, denominator: number): number {
  if (!denominator || !isFinite(denominator)) return 0;
  const result = (numerator / denominator) * 100;
  return isFinite(result) ? Math.round(result * 100) / 100 : 0;
}

export function computeDelta(current: number, previous: number): { absolute: number; percent: number | null } {
  const absolute = current - previous;
  if (previous === 0) return { absolute, percent: null };
  const percent = Math.round((absolute / previous) * 10000) / 100;
  return { absolute, percent };
}

export function jsonBigIntSafe(data: unknown): string {
  return JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? Number(v) : v));
}
