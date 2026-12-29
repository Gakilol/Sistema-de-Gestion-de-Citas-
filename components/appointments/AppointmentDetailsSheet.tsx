'use client';

import { useState, useEffect } from 'react';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerFooter,
  DrawerPortal,
  DrawerOverlay,
} from '@/components/ui/drawer';
import { Button } from '@/components/ui/button';
import {
  Clock,
  Scissors,
  User,
  MessageCircle,
  Copy,
  Check,
  Edit,
  X,
  Loader2,
  Play,
  CheckCircle2,
  CalendarClock,
  Repeat,
  Trash2,
} from 'lucide-react';
import { formatDBDateLong } from '@/lib/timezone';
import { formatTime12Hour } from '@/lib/time-utils';
import { calcularFinCita } from '@/lib/calendar-event';
import { APPOINTMENT_STATUS_BADGE_CLASSES, APPOINTMENT_STATUS_LABELS } from '@/lib/appointments/appointment-status';
import { getNextAppointmentAction } from '@/lib/appointments/quick-actions';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import type { CalendarAppointment, CalendarUser } from './appointment-calendar-types';
import { authFetch } from '@/lib/api-client';

interface AppointmentDetailsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cita: CalendarAppointment | null;
  user: CalendarUser | null;
  onEdit: (cita: CalendarAppointment) => void;
  onStatusChange?: (cita: CalendarAppointment, nextEstado: string) => Promise<void> | void;
  onReschedule?: (cita: CalendarAppointment) => void;
  onRepeat?: (cita: CalendarAppointment, offsetDays: number) => void;
  onDelete?: (cita: CalendarAppointment) => void;
}

const QUICK_STATUS_PILLS: Array<{ id: string; label: string }> = [
  { id: 'PENDIENTE', label: 'Pendiente' },
  { id: 'CONFIRMADA', label: 'Confirmada' },
  { id: 'EN_PROGRESO', label: 'En curso' },
  { id: 'COMPLETADA', label: 'Completada' },
  { id: 'NO_SHOW', label: 'No vino' },
  { id: 'CANCELADA', label: 'Cancelada' },
];

export function AppointmentDetailsSheet({
  open,
  onOpenChange,
  cita,
  user,
  onEdit,
  onStatusChange,
  onReschedule,
  onRepeat,
  onDelete,
}: AppointmentDetailsSheetProps) {
  const [copiado, setCopiado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    setIsOffline(!navigator.onLine);
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!cita) return null;

  const isAdmin = user?.rol === 'ADMIN';
  const isTechSupport = user?.rol === 'TECH_SUPPORT';
  const isOwn = user?.id === cita.empleado_id;
  const canEdit = isAdmin || isTechSupport || isOwn;
  const canDelete =
    isAdmin || isTechSupport || (user?.rol === 'EMPLEADO' && cita.created_by === user?.id);
  const canSendCalendar = canEdit;
  const canReschedule =
    canEdit && !['COMPLETADA', 'CANCELADA', 'NO_SHOW'].includes(cita.estado);

  const fechaStr =
    typeof cita.fecha === 'string'
      ? cita.fecha.split('T')[0]
      : new Date(cita.fecha).toISOString().split('T')[0];

  const fin = calcularFinCita(fechaStr, cita.hora, cita.duracion || 30);
  const fechaLegible = formatDBDateLong(fechaStr);
  const horaInicio12 = formatTime12Hour(cita.hora);
  const horaFin12 = formatTime12Hour(fin.hora);
  const textoHorario = `${horaInicio12} – ${horaFin12} (${cita.duracion} min)`;

  const servicios: string[] = [];
  if (Array.isArray(cita.citaServicios) && cita.citaServicios.length > 0) {
    cita.citaServicios.forEach((cs) => {
      if (cs.servicio?.nombre) servicios.push(cs.servicio.nombre);
    });
  } else if (cita.servicio?.nombre) {
    servicios.push(cita.servicio.nombre);
  }

  const profesional = cita.empleado?.nombre || 'Profesional asignado';
  const nextAction = canEdit && onStatusChange ? getNextAppointmentAction(cita.estado) : null;

  const handleQuickStatus = async (nextEstado: string) => {
    if (!onStatusChange || updatingStatus || nextEstado === cita.estado) return;
    setUpdatingStatus(nextEstado);
    try {
      await onStatusChange(cita, nextEstado);
    } finally {
      setUpdatingStatus(null);
    }
  };

  const handleEnviarWhatsApp = async (tipo: 'confirmacion' | 'recordatorio') => {
    if (enviando) return;
    if (!cita.cliente_telefono?.trim()) {
      toast.error('Este cliente no tiene teléfono registrado.');
      return;
    }

    const popup = window.open('', '_blank');
    if (!popup) {
      toast.error('Permite ventanas emergentes para abrir WhatsApp.');
      return;
    }
    popup.opener = null;

    setEnviando(true);
    try {
      const res = await authFetch(`/api/citas/${cita.id}/calendario`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo generar el enlace');
      const targetUrl =
        tipo === 'recordatorio' ? data.waUrlRecordatorio : data.waUrlConfirmacion;
      if (!targetUrl) throw new Error('Este cliente no tiene teléfono válido para WhatsApp');
      popup.location.href = targetUrl;
    } catch (err: unknown) {
      popup.close();
      toast.error(err instanceof Error ? err.message : 'No se pudo abrir WhatsApp');
    } finally {
      setEnviando(false);
    }
  };

  const handleCopiarMensaje = async () => {
    try {
      const res = await authFetch(`/api/citas/${cita.id}/calendario`);
      const data = await res.json();
      if (!res.ok) throw new Error();
      await navigator.clipboard.writeText(data.mensaje);
      setCopiado(true);
      toast.success('Información copiada');
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      const fallback = `Cita: ${cita.cliente_nombre}\nFecha: ${fechaLegible}\nHora: ${textoHorario}\nProfesional: ${profesional}\nServicios: ${servicios.join(', ') || 'Servicio'}`;
      await navigator.clipboard.writeText(fallback).catch(() => {});
      setCopiado(true);
      toast.success('Información copiada');
      setTimeout(() => setCopiado(false), 2000);
    }
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerPortal>
        <DrawerOverlay className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[60]" />
        <DrawerContent className="z-[70] flex max-h-[90dvh] min-h-0 flex-col bg-card border-border rounded-t-3xl sm:max-w-lg sm:mx-auto sm:mb-6 sm:rounded-2xl shadow-2xl">
          {/* Header limpio */}
          <DrawerHeader className="flex flex-row items-start justify-between gap-3 border-b border-border/60 px-5 py-4 text-left shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <DrawerTitle className="text-lg font-black text-foreground truncate">
                  {cita.cliente_nombre}
                </DrawerTitle>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                    APPOINTMENT_STATUS_BADGE_CLASSES[cita.estado],
                  )}
                >
                  {APPOINTMENT_STATUS_LABELS[cita.estado] ?? cita.estado}
                </span>
              </div>
              <p className="mt-1 text-xs font-medium text-muted-foreground">
                {fechaLegible} · <span className="font-bold text-foreground">{textoHorario}</span>
              </p>
            </div>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => onOpenChange(false)}
              className="size-10 rounded-xl text-muted-foreground hover:text-foreground shrink-0"
              aria-label="Cerrar"
            >
              <X className="w-4 h-4" />
            </Button>
          </DrawerHeader>

          {/* Cuerpo desplazable */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4 custom-scrollbar">
            {/* CTA principal de 1 toque según estado actual */}
            {nextAction && (
              <Button
                type="button"
                disabled={Boolean(updatingStatus)}
                onClick={() => void handleQuickStatus(nextAction.nextEstado)}
                className={cn(
                  'h-12 w-full gap-2 rounded-xl text-sm font-black shadow-sm active:scale-[0.98]',
                  nextAction.tone === 'emerald' &&
                    'bg-emerald-600 text-white hover:bg-emerald-700',
                  nextAction.tone === 'blue' &&
                    'bg-blue-600 text-white hover:bg-blue-700',
                )}
              >
                {updatingStatus === nextAction.nextEstado ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : nextAction.tone === 'emerald' ? (
                  <CheckCircle2 className="size-4" />
                ) : nextAction.tone === 'blue' ? (
                  <Check className="size-4" />
                ) : (
                  <Play className="size-4" />
                )}
                <span>{nextAction.label}</span>
              </Button>
            )}

            {/* Píldoras de estado rápido */}
            {canEdit && onStatusChange && (
              <div>
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Cambiar estado rápido
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_STATUS_PILLS.map((pill) => {
                    const active = cita.estado === pill.id;
                    const busy = updatingStatus === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        disabled={Boolean(updatingStatus)}
                        aria-pressed={active}
                        onClick={() => void handleQuickStatus(pill.id)}
                        className={cn(
                          'min-h-9 rounded-full border px-3 py-1 text-xs font-bold transition-all active:scale-95',
                          active
                            ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                            : 'border-border bg-secondary/45 text-muted-foreground hover:bg-secondary hover:text-foreground',
                        )}
                      >
                        {busy ? '...' : pill.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Resumen compacto de datos */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-secondary/30 p-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
                  <Scissors className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Profesional
                  </p>
                  <p className="truncate text-xs font-bold text-foreground">{profesional}</p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-secondary/30 p-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/12 text-blue-600 dark:text-blue-400">
                  <User className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Teléfono
                  </p>
                  <p className="truncate text-xs font-bold text-foreground">
                    {cita.cliente_telefono || 'Sin teléfono'}
                  </p>
                </div>
              </div>
            </div>

            {servicios.length > 0 && (
              <div className="rounded-xl border border-border/60 bg-secondary/20 p-3">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Servicios
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {servicios.map((nombre, i) => (
                    <span
                      key={i}
                      className="rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-foreground"
                    >
                      {nombre}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {cita.notas && (
              <div className="rounded-xl border border-border/60 bg-secondary/20 p-3 text-xs text-muted-foreground">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider">Notas</p>
                <p className="text-foreground">{cita.notas}</p>
              </div>
            )}

            {/* Acciones operativas rápidas */}
            {(canReschedule || onRepeat) && (
              <div className="grid grid-cols-2 gap-2">
                {canReschedule && onReschedule && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      onOpenChange(false);
                      onReschedule(cita);
                    }}
                    className="h-11 gap-1.5 text-xs font-bold"
                  >
                    <CalendarClock className="size-4 text-primary" />
                    <span>Reprogramar</span>
                  </Button>
                )}
                {onRepeat && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      onOpenChange(false);
                      onRepeat(cita, 15);
                    }}
                    className="h-11 gap-1.5 text-xs font-bold"
                  >
                    <Repeat className="size-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Repetir (+15d)</span>
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Footer fijo: WhatsApp + Editar + Eliminar */}
          <DrawerFooter className="shrink-0 space-y-2 border-t border-border/60 bg-card px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {canSendCalendar && (
              cita.cliente_telefono ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    onClick={() => handleEnviarWhatsApp('confirmacion')}
                    disabled={enviando || isOffline}
                    className="h-11 gap-1.5 bg-[#25D366] text-xs font-bold text-white hover:bg-[#1ebe5a] active:scale-[0.98]"
                  >
                    {enviando ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <MessageCircle className="size-3.5" />
                    )}
                    Enviar WhatsApp
                  </Button>

                  <Button
                    variant="outline"
                    onClick={() => handleEnviarWhatsApp('recordatorio')}
                    disabled={enviando || isOffline}
                    className="h-11 gap-1.5 text-xs font-bold active:scale-[0.98]"
                  >
                    {enviando ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Clock className="size-3.5 text-blue-600 dark:text-blue-400" />
                    )}
                    Recordatorio
                  </Button>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-2.5 text-center text-[11px] font-medium text-amber-800 dark:text-amber-300">
                  Cliente sin teléfono registrado (edita la cita para añadir WhatsApp).
                </div>
              )
            )}

            <div className="flex items-center gap-2">
              {canSendCalendar && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={handleCopiarMensaje}
                  className="h-11 flex-1 gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
                >
                  {copiado ? (
                    <Check className="size-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {copiado ? 'Copiado' : 'Copiar'}
                </Button>
              )}

              {canEdit && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    onOpenChange(false);
                    onEdit(cita);
                  }}
                  className="h-11 flex-1 gap-1.5 text-xs font-bold"
                >
                  <Edit className="size-3.5 text-primary" />
                  Editar cita
                </Button>
              )}

              {canDelete && onDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Eliminar cita"
                  onClick={() => {
                    onOpenChange(false);
                    onDelete(cita);
                  }}
                  className="size-11 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
          </DrawerFooter>
        </DrawerContent>
      </DrawerPortal>
    </Drawer>
  );
}
