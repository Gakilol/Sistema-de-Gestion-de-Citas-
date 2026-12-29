'use client';

import { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Check,
  Crown,
  CreditCard,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import { AdminSidebar } from '@/components/shared/admin-sidebar';
import { PageHeader } from '@/components/shared/page-header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/providers/auth-provider';
import { authFetch } from '@/lib/api-client';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { openExternalAppUrl } from '@/lib/platform/native-share';

interface PlanCardData {
  id: 'FREE' | 'PRO_MENSUAL' | 'PRO_ANUAL';
  nombre: string;
  descripcion: string;
  priceUsdCents: number;
  monthsSaved: number;
  maxActiveStaff: number | null;
  maxMonthlyAppointments: number | null;
  highlights: string[];
}

function PlanesContent() {
  const { user, negocio, refreshUser } = useAuth();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [cycle, setCycle] = useState<'PRO_ANUAL' | 'PRO_MENSUAL'>('PRO_ANUAL');
  const [processing, setProcessing] = useState(false);
  const [adminData, setAdminData] = useState<any>(null);

  const loadSubscription = async () => {
    try {
      const res = await authFetch('/api/suscripcion', { cache: 'no-store' });
      if (res.ok) {
        setData(await res.json());
      }
      if (user?.rol === 'TECH_SUPPORT') {
        const adminRes = await authFetch('/api/admin/suscripciones', { cache: 'no-store' });
        if (adminRes.ok) setAdminData(await adminRes.json());
      }
    } catch {
      toast.error('No se pudo cargar la información del plan');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSubscription();
  }, [user?.rol]);

  // Capturar retorno automático de PayPal Orders v2 (?paypal=return&token=ORDER_ID)
  useEffect(() => {
    const paypalState = searchParams.get('paypal');
    const orderToken = searchParams.get('token');
    if (paypalState === 'return' && orderToken) {
      const capture = async () => {
        setProcessing(true);
        try {
          const res = await authFetch('/api/suscripcion/paypal/capturar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: orderToken }),
          });
          const result = await res.json();
          if (!res.ok) throw new Error(result.error || 'No se pudo confirmar el pago');
          toast.success(result.mensaje || '¡Plan Pro activado para todo tu local!');
          await refreshUser();
          await loadSubscription();
          window.history.replaceState({}, '', '/planes');
        } catch (err: unknown) {
          toast.error(err instanceof Error ? err.message : 'Error confirmando pago');
        } finally {
          setProcessing(false);
        }
      };
      void capture();
    } else if (paypalState === 'cancel') {
      toast.info('Pago cancelado. Puedes intentarlo cuando gustes.');
      window.history.replaceState({}, '', '/planes');
    }
  }, [searchParams]);

  const handleCheckout = async (plan: 'PRO_MENSUAL' | 'PRO_ANUAL', modo: 'PAYPAL_ORDER' | 'PAYPAL_SUBSCRIPTION' | 'MANUAL_REQUEST') => {
    if (processing) return;
    setProcessing(true);
    try {
      const res = await authFetch('/api/suscripcion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan, modo }),
      });
      const result = await res.json();
      if (!res.ok) {
        if (result.code === 'PAYPAL_NOT_CONFIGURED' && modo !== 'MANUAL_REQUEST') {
          toast.info('Redirigiendo a solicitud asistida para activar tu plan...');
          setProcessing(false);
          return handleCheckout(plan, 'MANUAL_REQUEST');
        }
        throw new Error(result.error || 'No se pudo iniciar el proceso de pago');
      }

      if (result.approveUrl) {
        window.location.href = result.approveUrl;
        return;
      }

      toast.success(result.mensaje || 'Solicitud registrada');
      const waNumber = data?.billing?.supportWhatsapp;
      const amount = plan === 'PRO_ANUAL' ? '$150 USD (Anual)' : '$15 USD (Mensual)';
      const msg = `Hola, quiero activar NovaCita ${amount} para mi local "${negocio?.nombre || 'Mi Local'}". Referencia: ${result.referencia}`;
      if (waNumber) {
        openExternalAppUrl(`https://wa.me/${waNumber.replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`);
      }
      await loadSubscription();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error al procesar pago');
    } finally {
      setProcessing(false);
    }
  };

  const handleAdminAction = async (payload: Record<string, unknown>) => {
    try {
      const res = await authFetch('/api/admin/suscripciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      toast.success(result.mensaje || 'Actualizado');
      await loadSubscription();
      await refreshUser();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error en acción administrativa');
    }
  };

  const overview = data?.overview;
  const effectivePlan = overview?.entitlements?.effectivePlan || 'FREE';
  const usage = overview?.usage;
  const canManage = data?.canManageBilling ?? (user?.rol === 'ADMIN' || user?.rol === 'TECH_SUPPORT');
  const planes: PlanCardData[] = data?.planes || [];
  const selectedProPlan = planes.find((p) => p.id === cycle);
  const freePlan = planes.find((p) => p.id === 'FREE');

  return (
    <div className="flex min-h-screen bg-background">
      <AdminSidebar />
      <main className="flex-1 overflow-y-auto pt-16 lg:pt-0">
        <div className="app-page space-y-6 page-enter">
          <PageHeader
            eyebrow="Suscripción del local"
            title="Planes y beneficios"
            description="Un solo pago del dueño cubre al local completo y a todos sus colaboradores (tus barberos nunca pagan aparte)."
          />

          {/* Banner cobertura por local */}
          <div className="flex items-start gap-3 rounded-2xl border border-primary/30 bg-primary/10 p-4">
            <Users className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="text-sm leading-relaxed">
              <p className="font-bold text-foreground">
                1 solo plan por local — cubre al dueño y a todo su equipo
              </p>
              <p className="text-muted-foreground">
                Cuando activas el Plan Pro, cada colaborador que invites por WhatsApp recibe acceso completo automáticamente sin pagar nada.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="p-6"><div className="skeleton h-48 w-full" /></Card>
              <Card className="p-6"><div className="skeleton h-48 w-full" /></Card>
            </div>
          ) : (
            <>
              {/* Estado actual del local */}
              <Card className="surface-panel p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/12 px-3 py-1 text-xs font-extrabold text-primary">
                        <Crown className="size-3.5" />
                        {effectivePlan === 'FOUNDER'
                          ? 'Plan Fundador Vitalicio'
                          : effectivePlan === 'PRO_ANUAL'
                            ? 'Plan Pro Anual Activo'
                            : effectivePlan === 'PRO_MENSUAL'
                              ? 'Plan Pro Mensual Activo'
                              : 'Plan Gratis Actual'}
                      </span>
                      {overview?.entitlements?.isInGracePeriod && (
                        <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-400">
                          En período de gracia
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2 text-lg font-bold text-foreground">{negocio?.nombre || 'Tu local'}</h2>
                    {overview?.finPeriodo && (
                      <p className="text-xs text-muted-foreground">
                        Vigencia hasta: {new Date(overview.finPeriodo).toLocaleDateString('es-CR', { dateStyle: 'long' })}
                      </p>
                    )}
                  </div>

                  {usage && (
                    <div className="grid grid-cols-2 gap-3 text-center">
                      <div className="rounded-xl border border-border/70 bg-secondary/40 px-4 py-2.5">
                        <p className="text-lg font-black tabular-nums text-foreground">
                          {usage.activeStaff} / {usage.maxActiveStaff ?? '∞'}
                        </p>
                        <p className="text-[11px] font-semibold text-muted-foreground">Profesionales</p>
                      </div>
                      <div className="rounded-xl border border-border/70 bg-secondary/40 px-4 py-2.5">
                        <p className="text-lg font-black tabular-nums text-foreground">
                          {usage.monthlyAppointments} / {usage.maxMonthlyAppointments ?? '∞'}
                        </p>
                        <p className="text-[11px] font-semibold text-muted-foreground">Citas este mes</p>
                      </div>
                    </div>
                  )}
                </div>
              </Card>

              {/* Selector Mensual / Anual */}
              <div className="flex justify-center">
                <div className="inline-flex rounded-2xl border border-border bg-card p-1.5 shadow-xs">
                  <button
                    type="button"
                    onClick={() => setCycle('PRO_MENSUAL')}
                    className={cn(
                      'rounded-xl px-4 py-2.5 text-sm font-bold transition-all',
                      cycle === 'PRO_MENSUAL'
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    Mensual · $15 USD
                  </button>
                  <button
                    type="button"
                    onClick={() => setCycle('PRO_ANUAL')}
                    className={cn(
                      'flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all',
                      cycle === 'PRO_ANUAL'
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span>Anual · $150 USD</span>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-black',
                        cycle === 'PRO_ANUAL'
                          ? 'bg-black/20 text-primary-foreground'
                          : 'bg-emerald-500/15 text-emerald-400',
                      )}
                    >
                      2 meses gratis
                    </span>
                  </button>
                </div>
              </div>

              {/* Tarjetas de planes */}
              <div className="grid gap-5 md:grid-cols-2">
                {/* Plan Gratis */}
                {freePlan && (
                  <Card className="surface-panel flex flex-col justify-between p-6">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Para empezar solo</p>
                      <h3 className="mt-1 text-2xl font-black text-foreground">{freePlan.nombre}</h3>
                      <p className="mt-1 text-sm text-muted-foreground">{freePlan.descripcion}</p>
                      <div className="my-5 flex items-baseline gap-1">
                        <span className="text-4xl font-black text-foreground">$0</span>
                        <span className="text-sm text-muted-foreground">USD / siempre</span>
                      </div>
                      <ul className="space-y-2.5 text-sm">
                        {freePlan.highlights.map((item) => (
                          <li key={item} className="flex items-start gap-2.5">
                            <Check className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-6">
                      <Button variant="outline" disabled className="h-12 w-full">
                        {effectivePlan === 'FREE' ? 'Tu plan actual' : 'Incluido en tu cuenta'}
                      </Button>
                    </div>
                  </Card>
                )}

                {/* Plan Pro Seleccionado ($15 mensual o $150 anual) */}
                {selectedProPlan && (
                  <Card className="surface-panel relative flex flex-col justify-between border-primary/50 p-6 ring-1 ring-primary/30">
                    <div className="absolute -top-3 right-5 inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-black text-primary-foreground shadow-sm">
                      <Sparkles className="size-3.5" />
                      <span>{cycle === 'PRO_ANUAL' ? 'Mejor valor · Ahorras $30' : 'Más popular'}</span>
                    </div>

                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-primary">
                        Todo tu equipo cubierto
                      </p>
                      <h3 className="mt-1 text-2xl font-black text-foreground">{selectedProPlan.nombre}</h3>
                      <p className="mt-1 text-sm text-muted-foreground">{selectedProPlan.descripcion}</p>
                      <div className="my-5 flex items-baseline gap-1.5">
                        <span className="text-4xl font-black text-foreground">
                          ${selectedProPlan.priceUsdCents / 100}
                        </span>
                        <span className="text-sm font-semibold text-muted-foreground">
                          USD / {cycle === 'PRO_ANUAL' ? 'año ($12.50/mes)' : 'mes'}
                        </span>
                      </div>

                      <ul className="space-y-2.5 text-sm">
                        {selectedProPlan.highlights.map((item) => (
                          <li key={item} className="flex items-start gap-2.5">
                            <Zap className="mt-0.5 size-4 shrink-0 text-primary" />
                            <span className="font-medium text-foreground">{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-6 space-y-2.5">
                      {effectivePlan === 'FOUNDER' ? (
                        <Button disabled className="h-12 w-full">
                          Local Fundador activo de por vida
                        </Button>
                      ) : canManage ? (
                        <>
                          {data?.billing?.paypalConfigured && (
                            <Button
                              type="button"
                              disabled={processing}
                              onClick={() => handleCheckout(cycle, 'PAYPAL_ORDER')}
                              className="h-12 w-full gap-2 text-base font-bold"
                            >
                              <CreditCard className="size-4" />
                              <span>
                                {processing
                                  ? 'Abriendo PayPal...'
                                  : `Pagar con Tarjeta o PayPal ($${selectedProPlan.priceUsdCents / 100} USD)`}
                              </span>
                            </Button>
                          )}

                          {data?.billing?.paypalConfigured &&
                            ((cycle === 'PRO_MENSUAL' && data?.billing?.paypalRecurringMonthlyReady) ||
                              (cycle === 'PRO_ANUAL' && data?.billing?.paypalRecurringAnnualReady)) && (
                              <Button
                                type="button"
                                variant="outline"
                                disabled={processing}
                                onClick={() => handleCheckout(cycle, 'PAYPAL_SUBSCRIPTION')}
                                className="h-11 w-full text-sm font-semibold"
                              >
                                Activar renovación automática con PayPal
                              </Button>
                            )}

                          <Button
                            type="button"
                            variant={data?.billing?.paypalConfigured ? 'outline' : 'default'}
                            disabled={processing}
                            onClick={() => handleCheckout(cycle, 'MANUAL_REQUEST')}
                            className="h-12 w-full gap-2 text-sm font-bold"
                          >
                            <MessageCircle className="size-4" />
                            <span>
                              {data?.billing?.paypalConfigured
                                ? 'Solicitar activación directa / WhatsApp'
                                : `Activar ${selectedProPlan.nombre} ($${selectedProPlan.priceUsdCents / 100} USD)`}
                            </span>
                          </Button>
                        </>
                      ) : (
                        <div className="rounded-xl border border-border bg-secondary/50 p-3 text-center text-xs text-muted-foreground">
                          Solo el dueño o administrador de <strong>{negocio?.nombre}</strong> necesita activar el Plan Pro. Una vez activo, tú y todo el equipo quedan cubiertos automáticamente.
                        </div>
                      )}
                    </div>
                  </Card>
                )}
              </div>

              {/* Historial de pagos del local */}
              {Array.isArray(data?.pagos) && data.pagos.length > 0 && (
                <Card className="surface-panel p-5">
                  <h3 className="mb-3 text-sm font-bold text-foreground">Historial de pagos del local</h3>
                  <div className="space-y-2">
                    {data.pagos.map((p: any) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-xl border border-border/60 bg-secondary/30 px-3.5 py-2.5 text-sm"
                      >
                        <div>
                          <p className="font-semibold text-foreground">
                            {p.planSolicitado === 'PRO_ANUAL' ? 'Plan Pro Anual' : 'Plan Pro Mensual'} · {p.referencia}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(p.createdAt).toLocaleDateString('es-CR')} · ${(p.montoCentavos / 100).toFixed(2)} {p.moneda}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-1 text-xs font-bold',
                            p.estado === 'APROBADO'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : p.estado === 'PENDIENTE'
                                ? 'bg-amber-500/15 text-amber-400'
                                : 'bg-destructive/15 text-destructive',
                          )}
                        >
                          {p.estado}
                        </span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {/* Panel de Soporte Técnico (TECH_SUPPORT) para aprobar pagos y gestionar locales */}
              {user?.rol === 'TECH_SUPPORT' && adminData && (
                <Card className="surface-panel space-y-4 border-primary/40 p-5">
                  <div className="flex items-center gap-2 text-primary">
                    <ShieldCheck className="size-5" />
                    <h3 className="text-base font-black">Panel Maestro de Suscripciones (TECH_SUPPORT)</h3>
                  </div>

                  {adminData.pagosPendientes?.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold uppercase tracking-wider text-amber-400">
                        Pagos pendientes por aprobar ({adminData.pagosPendientes.length})
                      </p>
                      {adminData.pagosPendientes.map((pago: any) => (
                        <div
                          key={pago.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm"
                        >
                          <div>
                            <p className="font-bold">{pago.negocio?.nombre} · {pago.referencia}</p>
                            <p className="text-xs text-muted-foreground">
                              {pago.planSolicitado} · ${(pago.montoCentavos / 100).toFixed(2)} {pago.moneda}
                            </p>
                          </div>
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              onClick={() => handleAdminAction({ accion: 'APROBAR_PAGO', pagoId: pago.id })}
                            >
                              Aprobar y activar
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleAdminAction({ accion: 'RECHAZAR_PAGO', pagoId: pago.id })}
                            >
                              Rechazar
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Locales registrados ({adminData.negocios?.length || 0})
                    </p>
                    <div className="space-y-2">
                      {(adminData.negocios || []).map((n: any) => (
                        <div
                          key={n.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-secondary/20 p-3 text-xs"
                        >
                          <div>
                            <p className="text-sm font-bold text-foreground">
                              {n.nombre} {n.esFundador ? '⭐' : ''}
                            </p>
                            <p className="text-muted-foreground">
                              Plan: <strong>{n.suscripcion?.plan || 'FREE'}</strong> · {n._count?.empleados || 0} personal · {n._count?.citas || 0} citas
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                handleAdminAction({ accion: 'ASIGNAR_PLAN', negocioId: n.id, plan: 'PRO_MENSUAL' })
                              }
                            >
                              +30d Pro
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                handleAdminAction({ accion: 'ASIGNAR_PLAN', negocioId: n.id, plan: 'PRO_ANUAL' })
                              }
                            >
                              +1 Año Pro
                            </Button>
                            {!n.esFundador && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  handleAdminAction({ accion: 'ASIGNAR_PLAN', negocioId: n.id, plan: 'FREE' })
                                }
                              >
                                Pasar a Free
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export default function PlanesPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">Cargando planes...</div>}>
      <PlanesContent />
    </Suspense>
  );
}
