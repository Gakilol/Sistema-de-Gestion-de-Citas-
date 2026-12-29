import { describe, expect, test } from 'vitest';
import {
  BUSINESS_TEMPLATES,
  getDefaultBusinessSchedule,
  getStarterServicesForType,
} from '@/lib/tenant/business-templates';
import {
  INVITATION_TTL_HOURS,
  buildStaffInvitationMessage,
  buildStaffInvitationWhatsAppUrl,
  generateInvitationToken,
  generateShortInviteCode,
  hashInvitationToken,
  isInvitationUsable,
} from '@/lib/tenant/invitations';

describe('Onboarding templates & staff invitations', () => {
  const prevSecret = process.env.JWT_SECRET;

  test('provides ready-to-use starter templates for barbershops and salons', () => {
    expect(BUSINESS_TEMPLATES.BARBERIA.servicios.length).toBeGreaterThanOrEqual(3);
    expect(getStarterServicesForType('BARBERIA')[0].duracion).toBeGreaterThan(0);
    expect(getStarterServicesForType('UNKNOWN_TYPE').length).toBeGreaterThanOrEqual(2);

    const schedule = getDefaultBusinessSchedule();
    expect(schedule.lunes.abierto).toBe(true);
    expect(schedule.sabado.abierto).toBe(true);
    expect(schedule.domingo.abierto).toBe(false);
  });

  test('generates cryptographically strong unique tokens and unambiguous 6-char codes', () => {
    const t1 = generateInvitationToken();
    const t2 = generateInvitationToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(40);

    const code = generateShortInviteCode();
    expect(code).toMatch(/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
  });

  test('hashes invitation tokens deterministically using server secret', () => {
    process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
    try {
      const token = 'sample-invite-token-abc123';
      const h1 = hashInvitationToken(token);
      const h2 = hashInvitationToken(token);
      expect(h1).toBe(h2);
      expect(h1).not.toBe(token);
      expect(h1.length).toBe(64);
    } finally {
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;
    }
  });

  test('evaluates invitation usability across active, expired, accepted, and revoked states', () => {
    const now = new Date('2026-12-29T12:00:00Z');
    const future = new Date(now.getTime() + INVITATION_TTL_HOURS * 3600 * 1000);
    const past = new Date(now.getTime() - 1000);

    expect(isInvitationUsable({ expiresAt: future, acceptedAt: null, revokedAt: null }, now)).toEqual({ ok: true });
    expect(isInvitationUsable({ expiresAt: past, acceptedAt: null, revokedAt: null }, now)).toEqual({
      ok: false,
      reason: 'EXPIRED',
    });
    expect(isInvitationUsable({ expiresAt: future, acceptedAt: now, revokedAt: null }, now)).toEqual({
      ok: false,
      reason: 'ACCEPTED',
    });
    expect(isInvitationUsable({ expiresAt: future, acceptedAt: null, revokedAt: now }, now)).toEqual({
      ok: false,
      reason: 'REVOKED',
    });
  });

  test('builds WhatsApp invitation link with business name and direct invite URL', () => {
    const msg = buildStaffInvitationMessage({
      businessName: 'Barbería El Crack',
      staffName: 'Carlos',
      inviteUrl: 'https://novacita.app/invitacion/abc123',
      shortCode: 'K7M9P2',
    });
    expect(msg).toContain('Barbería El Crack');
    expect(msg).toContain('Carlos');
    expect(msg).toContain('https://novacita.app/invitacion/abc123');
    expect(msg).toContain('K7M9P2');

    const urlWithPhone = buildStaffInvitationWhatsAppUrl({
      phone: '8888-7777',
      businessName: 'Barbería El Crack',
      staffName: 'Carlos',
      inviteUrl: 'https://novacita.app/invitacion/abc123',
      shortCode: 'K7M9P2',
    });
    expect(urlWithPhone).toContain('https://wa.me/50688887777?text=');

    const urlWithoutPhone = buildStaffInvitationWhatsAppUrl({
      businessName: 'Barbería El Crack',
      staffName: 'Carlos',
      inviteUrl: 'https://novacita.app/invitacion/abc123',
      shortCode: 'K7M9P2',
    });
    expect(urlWithoutPhone).toContain('https://wa.me/?text=');
  });
});
