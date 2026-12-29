'use client';

import { memo } from 'react';
import { ChevronDown, ChevronLeft, Menu, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { CalendarView } from './FloatingViewBar';

interface MobileAgendaHeaderProps {
  vista: CalendarView;
  monthTitle: string;
  currentViewLabel: string;
  todayDayNumber: number;
  isTodaySelected: boolean;
  isBackgroundSyncing?: boolean;
  onOpenMenu: () => void;
  onBackToMonth: () => void;
  onOpenViewSheet: () => void;
  onJumpToday: () => void;
  onSelectView: (view: CalendarView) => void;
  onSwitchToList?: () => void;
}

export const MobileAgendaHeader = memo(function MobileAgendaHeader({
  vista,
  monthTitle,
  currentViewLabel,
  todayDayNumber,
  isTodaySelected,
  isBackgroundSyncing = false,
  onOpenMenu,
  onBackToMonth,
  onOpenViewSheet,
  onJumpToday,
  onSelectView,
  onSwitchToList,
}: MobileAgendaHeaderProps) {
  const isMonthView = vista === 'mes' || vista === 'calendario';

  return (
    <div className="agenda-mobile-header lg:hidden">
      {isBackgroundSyncing && (
        <div
          className="agenda-sync-bar"
          role="status"
          aria-label="Actualizando agenda"
        />
      )}

      <div className="flex min-w-0 items-center gap-1.5">
        {isMonthView ? (
          <button
            type="button"
            onClick={onOpenMenu}
            aria-label="Abrir menú de navegación"
            className="agenda-header-icon-btn"
          >
            <Menu className="size-5" strokeWidth={1.9} />
          </button>
        ) : (
          <button
            type="button"
            onClick={onBackToMonth}
            aria-label="Volver a vista mensual"
            className="agenda-header-icon-btn agenda-header-back-btn"
          >
            <ChevronLeft className="size-5" strokeWidth={2.2} />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenViewSheet}
          aria-label={`Cambiar vista: ${currentViewLabel}`}
          className="agenda-mobile-month-btn"
        >
          <span className="truncate">{monthTitle}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onJumpToday}
          aria-label="Ir a hoy"
          title="Ir a hoy"
          className={cn(
            'agenda-today-badge-btn',
            !isTodaySelected && 'is-highlighted',
          )}
        >
          <span className="agenda-today-badge-box">{todayDayNumber}</span>
        </button>

        {isMonthView ? (
          <button
            type="button"
            onClick={onOpenViewSheet}
            aria-label="Vistas y filtros de agenda"
            className="agenda-header-icon-btn"
          >
            <SlidersHorizontal className="size-4" strokeWidth={2} />
          </button>
        ) : (
          <div
            className="agenda-mobile-view-pills"
            role="group"
            aria-label="Vista rápida"
          >
            {(
              [
                { id: 'dia', label: 'Día' },
                { id: '3dias', label: '3D' },
                { id: 'semana', label: 'Sem' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={vista === tab.id}
                onClick={() => onSelectView(tab.id)}
              >
                {tab.label}
              </button>
            ))}
            {onSwitchToList && (
              <button
                type="button"
                aria-pressed={false}
                onClick={onSwitchToList}
              >
                Lista
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
