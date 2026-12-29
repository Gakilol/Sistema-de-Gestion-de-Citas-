'use client';

import { useEffect, useState } from 'react';
import { CalendarClock, Loader2, X } from 'lucide-react';
import {
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerOverlay,
  DrawerPortal,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AppointmentTimeSelector } from './AppointmentTimeSelector';
import { getBusinessTodayString } from '@/lib/timezone';
import { getQuickDateShortcuts } from '@/lib/appointments/quick-actions';
import { cn } from '@/lib/utils';
import type { CalendarAppointment, CalendarEmployee, CalendarUser } from './appointment-calendar-types';

interface QuickRescheduleSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cita: CalendarAppointment | null;
  empleados: CalendarEmployee[];
  user: CalendarUser | null;
  onConfirm: (params: {
    citaId: string;
    fecha: string;
    hora: string;
    empleadoId: string;
    duracion: number;
    clientUpdatedAt: string;
  }) => Promise<{ error?: string } | void>;
}

export function QuickRescheduleSheet({
  open,
  onOpenChange,
  cita,
  empleados,
  user,
  onConfirm,
}: QuickRescheduleSheetProps) {
  const [fecha, setFecha] = useState('');
  const [hora, setHora] = useState('');
  const [empleadoId, setEmpleadoId] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!cita || !open) return;
    const rawDate =
      typeof cita.fecha === 'string'
        ? cita.fecha.split('T')[0]
        : new Date(cita.fecha).toISOString().split('T')[0];
    setFecha(rawDate);
    setHora(cita.hora);
    setEmpleadoId(cita.empleado_id);
  }, [cita, open]);

  if (!cita) return null;

  const todayStr = getBusinessTodayString();
  const dateShortcuts = getQuickDateShortcuts(todayStr);
  const canChangeStaff = user?.rol === 'ADMIN' || user?.rol === 'TECH_SUPPORT';

  const handleSave = async () => {
    if (!fecha || !hora || !empleadoId || saving) return;
    setSaving(true);
    try {
      const res = await onConfirm({
        citaId: cita.id,
        fecha,
        hora,
        empleadoId,
        duracion: cita.duracion || 30,
        clientUpdatedAt: cita.updated_at || new Date().toISOString(),
      });
      if (!res || !res.error) {
        onOpenChange(false);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerPortal>
        <DrawerOverlay className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-[2px]" />
        <DrawerContent className="z-[70] flex max-h-[90dvh] min-h-0 flex-col rounded-t-3xl border-border bg-card shadow-2xl sm:mx-auto sm:mb-6 sm:max-w-lg sm:rounded-2xl">
          <DrawerHeader className="flex flex-row items-center justify-between gap-3 border-b border-border/60 px-5 py-4 text-left shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <CalendarClock className="size-4" />
              </div>
              <div className="min-w-0">
                <DrawerTitle className="text-base font-black text-foreground">
                  Reprogramar cita
                </DrawerTitle>
                <p className="truncate text-xs text-muted-foreground">
                  {cita.cliente_nombre} · {cita.duracion} min
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => onOpenChange(false)}
              className="size-10 rounded-xl"
              aria-label="Cerrar reprogramación"
            >
              <X className="size-4" />
            </Button>
          </DrawerHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 custom-scrollbar">
            {/* Fecha rápida */}
            <div className="space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Nueva fecha
              </label>
              <div className="flex gap-1.5">
                {dateShortcuts.map((shortcut) => (
                  <button
                    key={shortcut.id}
                    type="button"
                    aria-pressed={fecha === shortcut.date}
                    onClick={() => {
                      setFecha(shortcut.date);
                      setHora('');
                    }}
                    className={cn(
                      'min-h-10 flex-1 rounded-xl border text-xs font-bold transition-all',
                      fecha === shortcut.date
                        ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                        : 'border-border bg-secondary/40 text-foreground hover:bg-secondary',
                    )}
                  >
                    {shortcut.label}
                  </button>
                ))}
              </div>
              <Input
                type="date"
                value={fecha}
                onChange={(e) => {
                  setFecha(e.target.value);
                  setHora('');
                }}
                className="h-11"
              />
            </div>

            {canChangeStaff && empleados.length > 1 && (
              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Profesional
                </label>
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {empleados
                    .filter((e) => (e.activo ?? true) && e.rol !== 'TECH_SUPPORT')
                    .map((emp) => {
                      const active = empleadoId === emp.id;
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setEmpleadoId(emp.id);
                            setHora('');
                          }}
                          className={cn(
                            'min-h-9 shrink-0 rounded-full border px-3 text-xs font-bold transition-all',
                            active
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-secondary/40 text-foreground hover:bg-secondary',
                          )}
                        >
                          {emp.nombre.split(' ')[0]}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {fecha && empleadoId && (
              <AppointmentTimeSelector
                empleadoId={empleadoId}
                fecha={fecha}
                servicioId={cita.servicio?.id || cita.servicio_id}
                duracionTotal={cita.duracion || 30}
                selectedTime={hora}
                onTimeSelect={setHora}
                excludeCitaId={cita.id}
              />
            )}
          </div>

          <DrawerFooter className="shrink-0 flex-row gap-2 border-t border-border/60 bg-card px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="h-12 flex-1"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={saving || !fecha || !hora}
              onClick={handleSave}
              className="h-12 flex-[2] gap-2 font-bold"
            >
              {saving && <Loader2 className="size-4 animate-spin" />}
              <span>{saving ? 'Guardando...' : 'Guardar nuevo horario'}</span>
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </DrawerPortal>
    </Drawer>
  );
}
