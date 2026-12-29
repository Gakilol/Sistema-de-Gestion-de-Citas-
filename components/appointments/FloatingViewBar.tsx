'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  CalendarRange,
  Columns3,
  ChevronLeft,
  ChevronRight,
  List,
  Plus,
  X,
} from 'lucide-react';
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerDescription,
  DrawerClose,
} from '@/components/ui/drawer';
import { Button } from '@/components/ui/button';
import { formatCalendarDate, parseCalendarDate } from '@/lib/calendar-date-utils';
import { getBusinessTodayString } from '@/lib/timezone';
import { cn } from '@/lib/utils';
import { WEEK_LABELS } from './WeekStrip';

export type CalendarView = 'dia' | '3dias' | 'semana' | 'mes' | 'calendario';

export const CALENDAR_VIEWS = [
  { id: 'mes', label: 'Mes', shortLabel: 'Mes', icon: CalendarDays },
  { id: 'dia', label: 'Día', shortLabel: 'Día', icon: Calendar },
  { id: '3dias', label: '3 Días', shortLabel: '3D', icon: Columns3 },
  { id: 'semana', label: 'Semana', shortLabel: 'Sem', icon: CalendarRange },
  { id: 'calendario', label: 'Resumen', shortLabel: 'Res', icon: CalendarDays },
] as const;

export function monthDays(dateString: string) {
  const date = parseCalendarDate(dateString);
  const start = new Date(date.getFullYear(), date.getMonth(), 1);
  const offset = (start.getDay() + 6) % 7;
  const count = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return Array.from(
    { length: Math.ceil((offset + count) / 7) * 7 },
    (_, index) => new Date(date.getFullYear(), date.getMonth(), index - offset + 1),
  );
}

export function AgendaViewSheet({
  open,
  onOpenChange,
  view,
  selectedDate,
  todayStr,
  appointmentCountsByDate,
  onViewChange,
  onDaySelect,
  onCreate,
  disabled,
  onZoomIn,
  onZoomOut,
  canSeeAll,
  scope,
  onScopeChange,
  onSwitchToList,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: CalendarView;
  selectedDate: string;
  todayStr?: string;
  appointmentCountsByDate?: Record<string, number>;
  onViewChange: (view: CalendarView) => void;
  onDaySelect: (date: string) => void;
  onCreate?: () => void;
  disabled?: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  canSeeAll?: boolean;
  scope?: string;
  onScopeChange?: (scope: 'mine' | 'all') => void;
  onSwitchToList?: () => void;
}) {
  const [month, setMonth] = useState(selectedDate);
  const resolvedToday = todayStr || getBusinessTodayString();

  useEffect(() => {
    if (open) setMonth(selectedDate);
  }, [open, selectedDate]);

  const monthDate = useMemo(() => parseCalendarDate(month), [month]);
  const miniDays = useMemo(() => (open ? monthDays(month) : []), [open, month]);

  const moveMonth = (offset: number) =>
    setMonth(formatCalendarDate(new Date(monthDate.getFullYear(), monthDate.getMonth() + offset, 1)));
  const selectDay = (date: string) => {
    onDaySelect(date);
    onOpenChange(false);
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="agenda-view-sheet">
        <DrawerTitle className="sr-only">Vista y fecha de la agenda</DrawerTitle>
        <DrawerDescription className="sr-only">
          Elige una vista o una fecha para navegar por tus citas.
        </DrawerDescription>
        <DrawerClose className="agenda-sheet-close" aria-label="Cerrar selector de vista">
          <X size={18} />
        </DrawerClose>

        <div className="agenda-sheet-views" role="group" aria-label="Vista del calendario">
          {CALENDAR_VIEWS.filter((v) => v.id !== 'calendario').map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              key={id}
              aria-pressed={view === id}
              onClick={() => {
                onViewChange(id);
                onOpenChange(false);
              }}
            >
              <Icon size={19} />
              <span>{label}</span>
            </button>
          ))}
          {onSwitchToList ? (
            <button
              type="button"
              aria-pressed={false}
              onClick={() => {
                onOpenChange(false);
                onSwitchToList();
              }}
            >
              <List size={19} />
              <span>Lista</span>
            </button>
          ) : (
            <button
              type="button"
              aria-pressed={view === 'calendario'}
              onClick={() => {
                onViewChange('calendario');
                onOpenChange(false);
              }}
            >
              <CalendarDays size={19} />
              <span>Resumen</span>
            </button>
          )}
        </div>

        {canSeeAll && onScopeChange && (
          <div className="border-b border-border/60 px-4 py-2.5">
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Alcance
            </p>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-secondary/50 p-1">
              <button
                type="button"
                aria-pressed={scope === 'mine'}
                onClick={() => {
                  onScopeChange('mine');
                  onOpenChange(false);
                }}
                className={cn(
                  'min-h-9 rounded-lg text-xs font-bold transition-colors',
                  scope === 'mine'
                    ? 'bg-foreground text-background shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Mi agenda
              </button>
              <button
                type="button"
                aria-pressed={scope === 'all'}
                onClick={() => {
                  onScopeChange('all');
                  onOpenChange(false);
                }}
                className={cn(
                  'min-h-9 rounded-lg text-xs font-bold transition-colors',
                  scope === 'all'
                    ? 'bg-foreground text-background shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Agenda de todos
              </button>
            </div>
          </div>
        )}

        <div className="agenda-mini-calendar" data-vaul-no-drag>
          <div className="agenda-month-heading">
            <button type="button" aria-label="Mes anterior" onClick={() => moveMonth(-1)}>
              <ChevronLeft size={18} />
            </button>
            <span aria-live="polite">
              {monthDate.toLocaleDateString('es', { month: 'long', year: 'numeric' })}
            </span>
            <button type="button" aria-label="Mes siguiente" onClick={() => moveMonth(1)}>
              <ChevronRight size={18} />
            </button>
          </div>

          <div className="agenda-mini-grid">
            {WEEK_LABELS.map((label, index) => (
              <span className="text-muted-foreground" key={index}>
                {label}
              </span>
            ))}
            {miniDays.map((date) => {
              const value = formatCalendarDate(date);
              const hasCitas = (appointmentCountsByDate?.[value] ?? 0) > 0;
              return (
                <button
                  type="button"
                  key={value}
                  data-date={value}
                  aria-label={date.toLocaleDateString('es', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                  aria-pressed={value === selectedDate}
                  aria-current={value === resolvedToday ? 'date' : undefined}
                  className={cn(
                    'flex flex-col items-center justify-center',
                    date.getMonth() !== monthDate.getMonth() && 'text-muted-foreground/45',
                  )}
                  onClick={() => selectDay(value)}
                >
                  <span
                    className={cn(
                      'agenda-day-number',
                      value === resolvedToday && 'is-today',
                      value === selectedDate && 'is-selected',
                    )}
                  >
                    {date.getDate()}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'agenda-day-dot',
                      !hasCitas && 'is-empty',
                    )}
                  />
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-border/60 px-4 py-1.5 text-xs">
          <button
            type="button"
            className="min-h-11 font-bold text-primary"
            onClick={() => selectDay(resolvedToday)}
          >
            Ir a Hoy
          </button>
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Zoom horario</span>
            <button
              type="button"
              className="flex size-10 items-center justify-center rounded-lg border border-border bg-secondary/40 font-bold"
              aria-label="Reducir escala horaria"
              onClick={onZoomOut}
            >
              −
            </button>
            <button
              type="button"
              className="flex size-10 items-center justify-center rounded-lg border border-border bg-secondary/40 font-bold"
              aria-label="Aumentar escala horaria"
              onClick={onZoomIn}
            >
              +
            </button>
          </div>
        </div>

        <div className="px-4 pb-4 pt-1">
          <Button
            type="button"
            className="h-12 w-full gap-2 text-sm font-bold"
            disabled={disabled || !onCreate}
            onClick={() => {
              onOpenChange(false);
              onCreate?.();
            }}
          >
            <Plus size={18} />
            Nueva cita
          </Button>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export function FloatingViewBar(props: {
  view: CalendarView;
  selectedDate: string;
  onViewChange: (view: CalendarView) => void;
  onDaySelect: (date: string) => void;
  onCreate?: () => void;
  disabled?: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="agenda-fab-wrap">
        <Button
          type="button"
          className="agenda-fab-create"
          aria-label="Nueva cita"
          onClick={props.onCreate}
          disabled={props.disabled || !props.onCreate}
        >
          <Plus size={26} strokeWidth={2.5} />
        </Button>
      </div>
      <AgendaViewSheet open={open} onOpenChange={setOpen} {...props} />
    </>
  );
}
