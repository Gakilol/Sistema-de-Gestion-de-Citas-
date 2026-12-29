import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { FOUNDER_NEGOCIO_ID } from '@/lib/tenant/constants';
import { getBusinessTodayString } from '@/lib/timezone';
import {
  FEATURE_LABELS,
  GRACE_PERIOD_DAYS,
  PLAN_DEFINITIONS,
  calculateNextPeriodEnd,
  resolveBusinessEntitlements,
  type BusinessEntitlements,
  type PlanFeatureKey,
  type SubscriptionPlanId,
} from './plans';

export interface BusinessUsage {
  activeStaff: number;
  maxActiveStaff: number | null;
  monthlyAppointments: number;
  maxMonthlyAppointments: number | null;
}

export interface BusinessSubscriptionOverview {
  entitlements: BusinessEntitlements;
  usage: BusinessUsage;
  finPeriodo: string | null;
  finGracia: string | null;
  proveedor: string;
  cancelAtPeriodEnd: boolean;
}

function getCurrentBusinessMonthUtcRange() {
  const today = getBusinessTodayString(); // YYYY-MM-DD in America/Costa_Rica
  const [year, month] = today.split('-').map(Number);
  const start = new Date(Date.UTC(year, month - 1, 1));
  const nextMonthStart = new Date(Date.UTC(year, month, 1));
  return { start, nextMonthStart };
}

export async function ensureBusinessSubscriptionRecord(negocioId: string) {
  const existing = await prisma.suscripcionNegocio.findUnique({
    where: { negocioId },
  });
  if (existing) return existing;

  const isFounder = negocioId === FOUNDER_NEGOCIO_ID;
  return prisma.suscripcionNegocio.upsert({
    where: { negocioId },
    update: {},
    create: {
      negocioId,
      plan: isFounder ? 'FOUNDER' : 'FREE',
      estado: 'ACTIVA',
      proveedor: isFounder ? 'MANUAL_TRANSFER' : 'PAYPAL',
    },
  });
}

export async function getBusinessEntitlements(negocioId: string): Promise<BusinessEntitlements> {
  if (negocioId === FOUNDER_NEGOCIO_ID) {
    return resolveBusinessEntitlements({
      plan: 'FOUNDER',
      estado: 'ACTIVA',
      finPeriodo: null,
      finGracia: null,
    });
  }

  const record = await prisma.suscripcionNegocio.findUnique({
    where: { negocioId },
    select: { plan: true, estado: true, finPeriodo: true, finGracia: true },
  });

  if (!record) {
    return resolveBusinessEntitlements({
      plan: 'FREE',
      estado: 'ACTIVA',
      finPeriodo: null,
      finGracia: null,
    });
  }

  return resolveBusinessEntitlements({
    plan: record.plan as SubscriptionPlanId,
    estado: record.estado,
    finPeriodo: record.finPeriodo,
    finGracia: record.finGracia,
  });
}

export async function getBusinessSubscriptionOverview(
  negocioId: string,
): Promise<BusinessSubscriptionOverview> {
  const { start, nextMonthStart } = getCurrentBusinessMonthUtcRange();
  const [record, activeStaff, monthlyAppointments] = await Promise.all([
    ensureBusinessSubscriptionRecord(negocioId),
    prisma.empleado.count({
      where: {
        negocioId,
        activo: true,
        rol: { not: 'TECH_SUPPORT' },
      },
    }),
    prisma.cita.count({
      where: {
        negocioId,
        estado: { not: 'CANCELADA' },
        fecha: { gte: start, lt: nextMonthStart },
      },
    }),
  ]);

  const entitlements = resolveBusinessEntitlements({
    plan: record.plan as SubscriptionPlanId,
    estado: record.estado,
    finPeriodo: record.finPeriodo,
    finGracia: record.finGracia,
  });

  return {
    entitlements,
    usage: {
      activeStaff,
      maxActiveStaff: entitlements.maxActiveStaff,
      monthlyAppointments,
      maxMonthlyAppointments: entitlements.maxMonthlyAppointments,
    },
    finPeriodo: record.finPeriodo ? record.finPeriodo.toISOString() : null,
    finGracia: record.finGracia ? record.finGracia.toISOString() : null,
    proveedor: record.proveedor,
    cancelAtPeriodEnd: record.cancelAtPeriodEnd,
  };
}

export async function checkFeatureGate(
  negocioId: string,
  feature: PlanFeatureKey,
): Promise<{ allowed: true; entitlements: BusinessEntitlements } | { allowed: false; response: NextResponse }> {
  const entitlements = await getBusinessEntitlements(negocioId);
  if (entitlements.features[feature]) {
    return { allowed: true, entitlements };
  }

  const label = FEATURE_LABELS[feature];
  return {
    allowed: false,
    response: NextResponse.json(
      {
        error: `${label} está disponible en el Plan Pro ($15/mes o $150/año). Un solo pago del dueño cubre a todo el local y sus colaboradores.`,
        code: 'PLAN_UPGRADE_REQUIRED',
        feature,
        featureLabel: label,
        currentPlan: entitlements.effectivePlan,
        requiredPlan: 'PRO_MENSUAL',
        upgradeUrl: '/planes',
      },
      { status: 402 },
    ),
  };
}

export async function checkQuotaGate(
  negocioId: string,
  resource: 'appointments' | 'staff',
): Promise<{ allowed: true; entitlements: BusinessEntitlements } | { allowed: false; response: NextResponse }> {
  const entitlements = await getBusinessEntitlements(negocioId);

  if (resource === 'appointments' && entitlements.maxMonthlyAppointments !== null) {
    const { start, nextMonthStart } = getCurrentBusinessMonthUtcRange();
    const count = await prisma.cita.count({
      where: {
        negocioId,
        estado: { not: 'CANCELADA' },
        fecha: { gte: start, lt: nextMonthStart },
      },
    });
    if (count >= entitlements.maxMonthlyAppointments) {
      return {
        allowed: false,
        response: NextResponse.json(
          {
            error: `Alcanzaste el límite de ${entitlements.maxMonthlyAppointments} citas mensuales del Plan Gratis. Pasa al Plan Pro ($15/mes o $150/año) para citas ilimitadas para todo tu equipo.`,
            code: 'PLAN_LIMIT_REACHED',
            resource: 'appointments',
            currentCount: count,
            limit: entitlements.maxMonthlyAppointments,
            currentPlan: entitlements.effectivePlan,
            upgradeUrl: '/planes',
          },
          { status: 402 },
        ),
      };
    }
  }

  if (resource === 'staff' && entitlements.maxActiveStaff !== null) {
    const activeStaff = await prisma.empleado.count({
      where: {
        negocioId,
        activo: true,
        rol: { not: 'TECH_SUPPORT' },
      },
    });
    if (activeStaff >= entitlements.maxActiveStaff) {
      const upgradeHint =
        entitlements.effectivePlan === 'FREE'
          ? 'Pasa al Plan Pro Mensual ($15/mes, hasta 10 colaboradores) o Plan Pro Anual ($150/año, ilimitados). Un solo pago cubre a todo el equipo.'
          : 'Pasa al Plan Pro Anual ($150/año) para tener colaboradores ilimitados.';
      return {
        allowed: false,
        response: NextResponse.json(
          {
            error: `Tu plan actual (${PLAN_DEFINITIONS[entitlements.effectivePlan].nombre}) permite hasta ${entitlements.maxActiveStaff} profesional(es) activo(s). ${upgradeHint}`,
            code: 'PLAN_LIMIT_REACHED',
            resource: 'staff',
            currentCount: activeStaff,
            limit: entitlements.maxActiveStaff,
            currentPlan: entitlements.effectivePlan,
            upgradeUrl: '/planes',
          },
          { status: 402 },
        ),
      };
    }
  }

  return { allowed: true, entitlements };
}

export async function activatePaidPlanForBusiness(params: {
  negocioId: string;
  plan: 'PRO_MENSUAL' | 'PRO_ANUAL';
  proveedor: 'PAYPAL' | 'MANUAL_TRANSFER' | 'TILOPAY' | 'GOOGLE_PLAY' | 'APPLE_IAP';
  paypalSubscriptionId?: string | null;
  notasInternas?: string | null;
}) {
  const now = new Date();
  const current = await ensureBusinessSubscriptionRecord(params.negocioId);
  const finPeriodo = calculateNextPeriodEnd(params.plan, now, current.finPeriodo);
  const finGracia = new Date(finPeriodo.getTime() + GRACE_PERIOD_DAYS * 86_400_000);

  return prisma.suscripcionNegocio.update({
    where: { id: current.id },
    data: {
      plan: params.plan,
      estado: 'ACTIVA',
      proveedor: params.proveedor,
      ...(params.paypalSubscriptionId !== undefined
        ? { paypalSubscriptionId: params.paypalSubscriptionId }
        : {}),
      inicioPeriodo: now,
      finPeriodo,
      finGracia,
      cancelAtPeriodEnd: false,
      ...(params.notasInternas ? { notasInternas: params.notasInternas } : {}),
    },
  });
}
