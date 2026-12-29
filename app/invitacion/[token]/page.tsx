'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Check, Eye, EyeOff, Scissors, ShieldCheck, Smartphone, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { toast } from 'sonner';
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

export default function AceptarInvitacionPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token || '';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [nombre, setNombre] = useState('');
  const [correo, setCorreo] = useState('');
  const [telefono, setTelefono] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    const loadInvite = async () => {
      try {
        const res = await fetch(`/api/invitaciones/publica?token=${encodeURIComponent(token)}`);
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Invitación no válida');
        } else {
          setInvite(data.invitacion);
          setNombre(data.invitacion?.nombreSugerido || '');
        }
      } catch {
        setError('No se pudo verificar tu invitación.');
      } finally {
        setLoading(false);
      }
    };
    if (token) void loadInvite();
  }, [token]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const runtime = detectClientRuntime();
      const res = await fetch('/api/invitaciones/aceptar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Platform': runtime.platformHeader,
        },
        body: JSON.stringify({
          token,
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

      toast.success(data.mensaje || '¡Cuenta activada!');
      setJoined(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'No se pudo completar tu registro');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-background p-6 text-center">
        <Scissors className="mb-3 size-8 animate-pulse text-primary" />
        <p className="text-sm text-muted-foreground">Verificando invitación...</p>
      </div>
    );
  }

  if (error || !invite) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background p-4">
        <Card className="surface-panel max-w-md space-y-4 p-6 text-center">
          <h1 className="text-xl font-black text-foreground">Invitación no disponible</h1>
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button asChild className="h-12 w-full">
            <Link href="/login">Ir al inicio de sesión</Link>
          </Button>
        </Card>
      </div>
    );
  }

  if (joined) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background p-4">
        <Card className="surface-panel max-w-md space-y-5 p-6 text-center">
          <div className="mx-auto flex size-16 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
            <Check className="size-8" />
          </div>
          <div>
            <h1 className="text-2xl font-black text-foreground">
              ¡Ya eres parte de {invite.negocio.nombre}!
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Tu cuenta quedó activa y cubierta por el plan del local (tú no pagas nada).
            </p>
          </div>
          <div className="space-y-2.5">
            <Button
              type="button"
              onClick={() => {
                window.location.href = '/citas';
              }}
              className="h-12 w-full text-base font-bold"
            >
              Abrir mi agenda ahora
            </Button>
            <Button asChild variant="outline" className="h-12 w-full gap-2">
              <Link href="/descargar">
                <Smartphone className="size-4 text-primary" />
                <span>Instalar ícono en mi teléfono</span>
              </Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background px-4 py-8 pt-safe">
      <div className="mx-auto max-w-md">
        <Card className="surface-panel space-y-5 p-5 sm:p-6">
          <div className="flex items-center gap-3">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
              <Store className="size-6" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-primary">Invitación de equipo</p>
              <h1 className="text-xl font-black leading-tight text-foreground">{invite.negocio.nombre}</h1>
              <p className="text-xs text-muted-foreground">
                Te invitó como {invite.rol === 'ADMIN' ? 'Administrador' : 'Colaborador / Barbero'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="size-4 shrink-0" />
            <span>Gratis para ti: tu acceso está cubierto por el local.</span>
          </div>

          <form onSubmit={handleAccept} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-semibold">Tu nombre</label>
              <Input value={nombre} onChange={(e) => setNombre(e.target.value)} required className="h-12 text-base" />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold">Tu correo electrónico</label>
              <Input
                type="email"
                value={correo}
                onChange={(e) => setCorreo(e.target.value)}
                placeholder="tucorreo@gmail.com"
                required
                className="h-12 text-base"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold">Teléfono (opcional)</label>
              <Input
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                placeholder="8888-7777"
                inputMode="tel"
                className="h-12 text-base"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold">Elige tu contraseña</label>
              <div className="relative">
                <Input
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  minLength={6}
                  required
                  className="h-12 pr-12 text-base"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-0 top-0 flex size-12 items-center justify-center text-muted-foreground"
                >
                  {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            <Button type="submit" disabled={submitting} className="h-12 w-full text-base font-bold">
              {submitting ? 'Activando tu cuenta...' : 'Unirme al equipo'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
