import { formatCalendarDate, getAppointmentDateString } from '@/lib/calendar-date-utils';
import type { CalendarAppointment } from '@/components/appointments/appointment-calendar-types';

export interface MonthFetchRange {
  monthKey: string;
  from: string;
  to: string;
  prevMonthDate: string;
  nextMonthDate: string;
}

export interface AgendaCacheEntry {
  key: string;
  monthKey: string;
  scope: string;
  empleadoId: string;
  from: string;
  to: string;
  citas: CalendarAppointment[];
  fetchedAt: number;
}

export interface AppointmentOverride {
  fecha?: string;
  hora?: string;
  duracion?: number;
  empleado_id?: string;
}

export interface IndexedAgendaAppointments {
  byDay: Record<string, CalendarAppointment[]>;
  countsByDay: Record<string, number>;
}

/**
 * Computes the buffered 6-week calendar range for the month containing `dateStr`.
 * Includes 7 days before month start and 13 days after month end so cross-month
 * week strips, 3-day views, and month overflow cells are always covered.
 */
export function getMonthFetchRange(dateStr: string): MonthFetchRange {
  const [year, month] = dateStr.split('-').map(Number);
  const safeYear = Number.isFinite(year) ? year : new Date().getFullYear();
  const safeMonth = Number.isFinite(month) ? month : new Date().getMonth() + 1;

  const monthKey = `${safeYear}-${String(safeMonth).padStart(2, '0')}`;
  const rangeStart = new Date(safeYear, safeMonth - 1, 1);
  const rangeEnd = new Date(safeYear, safeMonth, 0);
  rangeStart.setDate(rangeStart.getDate() - 7);
  rangeEnd.setDate(rangeEnd.getDate() + 13);

  const prevMonth = new Date(safeYear, safeMonth - 2, 1);
  const nextMonth = new Date(safeYear, safeMonth, 1);

  return {
    monthKey,
    from: formatCalendarDate(rangeStart),
    to: formatCalendarDate(rangeEnd),
    prevMonthDate: formatCalendarDate(prevMonth),
    nextMonthDate: formatCalendarDate(nextMonth),
  };
}

export function buildAgendaCacheKey(monthKey: string, scope: string, empleadoId: string): string {
  return `${monthKey}|${scope}|${empleadoId || ''}`;
}

export function isDateCoveredByMonthKey(dateStr: string, monthKey: string): boolean {
  return dateStr.slice(0, 7) === monthKey;
}

export function isDateInRange(dateStr: string, from: string, to: string): boolean {
  return dateStr >= from && dateStr <= to;
}

/**
 * Small bounded LRU cache for monthly agenda windows.
 * Keeps up to `maxEntries` (default 6) month buckets in memory so switching
 * days within a month or bouncing between adjacent months takes 0 network requests.
 */
export class AgendaLruCache {
  private readonly maxEntries: number;
  private readonly store = new Map<string, AgendaCacheEntry>();

  constructor(maxEntries = 6) {
    this.maxEntries = maxEntries;
  }

  get(key: string): AgendaCacheEntry | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    // Refresh recency order for LRU eviction.
    this.store.delete(key);
    this.store.set(key, entry);
    return entry;
  }

  set(entry: AgendaCacheEntry): void {
    if (this.store.has(entry.key)) {
      this.store.delete(entry.key);
    }
    this.store.set(entry.key, entry);
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  /**
   * Returns a cached entry matching `scope` + `empleadoId` that covers `dateStr`.
   * Prefers the exact month bucket first; falls back to an adjacent bucket whose
   * buffered `[from, to]` window still contains `dateStr`.
   */
  findForDate(dateStr: string, scope: string, empleadoId: string): AgendaCacheEntry | undefined {
    const monthKey = dateStr.slice(0, 7);
    const exactKey = buildAgendaCacheKey(monthKey, scope, empleadoId);
    const exact = this.get(exactKey);
    if (exact) return exact;

    for (const entry of this.store.values()) {
      if (
        entry.scope === scope &&
        entry.empleadoId === (empleadoId || '') &&
        isDateInRange(dateStr, entry.from, entry.to)
      ) {
        return entry;
      }
    }
    return undefined;
  }

  updateAppointment(
    citaId: string,
    updater: (cita: CalendarAppointment) => CalendarAppointment | null,
  ): void {
    for (const [key, entry] of this.store.entries()) {
      let changed = false;
      const nextCitas: CalendarAppointment[] = [];
      for (const cita of entry.citas) {
        if (cita.id !== citaId) {
          nextCitas.push(cita);
          continue;
        }
        changed = true;
        const updated = updater(cita);
        if (updated) nextCitas.push(updated);
      }
      if (changed) {
        this.store.set(key, { ...entry, citas: nextCitas });
      }
    }
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

/**
 * Single-pass O(N) indexer that groups appointments by business date (`YYYY-MM-DD`),
 * applies local optimistic overrides, sorts each day chronologically, and counts
 * non-cancelled appointments per day for instant O(1) lookups in Month & Week views.
 */
export function indexAppointmentsByDay(
  citas: CalendarAppointment[],
  localOverrides: Record<string, AppointmentOverride> = {},
  allowedEmployeeIds?: Set<string> | null,
): IndexedAgendaAppointments {
  const byDay: Record<string, CalendarAppointment[]> = {};
  const countsByDay: Record<string, number> = {};

  for (const raw of citas) {
    const override = localOverrides[raw.id];
    const cita: CalendarAppointment = override
      ? {
          ...raw,
          hora: override.hora ?? raw.hora,
          duracion: override.duracion ?? raw.duracion,
          empleado_id: override.empleado_id ?? raw.empleado_id,
          _overrideFecha: override.fecha,
        }
      : raw;

    if (allowedEmployeeIds && allowedEmployeeIds.size > 0 && !allowedEmployeeIds.has(cita.empleado_id)) {
      continue;
    }

    const dayKey = cita._overrideFecha || getAppointmentDateString(cita.fecha);
    if (!dayKey) continue;

    if (!byDay[dayKey]) {
      byDay[dayKey] = [];
    }
    byDay[dayKey].push(cita);

    if (cita.estado !== 'CANCELADA') {
      countsByDay[dayKey] = (countsByDay[dayKey] || 0) + 1;
    }
  }

  for (const dayKey of Object.keys(byDay)) {
    byDay[dayKey].sort((a, b) => a.hora.localeCompare(b.hora));
  }

  return { byDay, countsByDay };
}
