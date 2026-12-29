'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { authFetch } from '@/lib/api-client';
import { toast } from 'sonner';
import { UpgradePromptModal } from '@/components/subscriptions/UpgradePromptModal';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function PushNotificationsToggle() {
  const [supported, setSupported] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [vapidKey, setVapidKey] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    setSupported(ok);
    if (!ok) return;

    const loadState = async () => {
      try {
        const res = await authFetch('/api/push/suscripcion', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          setConfigured(Boolean(data.configured));
          setVapidKey(data.vapidPublicKey || null);
          setEnabled((data.activeSubscriptions || 0) > 0 && Notification.permission === 'granted');
        }
      } catch {}
    };
    void loadState();
  }, []);

  const togglePush = async () => {
    if (loading) return;
    setLoading(true);
    try {
      if (enabled) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await authFetch('/api/push/suscripcion', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpointOrToken: sub.endpoint }),
          });
          await sub.unsubscribe().catch(() => {});
        }
        setEnabled(false);
        toast.success('Alertas Push desactivadas en este dispositivo');
        return;
      }

      if (!configured || !vapidKey) {
        toast.info('Faltan configurar las llaves VAPID de Push en Vercel para enviar alertas en segundo plano.');
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        toast.error('Debes permitir notificaciones en tu teléfono para recibir avisos de citas.');
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
      const json = sub.toJSON();

      const res = await authFetch('/api/push/suscripcion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plataforma: 'WEB_PUSH',
          endpointOrToken: sub.endpoint,
          p256dh: json.keys?.p256dh || null,
          auth: json.keys?.auth || null,
          deviceLabel: navigator.userAgent.slice(0, 100),
        }),
      });

      const data = await res.json();
      if (res.status === 402) {
        setUpgradeOpen(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || 'No se pudieron activar las notificaciones');

      setEnabled(true);
      toast.success('¡Alertas Push activadas! Recibirás avisos incluso con la app cerrada.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error al configurar notificaciones Push');
    } finally {
      setLoading(false);
    }
  };

  if (!supported) return null;

  return (
    <>
      <Button
        type="button"
        variant={enabled ? 'default' : 'outline'}
        size="sm"
        disabled={loading}
        onClick={togglePush}
        className="h-10 gap-2"
      >
        {loading ? (
          <Loader2 className="size-4 animate-spin" />
        ) : enabled ? (
          <Bell className="size-4" />
        ) : (
          <BellOff className="size-4" />
        )}
        <span>{enabled ? 'Alertas Push activas' : 'Activar alertas Push'}</span>
      </Button>

      <UpgradePromptModal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        title="Notificaciones Push automáticas"
        message="Recibe avisos en la pantalla bloqueada de Android e iPhone 15 minutos antes de cada cita y cuando te agenden un cliente nuevo."
      />
    </>
  );
}
