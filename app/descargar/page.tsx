'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  Download,
  PlusSquare,
  Scissors,
  Share,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { detectClientRuntime, type ClientOS } from '@/lib/platform/runtime';

const DEFAULT_APK_URL =
  process.env.NEXT_PUBLIC_ANDROID_APK_URL ||
  'https://github.com/Gakilol/Sistema-de-Gestion-de-Citas-/releases/latest';

export default function DescargarAppPage() {
  const [os, setOs] = useState<ClientOS>('android');
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  useEffect(() => {
    const rt = detectClientRuntime();
    setOs(rt.os);
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const installChromePwa = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    setDeferredPrompt(null);
  };

  return (
    <div className="min-h-dvh bg-background px-4 py-8 pt-safe">
      <div className="mx-auto max-w-lg space-y-6">
        <div className="text-center">
          <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/12 text-primary">
            <Scissors className="size-7" />
          </div>
          <h1 className="text-3xl font-black tracking-tight text-foreground">
            Instala NovaCita en tu celular
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Agenda visual estilo calendario para barberías y salones. Empieza gratis hoy en Android e iPhone.
          </p>
        </div>

        {/* Android Section */}
        <Card className={`surface-panel space-y-4 p-5 ${os === 'android' ? 'border-primary/50 ring-1 ring-primary/25' : ''}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Smartphone className="size-5 text-emerald-400" />
              <h2 className="text-lg font-black text-foreground">Android</h2>
            </div>
            {os === 'android' && (
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-400">
                Tu teléfono
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            {deferredPrompt && (
              <Button type="button" onClick={installChromePwa} className="h-12 w-full gap-2 text-base font-bold">
                <Sparkles className="size-4" />
                <span>Instalar app ahora (1 toque · Sin advertencias)</span>
              </Button>
            )}

            <Button asChild variant={deferredPrompt ? 'outline' : 'default'} className="h-12 w-full gap-2 text-base font-bold">
              <a href={DEFAULT_APK_URL} target="_blank" rel="noopener noreferrer">
                <Download className="size-4" />
                <span>Descargar instalador Android (.apk)</span>
              </a>
            </Button>

            <p className="text-xs leading-relaxed text-muted-foreground">
              Si descargas el archivo <strong>.apk</strong>, ábrelo desde Descargas y permite instalar apps de tu navegador. También puedes tocar el menú de Chrome (⋮) → <strong>Instalar aplicación</strong>.
            </p>
          </div>
        </Card>

        {/* iPhone / iOS Section */}
        <Card className={`surface-panel space-y-4 p-5 ${os === 'ios' ? 'border-primary/50 ring-1 ring-primary/25' : ''}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Smartphone className="size-5 text-primary" />
              <h2 className="text-lg font-black text-foreground">iPhone (iOS)</h2>
            </div>
            {os === 'ios' && (
              <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-bold text-primary">
                Tu teléfono
              </span>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            En iPhone se instala gratis desde <strong>Safari</strong> en 2 toques y queda con ícono propio, pantalla completa y notificaciones Push:
          </p>

          <div className="space-y-2.5 text-sm">
            <div className="flex items-start gap-3 rounded-xl border border-border/70 bg-secondary/35 p-3">
              <Share className="mt-0.5 size-4 shrink-0 text-primary" />
              <span><strong>1.</strong> Abre esta página en Safari y toca <strong>Compartir</strong> abajo.</span>
            </div>
            <div className="flex items-start gap-3 rounded-xl border border-border/70 bg-secondary/35 p-3">
              <PlusSquare className="mt-0.5 size-4 shrink-0 text-primary" />
              <span><strong>2.</strong> Elige <strong>Agregar a inicio</strong> y confirma.</span>
            </div>
          </div>
        </Card>

        {/* Benefits + CTA */}
        <Card className="surface-panel space-y-3 p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-primary">Incluido al descargar</p>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li className="flex items-center gap-2"><Check className="size-4 text-emerald-600 dark:text-emerald-400" /><span><strong>Plan Gratis:</strong> 1 profesional y hasta 40 citas/mes</span></li>
            <li className="flex items-center gap-2"><Check className="size-4 text-primary" /><span><strong>Plan Pro ($15/mes o $150/año):</strong> 1 pago cubre al dueño y todo el equipo + IA + Push</span></li>
          </ul>
          <div className="grid grid-cols-1 gap-2.5 pt-2 sm:grid-cols-2">
            <Button asChild className="h-12 gap-1.5 font-bold">
              <Link href="/registro">
                <span>Registrar mi local</span>
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-12 font-semibold">
              <Link href="/unirse">Unirme con código</Link>
            </Button>
          </div>
          <div className="text-center pt-1">
            <Link href="/login" className="text-xs font-semibold text-muted-foreground hover:text-primary">
              ¿Ya tienes cuenta? Iniciar sesión
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
