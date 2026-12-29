'use client';

import Link from 'next/link';
import { Crown, Sparkles, Users, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/providers/auth-provider';

interface UpgradePromptModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  message?: string;
}

export function UpgradePromptModal({
  open,
  onClose,
  title = 'Desbloquea NovaCita Pro para todo tu local',
  message = 'Esta función está incluida en el Plan Pro. Un solo pago del dueño cubre al local completo y a todos sus colaboradores.',
}: UpgradePromptModalProps) {
  const { user } = useAuth();
  if (!open) return null;

  const isBoss = user?.rol === 'ADMIN' || user?.rol === 'TECH_SUPPORT';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-3 backdrop-blur-xs sm:items-center">
      <div className="surface-panel relative w-full max-w-md rounded-2xl p-5 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className="absolute right-3 top-3 flex size-9 items-center justify-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <X className="size-4" />
        </button>

        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
          <Crown className="size-3.5" />
          <span>Plan Pro · Desde $15 USD/mes</span>
        </div>

        <h3 className="text-xl font-black tracking-tight text-foreground">{title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{message}</p>

        <div className="mt-4 space-y-2 rounded-xl border border-border/70 bg-secondary/40 p-3.5 text-sm">
          <div className="flex items-start gap-2.5">
            <Users className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              <strong>1 solo pago por local:</strong> cubre al dueño y hasta 10 colaboradores en mensual ($15/mes) o ilimitados en anual ($150/año).
            </span>
          </div>
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>Incluye citas ilimitadas, Asistente IA por voz, Push automáticos, reportes PDF/Excel y lista de espera.</span>
          </div>
          <div className="flex items-start gap-2.5">
            <Check className="mt-0.5 size-4 shrink-0 text-emerald-500" />
            <span>Tus datos y citas actuales nunca se pierden.</span>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          {isBoss ? (
            <Button asChild className="h-12 flex-1 text-base font-bold">
              <Link href="/planes" onClick={onClose}>
                Ver planes ($15/mes · $150/año)
              </Link>
            </Button>
          ) : (
            <div className="flex-1 rounded-xl border border-border bg-secondary/50 px-3.5 py-2.5 text-xs text-muted-foreground">
              Avísale al dueño o administrador de tu local para activar el <strong>Plan Pro</strong>. A ti como colaborador no te cuesta nada.
            </div>
          )}
          <Button type="button" variant="outline" onClick={onClose} className="h-12 sm:w-auto">
            Ahora no
          </Button>
        </div>
      </div>
    </div>
  );
}
