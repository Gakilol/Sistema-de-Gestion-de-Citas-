'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Download, Share, PlusSquare, Smartphone, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { detectClientRuntime } from '@/lib/platform/runtime';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'novacita_install_banner_dismissed_at';

export function PwaBootstrap() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showBanner, setShowBanner] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [os, setOs] = useState<'ios' | 'android' | 'desktop'>('desktop');

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Registrar Service Worker para PWA y Push Notifications
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const runtime = detectClientRuntime();
    setOs(runtime.os);

    if (runtime.isStandalone || runtime.isCapacitorNative) {
      return;
    }

    // No molestar si el usuario cerró el banner en los últimos 3 días
    try {
      const dismissed = Number(window.localStorage.getItem(DISMISS_KEY) || '0');
      if (dismissed && Date.now() - dismissed < 3 * 86_400_000) {
        return;
      }
    } catch {}

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      setShowBanner(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    // En iOS Safari no existe beforeinstallprompt; mostramos aviso ligero instalable
    if (runtime.os === 'ios') {
      const timer = window.setTimeout(() => setShowBanner(true), 2500);
      return () => {
        window.clearTimeout(timer);
        window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      };
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  const dismiss = () => {
    setShowBanner(false);
    setShowIosGuide(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
  };

  const triggerInstall = async () => {
    if (os === 'ios') {
      setShowIosGuide(true);
      return;
    }
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setShowBanner(false);
      }
      setDeferredPrompt(null);
    }
  };

  if (!showBanner && !showIosGuide) return null;

  return (
    <>
      {showBanner && !showIosGuide && (
        <div className="fixed inset-x-3 bottom-[5.25rem] z-40 mx-auto max-w-md md:bottom-4">
          <div className="surface-panel flex items-center gap-3 rounded-2xl border-primary/35 p-3 shadow-xl">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Smartphone className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-foreground">Instala NovaCita como app</p>
              <p className="truncate text-[11px] text-muted-foreground">
                {os === 'ios'
                  ? 'Ícono en pantalla de inicio + alertas Push'
                  : 'Abre a pantalla completa sin barra de navegador'}
              </p>
            </div>
            <Button size="sm" onClick={triggerInstall} className="h-9 shrink-0 gap-1.5 px-3 text-xs font-bold">
              <Download className="size-3.5" />
              <span>Instalar</span>
            </Button>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Cerrar aviso"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {showIosGuide && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-3 backdrop-blur-xs sm:items-center">
          <div className="surface-panel relative w-full max-w-md space-y-4 rounded-2xl p-5 shadow-2xl">
            <button
              type="button"
              onClick={dismiss}
              aria-label="Cerrar guía"
              className="absolute right-3 top-3 flex size-9 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary"
            >
              <X className="size-4" />
            </button>

            <h3 className="text-lg font-black text-foreground">Instalar NovaCita en tu iPhone (gratis)</h3>
            <p className="text-xs text-muted-foreground">
              Solo toma 2 toques desde Safari y te queda como app con ícono propio y notificaciones reales:
            </p>

            <div className="space-y-3 text-sm">
              <div className="flex items-start gap-3 rounded-xl border border-border bg-secondary/40 p-3">
                <Share className="mt-0.5 size-5 shrink-0 text-primary" />
                <div>
                  <p className="font-bold">1. Toca el botón Compartir</p>
                  <p className="text-xs text-muted-foreground">Es el ícono del cuadrito con flecha hacia arriba en la barra inferior de Safari.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-border bg-secondary/40 p-3">
                <PlusSquare className="mt-0.5 size-5 shrink-0 text-primary" />
                <div>
                  <p className="font-bold">2. Toca &ldquo;Agregar a inicio&rdquo;</p>
                  <p className="text-xs text-muted-foreground">Confirma arriba a la derecha y abre NovaCita desde el nuevo ícono en tu pantalla.</p>
                </div>
              </div>
            </div>

            <div className="flex gap-2">
              <Button type="button" onClick={dismiss} className="h-11 flex-1 font-bold">
                Entendido
              </Button>
              <Button asChild variant="outline" className="h-11">
                <Link href="/descargar" onClick={dismiss}>Ver guía</Link>
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
