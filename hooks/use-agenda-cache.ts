'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { authFetch } from '@/lib/api-client';
import {
  AgendaLruCache,
  buildAgendaCacheKey,
  getMonthFetchRange,
} from '@/lib/appointments/agenda-cache-utils';
import type { CalendarAppointment } from '@/components/appointments/appointment-calendar-types';
import { getErrorMessage } from '@/lib/errors';
import { toast } from 'sonner';

const CACHE_FRESH_TTL_MS = 45_000;

interface UseAgendaCacheOptions {
  vistaModo: 'agenda' | 'lista';
  scope: string;
  filtroEmpleado: string;
  selectedDateStr: string;
}

export function useAgendaCache({
  vistaModo,
  scope,
  filtroEmpleado,
  selectedDateStr,
}: UseAgendaCacheOptions) {
  const [citas, setCitas] = useState<CalendarAppointment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isBackgroundSyncing, setIsBackgroundSyncing] = useState(false);

  const cacheRef = useRef<AgendaLruCache>(new AgendaLruCache(6));
  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const prefetchAbortRef = useRef<AbortController | null>(null);
  const activeMonthKeyRef = useRef<string>('');
  const selectedDateRef = useRef(selectedDateStr);
  selectedDateRef.current = selectedDateStr;

  const fetchRangeFromApi = useCallback(
    async (
      targetScope: string,
      targetEmp: string,
      mode: 'agenda' | 'lista',
      dateForRange: string,
      signal?: AbortSignal,
    ): Promise<CalendarAppointment[]> => {
      const params = new URLSearchParams({
        scope: targetScope,
        empleado_id: targetEmp,
        limit: mode === 'agenda' ? '500' : '100',
      });

      if (mode === 'agenda') {
        const range = getMonthFetchRange(dateForRange);
        params.set('from', range.from);
        params.set('to', range.to);
      }

      const loaded: CalendarAppointment[] = [];
      let cursor: string | null = null;
      do {
        if (cursor) params.set('cursor', cursor);
        const res = await authFetch(`/api/citas?${params.toString()}`, { signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error al obtener citas');
        loaded.push(...(data.citas || []));
        cursor = mode === 'agenda' ? data.nextCursor : null;
      } while (cursor);

      return loaded;
    },
    [],
  );

  const prefetchAdjacentMonths = useCallback(
    (centerDateStr: string, targetScope: string, targetEmp: string) => {
      if (prefetchAbortRef.current) {
        prefetchAbortRef.current.abort();
      }
      const controller = new AbortController();
      prefetchAbortRef.current = controller;

      const { prevMonthDate, nextMonthDate } = getMonthFetchRange(centerDateStr);
      const targets = [nextMonthDate, prevMonthDate];

      const runPrefetch = async () => {
        for (const targetDate of targets) {
          if (controller.signal.aborted) return;
          const range = getMonthFetchRange(targetDate);
          const key = buildAgendaCacheKey(range.monthKey, targetScope, targetEmp);
          const existing = cacheRef.current.get(key);
          if (existing && Date.now() - existing.fetchedAt < CACHE_FRESH_TTL_MS) {
            continue;
          }
          try {
            const loaded = await fetchRangeFromApi(
              targetScope,
              targetEmp,
              'agenda',
              targetDate,
              controller.signal,
            );
            if (controller.signal.aborted) return;
            cacheRef.current.set({
              key,
              monthKey: range.monthKey,
              scope: targetScope,
              empleadoId: targetEmp,
              from: range.from,
              to: range.to,
              citas: loaded,
              fetchedAt: Date.now(),
            });
          } catch {
            // Silent prefetch — ignore network/abort errors
          }
        }
      };

      const schedule =
        typeof window !== 'undefined' && 'requestIdleCallback' in window
          ? (cb: () => void) =>
              (window as unknown as { requestIdleCallback: (fn: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(cb, { timeout: 1200 })
          : (cb: () => void) => window.setTimeout(cb, 350);

      schedule(() => {
        void runPrefetch();
      });
    },
    [fetchRangeFromApi],
  );

  const loadCitas = useCallback(
    async (options?: {
      scopeParam?: string;
      empParam?: string;
      forceRefresh?: boolean;
      dateOverride?: string;
    }) => {
      const targetScope = options?.scopeParam ?? scope;
      const targetEmp = options?.empParam !== undefined ? options.empParam : filtroEmpleado;
      const targetDate = options?.dateOverride ?? selectedDateRef.current;
      const forceRefresh = options?.forceRefresh ?? false;

      if (vistaModo === 'agenda') {
        const range = getMonthFetchRange(targetDate);
        const exactKey = buildAgendaCacheKey(range.monthKey, targetScope, targetEmp);
        const cached = cacheRef.current.get(exactKey);

        if (cached && !forceRefresh) {
          const isSameMonthAlreadyActive = activeMonthKeyRef.current === exactKey;
          activeMonthKeyRef.current = exactKey;
          setCitas(cached.citas);
          setIsLoading(false);

          // Within the same fresh month window, switching days triggers ZERO network requests.
          if (Date.now() - cached.fetchedAt < CACHE_FRESH_TTL_MS) {
            if (!isSameMonthAlreadyActive) {
              prefetchAdjacentMonths(targetDate, targetScope, targetEmp);
            }
            return;
          }
          // Stale-While-Revalidate silently in the background (no blocking overlay).
          setIsBackgroundSyncing(true);
        } else {
          // If another cached month already covers this date (e.g., cross-month week edge),
          // render immediately while fetching the exact target month silently.
          const covering = !forceRefresh
            ? cacheRef.current.findForDate(targetDate, targetScope, targetEmp)
            : undefined;
          if (covering) {
            setCitas(covering.citas);
            setIsLoading(false);
            setIsBackgroundSyncing(true);
          } else if (!forceRefresh) {
            setIsLoading(true);
          } else {
            setIsBackgroundSyncing(true);
          }
        }

        if (activeAbortRef.current) {
          activeAbortRef.current.abort();
        }
        const controller = new AbortController();
        activeAbortRef.current = controller;
        const seq = ++requestSeqRef.current;

        try {
          const loaded = await fetchRangeFromApi(
            targetScope,
            targetEmp,
            'agenda',
            targetDate,
            controller.signal,
          );
          if (seq !== requestSeqRef.current || controller.signal.aborted) return;

          cacheRef.current.set({
            key: exactKey,
            monthKey: range.monthKey,
            scope: targetScope,
            empleadoId: targetEmp,
            from: range.from,
            to: range.to,
            citas: loaded,
            fetchedAt: Date.now(),
          });
          activeMonthKeyRef.current = exactKey;
          setCitas(loaded);
          prefetchAdjacentMonths(targetDate, targetScope, targetEmp);
        } catch (error: unknown) {
          if (controller.signal.aborted || seq !== requestSeqRef.current) return;
          toast.error(getErrorMessage(error, 'Error al cargar citas'));
        } finally {
          if (seq === requestSeqRef.current) {
            setIsLoading(false);
            setIsBackgroundSyncing(false);
          }
        }
        return;
      }

      // Vista Lista: fetch paginated list directly
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
      }
      const controller = new AbortController();
      activeAbortRef.current = controller;
      const seq = ++requestSeqRef.current;
      setIsLoading(true);

      try {
        const loaded = await fetchRangeFromApi(
          targetScope,
          targetEmp,
          'lista',
          targetDate,
          controller.signal,
        );
        if (seq !== requestSeqRef.current || controller.signal.aborted) return;
        setCitas(loaded);
      } catch (error: unknown) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        toast.error(getErrorMessage(error, 'Error al cargar citas'));
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoading(false);
          setIsBackgroundSyncing(false);
        }
      }
    },
    [vistaModo, scope, filtroEmpleado, fetchRangeFromApi, prefetchAdjacentMonths],
  );

  // Notice the dependency key for agenda mode is the MONTH (`YYYY-MM`), NOT every single day!
  // Tapping another day in the same month does not re-fire this effect or trigger a fetch.
  const monthKey = vistaModo === 'agenda' ? selectedDateStr.slice(0, 7) : 'lista';

  useEffect(() => {
    void loadCitas();
  }, [vistaModo, scope, filtroEmpleado, monthKey, loadCitas]);

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
      prefetchAbortRef.current?.abort();
    };
  }, []);

  const updateCachedAppointment = useCallback(
    (citaId: string, updater: (cita: CalendarAppointment) => CalendarAppointment | null) => {
      cacheRef.current.updateAppointment(citaId, updater);
      setCitas((prev) => {
        const next: CalendarAppointment[] = [];
        for (const item of prev) {
          if (item.id !== citaId) {
            next.push(item);
            continue;
          }
          const updated = updater(item);
          if (updated) next.push(updated);
        }
        return next;
      });
    },
    [],
  );

  const invalidateAndRefetch = useCallback(
    (scopeParam?: string, empParam?: string) => {
      cacheRef.current.clear();
      return loadCitas({ scopeParam, empParam, forceRefresh: true });
    },
    [loadCitas],
  );

  return {
    citas,
    setCitas,
    isLoading,
    isBackgroundSyncing,
    fetchCitas: invalidateAndRefetch,
    updateCachedAppointment,
  };
}
