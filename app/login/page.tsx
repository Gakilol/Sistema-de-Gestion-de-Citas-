'use client';

import { useState, useEffect } from 'react';
import { Lock, Mail, ArrowRight, Scissors, Eye, EyeOff, Store, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { AuthShell } from '@/components/auth/auth-shell';
import { detectClientRuntime } from '@/lib/platform/runtime';
import { getMobileTokens, saveMobileTokens } from '@/lib/platform/secure-storage';

let autoLoginRequestStarted = false;

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'No fue posible iniciar sesión';
}

export default function Login() {
  const [isLoading, setIsLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [shake, setShake] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [isCheckingAutoLogin, setIsCheckingAutoLogin] = useState(true);
  const [form, setForm] = useState({ email: '', password: '', rememberDevice: true });

  useEffect(() => {
    const checkAutoLogin = async () => {
      if (autoLoginRequestStarted) return;
      autoLoginRequestStarted = true;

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
          body: isMobile && tokens.rememberToken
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
          toast.success('¡Bienvenido de nuevo!');
          const searchParams = new URLSearchParams(window.location.search);
          const defaultDest = window.innerWidth < 768 ? '/citas' : '/dashboard';
          const redirectPath = searchParams.get('redirect') || defaultDest;
          window.location.href = redirectPath;
        } else {
          autoLoginRequestStarted = false;
          setIsCheckingAutoLogin(false);
        }
      } catch {
        autoLoginRequestStarted = false;
        setIsCheckingAutoLogin(false);
      }
    };
    void checkAutoLogin();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setSubmitError('');
    try {
      const runtime = detectClientRuntime();
      const isMobile = runtime.isCapacitorNative;
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Platform': runtime.platformHeader,
        },
        body: JSON.stringify({
          ...form,
          clientType: isMobile ? 'mobile' : 'web',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Credenciales incorrectas');

      if (isMobile && data.accessToken) {
        await saveMobileTokens({
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          rememberToken: data.rememberToken,
        });
      }

      toast.success('¡Bienvenido a tu agenda!');
      const searchParams = new URLSearchParams(window.location.search);
      const defaultDest = window.innerWidth < 768 ? '/citas' : '/dashboard';
      const redirectPath = searchParams.get('redirect') || defaultDest;
      window.location.href = redirectPath;
    } catch (err: unknown) {
      setSubmitError(getErrorMessage(err));
      setShake(true);
      setTimeout(() => setShake(false), 600);
      toast.error(getErrorMessage(err));
      setIsLoading(false);
    }
  };

  if (isCheckingAutoLogin) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 text-center">
        <div className="mb-6 flex size-14 animate-pulse items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
          <Scissors className="size-6" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-semibold text-foreground">Comprobando tu sesión</h2>
        <p className="mt-2 text-sm text-muted-foreground">Preparando tu agenda…</p>
      </div>
    );
  }

  return (
    <AuthShell>
      <div className={cn('transition-transform', shake && 'translate-x-1')}>
        <div className="mb-7">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">NovaCita · App de Agenda</p>
          <h2 className="mt-2 text-3xl font-black tracking-tight text-foreground">Entra a tu agenda</h2>
          <p className="mt-2 text-base leading-6 text-muted-foreground">
            Escribe tu correo y contraseña para ver tus citas del día.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="login-email" className="mb-2 block text-sm font-semibold text-foreground">
              Correo electrónico
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 w-4 h-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="login-email"
                type="email"
                placeholder="tu@correo.com"
                className="h-12 border-border bg-background pl-10 text-base focus:border-primary"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
                autoComplete="email"
              />
            </div>
          </div>

          <div>
            <label htmlFor="login-password" className="mb-2 block text-sm font-semibold text-foreground">
              Contraseña
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 w-4 h-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="login-password"
                type={showPass ? 'text' : 'password'}
                placeholder="••••••••"
                className="h-12 border-border bg-background pl-10 pr-12 text-base focus:border-primary"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
                autoComplete="current-password"
                aria-describedby={submitError ? 'login-error' : undefined}
              />
              <button
                type="button"
                onClick={() => setShowPass((p) => !p)}
                aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="absolute right-0 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <div className="flex justify-end mt-2">
              <Link href="/olvide-contrasena" className="text-sm font-semibold text-primary hover:underline">
                ¿Olvidaste tu contraseña?
              </Link>
            </div>
          </div>

          <div className="flex items-center space-x-2 py-1">
            <Checkbox
              id="rememberDevice"
              checked={form.rememberDevice}
              onCheckedChange={(checked) => setForm({ ...form, rememberDevice: checked === true })}
            />
            <label htmlFor="rememberDevice" className="cursor-pointer select-none text-sm text-muted-foreground">
              Mantener sesión iniciada en este teléfono (60 días)
            </label>
          </div>

          {submitError && (
            <div
              id="login-error"
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
            >
              {submitError}
            </div>
          )}

          <Button
            type="submit"
            disabled={isLoading}
            className="h-12 w-full gap-2 text-base font-bold"
          >
            {isLoading ? 'Ingresando...' : 'Entrar'}
            {!isLoading && <ArrowRight className="w-4 h-4" />}
          </Button>
        </form>

        <div className="mt-6 space-y-2.5 border-t border-border/70 pt-5">
          <Button asChild variant="outline" className="h-12 w-full justify-between px-4 text-sm font-bold">
            <Link href="/registro">
              <span className="flex items-center gap-2">
                <Store className="size-4 text-primary" />
                <span>Registrar mi local gratis</span>
              </span>
              <ArrowRight className="size-4" />
            </Link>
          </Button>
          <Button asChild variant="ghost" className="h-11 w-full justify-between px-4 text-sm font-semibold text-muted-foreground hover:text-foreground">
            <Link href="/unirse">
              <span>¿Eres colaborador? Unirme con código</span>
              <ArrowRight className="size-4" />
            </Link>
          </Button>
          <div className="text-center">
            <Link
              href="/descargar"
              className="inline-flex items-center gap-1.5 py-1 text-xs font-semibold text-muted-foreground hover:text-primary"
            >
              <Smartphone className="size-3.5" />
              <span>Instalar app en Android (.apk) o iPhone</span>
            </Link>
          </div>
        </div>
      </div>
    </AuthShell>
  );
}
