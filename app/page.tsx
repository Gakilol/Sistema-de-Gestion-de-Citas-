'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CalendarDays,
  Check,
  KeyRound,
  LogIn,
  Mail,
  Scissors,
  Smartphone,
  Store,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/components/providers/auth-provider';
import { detectClientRuntime } from '@/lib/platform/runtime';
import { getMobileTokens, saveMobileTokens } from '@/lib/platform/secure-storage';

export default function Home() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [checkingSession, setCheckingSession] = useState(true);
  const [email, setEmail] = useState('');

  useEffect(() => {
    if (isLoading) return;
    if (user) {
      router.replace('/citas');
      return;
    }

    let cancelled = false;
    const tryAutoLogin = async () => {
      try {
        const runtime = detectClientRuntime();
        const isMobile = runtime.isCapacitorNative;
        const tokens = isMobile ? await getMobileTokens() : {};

        const res = await fetch('/api/auth/auto-login', {
          method: 'POST',
          credentials: isMobile ? 'include' : 'same-origin',
          headers: isMobile
            ? { 'Content-Type': 'application/json', 'X-Client-Platform': runtime.platformHeader }
            : undefined,
          body:
            isMobile && tokens.rememberToken
              ? JSON.stringify({ rememberToken: tokens.rememberToken, clientType: 'mobile' })
              : undefined,
        });

        if (res.ok) {
          if (isMobile) {
            const data = await res.json().catch(() => null);
            if (data?.accessToken) {
              await saveMobileTokens({
                accessToken: data.accessToken,
                refreshToken: data.refreshToken,
                rememberToken: data.rememberToken,
              });
            }
          }
          if (!cancelled) {
            window.location.href = '/citas';
            return;
          }
        }
      } catch {
        // Sin sesión previa: mostrar bienvenida
      }
      if (!cancelled) setCheckingSession(false);
    };

    void tryAutoLogin();
    return () => {
      cancelled = true;
    };
  }, [isLoading, router, user]);

  const handleStartWithEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = email.trim().toLowerCase();
    const url = clean ? `/registro?email=${encodeURIComponent(clean)}` : '/registro';
    router.push(url);
  };

  if (isLoading || checkingSession) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 text-center">
        <div className="mb-4 flex size-14 animate-pulse items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
          <Scissors className="size-6" aria-hidden="true" />
        </div>
        <p className="text-sm font-semibold text-muted-foreground">Abriendo NovaCita…</p>
      </div>
    );
  }

  return (
    <main className="min-h-dvh bg-background px-4 pb-10 pt-safe">
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center py-8">
        {/* Marca limpia */}
        <div className="mb-7 text-center">
          <div className="mx-auto mb-3.5 flex size-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/12 text-primary shadow-sm">
            <Scissors className="size-7" aria-hidden="true" />
          </div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-primary">
            NovaCita
          </p>
          <h1 className="mt-1.5 text-3xl font-black tracking-tight text-foreground">
            Tu agenda en el celular
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Organiza las citas de tu barbería o salón en segundos. Empieza gratis sin tarjeta.
          </p>
        </div>

        {/* Tarjeta principal: Registrar tu local con tu correo */}
        <Card className="surface-panel space-y-4 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <Store className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-foreground">
                Tengo una barbería o salón
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Escribe tu correo para crear tu cuenta y agregar tu local en 1 minuto.
              </p>
            </div>
          </div>

          <form onSubmit={handleStartWithEmail} className="space-y-3">
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.com"
                autoComplete="email"
                aria-label="Correo electrónico para registrar tu local"
                className="h-12 pl-10 text-base"
              />
            </div>
            <Button type="submit" className="h-12 w-full gap-2 text-base font-bold">
              <span>Continuar y agregar mi local</span>
              <ArrowRight className="size-4" />
            </Button>
          </form>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1 text-[11px] font-medium text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Check className="size-3.5 text-emerald-600" /> Plan gratis incluido
            </span>
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="size-3.5 text-primary" /> Agenda semanal clara
            </span>
          </div>
        </Card>

        {/* Tarjeta secundaria: Colaboradores / barberos invitados */}
        <Link
          href="/unirse"
          className="surface-panel hover-lift group mt-3.5 flex items-center gap-3.5 p-4 transition-colors hover:border-primary/45"
        >
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
            <Users className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-foreground">
              Unirme a una barbería
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Soy colaborador y tengo el código de mi jefe (gratis)
            </p>
          </div>
          <KeyRound className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
        </Link>

        {/* Acceso para usuarios que ya tienen cuenta */}
        <div className="mt-6 space-y-3 text-center">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            <span>¿Ya tienes cuenta?</span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <Button asChild variant="outline" className="h-12 w-full gap-2 text-sm font-bold">
            <Link href="/login">
              <LogIn className="size-4 text-primary" />
              <span>Iniciar sesión con mi correo</span>
            </Link>
          </Button>

          <Link
            href="/descargar"
            className="inline-flex items-center gap-1.5 py-1 text-xs font-semibold text-muted-foreground hover:text-primary"
          >
            <Smartphone className="size-3.5" />
            <span>Instalar app en Android (.apk) o iPhone</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
