'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Eye,
  EyeOff,
  Plus,
  Scissors,
  Sparkles,
  Store,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';
import {
  BUSINESS_TEMPLATES,
  type BusinessTypeKey,
  type StarterServiceTemplate,
} from '@/lib/tenant/business-templates';
import { detectClientRuntime } from '@/lib/platform/runtime';
import { saveMobileTokens } from '@/lib/platform/secure-storage';
import { cn } from '@/lib/utils';

const TYPE_OPTIONS: Array<{ key: BusinessTypeKey; label: string; desc: string }> = [
  { key: 'BARBERIA', label: 'Barbería', desc: 'Cortes, fade, barba y combos' },
  { key: 'SALON_BELLEZA', label: 'Salón de belleza', desc: 'Corte, color, blower y tratamientos' },
  { key: 'BARBERIA_SALON', label: 'Barbería y Salón', desc: 'Servicios mixtos en el mismo local' },
  { key: 'ESTETICA_UNAS', label: 'Uñas y Estética', desc: 'Manicure, pedicure, gel y pestañas' },
  { key: 'SPA_BIENESTAR', label: 'Spa / Consultorio', desc: 'Sesiones y terapias por cita' },
  { key: 'OTRO', label: 'Otro negocio', desc: 'Cualquier servicio por agenda' },
];

function RegistroLocalContent() {
  const searchParams = useSearchParams();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);
  const [showPass, setShowPass] = useState(false);

  // Paso 1: Datos del local y del dueño
  const [nombreLocal, setNombreLocal] = useState('');
  const [tipoNegocio, setTipoNegocio] = useState<BusinessTypeKey>('BARBERIA');
  const [whatsappLocal, setWhatsappLocal] = useState('');
  const [nombreDueno, setNombreDueno] = useState('');
  const [correo, setCorreo] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    const emailParam = searchParams.get('email')?.trim();
    if (emailParam) {
      setCorreo((prev) => prev || emailParam);
    }
  }, [searchParams]);

  // Paso 2: Horarios y servicios iniciales
  const [horaApertura, setHoraApertura] = useState('09:00');
  const [horaCierre, setHoraCierre] = useState('19:00');
  const [sabadoCierre, setSabadoCierre] = useState('17:00');
  const [trabajaDomingo, setTrabajaDomingo] = useState(false);
  const [duenoAtiendeCitas, setDuenoAtiendeCitas] = useState(true);
  const [servicios, setServicios] = useState<StarterServiceTemplate[]>(
    BUSINESS_TEMPLATES.BARBERIA.servicios,
  );
  const [nuevoServicioNombre, setNuevoServicioNombre] = useState('');
  const [nuevoServicioDuracion, setNuevoServicioDuracion] = useState('30');

  // Paso 3: Local ya creado -> decidir si trabaja solo o invita equipo
  const [createdBusinessName, setCreatedBusinessName] = useState('');

  const handleSelectType = (key: BusinessTypeKey) => {
    setTipoNegocio(key);
    setServicios(BUSINESS_TEMPLATES[key].servicios);
  };

  const addCustomService = () => {
    const clean = nuevoServicioNombre.trim();
    const dur = Math.min(480, Math.max(5, Number(nuevoServicioDuracion) || 30));
    if (clean.length < 2) {
      toast.error('Escribe el nombre del servicio');
      return;
    }
    setServicios((prev) => [
      ...prev,
      { nombre: clean, duracion: dur, categoria: 'General', color: '#c9a84c' },
    ]);
    setNuevoServicioNombre('');
    setNuevoServicioDuracion('30');
  };

  const validateStep1 = () => {
    if (nombreLocal.trim().length < 2) {
      toast.error('Escribe el nombre de tu barbería o local');
      return false;
    }
    if (nombreDueno.trim().length < 2) {
      toast.error('Escribe tu nombre');
      return false;
    }
    if (!correo.includes('@')) {
      toast.error('Escribe un correo electrónico válido');
      return false;
    }
    if (password.length < 6) {
      toast.error('La contraseña debe tener al menos 6 caracteres');
      return false;
    }
    return true;
  };

  const handleCreateBusiness = async () => {
    if (submitting) return;
    if (servicios.length === 0) {
      toast.error('Agrega al menos un servicio para poder agendar citas');
      return;
    }

    setSubmitting(true);
    try {
      const runtime = detectClientRuntime();
      const res = await fetch('/api/onboarding/negocio', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Platform': runtime.platformHeader,
        },
        body: JSON.stringify({
          nombreLocal: nombreLocal.trim(),
          tipoNegocio,
          whatsappLocal: whatsappLocal.trim() || null,
          horaApertura,
          horaCierre,
          sabadoCierre,
          trabajaDomingo,
          nombreDueno: nombreDueno.trim(),
          correo: correo.trim().toLowerCase(),
          password,
          duenoAtiendeCitas,
          servicios: servicios.map((s) => ({
            nombre: s.nombre,
            duracion: s.duracion,
            categoria: s.categoria,
            color: s.color,
          })),
          clientType: runtime.isCapacitorNative ? 'mobile' : 'web',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo registrar tu local');
      }

      if (runtime.isCapacitorNative && data.accessToken) {
        await saveMobileTokens({
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          rememberToken: data.rememberToken,
        });
      }

      setCreatedBusinessName(data.negocio?.nombre || nombreLocal.trim());
      toast.success('¡Tu local quedó creado en Plan Gratis!');
      setStep(3);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error al crear el local');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-background px-4 pb-12 pt-safe">
      <div className="mx-auto max-w-lg py-6">
        {/* Top bar */}
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            <span>Ya tengo cuenta</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
            <Scissors className="size-3.5" />
            NovaCita
          </span>
        </div>

        {/* Progress indicator */}
        <div className="mb-6">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Paso {step} de 3</span>
            <span>
              {step === 1 ? 'Tu local' : step === 2 ? 'Horario y servicios' : '¡Local listo!'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className={cn(
                  'h-1.5 rounded-full transition-colors',
                  step >= n ? 'bg-primary' : 'bg-secondary',
                )}
              />
            ))}
          </div>
        </div>

        {step === 1 && (
          <Card className="surface-panel space-y-5 p-5 sm:p-6">
            <div>
              <h1 className="text-2xl font-black tracking-tight text-foreground">
                Registra tu local gratis
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                En 2 minutos tendrás tu agenda lista en el celular. Empiezas gratis sin tarjeta.
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-semibold">Nombre de tu barbería o local</label>
                <div className="relative">
                  <Store className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={nombreLocal}
                    onChange={(e) => setNombreLocal(e.target.value)}
                    placeholder="Ej. Barbería El Rey"
                    className="h-12 pl-10 text-base"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold">Tipo de negocio</label>
                <div className="grid grid-cols-2 gap-2">
                  {TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleSelectType(opt.key)}
                      className={cn(
                        'rounded-xl border p-3 text-left transition-all',
                        tipoNegocio === opt.key
                          ? 'border-primary bg-primary/10 text-foreground'
                          : 'border-border bg-card text-muted-foreground hover:border-primary/40',
                      )}
                    >
                      <span className="block text-sm font-bold text-foreground">{opt.label}</span>
                      <span className="mt-0.5 block text-[11px] leading-snug">{opt.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold">WhatsApp del local (opcional)</label>
                <Input
                  value={whatsappLocal}
                  onChange={(e) => setWhatsappLocal(e.target.value)}
                  placeholder="Ej. 8888-7777"
                  inputMode="tel"
                  className="h-12 text-base"
                />
              </div>

              <div className="border-t border-border/70 pt-4">
                <p className="mb-3 text-xs font-bold uppercase tracking-wider text-primary">
                  Tu cuenta de dueño / administrador
                </p>
                <div className="space-y-3">
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold">Tu nombre</label>
                    <Input
                      value={nombreDueno}
                      onChange={(e) => setNombreDueno(e.target.value)}
                      placeholder="Ej. Carlos Méndez"
                      className="h-12 text-base"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold">Correo electrónico</label>
                    <Input
                      type="email"
                      value={correo}
                      onChange={(e) => setCorreo(e.target.value)}
                      placeholder="carlos@mibarberia.com"
                      autoComplete="email"
                      className="h-12 text-base"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-semibold">Crea una contraseña</label>
                    <div className="relative">
                      <Input
                        type={showPass ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Mínimo 6 caracteres"
                        autoComplete="new-password"
                        className="h-12 pr-12 text-base"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        className="absolute right-0 top-0 flex size-12 items-center justify-center text-muted-foreground"
                        aria-label="Mostrar contraseña"
                      >
                        {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <Button
              type="button"
              onClick={() => {
                if (validateStep1()) setStep(2);
              }}
              className="h-12 w-full gap-2 text-base font-bold"
            >
              <span>Continuar a horario y servicios</span>
              <ArrowRight className="size-4" />
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              ¿Te invitó tu jefe como colaborador?{' '}
              <Link href="/unirse" className="font-bold text-primary hover:underline">
                Unirme con código
              </Link>
            </p>
          </Card>
        )}

        {step === 2 && (
          <Card className="surface-panel space-y-5 p-5 sm:p-6">
            <div>
              <h1 className="text-2xl font-black tracking-tight text-foreground">
                Horario y servicios base
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Ya prellenamos lo más común para tu rubro. Puedes cambiarlo ahora o después.
              </p>
            </div>

            {/* Horario rápido */}
            <div className="space-y-3 rounded-xl border border-border/70 bg-secondary/30 p-4">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Clock className="size-4 text-primary" />
                <span>Horario general de atención</span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">Abre (Lun–Sáb)</label>
                  <Input type="time" value={horaApertura} onChange={(e) => setHoraApertura(e.target.value)} className="h-11" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">Cierra (Lun–Vie)</label>
                  <Input type="time" value={horaCierre} onChange={(e) => setHoraCierre(e.target.value)} className="h-11" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted-foreground">Cierra Sábado</label>
                  <Input type="time" value={sabadoCierre} onChange={(e) => setSabadoCierre(e.target.value)} className="h-11" />
                </div>
                <label className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={trabajaDomingo}
                    onChange={(e) => setTrabajaDomingo(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  <span>Abrimos domingo</span>
                </label>
              </div>
              <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={duenoAtiendeCitas}
                  onChange={(e) => setDuenoAtiendeCitas(e.target.checked)}
                  className="size-4 accent-primary"
                />
                <span>Yo también atiendo citas en la agenda</span>
              </label>
            </div>

            {/* Servicios editables */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold">Tus servicios ({servicios.length})</span>
                <span className="text-xs text-muted-foreground">Duración en minutos</span>
              </div>
              {servicios.map((srv, idx) => (
                <div
                  key={`${srv.nombre}-${idx}`}
                  className="flex items-center gap-2 rounded-xl border border-border/70 bg-card p-2.5"
                >
                  <span className="flex-1 text-sm font-semibold text-foreground">{srv.nombre}</span>
                  <Input
                    type="number"
                    min={5}
                    max={480}
                    value={srv.duracion}
                    onChange={(e) => {
                      const val = Math.max(5, Number(e.target.value) || 30);
                      setServicios((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, duracion: val } : item)),
                      );
                    }}
                    className="h-9 w-20 text-center text-sm"
                  />
                  <span className="text-xs text-muted-foreground">min</span>
                  <button
                    type="button"
                    onClick={() => setServicios((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Quitar servicio"
                    className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}

              <div className="flex gap-2 pt-1">
                <Input
                  value={nuevoServicioNombre}
                  onChange={(e) => setNuevoServicioNombre(e.target.value)}
                  placeholder="Agregar otro servicio..."
                  className="h-11 flex-1"
                />
                <Input
                  type="number"
                  value={nuevoServicioDuracion}
                  onChange={(e) => setNuevoServicioDuracion(e.target.value)}
                  className="h-11 w-20 text-center"
                  min={5}
                  max={480}
                />
                <Button type="button" variant="outline" onClick={addCustomService} className="h-11 px-3">
                  <Plus className="size-4" />
                </Button>
              </div>
            </div>

            <div className="flex gap-2.5 pt-2">
              <Button type="button" variant="outline" onClick={() => setStep(1)} className="h-12 px-4">
                <ArrowLeft className="size-4" />
              </Button>
              <Button
                type="button"
                disabled={submitting}
                onClick={handleCreateBusiness}
                className="h-12 flex-1 gap-2 text-base font-bold"
              >
                {submitting ? 'Creando tu local...' : 'Crear mi local gratis'}
                {!submitting && <Check className="size-4" />}
              </Button>
            </div>
          </Card>
        )}

        {step === 3 && (
          <Card className="surface-panel space-y-5 p-6 text-center">
            <div className="mx-auto flex size-16 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Check className="size-8" />
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tight text-foreground">
                ¡{createdBusinessName} ya está listo!
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Tu agenda está lista en <strong>Plan Gratis</strong> (1 profesional y hasta 40 citas al mes).
              </p>
            </div>

            <div className="space-y-3 text-left">
              <Button
                type="button"
                onClick={() => {
                  window.location.href = '/citas';
                }}
                className="h-14 w-full justify-between px-4 text-base font-bold"
              >
                <span className="flex items-center gap-2.5">
                  <Sparkles className="size-5" />
                  <span>Trabajo solo → Abrir mi agenda</span>
                </span>
                <ArrowRight className="size-5" />
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  window.location.href = '/empleados?invite=1';
                }}
                className="h-14 w-full justify-between px-4 text-base font-semibold"
              >
                <span className="flex items-center gap-2.5">
                  <UserPlus className="size-5 text-primary" />
                  <span>Tengo equipo → Agregar barberos</span>
                </span>
                <ArrowRight className="size-5" />
              </Button>

              <div className="rounded-xl border border-primary/25 bg-primary/8 p-3.5 text-xs leading-relaxed text-muted-foreground">
                <div className="mb-1 flex items-center gap-1.5 font-bold text-primary">
                  <Users className="size-3.5" />
                  <span>¿Trabajas con más barberos?</span>
                </div>
                Con el <strong>Plan Pro ($15/mes o $150/año)</strong> un solo pago tuyo cubre a <strong>todo el local y tus colaboradores</strong> (ellos no pagan nada) e incluye invitación por WhatsApp, Asistente IA y Push automáticos.{' '}
                <Link href="/planes" className="font-bold text-primary underline">
                  Ver planes
                </Link>
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

export default function RegistroLocalPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-sm text-muted-foreground">
          Cargando registro...
        </div>
      }
    >
      <RegistroLocalContent />
    </Suspense>
  );
}
