'use client';

import { Fragment, memo, useEffect, useMemo, useRef } from 'react';
import { formatCalendarDate, parseCalendarDate } from '@/lib/calendar-date-utils';
import { cn } from '@/lib/utils';

const MONTH_SHORT_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const;

interface MonthRibbonProps {
  selectedDate: string;
  onSelectMonth: (dateStr: string) => void;
}

export const MonthRibbon = memo(function MonthRibbon({
  selectedDate,
  onSelectMonth,
}: MonthRibbonProps) {
  const activeBtnRef = useRef<HTMLButtonElement | null>(null);
  const hasMountedRef = useRef(false);

  const activeDate = useMemo(() => parseCalendarDate(selectedDate), [selectedDate]);
  const activeYear = activeDate.getFullYear();
  const activeMonth = activeDate.getMonth();

  // Window of 13 months (-3 to +9) centered around the active month for fast hopping.
  const months = useMemo(() => {
    const items: Array<{
      key: string;
      year: number;
      month: number;
      label: string;
      firstDayStr: string;
      showYearDivider: boolean;
    }> = [];

    for (let offset = -3; offset <= 9; offset++) {
      const d = new Date(activeYear, activeMonth + offset, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      const prevYear = items.length > 0 ? items[items.length - 1].year : activeYear;
      items.push({
        key: `${y}-${m}`,
        year: y,
        month: m,
        label: MONTH_SHORT_ES[m],
        firstDayStr: formatCalendarDate(d),
        showYearDivider: items.length > 0 && y !== prevYear,
      });
    }
    return items;
  }, [activeYear, activeMonth]);

  useEffect(() => {
    const el = activeBtnRef.current;
    if (!el) return;
    el.scrollIntoView({
      behavior: hasMountedRef.current ? 'smooth' : 'auto',
      inline: 'center',
      block: 'nearest',
    });
    hasMountedRef.current = true;
  }, [activeYear, activeMonth]);

  return (
    <div
      className="agenda-month-ribbon"
      role="navigation"
      aria-label="Selector rápido de meses"
    >
      {months.map((item) => {
        const isActive = item.year === activeYear && item.month === activeMonth;
        return (
          <Fragment key={item.key}>
            {item.showYearDivider && (
              <span className="agenda-month-ribbon-year" aria-hidden="true">
                {item.year}
              </span>
            )}
            <button
              ref={isActive ? activeBtnRef : undefined}
              type="button"
              aria-pressed={isActive}
              aria-label={`${item.label} ${item.year}`}
              onClick={() => onSelectMonth(item.firstDayStr)}
              className={cn('agenda-month-pill', isActive && 'is-active')}
            >
              {item.label}
            </button>
          </Fragment>
        );
      })}
    </div>
  );
});
