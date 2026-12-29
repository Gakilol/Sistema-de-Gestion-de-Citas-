'use client';

import { useState, type ReactNode } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clipboard,
  Clock,
  Edit,
  Loader2,
  MessageCircle,
  Scissors,
  User,
  X,
} from 'lucide-react';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Button } from '@/components/ui/button';
import { formatDBDateLong } from '@/lib/timezone';
import { formatTime12Hour } from '@/lib/time-utils';
import { calcularFinCita } from '@/lib/calendar-event';
import { toast } from 'sonner';
import type { CalendarAppointment } from './appointment-calendar-types';
import { authFetch } from '@/lib/api-client';

interface AppointmentCreatedConfirmationProps {
  cita: CalendarAppointment | null;
  open: boolean;
  onClose: () => void;
  onEdit: (cita: CalendarAppointment) => void;
}

interface CalendarActions {
  url: string;
  googleCalendarUrl: string;
  waUrlConfirmacion: string | null;
  mensaje: string;
}

function getServicios(cita: CalendarAppointment): string[] {
  if (Array.isArray(cita.citaServicios) && cita.citaServicios.length > 0) {
    return cita.citaServicios
      .map((item: { servicio?: { nombre?: string } }) => item.servicio?.nombre)
      .filter((name: string | undefined): name is string => Boolean(name));
  }
  return cita.servicio?.nombre ? [cita.servicio.nombre] : [];
}

export function AppointmentCreatedConfirmation({
  cita,
  open,
  onClose,
  onEdit,
}: AppointmentCreatedConfirmationProps) {
  const [loadingAction, setLoadingAction] = useState<'calendar' | 'whatsapp' | 'copy-info' | null>(null);
  if (!cita) return null;

  const fecha =
    typeof cita.fecha === 'string'
      ? cita.fecha.split('T')[0]
      : new Date(cita.fecha).toISOString().split('T')[0];
  const fin = calcularFinCita(fecha, cita.hora, cita.duracion);
  const servicios = getServicios(cita);
  const estado = cita.estado === 'CONFIRMADA' ? 'CONFIRMADA' : 'AGENDADA';

  const loadCalendarActions = async (): Promise<CalendarActions | null> => {
    const response = await authFetch(`/api/citas/${cita.id}/calendario`);
    const data = await response.json();
    if (!response.ok) {
      toast.error(data.error || 'No se pudo preparar el calendario');
      return null;
    }
    return data;
  };

  const withAction = async (
    action: NonNullable<typeof loadingAction>,
    callback: (data: CalendarActions) => Promise<void> | void,
  ) => {
    if (loadingAction) return;
    setLoadingAction(action);
    try {
      const data = await loadCalendarActions();
      if (data) await callback(data);
    } catch {
      toast.error('No se pudo completar la acción. Inténtalo nuevamente.');
    } finally {
      setLoadingAction(null);
    }
  };

  const copyText = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(successMessage);
    } catch {
      toast.error('No se pudo copiar al portapapeles');
    }
  };

  return (
    <Drawer open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DrawerContent
        className="max-h-[90dvh] min-h-0 rounded-t-3xl border-border bg-card sm:mx-auto sm:mb-8 sm:max-w-lg sm:rounded-2xl"
        aria-live="polite"
      >
        <DrawerHeader className="shrink-0 border-b border-border/60 px-5 py-4 text-left">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <DrawerTitle className="text-base font-black">Cita creada correctamente</DrawerTitle>
              <DrawerDescription className="mt-1 flex items-center gap-2">
                <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold tracking-wider text-emerald-700 dark:text-emerald-400">
                  {estado}
                </span>
              </DrawerDescription>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="size-10 shrink-0 rounded-xl"
              onClick={onClose}
              aria-label="Cerrar confirmación"
            >
              <X className="size-4" />
            </Button>
          </div>
        </DrawerHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          <div className="space-y-2.5">
            <Info icon={<User className="size-4 text-primary" />} label="Cliente" value={cita.cliente_nombre} />
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Info icon={<CalendarDays className="size-4 text-blue-600 dark:text-blue-400" />} label="Fecha" value={formatDBDateLong(fecha)} />
              <Info
                icon={<Clock className="size-4 text-emerald-600 dark:text-emerald-400" />}
                label="Horario"
                value={`${formatTime12Hour(cita.hora)} – ${formatTime12Hour(fin.hora)}`}
                detail={`${cita.duracion} minutos`}
              />
            </div>
            <Info
              icon={<Scissors className="size-4 text-primary" />}
              label="Profesional y servicios"
              value={cita.empleado?.nombre || 'Profesional'}
              detail={servicios.join(' · ') || undefined}
            />
          </div>
        </div>

        <DrawerFooter className="shrink-0 space-y-2 border-t border-border/60 bg-card px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {cita.cliente_telefono?.trim() && (
            <Button
              className="h-12 w-full gap-2 bg-[#25D366] text-sm font-bold text-white hover:bg-[#1ebe5a]"
              disabled={Boolean(loadingAction)}
              onClick={() => {
                const popup = window.open('', '_blank');
                if (!popup) {
                  toast.error('El navegador bloqueó la apertura de WhatsApp');
                  return;
                }
                popup.opener = null;
                withAction('whatsapp', (data) => {
                  if (!data.waUrlConfirmacion) {
                    popup.close();
                    toast.error('No se pudo preparar WhatsApp para este cliente');
                    return;
                  }
                  popup.location.href = data.waUrlConfirmacion;
                });
              }}
            >
              {loadingAction === 'whatsapp' ? <Loader2 className="size-4 animate-spin" /> : <MessageCircle className="size-4" />}
              Enviar confirmación por WhatsApp
            </Button>
          )}

          <div className="grid grid-cols-3 gap-2">
            <Button
              variant="outline"
              className="h-11 gap-1 px-2 text-xs font-semibold"
              disabled={Boolean(loadingAction)}
              onClick={() => {
                const popup = window.open('', '_blank');
                if (!popup) {
                  toast.error('El navegador bloqueó Google Calendar');
                  return;
                }
                popup.opener = null;
                withAction('calendar', (data) => {
                  popup.location.href = data.googleCalendarUrl;
                });
              }}
            >
              {loadingAction === 'calendar' ? <Loader2 className="size-3.5 animate-spin" /> : <CalendarPlus className="size-3.5" />}
              <span>Calendar</span>
            </Button>

            <Button
              variant="outline"
              className="h-11 gap-1 px-2 text-xs font-semibold"
              disabled={Boolean(loadingAction)}
              onClick={() => withAction('copy-info', (data) => copyText(data.mensaje, 'Información copiada'))}
            >
              {loadingAction === 'copy-info' ? <Loader2 className="size-3.5 animate-spin" /> : <Clipboard className="size-3.5" />}
              <span>Copiar</span>
            </Button>

            <Button
              variant="outline"
              className="h-11 gap-1 px-2 text-xs font-semibold"
              disabled={Boolean(loadingAction)}
              onClick={() => {
                onClose();
                onEdit(cita);
              }}
            >
              <Edit className="size-3.5" />
              <span>Editar</span>
            </Button>
          </div>

          <Button
            variant={cita.cliente_telefono?.trim() ? 'ghost' : 'default'}
            className="h-11 w-full gap-1.5 font-bold"
            onClick={onClose}
          >
            <Check className="size-4" />
            Listo
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

function Info({
  icon,
  label,
  value,
  detail,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border/60 bg-secondary/25 p-3">
      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-card shadow-2xs">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="mt-0.5 break-words text-sm font-bold text-foreground">{value}</p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
    </div>
  );
}
