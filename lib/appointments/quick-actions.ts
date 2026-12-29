export interface NextAppointmentAction {
  nextEstado: 'CONFIRMADA' | 'EN_PROGRESO' | 'COMPLETADA';
  label: string;
  tone: 'blue' | 'primary' | 'emerald';
}

export function getNextAppointmentAction(estado: string): NextAppointmentAction | null {
  switch (estado) {
    case 'PENDIENTE':
      return {
        nextEstado: 'CONFIRMADA',
        label: 'Confirmar cita',
        tone: 'blue',
      };
    case 'CONFIRMADA':
    case 'REPROGRAMADA':
      return {
        nextEstado: 'EN_PROGRESO',
        label: 'Iniciar atención',
        tone: 'primary',
      };
    case 'EN_PROGRESO':
      return {
        nextEstado: 'COMPLETADA',
        label: 'Marcar completada',
        tone: 'emerald',
      };
    default:
      return null;
  }
}

export function getRepeatAppointmentDate(baseDateStr: string, offsetDays: number): string {
  const clean = baseDateStr.split('T')[0];
  const [year, month, day] = clean.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  utcDate.setUTCDate(utcDate.getUTCDate() + offsetDays);
  return utcDate.toISOString().split('T')[0];
}

export interface GroupedTimeSlots {
  manana: string[];
  tarde: string[];
  noche: string[];
}

export function groupAvailableSlotsByPeriod(
  bloques: Array<{ hora: string; disponible: boolean }>,
): GroupedTimeSlots {
  const available = Array.from(
    new Set(
      bloques
        .filter((b) => b.disponible && typeof b.hora === 'string' && b.hora.includes(':'))
        .map((b) => b.hora),
    ),
  ).sort((a, b) => a.localeCompare(b));

  const grouped: GroupedTimeSlots = { manana: [], tarde: [], noche: [] };

  for (const hora of available) {
    const hour = Number(hora.split(':')[0]);
    if (Number.isNaN(hour)) continue;
    if (hour < 12) {
      grouped.manana.push(hora);
    } else if (hour < 18) {
      grouped.tarde.push(hora);
    } else {
      grouped.noche.push(hora);
    }
  }

  return grouped;
}

export interface QuickDateShortcut {
  id: 'hoy' | 'manana' | 'semana';
  label: string;
  date: string;
}

export function getQuickDateShortcuts(todayStr: string): QuickDateShortcut[] {
  return [
    { id: 'hoy', label: 'Hoy', date: todayStr },
    { id: 'manana', label: 'Mañana', date: getRepeatAppointmentDate(todayStr, 1) },
    { id: 'semana', label: '+7 días', date: getRepeatAppointmentDate(todayStr, 7) },
  ];
}
