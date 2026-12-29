import { describe, expect, test } from 'vitest';
import {
  GRACE_PERIOD_DAYS,
  PLAN_DEFINITIONS,
  calculateNextPeriodEnd,
  evaluateSubscriptionState,
  resolveBusinessEntitlements,
} from '@/lib/subscriptions/plans';

describe('Freemium & Pro subscriptions (per business, covering all staff)', () => {
  test('pins exact confirmed USD pricing ($0 Free, $15 Monthly, $150 Annual = 2 months free)', () => {
    expect(PLAN_DEFINITIONS.FREE.priceUsdCents).toBe(0);
    expect(PLAN_DEFINITIONS.PRO_MENSUAL.priceUsdCents).toBe(1500);
    expect(PLAN_DEFINITIONS.PRO_ANUAL.priceUsdCents).toBe(15000);
    expect(PLAN_DEFINITIONS.PRO_ANUAL.monthsSaved).toBe(2);
    expect(PLAN_DEFINITIONS.PRO_MENSUAL.coversAllStaff).toBe(true);
    expect(PLAN_DEFINITIONS.PRO_ANUAL.coversAllStaff).toBe(true);
  });

  test('FREE tier caps at 1 active staff, 40 appointments/month, and gates Pro modules', () => {
    const ent = resolveBusinessEntitlements({
      plan: 'FREE',
      estado: 'ACTIVA',
      finPeriodo: null,
      finGracia: null,
    });

    expect(ent.effectivePlan).toBe('FREE');
    expect(ent.maxActiveStaff).toBe(1);
    expect(ent.maxMonthlyAppointments).toBe(40);
    expect(ent.features.aiAssistant).toBe(false);
    expect(ent.features.pushReminders).toBe(false);
    expect(ent.features.reportsExport).toBe(false);
    expect(ent.features.waitlist).toBe(false);
    expect(ent.features.inactiveClients).toBe(false);
    expect(ent.features.audit).toBe(false);
    expect(ent.features.customBranding).toBe(false);
  });

  test('PRO_MENSUAL unlocks up to 10 staff + unlimited appointments + all Pro modules for the whole business', () => {
    const now = new Date('2026-12-29T12:00:00Z');
    const ent = resolveBusinessEntitlements(
      {
        plan: 'PRO_MENSUAL',
        estado: 'ACTIVA',
        finPeriodo: new Date('2027-01-28T12:00:00Z'),
        finGracia: null,
      },
      now,
    );

    expect(ent.effectivePlan).toBe('PRO_MENSUAL');
    expect(ent.isPro).toBe(true);
    expect(ent.maxActiveStaff).toBe(10);
    expect(ent.maxMonthlyAppointments).toBeNull();
    expect(ent.features.aiAssistant).toBe(true);
    expect(ent.features.pushReminders).toBe(true);
    expect(ent.features.reportsExport).toBe(true);
    expect(ent.features.waitlist).toBe(true);
    expect(ent.features.inactiveClients).toBe(true);
    expect(ent.features.audit).toBe(true);
    expect(ent.features.customBranding).toBe(true);
  });

  test('PRO_ANUAL unlocks unlimited staff and extended daily AI quota', () => {
    const now = new Date('2026-12-29T12:00:00Z');
    const ent = resolveBusinessEntitlements(
      {
        plan: 'PRO_ANUAL',
        estado: 'ACTIVA',
        finPeriodo: new Date('2027-12-29T12:00:00Z'),
        finGracia: null,
      },
      now,
    );

    expect(ent.effectivePlan).toBe('PRO_ANUAL');
    expect(ent.maxActiveStaff).toBeNull();
    expect(ent.maxMonthlyAppointments).toBeNull();
    expect(ent.dailyAiQuota).toBeGreaterThan(PLAN_DEFINITIONS.PRO_MENSUAL.dailyAiQuota);
  });

  test('FOUNDER (HAIR STYLE) remains permanently active with unlimited entitlements', () => {
    const ent = resolveBusinessEntitlements({
      plan: 'FOUNDER',
      estado: 'ACTIVA',
      finPeriodo: null,
      finGracia: null,
    });

    expect(ent.effectivePlan).toBe('FOUNDER');
    expect(ent.isPro).toBe(true);
    expect(ent.maxActiveStaff).toBeNull();
    expect(ent.maxMonthlyAppointments).toBeNull();
  });

  test('keeps Pro active during 5-day grace window and downgrades safely to FREE afterward', () => {
    const periodEnd = new Date('2026-12-25T00:00:00Z');
    const duringGrace = new Date('2026-12-28T00:00:00Z'); // 3 days past period end (< 5 days)
    const afterGrace = new Date('2027-01-02T00:00:00Z'); // 8 days past period end (> 5 days)

    expect(GRACE_PERIOD_DAYS).toBe(5);

    const stateGrace = evaluateSubscriptionState(
      { plan: 'PRO_MENSUAL', estado: 'ACTIVA', finPeriodo: periodEnd, finGracia: null },
      duringGrace,
    );
    expect(stateGrace.effectiveStatus).toBe('GRACIA');
    expect(stateGrace.effectivePlan).toBe('PRO_MENSUAL');

    const stateExpired = evaluateSubscriptionState(
      { plan: 'PRO_MENSUAL', estado: 'ACTIVA', finPeriodo: periodEnd, finGracia: null },
      afterGrace,
    );
    expect(stateExpired.effectiveStatus).toBe('VENCIDA');
    expect(stateExpired.effectivePlan).toBe('FREE');
  });

  test('calculates renewal period end (+30 days monthly, +365 days annual) preserving remaining paid days', () => {
    const now = new Date('2026-12-29T00:00:00Z');
    const monthly = calculateNextPeriodEnd('PRO_MENSUAL', now, null);
    expect(monthly.toISOString()).toBe('2027-01-28T00:00:00.000Z');

    const annual = calculateNextPeriodEnd('PRO_ANUAL', now, null);
    expect(annual.toISOString()).toBe('2027-12-29T00:00:00.000Z');

    // Renewing early extends from existing active period end
    const existingEnd = new Date('2027-01-10T00:00:00Z');
    const extended = calculateNextPeriodEnd('PRO_MENSUAL', now, existingEnd);
    expect(extended.toISOString()).toBe('2027-02-09T00:00:00.000Z');
  });
});
