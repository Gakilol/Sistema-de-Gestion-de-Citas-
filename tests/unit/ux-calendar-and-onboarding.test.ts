import { describe, expect, test } from 'vitest';
import {
  buildStaffInvitationMessage,
  formatShortInviteCode,
  parseInviteInput,
} from '@/lib/tenant/invitations';
import {
  getNextAppointmentAction,
  getQuickDateShortcuts,
  getRepeatAppointmentDate,
  groupAvailableSlotsByPeriod,
} from '@/lib/appointments/quick-actions';

describe('Staff invite code parsing and WhatsApp onboarding copy', () => {
  test('normalizes 6-char invite codes with spaces, dashes, or lowercase', () => {
    expect(parseInviteInput('k7p-9m2')).toEqual({ mode: 'code', value: 'K7P9M2' });
    expect(parseInviteInput('  k7p 9m2  ')).toEqual({ mode: 'code', value: 'K7P9M2' });
    expect(parseInviteInput('K7P9M2')).toEqual({ mode: 'code', value: 'K7P9M2' });
  });

  test('extracts invitation token when collaborator pastes full invite URL', () => {
    const token = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6';
    expect(parseInviteInput(`https://novacita.app/invitacion/${token}`)).toEqual({
      mode: 'token',
      value: token,
    });
    expect(parseInviteInput(`  /invitacion/${token}?utm=wa  `)).toEqual({
      mode: 'token',
      value: token,
    });
  });

  test('returns null for empty or invalid short invite inputs', () => {
    expect(parseInviteInput('')).toBeNull();
    expect(parseInviteInput('   ')).toBeNull();
    expect(parseInviteInput('AB')).toBeNull();
  });

  test('formats 6-char code with a dash in the middle for easy verbal dictation', () => {
    expect(formatShortInviteCode('K7P9M2')).toBe('K7P-9M2');
    expect(formatShortInviteCode('k7p-9m2')).toBe('K7P-9M2');
  });

  test('includes app download link and short code instructions in WhatsApp message when provided', () => {
    const msg = buildStaffInvitationMessage({
      businessName: 'Barbería El Rey',
      staffName: 'Kevin',
      inviteUrl: 'https://novacita.app/invitacion/token1234567890',
      downloadUrl: 'https://novacita.app/descargar',
      shortCode: 'K7M9P2',
    });
    expect(msg).toContain('Barbería El Rey');
    expect(msg).toContain('K7M9P2');
    expect(msg).toContain('https://novacita.app/descargar');
    expect(msg).toContain('Unirme a una barbería');
  });
});

describe('Quick appointment actions, repeat dates, and time slot grouping', () => {
  test('returns contextual primary next action for active appointment states', () => {
    expect(getNextAppointmentAction('PENDIENTE')).toEqual({
      nextEstado: 'CONFIRMADA',
      label: 'Confirmar cita',
      tone: 'blue',
    });
    expect(getNextAppointmentAction('CONFIRMADA')).toEqual({
      nextEstado: 'EN_PROGRESO',
      label: 'Iniciar atención',
      tone: 'primary',
    });
    expect(getNextAppointmentAction('REPROGRAMADA')).toEqual({
      nextEstado: 'EN_PROGRESO',
      label: 'Iniciar atención',
      tone: 'primary',
    });
    expect(getNextAppointmentAction('EN_PROGRESO')).toEqual({
      nextEstado: 'COMPLETADA',
      label: 'Marcar completada',
      tone: 'emerald',
    });
    expect(getNextAppointmentAction('COMPLETADA')).toBeNull();
    expect(getNextAppointmentAction('CANCELADA')).toBeNull();
    expect(getNextAppointmentAction('NO_SHOW')).toBeNull();
  });

  test('computes repeat appointment date safely across month and year boundaries without UTC drift', () => {
    expect(getRepeatAppointmentDate('2026-09-15', 15)).toBe('2026-09-30');
    expect(getRepeatAppointmentDate('2026-09-20', 15)).toBe('2026-10-05');
    expect(getRepeatAppointmentDate('2026-12-25', 14)).toBe('2027-01-08');
    expect(getRepeatAppointmentDate('2026-09-15T00:00:00.000Z', 7)).toBe('2026-09-22');
  });

  test('groups available slots into morning, afternoon, and evening sorted chronologically', () => {
    const grouped = groupAvailableSlotsByPeriod([
      { hora: '19:00', disponible: true },
      { hora: '09:30', disponible: true },
      { hora: '10:00', disponible: false },
      { hora: '12:00', disponible: true },
      { hora: '08:00', disponible: true },
      { hora: '15:30', disponible: true },
      { hora: '18:00', disponible: true },
      { hora: '14:00', disponible: false },
    ]);

    expect(grouped).toEqual({
      manana: ['08:00', '09:30'],
      tarde: ['12:00', '15:30'],
      noche: ['18:00', '19:00'],
    });
  });

  test('generates quick date shortcuts for today, tomorrow, and next week', () => {
    const shortcuts = getQuickDateShortcuts('2026-09-15');
    expect(shortcuts.map((s) => ({ id: s.id, date: s.date }))).toEqual([
      { id: 'hoy', date: '2026-09-15' },
      { id: 'manana', date: '2026-09-16' },
      { id: 'semana', date: '2026-09-22' },
    ]);
  });
});
