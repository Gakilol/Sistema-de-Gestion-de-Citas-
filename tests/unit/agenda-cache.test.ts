import { describe, expect, test } from 'vitest';
import {
  AgendaLruCache,
  buildAgendaCacheKey,
  getMonthFetchRange,
  indexAppointmentsByDay,
} from '@/lib/appointments/agenda-cache-utils';
import type { CalendarAppointment } from '@/components/appointments/appointment-calendar-types';

function makeCita(overrides: Partial<CalendarAppointment>): CalendarAppointment {
  return {
    id: overrides.id ?? 'c-1',
    fecha: overrides.fecha ?? '2026-12-29T00:00:00.000Z',
    hora: overrides.hora ?? '09:00',
    duracion: overrides.duracion ?? 30,
    empleado_id: overrides.empleado_id ?? 'emp-1',
    estado: overrides.estado ?? 'CONFIRMADA',
    cliente_nombre: overrides.cliente_nombre ?? 'Carlos Méndez',
    ...overrides,
  };
}

describe('Monthly agenda LRU cache & day indexing', () => {
  test('computes buffered 6-week range across year boundary without UTC drift', () => {
    const range = getMonthFetchRange('2026-12-29');
    expect(range.monthKey).toBe('2026-12');
    expect(range.from).toBe('2026-11-24');
    expect(range.to).toBe('2027-01-13');
    expect(range.prevMonthDate).toBe('2026-11-01');
    expect(range.nextMonthDate).toBe('2027-01-01');
  });

  test('covers all days of the same month and adjacent buffer dates with 0 extra fetches', () => {
    const cache = new AgendaLruCache(6);
    const range = getMonthFetchRange('2026-12-29');
    const key = buildAgendaCacheKey(range.monthKey, 'all', '');
    cache.set({
      key,
      monthKey: range.monthKey,
      scope: 'all',
      empleadoId: '',
      from: range.from,
      to: range.to,
      citas: [makeCita({ id: 'a1' })],
      fetchedAt: Date.now(),
    });

    // Any day in December resolves immediately from cache
    expect(cache.findForDate('2026-12-01', 'all', '')?.key).toBe(key);
    expect(cache.findForDate('2026-12-31', 'all', '')?.key).toBe(key);
    // Early January days inside the buffered window also resolve immediately
    expect(cache.findForDate('2027-01-05', 'all', '')?.key).toBe(key);
    // Different employee filter does not leak cached data
    expect(cache.findForDate('2026-12-29', 'all', 'emp-2')).toBeUndefined();
  });

  test('evicts least-recently-used month bucket when capacity exceeds maxEntries', () => {
    const cache = new AgendaLruCache(3);
    for (const month of ['2026-09', '2026-10', '2026-11']) {
      const range = getMonthFetchRange(`${month}-15`);
      cache.set({
        key: buildAgendaCacheKey(month, 'all', ''),
        monthKey: month,
        scope: 'all',
        empleadoId: '',
        from: range.from,
        to: range.to,
        citas: [],
        fetchedAt: 1,
      });
    }
    // Touch September so October becomes the LRU entry
    cache.get(buildAgendaCacheKey('2026-09', 'all', ''));

    const decRange = getMonthFetchRange('2026-12-15');
    cache.set({
      key: buildAgendaCacheKey('2026-12', 'all', ''),
      monthKey: '2026-12',
      scope: 'all',
      empleadoId: '',
      from: decRange.from,
      to: decRange.to,
      citas: [],
      fetchedAt: 2,
    });

    expect(cache.size).toBe(3);
    expect(cache.get(buildAgendaCacheKey('2026-10', 'all', ''))).toBeUndefined();
    expect(cache.get(buildAgendaCacheKey('2026-09', 'all', ''))).toBeDefined();
    expect(cache.get(buildAgendaCacheKey('2026-12', 'all', ''))).toBeDefined();
  });

  test('updates cached appointment across all stored windows optimistically', () => {
    const cache = new AgendaLruCache(4);
    const range = getMonthFetchRange('2026-12-29');
    const key = buildAgendaCacheKey(range.monthKey, 'all', '');
    cache.set({
      key,
      monthKey: range.monthKey,
      scope: 'all',
      empleadoId: '',
      from: range.from,
      to: range.to,
      citas: [makeCita({ id: 'a1', estado: 'PENDIENTE' })],
      fetchedAt: 1,
    });

    cache.updateAppointment('a1', (c) => ({ ...c, estado: 'EN_PROGRESO' }));
    expect(cache.get(key)?.citas[0]?.estado).toBe('EN_PROGRESO');
  });

  test('indexes appointments by local business date at late-night boundaries and sorts chronologically', () => {
    const citas = [
      makeCita({ id: 'late', fecha: '2026-12-29T00:00:00.000Z', hora: '23:30', estado: 'CONFIRMADA' }),
      makeCita({ id: 'early', fecha: '2026-12-29T00:00:00.000Z', hora: '00:15', estado: 'PENDIENTE' }),
      makeCita({ id: 'cancelled', fecha: '2026-12-29T00:00:00.000Z', hora: '10:00', estado: 'CANCELADA' }),
      makeCita({ id: 'other-emp', fecha: '2026-12-29T00:00:00.000Z', hora: '11:00', empleado_id: 'emp-2' }),
    ];

    const { byDay, countsByDay } = indexAppointmentsByDay(
      citas,
      { early: { hora: '07:45' } },
      new Set(['emp-1']),
    );

    expect(byDay['2026-12-29']?.map((c) => `${c.id}@${c.hora}`)).toEqual([
      'early@07:45',
      'cancelled@10:00',
      'late@23:30',
    ]);
    // Cancelled appointments are excluded from badge counts; emp-2 was filtered out
    expect(countsByDay['2026-12-29']).toBe(2);
  });
});
