export type SubscriptionPlanId = 'FREE' | 'PRO_MENSUAL' | 'PRO_ANUAL' | 'FOUNDER';
export type SubscriptionStatusId = 'ACTIVA' | 'PRUEBA' | 'GRACIA' | 'VENCIDA' | 'CANCELADA';

export type PlanFeatureKey =
  | 'aiAssistant'
  | 'pushReminders'
  | 'reports'
  | 'reportsExport'
  | 'waitlist'
  | 'inactiveClients'
  | 'audit'
  | 'customBranding'
  | 'advancedOverlap';

export interface PlanDefinition {
  id: SubscriptionPlanId;
  nombre: string;
  descripcion: string;
  priceUsdCents: number;
  billingCycle: 'NONE' | 'MONTHLY' | 'ANNUAL' | 'LIFETIME';
  durationDays: number | null;
  monthsSaved: number;
  coversAllStaff: boolean;
  maxActiveStaff: number | null;
  maxMonthlyAppointments: number | null;
  dailyAiQuota: number;
  prioritySupport: boolean;
  features: Record<PlanFeatureKey, boolean>;
  highlights: string[];
}

export const GRACE_PERIOD_DAYS = 5;

const FREE_FEATURES: Record<PlanFeatureKey, boolean> = {
  aiAssistant: false,
  pushReminders: false,
  reports: false,
  reportsExport: false,
  waitlist: false,
  inactiveClients: false,
  audit: false,
  customBranding: false,
  advancedOverlap: false,
};

const PRO_FEATURES: Record<PlanFeatureKey, boolean> = {
  aiAssistant: true,
  pushReminders: true,
  reports: true,
  reportsExport: true,
  waitlist: true,
  inactiveClients: true,
  audit: true,
  customBranding: true,
  advancedOverlap: true,
};

export const PLAN_DEFINITIONS: Record<SubscriptionPlanId, PlanDefinition> = {
  FREE: {
    id: 'FREE',
    nombre: 'Plan Gratis',
    descripcion: 'Ideal para empezar solo y ordenar tus citas desde el celular.',
    priceUsdCents: 0,
    billingCycle: 'NONE',
    durationDays: null,
    monthsSaved: 0,
    coversAllStaff: true,
    maxActiveStaff: 1,
    maxMonthlyAppointments: 40,
    dailyAiQuota: 0,
    prioritySupport: false,
    features: FREE_FEATURES,
    highlights: [
      '1 profesional activo (dueño del local)',
      'Hasta 40 citas por mes',
      'Agenda visual estilo calendario',
      'Directorio de clientes y WhatsApp básico',
    ],
  },
  PRO_MENSUAL: {
    id: 'PRO_MENSUAL',
    nombre: 'Plan Pro Mensual',
    descripcion: 'Un solo pago del dueño cubre al local completo y hasta 10 colaboradores.',
    priceUsdCents: 1500, // $15.00 USD / mes
    billingCycle: 'MONTHLY',
    durationDays: 30,
    monthsSaved: 0,
    coversAllStaff: true,
    maxActiveStaff: 10,
    maxMonthlyAppointments: null,
    dailyAiQuota: 30,
    prioritySupport: false,
    features: PRO_FEATURES,
    highlights: [
      'Cubre al dueño y hasta 10 colaboradores sin costo extra por barbero',
      'Citas ilimitadas todo el mes',
      'Asistente IA por voz y chat para agendar en segundos',
      'Notificaciones Push automáticas en Android e iOS',
      'Reportes completos + exportación PDF, Excel y CSV',
      'Lista de espera, reactivación de clientes inactivos y marca propia',
    ],
  },
  PRO_ANUAL: {
    id: 'PRO_ANUAL',
    nombre: 'Plan Pro Anual',
    descripcion: 'Ahorra 2 meses gratis ($30 USD) con equipo ilimitado para todo el año.',
    priceUsdCents: 15000, // $150.00 USD / año (2 meses gratis vs $180)
    billingCycle: 'ANNUAL',
    durationDays: 365,
    monthsSaved: 2,
    coversAllStaff: true,
    maxActiveStaff: null,
    maxMonthlyAppointments: null,
    dailyAiQuota: 60,
    prioritySupport: true,
    features: PRO_FEATURES,
    highlights: [
      'Ahorras 2 meses gratis al año ($150 en lugar de $180)',
      'Cubre a TODO tu equipo con colaboradores ilimitados',
      'Citas ilimitadas y cuota diaria ampliada del Asistente IA',
      'Push automáticos, reportes PDF/Excel, lista de espera y auditoría',
      'Soporte prioritario directo por WhatsApp',
    ],
  },
  FOUNDER: {
    id: 'FOUNDER',
    nombre: 'Plan Fundador',
    descripcion: 'Acceso vitalicio completo para el local fundador.',
    priceUsdCents: 0,
    billingCycle: 'LIFETIME',
    durationDays: null,
    monthsSaved: 0,
    coversAllStaff: true,
    maxActiveStaff: null,
    maxMonthlyAppointments: null,
    dailyAiQuota: 60,
    prioritySupport: true,
    features: PRO_FEATURES,
    highlights: [
      'Todos los módulos Pro habilitados sin vencimiento',
      'Profesionales y citas ilimitadas',
    ],
  },
};

export interface SubscriptionRecordLike {
  plan: SubscriptionPlanId;
  estado: SubscriptionStatusId;
  finPeriodo: Date | null;
  finGracia: Date | null;
}

export interface EvaluatedSubscription {
  storedPlan: SubscriptionPlanId;
  effectivePlan: SubscriptionPlanId;
  effectiveStatus: SubscriptionStatusId;
  isInGracePeriod: boolean;
  daysRemaining: number | null;
}

export function evaluateSubscriptionState(
  record: SubscriptionRecordLike | null | undefined,
  now: Date = new Date(),
): EvaluatedSubscription {
  if (!record || record.plan === 'FREE') {
    return {
      storedPlan: 'FREE',
      effectivePlan: 'FREE',
      effectiveStatus: 'ACTIVA',
      isInGracePeriod: false,
      daysRemaining: null,
    };
  }

  if (record.plan === 'FOUNDER') {
    return {
      storedPlan: 'FOUNDER',
      effectivePlan: 'FOUNDER',
      effectiveStatus: 'ACTIVA',
      isInGracePeriod: false,
      daysRemaining: null,
    };
  }

  if (record.estado === 'VENCIDA' || record.estado === 'CANCELADA') {
    // Si está cancelada pero el período pagado aún no termina, mantener acceso hasta finPeriodo
    if (record.estado === 'CANCELADA' && record.finPeriodo && record.finPeriodo.getTime() > now.getTime()) {
      const daysRemaining = Math.ceil((record.finPeriodo.getTime() - now.getTime()) / 86_400_000);
      return {
        storedPlan: record.plan,
        effectivePlan: record.plan,
        effectiveStatus: 'CANCELADA',
        isInGracePeriod: false,
        daysRemaining,
      };
    }
    return {
      storedPlan: record.plan,
      effectivePlan: 'FREE',
      effectiveStatus: record.estado,
      isInGracePeriod: false,
      daysRemaining: 0,
    };
  }

  if (!record.finPeriodo) {
    return {
      storedPlan: record.plan,
      effectivePlan: record.plan,
      effectiveStatus: record.estado,
      isInGracePeriod: false,
      daysRemaining: null,
    };
  }

  const nowMs = now.getTime();
  const periodEndMs = record.finPeriodo.getTime();
  if (periodEndMs >= nowMs) {
    return {
      storedPlan: record.plan,
      effectivePlan: record.plan,
      effectiveStatus: record.estado === 'PRUEBA' ? 'PRUEBA' : 'ACTIVA',
      isInGracePeriod: false,
      daysRemaining: Math.ceil((periodEndMs - nowMs) / 86_400_000),
    };
  }

  const graceEndMs = record.finGracia
    ? record.finGracia.getTime()
    : periodEndMs + GRACE_PERIOD_DAYS * 86_400_000;

  if (graceEndMs >= nowMs) {
    return {
      storedPlan: record.plan,
      effectivePlan: record.plan,
      effectiveStatus: 'GRACIA',
      isInGracePeriod: true,
      daysRemaining: Math.ceil((graceEndMs - nowMs) / 86_400_000),
    };
  }

  return {
    storedPlan: record.plan,
    effectivePlan: 'FREE',
    effectiveStatus: 'VENCIDA',
    isInGracePeriod: false,
    daysRemaining: 0,
  };
}

export interface BusinessEntitlements extends EvaluatedSubscription {
  isPro: boolean;
  coversAllStaff: boolean;
  maxActiveStaff: number | null;
  maxMonthlyAppointments: number | null;
  dailyAiQuota: number;
  prioritySupport: boolean;
  features: Record<PlanFeatureKey, boolean>;
}

export function resolveBusinessEntitlements(
  record: SubscriptionRecordLike | null | undefined,
  now: Date = new Date(),
): BusinessEntitlements {
  const evaluated = evaluateSubscriptionState(record, now);
  const def = PLAN_DEFINITIONS[evaluated.effectivePlan];

  return {
    ...evaluated,
    isPro: evaluated.effectivePlan !== 'FREE',
    coversAllStaff: def.coversAllStaff,
    maxActiveStaff: def.maxActiveStaff,
    maxMonthlyAppointments: def.maxMonthlyAppointments,
    dailyAiQuota: def.dailyAiQuota,
    prioritySupport: def.prioritySupport,
    features: { ...def.features },
  };
}

export function calculateNextPeriodEnd(
  plan: 'PRO_MENSUAL' | 'PRO_ANUAL',
  now: Date = new Date(),
  currentPeriodEnd?: Date | null,
): Date {
  const days = plan === 'PRO_ANUAL' ? 365 : 30;
  const baseMs =
    currentPeriodEnd && currentPeriodEnd.getTime() > now.getTime()
      ? currentPeriodEnd.getTime()
      : now.getTime();
  return new Date(baseMs + days * 86_400_000);
}

export const FEATURE_LABELS: Record<PlanFeatureKey, string> = {
  aiAssistant: 'Asistente IA por voz y chat',
  pushReminders: 'Notificaciones Push automáticas',
  reports: 'Reportes avanzados del negocio',
  reportsExport: 'Exportación a PDF, Excel y CSV',
  waitlist: 'Lista de espera inteligente',
  inactiveClients: 'Reactivación de clientes inactivos',
  audit: 'Bitácora de auditoría y seguridad',
  customBranding: 'Marca propia del local en mensajes',
  advancedOverlap: 'Control avanzado de traslapes',
};
