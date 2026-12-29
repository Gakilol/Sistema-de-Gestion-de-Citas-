'use client';

import { useState, type RefObject } from 'react';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  Scissors,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AppointmentTimeSelector } from './AppointmentTimeSelector';
import { cn } from '@/lib/utils';
import { formatTime12Hour } from '@/lib/time-utils';
import { getBusinessTodayString } from '@/lib/timezone';
import { getQuickDateShortcuts } from '@/lib/appointments/quick-actions';
import {
  formatAppointmentDate,
  type AppointmentClientOption,
  type AppointmentForm,
  type AppointmentServiceOption,
} from '@/app/citas/appointment-page-utils';
import type { CalendarAppointment, CalendarEmployee, CalendarUser } from './appointment-calendar-types';

interface QuickBookingSheetProps {
  open: boolean;
  editingId: string | null;
  form: AppointmentForm;
  setForm: React.Dispatch<React.SetStateAction<AppointmentForm>>;
  servicios: AppointmentServiceOption[];
  empleados: CalendarEmployee[];
  clientesList: AppointmentClientOption[];
  clientesFiltrados: AppointmentClientOption[];
  clienteBusqueda: string;
  setClienteBusqueda: (val: string) => void;
  clienteDropdownOpen: boolean;
  setClienteDropdownOpen: (val: boolean) => void;
  clienteBusquedaLoading: boolean;
  dropdownRef: RefObject<HTMLDivElement | null>;
  user: CalendarUser | null;
  currentCita?: CalendarAppointment;
  saving: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onOpenFullCreateClient: (prefillName: string) => void;
  onQuickCreateClient: (payload: { nombre: string; telefono: string }) => Promise<boolean>;
  onDelete?: (cita: CalendarAppointment) => void;
}

export function QuickBookingSheet({
  open,
  editingId,
  form,
  setForm,
  servicios,
  empleados,
  clientesList,
  clientesFiltrados,
  clienteBusqueda,
  setClienteBusqueda,
  clienteDropdownOpen,
  setClienteDropdownOpen,
  clienteBusquedaLoading,
  dropdownRef,
  user,
  currentCita,
  saving,
  onClose,
  onSubmit,
  onOpenFullCreateClient,
  onQuickCreateClient,
  onDelete,
}: QuickBookingSheetProps) {
  const [inlineClientOpen, setInlineClientOpen] = useState(false);
  const [inlineName, setInlineName] = useState('');
  const [inlinePhone, setInlinePhone] = useState('');
  const [creatingInline, setCreatingInline] = useState(false);
  const [scheduleExpanded, setScheduleExpanded] = useState(false);
  const [notesExpanded, setNotesExpanded] = useState(false);

  if (!open) return null;

  const isScheduleComplete = Boolean(form.fecha && form.hora && form.empleado_id);
  const showScheduleEditor = scheduleExpanded || !isScheduleComplete;
  const showNotesInput = notesExpanded || Boolean(form.notas?.trim());

  const activeServices = servicios.filter(
    (s) => s.activo !== false || form.servicio_ids.includes(s.id),
  );
  const visibleStaff = empleados.filter(
    (e) => ((e.activo ?? true) && e.rol !== 'TECH_SUPPORT') || e.id === form.empleado_id,
  );
  const totalDuration = form.servicio_duraciones.reduce((sum, dur) => sum + dur, 0);
  const selectedStaffName =
    empleados.find((e) => e.id === form.empleado_id)?.nombre?.split(' ')[0] || 'Profesional';
  const dateShortcuts = getQuickDateShortcuts(getBusinessTodayString());
  const recentClients = clientesList.slice(0, 5);

  const canDelete =
    Boolean(editingId && currentCita) &&
    (user?.rol === 'ADMIN' ||
      user?.rol === 'TECH_SUPPORT' ||
      (user?.rol === 'EMPLEADO' && currentCita?.created_by === user.id));

  const toggleServiceChip = (service: AppointmentServiceOption) => {
    setForm((prev) => {
      const existingIdx = prev.servicio_ids.indexOf(service.id);
      if (existingIdx >= 0) {
        return {
          ...prev,
          servicio_ids: prev.servicio_ids.filter((_, i) => i !== existingIdx),
          servicio_duraciones: prev.servicio_duraciones.filter((_, i) => i !== existingIdx),
        };
      }
      const isFirstWithSlotDuration =
        prev.servicio_ids.length === 0 && prev.servicio_duraciones.length === 1;
      const newDurations = isFirstWithSlotDuration
        ? [prev.servicio_duraciones[0]]
        : [...prev.servicio_duraciones, service.duracion || 30];
      return {
        ...prev,
        servicio_ids: [...prev.servicio_ids, service.id],
        servicio_duraciones: newDurations,
      };
    });
  };

  const handleInlineClientSave = async () => {
    if (creatingInline || inlineName.trim().length < 2) return;
    setCreatingInline(true);
    try {
      const ok = await onQuickCreateClient({
        nombre: inlineName.trim(),
        telefono: inlinePhone.trim(),
      });
      if (ok) {
        setInlineClientOpen(false);
        setInlineName('');
        setInlinePhone('');
      }
    } finally {
      setCreatingInline(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-[2px] animate-in fade-in slide-in-from-bottom-4 duration-200 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cita-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Card className="relative flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-b-none rounded-t-3xl border-border bg-card p-0 shadow-2xl sm:max-h-[92vh] sm:max-w-xl sm:rounded-2xl">
        {/* Handle móvil */}
        <div className="mx-auto mt-2.5 h-1 w-11 shrink-0 rounded-full bg-muted-foreground/30 sm:hidden" />

        {/* Cabecera + resumen compacto (tocar cualquiera de las 3 píldoras despliega el editor de fecha/hora) */}
        <div className="shrink-0 border-b border-border/60 bg-card px-4 py-3 sm:px-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 id="cita-dialog-title" className="text-lg font-bold tracking-tight text-foreground">
                {editingId ? 'Editar cita' : 'Nueva cita'}
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                {form.fecha && (
                  <button
                    type="button"
                    data-compact-chip
                    onClick={() => setScheduleExpanded((v) => !v)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-border/70 bg-secondary/50 px-2 text-foreground transition-colors hover:bg-secondary"
                  >
                    <CalendarDays className="size-3 text-primary" />
                    <span>{formatAppointmentDate(form.fecha)}</span>
                  </button>
                )}
                {form.hora && (
                  <button
                    type="button"
                    data-compact-chip
                    onClick={() => setScheduleExpanded((v) => !v)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-primary/30 bg-primary/14 px-2 font-bold text-foreground transition-colors hover:bg-primary/20"
                  >
                    <Clock className="size-3 text-primary" />
                    <span className="tabular-nums">{formatTime12Hour(form.hora)}</span>
                  </button>
                )}
                {form.empleado_id && (
                  <button
                    type="button"
                    data-compact-chip
                    onClick={() => setScheduleExpanded((v) => !v)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-border/70 bg-secondary/50 px-2 text-foreground transition-colors hover:bg-secondary"
                  >
                    <Scissors className="size-3 text-primary" />
                    <span>{selectedStaffName}</span>
                  </button>
                )}
              </div>
            </div>
            <button
              type="button"
              data-compact-chip
              onClick={onClose}
              className="flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              aria-label="Cerrar modal"
            >
              <X className="size-5" />
            </button>
          </div>
        </div>

        {/* Cuerpo desplazable */}
        <form
          id="cita-form"
          onSubmit={onSubmit}
          className="custom-scrollbar min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 sm:p-5"
        >
          {/* ─── PASO 1: CLIENTE ───────────────────────────────────────────── */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                1. Cliente *
              </label>
              {!form.cliente_id && !form.cliente_nombre && (
                <button
                  type="button"
                  onClick={() => {
                    setInlineName(clienteBusqueda);
                    setInlineClientOpen((v) => !v);
                    setClienteDropdownOpen(false);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                >
                  <UserPlus className="size-3.5" />
                  <span>{inlineClientOpen ? 'Volver al buscador' : '+ Cliente rápido'}</span>
                </button>
              )}
            </div>

            {form.cliente_id || form.cliente_nombre ? (
              <div
                className={cn(
                  'flex items-center justify-between gap-2 rounded-2xl border p-3 transition-all',
                  form.cliente_id
                    ? 'border-emerald-500/30 bg-emerald-500/8'
                    : 'border-amber-500/30 bg-amber-500/8',
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {form.cliente_id ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <UserCheck className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-foreground">{form.cliente_nombre}</p>
                    <p className="text-xs text-muted-foreground">
                      {form.cliente_telefono || (form.cliente_id ? 'Sin teléfono' : 'Cliente ocasional')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setForm((prev) => ({
                      ...prev,
                      cliente_id: '',
                      cliente_nombre: '',
                      cliente_telefono: '',
                    }));
                    setClienteBusqueda('');
                  }}
                  className="min-h-10 shrink-0 rounded-xl border border-border bg-card px-3 text-xs font-bold text-muted-foreground hover:text-foreground"
                >
                  Cambiar
                </button>
              </div>
            ) : inlineClientOpen ? (
              <div className="space-y-2.5 rounded-2xl border border-primary/30 bg-primary/5 p-3.5">
                <p className="text-xs font-bold text-foreground">Crear cliente en 5 segundos</p>
                <Input
                  value={inlineName}
                  onChange={(e) => setInlineName(e.target.value)}
                  placeholder="Nombre del cliente *"
                  className="h-11 bg-card"
                  autoFocus
                />
                <Input
                  value={inlinePhone}
                  onChange={(e) => setInlinePhone(e.target.value)}
                  placeholder="WhatsApp (opcional, ej. 8888-7777)"
                  inputMode="tel"
                  className="h-11 bg-card"
                />
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setInlineClientOpen(false);
                      onOpenFullCreateClient(inlineName);
                    }}
                    className="text-xs font-semibold text-muted-foreground hover:text-primary"
                  >
                    + Agregar correo o notas
                  </button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={creatingInline || inlineName.trim().length < 2}
                    onClick={() => void handleInlineClientSave()}
                    className="h-10 gap-1.5 px-4 font-bold"
                  >
                    <Check className="size-3.5" />
                    <span>{creatingInline ? 'Guardando...' : 'Guardar y elegir'}</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2" ref={dropdownRef}>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={clienteBusqueda}
                    onChange={(e) => {
                      setClienteBusqueda(e.target.value);
                      setClienteDropdownOpen(true);
                      setForm((prev) => ({
                        ...prev,
                        cliente_id: '',
                        cliente_nombre: '',
                        cliente_telefono: '',
                      }));
                    }}
                    onFocus={() => setClienteDropdownOpen(true)}
                    placeholder="Buscar por nombre, teléfono o correo..."
                    className="h-11 pl-10"
                    autoComplete="off"
                  />

                  {clienteDropdownOpen && (
                    <div className="absolute top-full z-50 mt-1 w-full overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
                      <div className="border-b border-border/60 bg-secondary/35 p-2">
                        <button
                          type="button"
                          className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-primary/25 bg-primary/10 px-2.5 py-2 text-xs font-bold text-foreground transition-colors hover:bg-primary/20"
                          onClick={() => {
                            setClienteDropdownOpen(false);
                            onOpenFullCreateClient(clienteBusqueda);
                          }}
                        >
                          <UserPlus className="size-3.5 shrink-0 text-primary" />
                          <span className="truncate">Registrar cliente que no aparece</span>
                        </button>
                      </div>

                      {clienteBusquedaLoading ? (
                        <div className="px-4 py-4 text-center text-xs font-semibold text-muted-foreground">
                          Buscando clientes...
                        </div>
                      ) : clientesFiltrados.length > 0 ? (
                        <ul className="max-h-48 divide-y divide-border/50 overflow-y-auto">
                          {clientesFiltrados.map((c) => (
                            <li key={c.id}>
                              <button
                                type="button"
                                className="w-full px-4 py-2.5 text-left transition-colors hover:bg-secondary/50"
                                onClick={() => {
                                  setForm((prev) => ({
                                    ...prev,
                                    cliente_id: c.id,
                                    cliente_nombre: c.nombre,
                                    cliente_telefono: c.telefono || '',
                                  }));
                                  setClienteBusqueda(c.nombre);
                                  setClienteDropdownOpen(false);
                                }}
                              >
                                <p className="text-sm font-bold text-foreground">{c.nombre}</p>
                                <p className="text-xs text-muted-foreground">
                                  {[c.telefono, c.correo].filter(Boolean).join(' · ') || 'Sin contacto'}
                                </p>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="space-y-1 px-4 py-4 text-center">
                          <p className="text-xs font-bold text-muted-foreground">No se encontró el cliente</p>
                          <p className="text-[11px] text-muted-foreground">
                            Usa &ldquo;+ Cliente rápido&rdquo; para crearlo al instante.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Clientes recientes de 1 toque */}
                {!clienteBusqueda.trim() && recentClients.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Recientes:
                    </span>
                    {recentClients.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        data-compact-chip
                        onClick={() => {
                          setForm((prev) => ({
                            ...prev,
                            cliente_id: c.id,
                            cliente_nombre: c.nombre,
                            cliente_telefono: c.telefono || '',
                          }));
                          setClienteBusqueda(c.nombre);
                          setClienteDropdownOpen(false);
                        }}
                        className="h-8 shrink-0 rounded-full border border-border bg-secondary/45 px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary/45 hover:bg-primary/10"
                      >
                        {c.nombre}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ─── PASO 2: SERVICIOS (CHIPS VISUALES + SELECT RÁPIDO) ────────── */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                2. Servicio(s) *
              </label>
              {totalDuration > 0 && (
                <span className="rounded-full bg-primary/14 px-2.5 py-0.5 text-xs font-extrabold text-foreground">
                  Total: {totalDuration} min
                </span>
              )}
            </div>

            {/* Chips visuales de 1 toque */}
            {activeServices.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {activeServices.slice(0, 10).map((s) => {
                  const selected = form.servicio_ids.includes(s.id);
                  const color = s.categoriaRel?.color || '#ca9b2a';
                  return (
                    <button
                      key={s.id}
                      type="button"
                      data-compact-chip
                      aria-pressed={selected}
                      onClick={() => toggleServiceChip(s)}
                      className={cn(
                        'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-all active:scale-95',
                        selected
                          ? 'border-primary bg-primary text-primary-foreground shadow-xs font-bold'
                          : 'border-border bg-card text-foreground hover:border-primary/45 hover:bg-primary/5',
                      )}
                    >
                      {selected ? (
                        <Check className="size-3.5 shrink-0" />
                      ) : (
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                      )}
                      <span>{s.nombre}</span>
                      <span
                        className={cn(
                          'text-[10px] font-semibold tabular-nums',
                          selected ? 'opacity-80' : 'text-muted-foreground',
                        )}
                      >
                        {s.duracion}m
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Select accesible solo si el catálogo supera los 10 chips visibles */}
            {activeServices.length > 10 && (
              <select
                aria-label="Agregar servicio"
                value=""
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  const s = servicios.find((srv) => srv.id === val);
                  setForm((prev) => {
                    const isFirstWithSlotDuration =
                      prev.servicio_ids.length === 0 && prev.servicio_duraciones.length === 1;
                    const newDurations = isFirstWithSlotDuration
                      ? [prev.servicio_duraciones[0]]
                      : [...prev.servicio_duraciones, s ? s.duracion : 30];
                    return {
                      ...prev,
                      servicio_ids: [...prev.servicio_ids, val],
                      servicio_duraciones: newDurations,
                    };
                  });
                }}
                className="min-h-10 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
              >
                <option value="">+ Agregar otro servicio del catálogo...</option>
                {activeServices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre} ({s.duracion} min)
                  </option>
                ))}
              </select>
            )}

            {/* Ajuste de duración solo para servicios seleccionados */}
            {form.servicio_ids.length > 0 && (
              <div className="space-y-2 rounded-2xl border border-border/70 bg-secondary/25 p-2.5">
                {form.servicio_ids.map((id, index) => {
                  const s = servicios.find((srv) => srv.id === id);
                  if (!s) return null;
                  const currentDur = form.servicio_duraciones[index] ?? s.duracion;
                  return (
                    <div
                      key={`${id}-${index}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-card px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-bold text-foreground truncate">{s.nombre}</span>
                        {currentDur !== s.duracion && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                            editado
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label="Restar 5 minutos"
                          onClick={() => {
                            const newVal = Math.max(5, currentDur - 5);
                            setForm((prev) => {
                              const next = [...prev.servicio_duraciones];
                              next[index] = newVal;
                              return { ...prev, servicio_duraciones: next };
                            });
                          }}
                          className="flex size-8 items-center justify-center rounded-lg border border-border bg-secondary/50 text-foreground hover:bg-secondary"
                        >
                          <Minus className="size-3" />
                        </button>
                        <span className="w-12 text-center font-bold tabular-nums">{currentDur}m</span>
                        <button
                          type="button"
                          aria-label="Sumar 5 minutos"
                          onClick={() => {
                            const newVal = Math.min(240, currentDur + 5);
                            setForm((prev) => {
                              const next = [...prev.servicio_duraciones];
                              next[index] = newVal;
                              return { ...prev, servicio_duraciones: next };
                            });
                          }}
                          className="flex size-8 items-center justify-center rounded-lg border border-border bg-secondary/50 text-foreground hover:bg-secondary"
                        >
                          <Plus className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setForm((prev) => ({
                              ...prev,
                              servicio_ids: prev.servicio_ids.filter((_, idx) => idx !== index),
                              servicio_duraciones: prev.servicio_duraciones.filter(
                                (_, idx) => idx !== index,
                              ),
                            }));
                          }}
                          className="ml-1 flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          title="Quitar servicio"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ─── PASO 3: PROFESIONAL, FECHA Y HORARIO INTELIGENTE ─────────── */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                3. Cuándo y con quién *
              </label>
              {isScheduleComplete && (
                <button
                  type="button"
                  data-compact-chip
                  onClick={() => setScheduleExpanded((v) => !v)}
                  className="text-xs font-bold text-primary hover:underline"
                >
                  {showScheduleEditor ? 'Ocultar horario' : 'Cambiar hora o fecha'}
                </button>
              )}
            </div>

            {!showScheduleEditor && isScheduleComplete && (
              <button
                type="button"
                data-compact-chip
                onClick={() => setScheduleExpanded(true)}
                className="flex w-full items-center justify-between gap-2 rounded-2xl border border-border/80 bg-secondary/30 px-3.5 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-secondary/50"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground">
                    {formatAppointmentDate(form.fecha)} ·{' '}
                    <span className="text-primary tabular-nums">{formatTime12Hour(form.hora)}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Profesional: <strong className="text-foreground">{selectedStaffName}</strong>
                    {totalDuration > 0 ? ` · ${totalDuration} min` : ''}
                  </p>
                </div>
                <span className="shrink-0 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold text-foreground">
                  Editar
                </span>
              </button>
            )}

            {/* Editor completo: siempre montado cuando falta hora o el usuario pidió cambiar */}
            <div className={cn('space-y-2.5', !showScheduleEditor && 'hidden')}>
              {/* Profesional */}
              {visibleStaff.length > 1 && user?.rol !== 'EMPLEADO' ? (
                <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                  {visibleStaff.map((emp) => {
                    const active = form.empleado_id === emp.id;
                    const first = emp.nombre.split(' ')[0];
                    return (
                      <button
                        key={emp.id}
                        type="button"
                        data-compact-chip
                        aria-pressed={active}
                        onClick={() => setForm((prev) => ({ ...prev, empleado_id: emp.id, hora: '' }))}
                        className={cn(
                          'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-all',
                          active
                            ? 'border-primary bg-primary text-primary-foreground shadow-xs font-bold'
                            : 'border-border bg-card text-foreground hover:bg-secondary',
                        )}
                      >
                        <span
                          className={cn(
                            'flex size-5 items-center justify-center rounded-full text-[10px] font-black',
                            active ? 'bg-black/15' : 'bg-primary/15 text-primary',
                          )}
                        >
                          {first.charAt(0).toUpperCase()}
                        </span>
                        <span>{first}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <select
                  value={form.empleado_id}
                  onChange={(e) => setForm((prev) => ({ ...prev, empleado_id: e.target.value, hora: '' }))}
                  required
                  disabled={user?.rol === 'EMPLEADO'}
                  className="min-h-10 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm disabled:opacity-80"
                >
                  <option value="">Seleccionar profesional...</option>
                  {visibleStaff.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nombre}
                    </option>
                  ))}
                </select>
              )}

              {/* Accesos rápidos de fecha + input fecha */}
              <div className="grid grid-cols-3 gap-1.5">
                {dateShortcuts.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    data-compact-chip
                    aria-pressed={form.fecha === s.date}
                    onClick={() => setForm((prev) => ({ ...prev, fecha: s.date, hora: '' }))}
                    className={cn(
                      'h-8 rounded-lg border text-xs font-bold transition-all',
                      form.fecha === s.date
                        ? 'border-primary bg-primary/15 text-foreground'
                        : 'border-border bg-secondary/35 text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <Input
                type="date"
                value={form.fecha}
                onChange={(e) => setForm((prev) => ({ ...prev, fecha: e.target.value, hora: '' }))}
                required
                className="min-h-10"
              />

              {/* Selector de hora compacto con pestañas Mañana / Tarde / Noche */}
              {form.fecha && form.empleado_id && (
                <div className="rounded-2xl border border-border/70 bg-secondary/20 p-3">
                  <AppointmentTimeSelector
                    empleadoId={form.empleado_id}
                    fecha={form.fecha}
                    servicioId={form.servicio_ids[0]}
                    duracionTotal={totalDuration}
                    selectedTime={form.hora}
                    onTimeSelect={(h) => setForm((prev) => ({ ...prev, hora: h }))}
                    excludeCitaId={editingId}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Notas opcionales discretas */}
          <div>
            {showNotesInput ? (
              <>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Notas (opcional)
                </label>
                <Input
                  className="min-h-10"
                  value={form.notas}
                  onChange={(e) => setForm((prev) => ({ ...prev, notas: e.target.value }))}
                  placeholder="Ej. Fade bajo con navaja, prefiere sin cera..."
                />
              </>
            ) : (
              <button
                type="button"
                data-compact-chip
                onClick={() => setNotesExpanded(true)}
                className="text-xs font-semibold text-muted-foreground hover:text-primary"
              >
                + Agregar nota opcional
              </button>
            )}
          </div>
        </form>

        {/* Footer fijo */}
        <div className="z-30 flex shrink-0 items-center justify-between gap-2.5 border-t border-border/60 bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5">
          <div>
            {canDelete && currentCita && onDelete && (
              <Button
                type="button"
                variant="destructive"
                onClick={() => onDelete(currentCita)}
                className="h-11 gap-1.5 px-3 text-xs font-bold"
              >
                <Trash2 className="size-4" />
                <span className="hidden sm:inline">Eliminar</span>
              </Button>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button type="button" variant="outline" onClick={onClose} className="h-11 px-4 text-sm font-semibold">
              Cancelar
            </Button>
            <Button type="submit" form="cita-form" disabled={saving} className="h-11 px-5 text-sm font-bold">
              {saving ? 'Guardando...' : editingId ? 'Actualizar' : 'Crear Cita'}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
