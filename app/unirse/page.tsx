'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Scissors,
  ShieldCheck,
  Smartphone,
  Store,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';
import { formatShortInviteCode, parseInviteInput } from '@/lib/tenant/invitations';
import { detectClientRuntime } from '@/lib/platform/runtime';
import { saveMobileTokens } from '@/lib/platform/secure-storage';

interface InvitePreview {
  nombreSugerido: string;
  especialidad?: string | null;
  rol: string;
  codigoCorto: string;
  negocio: {
    nombre: string;
    subtitulo?: string | null;
  };
}

function UnirseContent() {
  const searchParams = useSearchParams();
  const [rawInput, setRawInput] = useState('');
  const [parsedInvite, setParsedInvite] = useState<{ mode: 'code' | 'token'; value: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [invite, setInvite] = useState<InvitePreview | null>(null);

  const [nombre, setNombre] = useState('');
  const [correo, setCorreo] = useState('');
  const [telefono, setTelefono] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [joined, setJoined] = useState(false);

  const lookupInvite = async (inputText: string) => {
    const parsed = parseInviteInput(inputText);
    if (!parsed) {
      setLookupError('Escribe el código de 6 caracteres que te dio tu jefe (ej. K7P-9M2) o pega el enlace completo.');
      return;
    }

    setChecking(true);
    setLookupError('');
    try {
      const qs =
        parsed.mode === 'token'
          ? `token=${encodeURIComponent(parsed.value)}`
          : `code=${encodeURIComponent(parsed.value)}`;
      const res = await fetch(`/api/invitaciones/publica?${qs}`);
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data.error || 'No encontramos una invitación activa con ese código.');
        setInvite(null);
        return;
      }

      setParsedInvite(parsed);
      setInvite(data.invitacion);
      setNombre(data.invitacion?.nombreSugerido || '');
    } catch {
      setLookupError('No se pudo verificar el código. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    const initialCode = searchParams.get('code') || searchParams.get('codigo') || '';
    if (initialCode.trim()) {
      setRawInput(formatShortInviteCode(initialCode));
      void lookupInvite(initialCode);
    }
  }, [searchParams]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void lookupInvite(rawInput);
  };

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsedInvite || submitting) return;
    setSubmitting(true);
    try {
      const runtime = detectClientRuntime();
      const bodyPayload =
        parsedInvite.mode === 'token'
          ? { token: parsedInvite.value }
          : { code: parsedInvite.value };

      const res = await fetch('/api/invitaciones/aceptar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Platform': runtime.platformHeader,
        },
        body: JSON.stringify({
          ...bodyPayload,
          nombre: nombre.trim(),
          correo: correo.trim().toLowerCase(),
          telefono: telefono.trim() || null,
          password,
          clientType: runtime.isCapacitorNative ? 'mobile' : 'web',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo activar tu cuenta');

      if (runtime.isCapacitorNative && data.accessToken) {
        await saveMobileTokens({
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          rememberToken: data.rememberToken,
        });
      }

      toast.success(data.mensaje || '¡Bienvenido al equipo!');
      setJoined(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'No se pudo completar tu registro');
    } finally {
      setSubmitting(false);
    }
  };

  if (joined && invite) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-8 pt-safe">
        <Card className="surface-panel w-full max-w-md space-y-5 p-6 text-center">
          <div className="mx-auto flex size-16 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
            <Check className="size-8" />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-foreground">
              ¡Ya eres parte de {invite.negocio.nombre}!
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Tu cuenta quedó lista y cubierta por el plan del local (tú no pagas nada).
            </p>
          </div>
          <div className="space-y-2.5">
            <Button
              type="button"
              onClick={() => {
                window.location.href = '/citas';
              }}
              className="h-12 w-full gap-2 text-base font-bold"
            >
              <span>Abrir mi agenda ahora</span>
              <ArrowRight className="size-4" />
            </Button>
            <Button asChild variant="outline" className="h-11 w-full gap-2">
              <Link href="/descargar">
                <Smartphone className="size-4 text-primary" />
                <span>Instalar ícono en mi teléfono</span>
              </Link>
            </Button>
          </div>
        </Card>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-background px-4 pb-12 pt-safe">
      <div className="mx-auto max-w-md py-6">
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            <span>Inicio</span>
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
            <Scissors className="size-3.5" />
            NovaCita
          </span>
        </div>

        {!invite ? (
          <Card className="surface-panel space-y-5 p-5 sm:p-6">
            <div className="text-center">
              <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <KeyRound className="size-6" />
              </div>
              <h1 className="text-2xl font-black tracking-tight text-foreground">
                Unirme a una barbería
              </h1>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Escribe el código de 6 caracteres que te dio el dueño del local o pega el enlace de WhatsApp.
              </p>
            </div>

            <form onSubmit={handleLookupSubmit} className="space-y-4">
              <div>
                <label htmlFor="invite-code-input" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Código de invitación
                </label>
                <Input
                  id="invite-code-input"
                  value={rawInput}
                  onChange={(e) => {
                    setRawInput(e.target.value);
                    if (lookupError) setLookupError('');
                  }}
                  placeholder="Ej. K7P-9M2"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  className="h-14 text-center font-mono text-xl font-black tracking-[0.22em] uppercase"
                  required
                />
              </div>

              {lookupError && (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-semibold text-destructive"
                >
                  {lookupError}
                </div>
              )}

              <Button type="submit" disabled={checking} className="h-12 w-full gap-2 text-base font-bold">
                <span>{checking ? 'Buscando local...' : 'Continuar'}</span>
                {!checking && <ArrowRight className="size-4" />}
              </Button>
            </form>

            <div className="rounded-xl border border-border/70 bg-secondary/40 p-3.5 text-xs leading-relaxed text-muted-foreground">
              <strong className="text-foreground">¿Cómo consigo el código?</strong> Pídele al dueño de tu barbería que entre a <em>Tu equipo → Invitar colaborador</em> y te dicte el código o te mande el enlace por WhatsApp.
            </div>

            <div className="border-t border-border/60 pt-4 text-center text-xs text-muted-foreground">
              ¿Eres el dueño y quieres crear tu propio local?{' '}
              <Link href="/registro" className="font-bold text-primary hover:underline">
                Registrar mi local gratis
              </Link>
            </div>
          </Card>
        ) : (
          <Card className="surface-panel space-y-5 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
                <Store className="size-6" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-primary">Local encontrado</p>
                <h1 className="truncate text-xl font-black leading-tight text-foreground">{invite.negocio.nombre}</h1>
                <p className="text-xs text-muted-foreground">
                  Código <span className="font-mono font-bold text-foreground">{formatShortInviteCode(invite.codigoCorto)}</span> ·{' '}
                  {invite.rol === 'ADMIN' ? 'Administrador' : 'Barbero / Colaborador'}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setInvite(null);
                  setParsedInvite(null);
                }}
                className="text-xs text-muted-foreground"
              >
                Cambiar
              </Button>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="size-4 shrink-0" />
              <span>Gratis para ti: tu acceso está cubierto por el plan del local.</span>
            </div>

            <form onSubmit={handleAccept} className="space-y-3.5">
              <div>
                <label htmlFor="join-name" className="mb-1.5 block text-sm font-semibold">
                  Tu nombre *
                </label>
                <Input
                  id="join-name"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  required
                  className="h-12 text-base"
                />
              </div>

              <div>
                <label htmlFor="join-email" className="mb-1.5 block text-sm font-semibold">
                  Tu correo electrónico *
                </label>
                <Input
                  id="join-email"
                  type="email"
                  value={correo}
                  onChange={(e) => setCorreo(e.target.value)}
                  placeholder="tu@correo.com"
                  autoComplete="email"
                  required
                  className="h-12 text-base"
                />
              </div>

              <div>
                <label htmlFor="join-phone" className="mb-1.5 block text-sm font-semibold">
                  WhatsApp <span className="font-normal text-muted-foreground">(opcional)</span>
                </label>
                <Input
                  id="join-phone"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="8888-7777"
                  inputMode="tel"
                  className="h-12 text-base"
                />
              </div>

              <div>
                <label htmlFor="join-password" className="mb-1.5 block text-sm font-semibold">
                  Crea tu contraseña *
                </label>
                <div className="relative">
                  <Input
                    id="join-password"
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    autoComplete="new-password"
                    minLength={6}
                    required
                    className="h-12 pr-12 text-base"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute right-0 top-0 flex size-12 items-center justify-center text-muted-foreground"
                    aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  >
                    {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              <Button type="submit" disabled={submitting} className="mt-2 h-12 w-full gap-2 text-base font-bold">
                <span>{submitting ? 'Activando tu cuenta...' : 'Unirme y abrir mi agenda'}</span>
                {!submitting && <ArrowRight className="size-4" />}
              </Button>
            </form>
          </Card>
        )}
      </div>
    </main>
  );
}

export default function UnirsePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-background text-sm text-muted-foreground">
          Cargando...
        </div>
      }
    >
      <UnirseContent />
    </Suspense>
  );
}
