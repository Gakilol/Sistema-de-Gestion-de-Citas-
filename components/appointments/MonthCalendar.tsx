'use client';

import { memo, useCallback, useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatCalendarDate, parseCalendarDate } from '@/lib/calendar-date-utils';
import { getBusinessTodayString } from '@/lib/timezone';
import { cn } from '@/lib/utils';
import { monthDays } from './FloatingViewBar';
import { MonthRibbon } from './MonthRibbon';
import { WEEK_LABELS } from './WeekStrip';
import type { CalendarAppointment } from './appointment-calendar-types';

const EMPTY_BOOKINGS: CalendarAppointment[] = [];

const PILL_STATUS_CLASSES: Record<string, string> = {
  PENDIENTE: 'agenda-month-pill-pending',
  CONFIRMADA: 'agenda-month-pill-confirmed',
  EN_PROGRESO: 'agenda-month-pill-progress',
  COMPLETADA: 'agenda-month-pill-completed',
  CANCELADA: 'agenda-month-pill-cancelled',
  NO_SHOW: 'agenda-month-pill-noshow',
  REPROGRAMADA: 'agenda-month-pill-rescheduled',
};

interface MonthDayCellProps {
  value: string;
  dayNumber: number;
  ariaLabel: string;
  isOutside: boolean;
  isSelected: boolean;
  isToday: boolean;
  overview: boolean;
  bookings: CalendarAppointment[];
  onDayPress: (dateStr: string) => void;
  onOpenBooking: (appointment: CalendarAppointment) => void;
}

const MonthDayCell = memo(function MonthDayCell({
  value,
  dayNumber,
  ariaLabel,
  isOutside,
  isSelected,
  isToday,
  overview,
  bookings,
  onDayPress,
  onOpenBooking,
}: MonthDayCellProps) {
  const maxVisiblePills = overview ? 0 : 2;
  const visibleBookings = maxVisiblePills > 0 ? bookings.slice(0, maxVisiblePills) : EMPTY_BOOKINGS;
  const overflowCount = bookings.length - visibleBookings.length;

  return (
    <div
      className={cn(
        'agenda-month-cell',
        isOutside && 'is-outside',
        isToday && 'is-today-cell',
        isSelected && 'is-selected-cell',
      )}
      data-month-date={value}
      onClick={() => onDayPress(value)}
    >
      <button
        type="button"
        className="agenda-month-date"
        aria-label={ariaLabel}
        aria-pressed={isSelected}
        aria-current={isToday ? 'date' : undefined}
        onClick={(e) => {
          e.stopPropagation();
          onDayPress(value);
        }}
      >
        <span
          className={cn(
            'agenda-day-number',
            isToday && 'is-today',
            isSelected && 'is-selected',
          )}
        >
          {dayNumber}
        </span>
        {overview && bookings.length > 0 && (
          <span className="text-[10px] font-bold text-primary tabular-nums">
            {bookings.length} cita{bookings.length !== 1 ? 's' : ''}
          </span>
        )}
      </button>

      {!overview && visibleBookings.length > 0 && (
        <div className="agenda-month-pills">
          {visibleBookings.map((appointment) => {
            const firstName = appointment.cliente_nombre.trim().split(' ')[0] || appointment.cliente_nombre;
            const compactTime = appointment.hora.replace(/^0/, '');
            return (
              <button
                type="button"
                key={appointment.id}
                className={cn(
                  'agenda-month-booking',
                  PILL_STATUS_CLASSES[appointment.estado] || 'agenda-month-pill-confirmed',
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenBooking(appointment);
                }}
              >
                <time>{compactTime}</time> <span>{firstName}</span>
              </button>
            );
          })}
          {overflowCount > 0 && (
            <button
              type="button"
              className="agenda-month-more"
              onClick={(e) => {
                e.stopPropagation();
                onDayPress(value);
              }}
            >
              +{overflowCount} más
            </button>
          )}
        </div>
      )}
    </div>
  );
});

export const MonthCalendar = memo(function MonthCalendar({
  selectedDate,
  todayStr,
  appointmentsByDay,
  overview,
  isMobile = false,
  onSelect,
  onShowDay,
  onOpen,
}: {
  selectedDate: string;
  todayStr?: string;
  appointmentsByDay: Record<string, CalendarAppointment[]>;
  overview: boolean;
  isMobile?: boolean;
  onSelect: (date: string) => void;
  onShowDay: (date: string) => void;
  onOpen: (appointment: CalendarAppointment) => void;
}) {
  const date = useMemo(() => parseCalendarDate(selectedDate), [selectedDate]);
  const resolvedToday = todayStr || getBusinessTodayString();
  const touchOriginRef = useRef<{ x: number; y: number } | null>(null);

  const days = useMemo(() => monthDays(selectedDate), [selectedDate]);
  const activeMonth = date.getMonth();
  const activeYear = date.getFullYear();

  const shiftMonth = useCallback(
    (offset: number) => {
      onSelect(formatCalendarDate(new Date(activeYear, activeMonth + offset, 1)));
    },
    [activeYear, activeMonth, onSelect],
  );

  // Decision 2.A: 1 tap on any day in Month view drills directly into Day view.
  const handleDayPress = useCallback(
    (dateStr: string) => {
      if (overview) {
        onSelect(dateStr);
        return;
      }
      onShowDay(dateStr);
    },
    [overview, onSelect, onShowDay],
  );

  const handleOpenBooking = useCallback(
    (appointment: CalendarAppointment) => {
      if (isMobile) {
        const dayStr = appointment._overrideFecha || appointment.fecha.slice(0, 10);
        onShowDay(dayStr);
        return;
      }
      onOpen(appointment);
    },
    [isMobile, onOpen, onShowDay],
  );

  const selectedDayBookings = appointmentsByDay[selectedDate] ?? EMPTY_BOOKINGS;

  return (
    <section
      className="agenda-month-view"
      aria-label={overview ? 'Calendario mensual' : 'Citas del mes'}
      onTouchStart={(e) => {
        const t = e.touches[0];
        touchOriginRef.current = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchCancel={() => {
        touchOriginRef.current = null;
      }}
      onTouchEnd={(e) => {
        const origin = touchOriginRef.current;
        const t = e.changedTouches[0];
        touchOriginRef.current = null;
        if (!origin || !t) return;
        const dx = t.clientX - origin.x;
        const dy = t.clientY - origin.y;
        if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          shiftMonth(dx < 0 ? 1 : -1);
        }
      }}
    >
      {/* Cinta horizontal rápida de meses estilo Google Calendar */}
      <MonthRibbon selectedDate={selectedDate} onSelectMonth={onSelect} />

      {/* Encabezado clásico solo en escritorio (en móvil ya lo cubre MobileAgendaHeader) */}
      <div className="agenda-month-heading hidden lg:flex">
        <button
          type="button"
          aria-label="Mes anterior"
          onClick={() => shiftMonth(-1)}
        >
          <ChevronLeft size={18} />
        </button>
        <h2>{date.toLocaleDateString('es', { month: 'long', year: 'numeric' })}</h2>
        <button
          type="button"
          aria-label="Mes siguiente"
          onClick={() => shiftMonth(1)}
        >
          <ChevronRight size={18} />
        </button>
      </div>

      <div className="agenda-month-weekdays" aria-hidden="true">
        {WEEK_LABELS.map((label, index) => (
          <span className="agenda-month-weekday" key={index}>
            {label}
          </span>
        ))}
      </div>

      <div className={cn('agenda-month-grid', overview && 'is-overview')}>
        {days.map((day) => {
          const value = formatCalendarDate(day);
          const dayBookings = appointmentsByDay[value] ?? EMPTY_BOOKINGS;
          return (
            <MonthDayCell
              key={value}
              value={value}
              dayNumber={day.getDate()}
              ariaLabel={day.toLocaleDateString('es', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
              isOutside={day.getMonth() !== activeMonth}
              isSelected={value === selectedDate}
              isToday={value === resolvedToday}
              overview={overview}
              bookings={dayBookings}
              onDayPress={handleDayPress}
              onOpenBooking={handleOpenBooking}
            />
          );
        })}
      </div>

      {overview && (
        <div className="agenda-date-bookings">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold capitalize">
              {date.toLocaleDateString('es', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            </h3>
            <button
              type="button"
              onClick={() => onShowDay(selectedDate)}
              className="text-xs font-bold text-primary hover:underline"
            >
              Ver horario del día →
            </button>
          </div>
          {selectedDayBookings.map((a) => (
            <button
              type="button"
              key={a.id}
              className="flex w-full gap-4 border-b border-border/50 py-3 text-left text-sm"
              onClick={() => onOpen(a)}
            >
              <time className="font-bold text-primary tabular-nums">{a.hora}</time>
              <span>
                {a.cliente_nombre}
                <span className="block text-xs text-muted-foreground">
                  {a.servicio?.nombre}
                </span>
              </span>
            </button>
          ))}
          {selectedDayBookings.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No hay citas para este día. Usa + para agendar.
            </p>
          )}
        </div>
      )}
    </section>
  );
});
