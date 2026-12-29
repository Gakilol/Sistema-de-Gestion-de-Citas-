'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import { Loader2, Clock, CalendarX2, CheckCircle2, XCircle, AlertTriangle, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getBusinessTodayString, getBusinessNowTime } from '@/lib/timezone';
import {
  ALL_HOURS_12,
  NORMAL_MINUTES,
  hour12To24h,
  parse24hToNormal,
  formatTime12Hour,
  resolveAutoPeriod,
} from '@/lib/time-utils';
import { authFetch } from '@/lib/api-client';

// ─── Types ──────────────────────────────────────────────────────────────────

interface OccupiedInterval {
  inicio: number;
  fin: number;
  motivo: string;
}

interface Jornada {
  inicio: string;
  fin: string;
  activo?: boolean;
}

interface AppointmentTimeSelectorProps {
  empleadoId: string;
  fecha: string;
  servicioId?: string;
  duracionTotal?: number;
  selectedTime: string; // Formato 24h "HH:MM"
  onTimeSelect: (time: string) => void;
  excludeCitaId?: string | null;
  canUseCustomTime?: boolean;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function timeToMinutes(time: string): number {
  if (!time) return 0;
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function minutesToTime(minutes: number): string {
  const clamped = Math.max(0, Math.min(1439, minutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function validarLocal(
  startMin: number,
  duracion: number,
  jornadaInicioMin: number,
  jornadaFinMin: number,
  intervalos: OccupiedInterval[],
  permitirHorarioExtendido: boolean = true,
): { valida: boolean; motivo: string } {
  const endMin = startMin + duracion;

  if (!permitirHorarioExtendido) {
    if (startMin < jornadaInicioMin) {
      return { valida: false, motivo: `Antes del inicio de jornada (${minutesToTime(jornadaInicioMin)})` };
    }
    if (endMin > jornadaFinMin) {
      return { valida: false, motivo: `Excede el fin de jornada (${minutesToTime(jornadaFinMin)})` };
    }
  }

  for (const int of intervalos) {
    if (startMin < int.fin && endMin > int.inicio) {
      return {
        valida: false,
        motivo: `${int.motivo} (${formatTime12Hour(minutesToTime(int.inicio))} - ${formatTime12Hour(minutesToTime(int.fin))})`,
      };
    }
  }

  return { valida: true, motivo: 'Disponible' };
}

// ─── Main Component (Selector Horario Original de NovaCita) ─────────────────

export function AppointmentTimeSelector({
  empleadoId,
  fecha,
  servicioId,
  duracionTotal,
  selectedTime,
  onTimeSelect,
  excludeCitaId,
  canUseCustomTime = true,
}: AppointmentTimeSelectorProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jornada, setJornada] = useState<Jornada | null>(null);
  const [intervalosOcupados, setIntervalosOcupados] = useState<OccupiedInterval[]>([]);
  const [businessNow, setBusinessNow] = useState('');

  const duracion = duracionTotal || 30;

  // Desglosar la hora 24h actual seleccionada
  const parsedTime = useMemo(() => {
    return parse24hToNormal(selectedTime || '08:00');
  }, [selectedTime]);

  useEffect(() => {
    setBusinessNow(getBusinessNowTime());
    const interval = setInterval(() => {
      setBusinessNow(getBusinessNowTime());
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  const isToday = useMemo(() => {
    return fecha === getBusinessTodayString();
  }, [fecha]);

  // ─── Fetch Disponibilidad ───────────────────────────────────────────────
  useEffect(() => {
    if (!empleadoId || !fecha) {
      setJornada(null);
      setIntervalosOcupados([]);
      return;
    }

    const controller = new AbortController();
    const fetchDisponibilidad = async () => {
      setLoading(true);
      setError(null);
      try {
        const query = new URLSearchParams({ fecha });
        if (servicioId) query.append('servicio_id', servicioId);
        if (duracionTotal) query.append('duracion_total', duracionTotal.toString());
        if (excludeCitaId) query.append('exclude_cita_id', excludeCitaId);

        const res = await authFetch(`/api/empleados/${empleadoId}/disponibilidad?${query.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || 'Error al cargar disponibilidad');
        }

        const loadedBlocks: Array<{ hora: string; disponible: boolean }> = Array.isArray(data.bloques)
          ? data.bloques
          : [];

        if (!data.disponible && loadedBlocks.length === 0) {
          setError(data.motivo || 'No disponible este día');
          setJornada(null);
          setIntervalosOcupados([]);
        } else {
          setJornada(data.jornada || null);
          setIntervalosOcupados(data.intervalosOcupados || []);

          // Auto-selección: si no hay hora seleccionada, elegir el primer bloque disponible
          if (!selectedTime) {
            const primerDisponible = loadedBlocks.find((b) => b.disponible);
            if (primerDisponible) {
              onTimeSelect(primerDisponible.hora);
            } else if (data.jornada?.inicio) {
              onTimeSelect(data.jornada.inicio);
            } else {
              onTimeSelect('08:00');
            }
          }
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Error al cargar disponibilidad');
        setJornada(null);
        setIntervalosOcupados([]);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void fetchDisponibilidad();
    return () => controller.abort();
  }, [empleadoId, fecha, servicioId, duracionTotal, excludeCitaId]);

  // ─── Derived state ──────────────────────────────────────────────────────
  const jornadaInicioMin = jornada ? timeToMinutes(jornada.inicio) : 480; // 08:00 default
  const jornadaFinMin = jornada ? timeToMinutes(jornada.fin) : 1080;     // 18:00 default

  const selectedMinutes = selectedTime ? timeToMinutes(selectedTime) : -1;

  const validacionActual = useMemo(() => {
    if (!selectedTime || !jornada) return null;
    return validarLocal(selectedMinutes, duracion, jornadaInicioMin, jornadaFinMin, intervalosOcupados, true);
  }, [selectedTime, selectedMinutes, duracion, jornadaInicioMin, jornadaFinMin, intervalosOcupados, jornada]);

  const isPastTime = useMemo(() => {
    if (!selectedTime) return false;
    const todayStr = getBusinessTodayString();
    if (fecha < todayStr) return true;
    if (fecha === todayStr) {
      const nowTime = businessNow || getBusinessNowTime();
      return selectedTime < nowTime;
    }
    return false;
  }, [fecha, selectedTime, businessNow]);

  // ─── Manejadores de Cambio de Hora / Minutos / Período ──────────────────
  const handleSelectHour = useCallback(
    (h12: number) => {
      const targetPeriod: 'AM' | 'PM' = resolveAutoPeriod(h12);
      const time24 = hour12To24h(h12, parsedTime.minute, targetPeriod);
      onTimeSelect(time24);
    },
    [parsedTime.minute, onTimeSelect],
  );

  const handleSelectMinute = useCallback(
    (m: number) => {
      const time24 = hour12To24h(parsedTime.hour12, m, parsedTime.period);
      onTimeSelect(time24);
    },
    [parsedTime.hour12, parsedTime.period, onTimeSelect],
  );

  const handleSelectPeriod = useCallback(
    (period: 'AM' | 'PM') => {
      const time24 = hour12To24h(parsedTime.hour12, parsedTime.minute, period);
      onTimeSelect(time24);
    },
    [parsedTime.hour12, parsedTime.minute, onTimeSelect],
  );

  // ─── Componentes de Estado ──────────────────────────────────────────────
  if (!empleadoId || !fecha) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border bg-secondary/10 p-5 text-muted-foreground">
        <Clock className="mb-2 h-7 w-7 opacity-50" />
        <p className="text-center text-xs">Selecciona un profesional y una fecha para ver la disponibilidad horaria.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-secondary/10 p-6">
        <Loader2 className="mb-2 h-6 w-6 animate-spin text-primary" />
        <p className="animate-pulse text-xs font-medium text-muted-foreground">Verificando agenda y colisiones...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50/50 p-5 text-red-600 dark:border-red-800/40 dark:bg-red-950/20 dark:text-red-400">
        <CalendarX2 className="mb-2 h-7 w-7 opacity-80" />
        <p className="text-center text-sm font-semibold">{error}</p>
        <p className="mt-1 text-xs text-red-500 dark:text-red-400/70">Intenta seleccionando otra fecha.</p>
      </div>
    );
  }

  // ─── Timeline Rendering ────────────────────────────────────────────────
  const jornadaDuracion = Math.max(60, jornadaFinMin - jornadaInicioMin);

  const renderTimeline = () => {
    if (!jornada || jornadaDuracion <= 0) return null;

    const hourMarks: number[] = [];
    const startHour = Math.ceil(jornadaInicioMin / 60);
    const endHour = Math.floor(jornadaFinMin / 60);
    for (let h = startHour; h <= endHour; h += 2) {
      hourMarks.push(h * 60);
    }

    return (
      <div className="space-y-1.5 pt-1">
        <div className="relative h-8 overflow-hidden rounded-xl border border-emerald-200/60 bg-emerald-100/60 dark:border-emerald-800/25 dark:bg-emerald-900/15">
          {/* Intervalos ocupados */}
          {intervalosOcupados.map((int, i) => {
            const left = Math.max(0, ((int.inicio - jornadaInicioMin) / jornadaDuracion) * 100);
            const width = Math.min(100 - left, ((int.fin - int.inicio) / jornadaDuracion) * 100);
            return (
              <div
                key={i}
                className="absolute top-0 h-full border-x border-red-400/40 bg-red-500/25 dark:border-red-600/30 dark:bg-red-500/20"
                style={{ left: `${left}%`, width: `${width}%` }}
                title={`${int.motivo}: ${formatTime12Hour(minutesToTime(int.inicio))} - ${formatTime12Hour(minutesToTime(int.fin))}`}
              >
                <div
                  className="h-full w-full opacity-30"
                  style={{
                    backgroundImage:
                      'repeating-linear-gradient(45deg, transparent, transparent 3px, rgba(0,0,0,0.12) 3px, rgba(0,0,0,0.12) 6px)',
                  }}
                />
              </div>
            );
          })}

          {/* Línea indicadora de hora actual */}
          {isToday && businessNow && (() => {
            const nowMin = timeToMinutes(businessNow);
            const currentPercentage = ((nowMin - jornadaInicioMin) / jornadaDuracion) * 100;
            if (currentPercentage >= 0 && currentPercentage <= 100) {
              return (
                <div
                  className="absolute top-0 z-10 h-full w-0.5 bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.5)]"
                  style={{ left: `${currentPercentage}%` }}
                  title={`Hora actual: ${formatTime12Hour(businessNow)}`}
                >
                  <div className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-amber-500" />
                  <div className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-amber-500" />
                </div>
              );
            }
            return null;
          })()}

          {/* Indicador de Hora Seleccionada y Proyección de Duración */}
          {selectedTime && selectedMinutes >= 0 && (
            <>
              <div
                className={cn(
                  'absolute top-0 h-full transition-all duration-200',
                  validacionActual?.valida
                    ? 'border-x border-primary/50 bg-primary/25 dark:bg-primary/20'
                    : 'border-x border-red-500/50 bg-red-500/25 dark:bg-red-500/20',
                )}
                style={{
                  left: `${Math.max(0, Math.min(100, ((selectedMinutes - jornadaInicioMin) / jornadaDuracion) * 100))}%`,
                  width: `${Math.min(
                    100 - Math.max(0, ((selectedMinutes - jornadaInicioMin) / jornadaDuracion) * 100),
                    (duracion / jornadaDuracion) * 100,
                  )}%`,
                }}
              />
              <div
                className={cn(
                  'absolute top-0 h-full w-0.5 shadow-sm transition-all duration-200',
                  validacionActual?.valida ? 'bg-primary' : 'bg-red-500',
                )}
                style={{
                  left: `${Math.max(0, Math.min(100, ((selectedMinutes - jornadaInicioMin) / jornadaDuracion) * 100))}%`,
                }}
              >
                <div
                  className={cn(
                    'absolute -top-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full border-2 shadow-sm',
                    validacionActual?.valida
                      ? 'border-primary-foreground bg-primary'
                      : 'border-white bg-red-500',
                  )}
                />
              </div>
            </>
          )}
        </div>

        {/* Marcas horarias legibles */}
        <div className="relative h-4">
          {hourMarks.map((h) => {
            const pos = ((h - jornadaInicioMin) / jornadaDuracion) * 100;
            if (pos < 4 || pos > 96) return null;
            return (
              <span
                key={h}
                className="absolute -translate-x-1/2 text-[10px] font-semibold text-muted-foreground tabular-nums"
                style={{ left: `${pos}%` }}
              >
                {formatTime12Hour(minutesToTime(h)).replace(':00', '')}
              </span>
            );
          })}
        </div>
      </div>
    );
  };

  // ─── Banner de Estado de Disponibilidad ──────────────────────────────────
  const renderStatusBanner = () => {
    if (!selectedTime) {
      return (
        <div className="flex items-center gap-2 rounded-xl border border-border/50 bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
          <Clock className="h-4 w-4 shrink-0 text-primary" />
          <span>Selecciona la hora de la cita</span>
        </div>
      );
    }

    if (!validacionActual) return null;

    return (
      <div className="flex w-full flex-col gap-1.5">
        {isPastTime && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>La hora elegida ya pasó en la fecha actual.</span>
          </div>
        )}

        {!canUseCustomTime && !parsedTime.isNormalRange && (
          <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>No tienes permiso para agendar citas fuera del horario normal.</span>
          </div>
        )}

        {validacionActual.valida ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs dark:bg-emerald-950/30">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="font-bold text-emerald-700 dark:text-emerald-400">Horario Disponible</span>
            </div>
            <span className="font-bold text-emerald-800 tabular-nums dark:text-emerald-300">
              {formatTime12Hour(selectedTime)} – {formatTime12Hour(minutesToTime(selectedMinutes + duracion))} ({duracion}m)
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs">
            <XCircle className="h-4 w-4 shrink-0 text-red-500" />
            <div>
              <span className="font-bold text-red-600 dark:text-red-400">Conflicto de agenda</span>
              <span className="ml-1 text-red-600/85 dark:text-red-400/85">— {validacionActual.motivo}</span>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ─── Selector Horario Unificado (Horas 1–12 + Minutos + AM/PM) ───────────
  const renderUnifiedSelector = () => {
    return (
      <div className="space-y-3 rounded-2xl border border-border/60 bg-secondary/20 p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
            <Clock className="h-3.5 w-3.5 text-primary" />
            <span>Seleccionar Hora</span>
          </div>
          {parsedTime.isNormalRange ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
              <Sparkles className="h-3 w-3" /> Normal
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3" /> Extendido
            </span>
          )}
        </div>

        {/* Selector de Hora (1–12) */}
        <div className="space-y-1.5">
          <span className="block text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
            Hora
          </span>
          <div className="grid grid-cols-6 gap-1.5">
            {ALL_HOURS_12.map((h) => {
              const isSelected = parsedTime.hour12 === h;
              return (
                <button
                  key={h}
                  type="button"
                  data-compact-chip
                  onClick={() => handleSelectHour(h)}
                  className={cn(
                    'flex h-9 items-center justify-center rounded-xl text-xs font-black tabular-nums transition-all active:scale-95',
                    isSelected
                      ? parsedTime.isNormalRange
                        ? 'bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/35'
                        : 'bg-amber-600 text-white shadow-sm ring-2 ring-amber-500/40'
                      : 'border border-border/70 bg-card text-foreground hover:bg-secondary/70',
                  )}
                >
                  {h}
                </button>
              );
            })}
          </div>
        </div>

        {/* Minutos (:00 :15 :30 :45) + Período (AM / PM) en una fila limpia */}
        <div className="grid grid-cols-[1fr_auto] gap-2.5">
          <div className="space-y-1.5">
            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
              Minutos
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {NORMAL_MINUTES.map((m) => {
                const isSelected = parsedTime.minute === m;
                const mStr = String(m).padStart(2, '0');
                return (
                  <button
                    key={m}
                    type="button"
                    data-compact-chip
                    onClick={() => handleSelectMinute(m)}
                    className={cn(
                      'flex h-9 items-center justify-center rounded-xl text-xs font-extrabold tabular-nums transition-all active:scale-95',
                      isSelected
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'border border-border/70 bg-card text-foreground hover:bg-secondary/70',
                    )}
                  >
                    :{mStr}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
              Período
            </span>
            <div className="flex rounded-xl border border-border/70 bg-card p-0.5 shadow-xs">
              {(['AM', 'PM'] as const).map((period) => (
                <button
                  key={period}
                  type="button"
                  data-compact-chip
                  onClick={() => handleSelectPeriod(period)}
                  className={cn(
                    'h-8 rounded-lg px-3 text-xs font-black transition-all active:scale-95',
                    parsedTime.period === period
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {period}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Previsualización Formateada */}
        <div className="text-center pt-0.5">
          <p className="text-xs text-muted-foreground">
            Hora seleccionada:{' '}
            <strong className="rounded-md border border-border/50 bg-card px-2 py-0.5 text-xs font-black text-foreground tabular-nums">
              {formatTime12Hour(selectedTime)}
            </strong>
          </p>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {renderStatusBanner()}
      {renderUnifiedSelector()}
      {renderTimeline()}
      <div className="flex items-center justify-between border-t border-border/30 pt-1.5 text-[10px] text-muted-foreground/75">
        <span>
          {jornada && `Jornada: ${formatTime12Hour(jornada.inicio)} – ${formatTime12Hour(jornada.fin)}`}
        </span>
        <span className="tabular-nums">{fecha.split('-').reverse().join('/')}</span>
      </div>
    </div>
  );
}
