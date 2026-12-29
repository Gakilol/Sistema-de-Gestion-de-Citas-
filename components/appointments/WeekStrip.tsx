'use client';

import { memo, useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { formatCalendarDate, parseCalendarDate } from '@/lib/calendar-date-utils';
import { getBusinessTodayString } from '@/lib/timezone';
import { cn } from '@/lib/utils';

export const WEEK_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

export const WeekStrip = memo(function WeekStrip({
  selectedDate,
  todayStr,
  onDaySelect,
  appointmentCountsByDate,
}: {
  selectedDate: string;
  todayStr?: string;
  onDaySelect: (date: string) => void;
  appointmentCountsByDate?: Record<string, number>;
}) {
  const resolvedToday = todayStr || getBusinessTodayString();
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const weekDays = useMemo(() => {
    const start = parseCalendarDate(selectedDate);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return WEEK_LABELS.map((label, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return {
        label,
        date,
        value: formatCalendarDate(date),
        dayNumber: date.getDate(),
        ariaLabel: date.toLocaleDateString('es', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        }),
      };
    });
  }, [selectedDate]);

  const navigate = (offset: number) => {
    const date = parseCalendarDate(selectedDate);
    date.setDate(date.getDate() + offset);
    onDaySelect(formatCalendarDate(date));
  };

  return (
    <div
      className="agenda-week-strip"
      aria-label="Semana de selección rápida"
      onTouchStart={(event) => {
        const t = event.touches[0];
        touchStart.current = event.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchCancel={() => {
        touchStart.current = null;
      }}
      onTouchEnd={(event) => {
        const t = event.changedTouches[0];
        const origin = touchStart.current;
        touchStart.current = null;
        if (
          origin &&
          t &&
          Math.abs(t.clientX - origin.x) >= 50 &&
          Math.abs(t.clientX - origin.x) > Math.abs(t.clientY - origin.y) * 1.35
        ) {
          navigate(t.clientX < origin.x ? 7 : -7);
        }
      }}
    >
      <button type="button" aria-label="Semana anterior" onClick={() => navigate(-7)}>
        <ChevronLeft size={18} />
      </button>
      {weekDays.map((item) => {
        const isToday = item.value === resolvedToday;
        const isSelected = item.value === selectedDate;
        const count = appointmentCountsByDate?.[item.value] ?? 0;

        return (
          <button
            key={item.value}
            type="button"
            className="agenda-week-day"
            aria-label={item.ariaLabel}
            aria-pressed={isSelected}
            aria-current={isToday ? 'date' : undefined}
            data-date={item.value}
            onClick={() => onDaySelect(item.value)}
          >
            <span className="text-[10px] font-semibold uppercase">{item.label}</span>
            <span
              className={cn(
                'agenda-day-number',
                isToday && 'is-today',
                isSelected && 'is-selected',
              )}
            >
              {item.dayNumber}
            </span>
            <span
              aria-hidden="true"
              className={cn('agenda-day-dot', count === 0 && 'is-empty')}
            />
          </button>
        );
      })}
      <button type="button" aria-label="Semana siguiente" onClick={() => navigate(7)}>
        <ChevronRight size={18} />
      </button>
    </div>
  );
});
