'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import {
  Loader2,
  Clock,
  CalendarX2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Sparkles,
  Sun,
  Sunset,
  Moon,
  SlidersHorizontal,
  ChevronDown,
} from 'lucide-react';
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
import { groupAvailableSlotsByPeriod } from '@/lib/appointments/quick-actions';
import { authFetch } from '@/lib/api-client';

interface OccupiedInterval {
  inicio: number;
  fin: number;
  motivo: string;
}

interface AvailabilityBlock {
  hora: string;
  disponible: boolean;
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
  selectedTime: string;
  onTimeSelect: (time: string) => void;
  excludeCitaId?: string | null;
  canUseCustomTime?: boolean;
}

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
  const [bloques, setBloques] = useState<AvailabilityBlock[]>([]);
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [businessNow, setBusinessNow] = useState('');

  const duracion = duracionTotal || 30;

  const parsedTime = useMemo(() => {
    return parse24hToNormal(selectedTime || '09:00');
  }, [selectedTime]);

  useEffect(() => {
    setBusinessNow(getBusinessNowTime());
    const interval = setInterval(() => {
      setBusinessNow(getBusinessNowTime());
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  const isToday = useMemo(() => fecha === getBusinessTodayString(), [fecha]);

  useEffect(() => {
    if (!empleadoId || !fecha) {
      setJornada(null);
      setIntervalosOcupados([]);
      setBloques([]);
      return;
    }

    const fetchDisponibilidad = async () => {
      setLoading(true);
      setError(null);
      try {
        const query = new URLSearchParams({ fecha });
        if (servicioId) query.append('servicio_id', servicioId);
        if (duracionTotal) query.append('duracion_total', duracionTotal.toString());
        if (excludeCitaId) query.append('exclude_cita_id', excludeCitaId);

        const res = await authFetch(`/api/empleados/${empleadoId}/disponibilidad?${query.toString()}`);
        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.error || 'Error al cargar disponibilidad');
        }

        const loadedBlocks: AvailabilityBlock[] = Array.isArray(data.bloques) ? data.bloques : [];

        if (!data.disponible && loadedBlocks.length === 0) {
          setError(data.motivo || 'No disponible este día');
          setJornada(null);
          setIntervalosOcupados([]);
          setBloques([]);
        } else {
          setJornada(data.jornada || null);
          setIntervalosOcupados(data.intervalosOcupados || []);
          setBloques(loadedBlocks);

          if (!selectedTime) {
            const primerDisponible = loadedBlocks.find((b) => b.disponible);
            if (primerDisponible) {
              onTimeSelect(primerDisponible.hora);
            } else if (data.jornada?.inicio) {
              onTimeSelect(data.jornada.inicio);
            } else {
              onTimeSelect('09:00');
            }
          }
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Error al cargar disponibilidad');
        setJornada(null);
        setIntervalosOcupados([]);
        setBloques([]);
      } finally {
        setLoading(false);
      }
    };

    void fetchDisponibilidad();
  }, [empleadoId, fecha, servicioId, duracionTotal, excludeCitaId]);

  const jornadaInicioMin = jornada ? timeToMinutes(jornada.inicio) : 480;
  const jornadaFinMin = jornada ? timeToMinutes(jornada.fin) : 1080;
  const selectedMinutes = selectedTime ? timeToMinutes(selectedTime) : -1;

  const groupedSlots = useMemo(() => groupAvailableSlotsByPeriod(bloques), [bloques]);
  const totalAvailableChips =
    groupedSlots.manana.length + groupedSlots.tarde.length + groupedSlots.noche.length;

  const validacionActual = useMemo(() => {
    if (!selectedTime || !jornada) return null;
    return validarLocal(
      selectedMinutes,
      duracion,
      jornadaInicioMin,
      jornadaFinMin,
      intervalosOcupados,
      true,
    );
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

  const handleSelectHour = useCallback(
    (h12: number) => {
      const targetPeriod: 'AM' | 'PM' = resolveAutoPeriod(h12);
      onTimeSelect(hour12To24h(h12, parsedTime.minute, targetPeriod));
    },
    [parsedTime.minute, onTimeSelect],
  );

  const handleSelectMinute = useCallback(
    (m: number) => {
      onTimeSelect(hour12To24h(parsedTime.hour12, m, parsedTime.period));
    },
    [parsedTime.hour12, parsedTime.period, onTimeSelect],
  );

  const handleSelectPeriod = useCallback(
    (period: 'AM' | 'PM') => {
      onTimeSelect(hour12To24h(parsedTime.hour12, parsedTime.minute, period));
    },
    [parsedTime.hour12, parsedTime.minute, onTimeSelect],
  );

  if (!empleadoId || !fecha) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-secondary/20 p-5 text-muted-foreground">
        <Clock className="mb-1.5 size-6 opacity-50" />
        <p className="text-center text-xs">Selecciona un profesional y fecha para ver horarios libres.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-border bg-secondary/20 p-6">
        <Loader2 className="size-5 animate-spin text-primary" />
        <p className="text-xs font-semibold text-muted-foreground">Buscando espacios libres...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50/70 p-5 text-red-700 dark:border-red-800/40 dark:bg-red-950/20 dark:text-red-400">
        <CalendarX2 className="mb-1.5 size-6 opacity-80" />
        <p className="text-center text-sm font-bold">{error}</p>
        <p className="mt-0.5 text-xs opacity-80">Prueba eligiendo otra fecha o barbero.</p>
      </div>
    );
  }

  const allPeriodSections: Array<{
    key: 'manana' | 'tarde' | 'noche';
    label: string;
    icon: React.ElementType;
    slots: string[];
  }> = [
    { key: 'manana', label: 'Mañana', icon: Sun, slots: groupedSlots.manana },
    { key: 'tarde', label: 'Tarde', icon: Sunset, slots: groupedSlots.tarde },
    { key: 'noche', label: 'Noche', icon: Moon, slots: groupedSlots.noche },
  ];
  const periodSections = allPeriodSections.filter((sec) => sec.slots.length > 0);

  const shouldExpandCustom = showCustomPicker || totalAvailableChips === 0;

  return (
    <div className="space-y-3">
      {/* Estado actual compacto */}
      {selectedTime && validacionActual && (
        <div className="space-y-1.5">
          {isPastTime && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>Esa hora ya pasó hoy.</span>
            </div>
          )}

          {!canUseCustomTime && !parsedTime.isNormalRange && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-400">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>No tienes permiso para agendar fuera del horario normal.</span>
            </div>
          )}

          {validacionActual.valida ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="size-4 shrink-0" />
                Disponible
              </span>
              <span className="font-bold tabular-nums text-foreground">
                {formatTime12Hour(selectedTime)} – {formatTime12Hour(minutesToTime(selectedMinutes + duracion))}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs">
              <XCircle className="size-4 shrink-0 text-red-500" />
              <span className="font-semibold text-red-700 dark:text-red-400">
                Choque: {validacionActual.motivo}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Chips de horarios libres reales (Mañana / Tarde / Noche) */}
      {periodSections.length > 0 && (
        <div className="space-y-3">
          {periodSections.map((sec) => {
            const Icon = sec.icon;
            return (
              <div key={sec.key} className="space-y-1.5">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <Icon className="size-3.5 text-primary" />
                  <span>{sec.label}</span>
                </p>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                  {sec.slots.map((hora) => {
                    const active = selectedTime === hora;
                    return (
                      <button
                        key={hora}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onTimeSelect(hora)}
                        className={cn(
                          'min-h-10 rounded-xl border px-2 py-2 text-xs font-bold tabular-nums transition-all active:scale-95',
                          active
                            ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                            : 'border-border bg-card text-foreground hover:border-primary/45 hover:bg-primary/5',
                        )}
                      >
                        {formatTime12Hour(hora)}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Toggle desplegable para hora exacta / fuera de horario */}
      {totalAvailableChips > 0 && (
        <button
          type="button"
          onClick={() => setShowCustomPicker((v) => !v)}
          className="flex min-h-10 w-full items-center justify-between rounded-xl border border-border/70 bg-secondary/35 px-3 py-2 text-xs font-bold text-muted-foreground hover:text-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal className="size-3.5 text-primary" />
            <span>Elegir hora exacta / fuera de horario</span>
          </span>
          <ChevronDown
            className={cn('size-4 transition-transform', shouldExpandCustom && 'rotate-180')}
          />
        </button>
      )}

      {/* Selector preciso manual (12h + minutos + AM/PM) */}
      {shouldExpandCustom && (
        <div className="space-y-3 rounded-2xl border border-border/70 bg-secondary/20 p-3.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted-foreground">
              Jornada: <strong className="text-foreground">{jornada ? `${formatTime12Hour(jornada.inicio)} – ${formatTime12Hour(jornada.fin)}` : '8:00 AM – 6:00 PM'}</strong>
            </span>
            {parsedTime.isNormalRange ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                <Sparkles className="size-3" /> Normal
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">
                <AlertTriangle className="size-3" /> Extendido
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            <div>
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Hora
              </span>
              <div className="grid grid-cols-6 gap-1">
                {ALL_HOURS_12.map((h) => {
                  const isSelected = parsedTime.hour12 === h;
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => handleSelectHour(h)}
                      className={cn(
                        'h-10 rounded-xl text-xs font-black transition-all active:scale-95',
                        isSelected
                          ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'border border-border/70 bg-card text-foreground hover:bg-secondary',
                      )}
                    >
                      {h}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-[1fr_auto] gap-2">
              <div>
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Minutos
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {NORMAL_MINUTES.map((m) => {
                    const isSelected = parsedTime.minute === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => handleSelectMinute(m)}
                        className={cn(
                          'h-10 rounded-xl text-xs font-extrabold transition-all active:scale-95',
                          isSelected
                            ? 'bg-primary text-primary-foreground shadow-sm'
                            : 'border border-border/70 bg-card text-foreground hover:bg-secondary',
                        )}
                      >
                        :{String(m).padStart(2, '0')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  AM / PM
                </span>
                <div className="flex rounded-xl border border-border/70 bg-card p-0.5">
                  {(['AM', 'PM'] as const).map((period) => (
                    <button
                      key={period}
                      type="button"
                      onClick={() => handleSelectPeriod(period)}
                      className={cn(
                        'h-9 rounded-lg px-3 text-xs font-black transition-all',
                        parsedTime.period === period
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {period}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {isToday && businessNow && (
            <p className="text-right text-[10px] text-muted-foreground">
              Hora actual: {formatTime12Hour(businessNow)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
