import { describe, expect, test } from 'vitest';
import {
  buildAppointmentReminderPayload,
  isUpcomingReminderWindow,
  isWebPushConfigured,
} from '@/lib/push/web-push';
import {
  buildMobileAuthHeaders,
  detectClientRuntime,
  resolveApiUrl,
} from '@/lib/platform/runtime';

describe('Push reminders & mobile runtime helpers', () => {
  test('identifies appointments inside the 10-30 minute reminder window without false positives', () => {
    // Appointment at 10:20, current time 10:00 -> 20 min ahead -> inside window
    expect(isUpcomingReminderWindow('2026-12-29', '10:20', '2026-12-29', '10:00')).toBe(true);
    // Appointment at 10:05, current time 10:00 -> 5 min ahead -> still inside [1..30]
    expect(isUpcomingReminderWindow('2026-12-29', '10:05', '2026-12-29', '10:00')).toBe(true);
    // Appointment at 11:30, current time 10:00 -> 90 min ahead -> outside window
    expect(isUpcomingReminderWindow('2026-12-29', '11:30', '2026-12-29', '10:00')).toBe(false);
    // Appointment already passed
    expect(isUpcomingReminderWindow('2026-12-29', '09:50', '2026-12-29', '10:00')).toBe(false);
    // Different day
    expect(isUpcomingReminderWindow('2026-12-30', '10:20', '2026-12-29', '10:00')).toBe(false);
  });

  test('builds clear Spanish push notification payload with appointment deep link', () => {
    const payload = buildAppointmentReminderPayload({
      citaId: 'cita-99',
      clienteNombre: 'María López',
      servicioNombre: 'Corte + Barba',
      hora: '14:30',
      businessName: 'Barbería El Rey',
    });

    expect(payload.title).toContain('Próxima cita');
    expect(payload.body).toContain('María López');
    expect(payload.body).toContain('Corte + Barba');
    expect(payload.url).toContain('/citas');
    expect(payload.tag).toBe('cita-reminder-cita-99');
  });

  test('reports Web Push unconfigured safely when VAPID keys are absent', () => {
    expect(isWebPushConfigured({})).toBe(false);
    expect(
      isWebPushConfigured({
        NEXT_PUBLIC_VAPID_PUBLIC_KEY: 'pub',
        VAPID_PRIVATE_KEY: 'priv',
      }),
    ).toBe(true);
  });

  test('detects mobile OS, standalone mode, and builds Bearer auth headers cleanly', () => {
    expect(
      detectClientRuntime({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
        isStandalone: false,
        isCapacitorNative: false,
      }),
    ).toEqual({
      os: 'ios',
      isStandalone: false,
      isCapacitorNative: false,
      platformHeader: 'web-ios',
    });

    expect(
      detectClientRuntime({
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/125.0',
        isStandalone: true,
        isCapacitorNative: true,
      }),
    ).toEqual({
      os: 'android',
      isStandalone: true,
      isCapacitorNative: true,
      platformHeader: 'capacitor-android',
    });

    expect(buildMobileAuthHeaders('jwt-abc', 'capacitor-android')).toEqual({
      Authorization: 'Bearer jwt-abc',
      'X-Client-Platform': 'capacitor-android',
    });

    expect(resolveApiUrl('/api/citas', 'https://novacita.vercel.app')).toBe('https://novacita.vercel.app/api/citas');
    expect(resolveApiUrl('/api/citas', '')).toBe('/api/citas');
  });
});
