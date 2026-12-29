'use client';

import { useState, useEffect, Suspense } from 'react';
import {
  Plus,
  Edit,
  X,
  UserRound,
  Trash2,
  Clock,
  MessageCircle,
  Copy,
  UserPlus,
  Link2,
  QrCode,
  AlertTriangle,
  Check,
} from 'lucide-react';
import QRCode from 'qrcode';
import { formatShortInviteCode } from '@/lib/tenant/invitations';
import { useRouter, useSearchParams } from 'next/navigation';
import { AdminSidebar } from '@/components/shared/admin-sidebar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/components/providers/auth-provider';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { authFetch } from '@/lib/api-client';
import { getErrorMessage } from '@/lib/errors';
import { PageHeader } from '@/components/shared/page-header';
import { UpgradePromptModal } from '@/components/subscriptions/UpgradePromptModal';
import { openExternalAppUrl, shareOrCopy } from '@/lib/platform/native-share';

const emptyForm = { nombre: '', correo: '', telefono: '', password: '', especialidad: '', tituloCliente: '', rol: 'EMPLEADO' };
const emptyInviteForm = { nombreSugerido: '', telefono: '', especialidad: '', rol: 'EMPLEADO' as 'EMPLEADO' | 'ADMIN' };

function Avatar({ nombre }: { nombre: string }) {
  const initials = nombre.split(' ').slice(0, 2).map((n) => n[0]).join('').toUpperCase() || '?';
  return (
    <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-xs font-semibold text-primary">
      {initials}
    </div>
  );
}

interface EmployeeRecord {
  id: string;
  nombre: string;
  correo: string;
  telefono?: string | null;
  especialidad?: string | null;
  tituloCliente?: string | null;
  rol: string;
  activo: boolean;
}

interface PendingInviteRecord {
  id: string;
  nombreSugerido: string;
  especialidad?: string | null;
  rol: string;
  codigoCorto: string;
  expiresAt: string;
  acceptedAt?: string | null;
}

interface CreatedInviteResult {
  nombreSugerido: string;
  codigoCorto: string;
  inviteUrl: string;
  whatsappUrl: string;
}

function EmpleadosContent() {
  const { user, negocio } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [empleados, setEmpleados] = useState<EmployeeRecord[]>([]);
  const [invitaciones, setInvitaciones] = useState<PendingInviteRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [inviteForm, setInviteForm] = useState(emptyInviteForm);
  const [createdInvite, setCreatedInvite] = useState<CreatedInviteResult | null>(null);
  const [inviteQrDataUrl, setInviteQrDataUrl] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [employeeToDelete, setEmployeeToDelete] = useState<EmployeeRecord | null>(null);
  const [deletingEmployee, setDeletingEmployee] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [upgradeModal, setUpgradeModal] = useState<{ open: boolean; message?: string }>({ open: false });

  const fetchData = async () => {
    try {
      const [empRes, invRes] = await Promise.all([
        authFetch('/api/empleados'),
        authFetch('/api/invitaciones').catch(() => null),
      ]);
      if (empRes.ok) {
        const data = await empRes.json();
        setEmpleados(data.empleados || []);
      }
      if (invRes && invRes.ok) {
        const invData = await invRes.json();
        setInvitaciones(invData.invitaciones || []);
      }
    } catch {
      toast.error('Error al cargar el equipo');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchData();
  }, []);

  useEffect(() => {
    if (searchParams.get('invite') === '1') {
      setCreatedInvite(null);
      setInviteForm(emptyInviteForm);
      setShowInviteModal(true);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!createdInvite?.inviteUrl) {
      setInviteQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(createdInvite.inviteUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#111827', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setInviteQrDataUrl(url);
      })
      .catch(() => {
        if (active) setInviteQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [createdInvite?.inviteUrl]);

  const handleEliminarEmpleado = (emp: EmployeeRecord) => {
    setEmployeeToDelete(emp);
  };

  const confirmEliminarEmpleado = async () => {
    if (!employeeToDelete || deletingEmployee) return;
    setDeletingEmployee(true);
    try {
      const res = await authFetch(`/api/empleados/${employeeToDelete.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Error al eliminar empleado');
      }
      const data = await res.json();
      toast.success(data.mensaje || 'Colaborador eliminado permanentemente');
      setEmployeeToDelete(null);
      void fetchData();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Error al eliminar empleado'));
    } finally {
      setDeletingEmployee(false);
    }
  };

  const openCreate = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowModal(true);
  };

  const openInvite = () => {
    setCreatedInvite(null);
    setInviteForm(emptyInviteForm);
    setShowInviteModal(true);
  };

  const openEdit = (e: EmployeeRecord) => {
    setForm({
      nombre: e.nombre,
      correo: e.correo,
      telefono: e.telefono || '',
      password: '',
      especialidad: e.especialidad || '',
      tituloCliente: e.tituloCliente || '',
      rol: e.rol,
    });
    setEditingId(e.id);
    setShowModal(true);
  };

  const toggleActivo = async (emp: EmployeeRecord) => {
    const prev = emp.activo;
    setEmpleados((es) => es.map((e) => (e.id === emp.id ? { ...e, activo: !prev } : e)));
    try {
      const res = await authFetch(`/api/empleados/${emp.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activo: !prev }),
      });
      if (!res.ok) throw new Error();
      toast.success(prev ? 'Colaborador desactivado' : 'Colaborador activado');
    } catch {
      void fetchData();
      toast.error('Error al cambiar estado');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const body: Partial<typeof form> = { ...form };
      if (editingId && !body.password) delete body.password;
      if (!editingId && !form.password) {
        toast.error('La contraseña es obligatoria');
        setSaving(false);
        return;
      }

      const url = editingId ? `/api/empleados/${editingId}` : '/api/empleados';
      const meth = editingId ? 'PATCH' : 'POST';
      const res = await authFetch(url, {
        method: meth,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 402) {
        const d = await res.json();
        setShowModal(false);
        setUpgradeModal({ open: true, message: d.error });
        return;
      }
      if (!res.ok) {
        const d = await res.json();
        if (d.detalles) {
          const errorMsg = Object.values(d.detalles).flat().join(', ');
          throw new Error(errorMsg || d.error);
        }
        throw new Error(d.error);
      }
      toast.success(editingId ? 'Colaborador actualizado' : 'Colaborador creado exitosamente');
      setShowModal(false);
      void fetchData();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Error al guardar'));
    } finally {
      setSaving(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingInvite) return;
    setCreatingInvite(true);
    try {
      const res = await authFetch('/api/invitaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inviteForm),
      });
      const data = await res.json();
      if (res.status === 402) {
        setShowInviteModal(false);
        setUpgradeModal({ open: true, message: data.error });
        return;
      }
      if (!res.ok) throw new Error(data.error || 'No se pudo generar la invitación');

      setCreatedInvite({
        nombreSugerido: data.invitacion.nombreSugerido,
        codigoCorto: data.invitacion.codigoCorto,
        inviteUrl: data.inviteUrl,
        whatsappUrl: data.whatsappUrl,
      });
      toast.success('¡Enlace de invitación listo para enviar por WhatsApp!');
      void fetchData();
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Error al crear invitación'));
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvite = async (id: string) => {
    try {
      const res = await authFetch(`/api/invitaciones/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('No se pudo revocar');
      toast.success('Invitación cancelada');
      void fetchData();
    } catch {
      toast.error('No se pudo cancelar la invitación');
    }
  };

  const activos = empleados.filter((e) => e.activo).length;
  const pendingInvites = invitaciones.filter((inv) => !inv.acceptedAt && new Date(inv.expiresAt).getTime() > Date.now());

  return (
    <div className="flex min-h-screen bg-background">
      <AdminSidebar />
      <main className="flex-1 overflow-y-auto pt-16 lg:pt-0">
        <div className="app-page space-y-5 page-enter">
          <PageHeader
            eyebrow={negocio?.nombre || 'Equipo y estaciones'}
            title="Tu equipo"
            description={`${activos} activo${activos !== 1 ? 's' : ''} de ${empleados.length} integrantes. Tus colaboradores entran gratis bajo el plan del local.`}
            actions={
              <div className="flex items-center gap-2">
                <Button onClick={openInvite} className="gap-2 px-3.5 sm:px-4">
                  <MessageCircle className="w-4 h-4" />
                  <span>Invitar por WhatsApp</span>
                </Button>
                <Button onClick={openCreate} variant="outline" className="gap-2 px-3 sm:px-3.5">
                  <Plus className="w-4 h-4" />
                  <span className="hidden sm:inline">Crear manual</span>
                </Button>
              </div>
            }
          />

          {/* Invitaciones pendientes */}
          {pendingInvites.length > 0 && (
            <Card className="surface-panel space-y-3 border-primary/30 p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-primary">
                  Invitaciones pendientes ({pendingInvites.length})
                </p>
                <span className="text-[11px] text-muted-foreground">Vigencia 72h</span>
              </div>
              <div className="space-y-2">
                {pendingInvites.map((inv) => {
                  const formatted = formatShortInviteCode(inv.codigoCorto);
                  return (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-secondary/35 px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-foreground">{inv.nombreSugerido}</p>
                        <p className="text-muted-foreground">
                          Código: <span className="font-mono text-sm font-black tracking-wider text-primary">{formatted}</span> · {inv.rol === 'ADMIN' ? 'Admin' : 'Colaborador'}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 px-2.5 text-xs"
                          onClick={async () => {
                            await shareOrCopy({
                              title: `Código de acceso a ${negocio?.nombre || 'NovaCita'}`,
                              text: `Descarga NovaCita, toca "Unirme a una barbería" y pon el código: ${formatted}`,
                            });
                            toast.success(`Código ${formatted} copiado`);
                          }}
                        >
                          <Copy className="size-3" />
                          <span>Copiar</span>
                        </Button>
                        <Button size="sm" variant="ghost" className="h-8 text-xs text-destructive" onClick={() => handleRevokeInvite(inv.id)}>
                          Cancelar
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {/* Vista Móvil (Tarjetas) */}
          <div className="md:hidden space-y-3">
            {isLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <Card key={i} className="p-4 border-border/50"><div className="skeleton h-16 w-full rounded-lg" /></Card>
              ))
            ) : empleados.length === 0 ? (
              <Card className="p-8 text-center text-muted-foreground text-sm border-border/50">
                <UserRound className="w-8 h-8 mx-auto mb-2 opacity-20" />
                No hay colaboradores registrados
              </Card>
            ) : (
              empleados.map((emp) => (
                <Card key={emp.id} className={cn('surface-panel p-4 space-y-3', !emp.activo && 'opacity-60')}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar nombre={emp.nombre} />
                      <div className="min-w-0">
                        <h3 className="font-bold text-foreground text-sm truncate">{emp.nombre}</h3>
                        <p className="text-xs text-muted-foreground truncate">{emp.correo}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => toggleActivo(emp)}
                      className={cn(
                        'px-2.5 py-1 rounded-full text-[10px] font-bold uppercase transition-all shrink-0 min-h-[30px]',
                        emp.activo
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-red-500/10 text-red-500',
                      )}
                    >
                      {emp.activo ? 'Activo' : 'Inactivo'}
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-xs border-t border-border/30 pt-2.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-full text-[10px] font-bold uppercase',
                          emp.rol === 'ADMIN'
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            : emp.rol === 'TECH_SUPPORT'
                              ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400'
                              : 'bg-secondary text-muted-foreground',
                        )}
                      >
                        {emp.rol === 'ADMIN' ? 'Admin' : emp.rol === 'TECH_SUPPORT' ? 'Soporte' : 'Colaborador'}
                      </span>
                      <span className="text-muted-foreground text-[11px] truncate max-w-[120px]">
                        {emp.especialidad || 'General'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" className="h-9 w-9 p-0 text-muted-foreground" onClick={() => openEdit(emp)} title="Editar">
                        <Edit className="w-4 h-4" />
                      </Button>
                      <Button variant="ghost" size="sm" className="h-9 w-9 p-0 text-amber-500" onClick={() => router.push(`/empleados/${emp.id}/horarios`)} title="Horarios">
                        <Clock className="w-4 h-4" />
                      </Button>
                      {(user?.rol === 'ADMIN' || user?.rol === 'TECH_SUPPORT') && (
                        <Button variant="ghost" size="sm" className="h-9 w-9 p-0 text-red-500" onClick={() => handleEliminarEmpleado(emp)} title="Eliminar">
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              ))
            )}
          </div>

          {/* Vista Escritorio (Tabla) */}
          <Card className="hidden md:block border-border/50 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-secondary/70 border-b border-border/50">
                  <tr>
                    {['Colaborador', 'Correo', 'Especialidad', 'Rol', 'Estado', 'Acciones'].map((h) => (
                      <th key={h} className="px-5 py-3.5 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    Array.from({ length: 3 }).map((_, i) => (
                      <tr key={i}><td colSpan={6} className="px-5 py-4"><div className="skeleton h-8 w-full rounded-lg" /></td></tr>
                    ))
                  ) : empleados.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-12 text-center text-muted-foreground text-sm">
                        <UserRound className="w-8 h-8 mx-auto mb-2 opacity-20" />
                        No hay colaboradores registrados
                      </td>
                    </tr>
                  ) : (
                    empleados.map((emp) => (
                      <tr key={emp.id} className={cn('border-b border-border/40 hover:bg-secondary/20 transition-colors', !emp.activo && 'opacity-60')}>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <Avatar nombre={emp.nombre} />
                            <span className="font-medium text-foreground">{emp.nombre}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-muted-foreground">{emp.correo}</td>
                        <td className="px-5 py-3.5 text-muted-foreground">{emp.especialidad || 'General'}</td>
                        <td className="px-5 py-3.5">
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-full text-[10px] font-bold uppercase',
                              emp.rol === 'ADMIN'
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : emp.rol === 'TECH_SUPPORT'
                                  ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400'
                                  : 'bg-secondary text-muted-foreground',
                            )}
                          >
                            {emp.rol === 'ADMIN' ? 'Admin' : emp.rol === 'TECH_SUPPORT' ? 'Soporte Técnico' : 'Colaborador'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <button
                            onClick={() => toggleActivo(emp)}
                            className={cn(
                              'px-2.5 py-1 rounded-full text-[10px] font-bold uppercase transition-all',
                              emp.activo
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25'
                                : 'bg-red-500/10 text-red-500 hover:bg-red-500/20',
                            )}
                          >
                            {emp.activo ? 'Activo' : 'Inactivo'}
                          </button>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-secondary" onClick={() => openEdit(emp)} title="Editar">
                              <Edit className="w-3.5 h-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-amber-500 hover:text-amber-400 hover:bg-amber-500/10" onClick={() => router.push(`/empleados/${emp.id}/horarios`)} title="Horarios">
                              <Clock className="w-3.5 h-3.5" />
                            </Button>
                            {(user?.rol === 'ADMIN' || user?.rol === 'TECH_SUPPORT') && (
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:text-red-400 hover:bg-red-500/10" onClick={() => handleEliminarEmpleado(emp)} title="Eliminar">
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </main>

      {/* Modal Invitar por WhatsApp */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4">
          <Card className="relative w-full max-w-md rounded-b-none rounded-t-2xl border-border/50 p-5 pb-safe shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="mb-4 flex items-center justify-between border-b border-border/40 pb-3">
              <div className="flex items-center gap-2">
                <UserPlus className="size-5 text-primary" />
                <h2 className="text-lg font-bold text-foreground">Invitar por WhatsApp</h2>
              </div>
              <button type="button" onClick={() => setShowInviteModal(false)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary">
                <X className="size-5" />
              </button>
            </div>

            {!createdInvite ? (
              <form onSubmit={handleCreateInvite} className="space-y-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Solo escribe su nombre. Le enviaremos un enlace único para que cree su contraseña y entre directo a la agenda de <strong>{negocio?.nombre || 'tu local'}</strong>.
                </p>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Nombre del barbero / colaborador *
                  </label>
                  <Input
                    value={inviteForm.nombreSugerido}
                    onChange={(e) => setInviteForm({ ...inviteForm, nombreSugerido: e.target.value })}
                    placeholder="Ej. Andrey Gómez"
                    required
                    className="h-11"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      WhatsApp (opcional)
                    </label>
                    <Input
                      value={inviteForm.telefono}
                      onChange={(e) => setInviteForm({ ...inviteForm, telefono: e.target.value })}
                      placeholder="8888-7777"
                      inputMode="tel"
                      className="h-11"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Rol en el local
                    </label>
                    <select
                      value={inviteForm.rol}
                      onChange={(e) => setInviteForm({ ...inviteForm, rol: e.target.value as 'EMPLEADO' | 'ADMIN' })}
                      className="h-11 w-full rounded-lg border border-border bg-background px-3 text-sm"
                    >
                      <option value="EMPLEADO">Colaborador (su agenda)</option>
                      <option value="ADMIN">Administrador (todo el local)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Especialidad (opcional)
                  </label>
                  <Input
                    value={inviteForm.especialidad}
                    onChange={(e) => setInviteForm({ ...inviteForm, especialidad: e.target.value })}
                    placeholder="Ej. Cortes fade y barba"
                    className="h-11"
                  />
                </div>

                <Button type="submit" disabled={creatingInvite} className="h-12 w-full gap-2 text-base font-bold">
                  <Link2 className="size-4" />
                  <span>{creatingInvite ? 'Generando enlace...' : 'Generar enlace de invitación'}</span>
                </Button>
              </form>
            ) : (
              <div className="space-y-4 text-center max-h-[75dvh] overflow-y-auto pr-1 custom-scrollbar">
                {/* Código gigante para dictar en la barbería */}
                <div className="rounded-2xl border border-primary/30 bg-primary/8 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-primary">
                    Código para {createdInvite.nombreSugerido}
                  </p>
                  <p className="mt-1.5 font-mono text-3xl font-black tracking-[0.2em] text-foreground">
                    {formatShortInviteCode(createdInvite.codigoCorto)}
                  </p>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Dile que descargue NovaCita, toque <strong>&ldquo;Unirme a una barbería&rdquo;</strong> y escriba este código.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-3 h-9 gap-1.5 bg-card text-xs font-bold"
                    onClick={async () => {
                      const codeFormatted = formatShortInviteCode(createdInvite.codigoCorto);
                      await navigator.clipboard.writeText(codeFormatted).catch(() => {});
                      setCopiedCode(true);
                      toast.success(`Código ${codeFormatted} copiado`);
                      setTimeout(() => setCopiedCode(false), 2000);
                    }}
                  >
                    {copiedCode ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                    <span>{copiedCode ? 'Código copiado' : 'Copiar código'}</span>
                  </Button>
                </div>

                {/* Botón principal: WhatsApp */}
                <Button
                  type="button"
                  onClick={() => openExternalAppUrl(createdInvite.whatsappUrl)}
                  className="h-12 w-full gap-2 bg-[#25D366] text-base font-bold text-white hover:bg-[#1ebe5a]"
                >
                  <MessageCircle className="size-5" />
                  <span>Enviar por WhatsApp (código + app)</span>
                </Button>

                {/* QR escaneable ahí mismo en el local */}
                {inviteQrDataUrl && (
                  <div className="rounded-2xl border border-border/70 bg-card p-3.5">
                    <div className="mb-2 flex items-center justify-center gap-1.5 text-xs font-bold text-muted-foreground">
                      <QrCode className="size-3.5 text-primary" />
                      <span>O que escanee este QR con su cámara</span>
                    </div>
                    <img
                      src={inviteQrDataUrl}
                      alt={`Código QR de invitación para ${createdInvite.nombreSugerido}`}
                      className="mx-auto size-44 rounded-xl border border-border/60 bg-white p-2"
                    />
                  </div>
                )}

                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    const res = await shareOrCopy({
                      title: `Invitación a ${negocio?.nombre || 'NovaCita'}`,
                      text: `Únete a ${negocio?.nombre || 'nuestro local'} en NovaCita con el código ${formatShortInviteCode(createdInvite.codigoCorto)}:`,
                      url: createdInvite.inviteUrl,
                    });
                    toast.success(res === 'copied' ? 'Enlace copiado al portapapeles' : 'Enlace compartido');
                  }}
                  className="h-11 w-full gap-2"
                >
                  <Copy className="size-4" />
                  <span>Copiar o compartir enlace directo</span>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setCreatedInvite(null);
                    setInviteForm(emptyInviteForm);
                  }}
                  className="w-full text-xs"
                >
                  Invitar a otra persona
                </Button>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Modal Crear / Editar Manual */}
      {showModal && (
        <div className="fixed inset-0 bg-black/75 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <Card className="w-full max-w-lg p-4 sm:p-6 relative max-h-[92vh] sm:max-h-[90vh] flex flex-col border-border/50 shadow-2xl rounded-t-2xl sm:rounded-2xl rounded-b-none sm:rounded-b-2xl pb-safe">
            <div className="flex items-center justify-between pb-3 mb-2 border-b border-border/40 shrink-0">
              <h2 className="text-lg font-bold text-foreground">{editingId ? 'Editar Colaborador' : 'Crear Colaborador'}</h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                aria-label="Cerrar modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto flex-1 custom-scrollbar pr-1">
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide block mb-1.5">Nombre completo *</label>
                <Input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} required placeholder="Juan Pérez" />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide block mb-1.5">Correo electrónico *</label>
                <Input type="email" value={form.correo} onChange={(e) => setForm({ ...form, correo: e.target.value })} required placeholder="juan@mibarberia.com" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide block mb-1.5">Teléfono</label>
                  <Input value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} placeholder="8888-0000" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide block mb-1.5">
                    Contraseña {editingId ? '(vacío = no cambiar)' : '*'}
                  </label>
                  <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required={!editingId} />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide block mb-1.5">Especialidad</label>
                  <Input value={form.especialidad} onChange={(e) => setForm({ ...form, especialidad: e.target.value })} placeholder="Cortes, Barba..." />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide block mb-1.5">Rol</label>
                  <select
                    value={form.rol}
                    onChange={(e) => setForm({ ...form, rol: e.target.value })}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value="EMPLEADO">Colaborador</option>
                    <option value="ADMIN">Administrador</option>
                    {user?.rol === 'TECH_SUPPORT' && <option value="TECH_SUPPORT">Soporte Técnico</option>}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide block mb-1.5">Título para cliente en recordatorios</label>
                <Input value={form.tituloCliente} onChange={(e) => setForm({ ...form, tituloCliente: e.target.value })} placeholder="Ej: Barbero asignado para su cita" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border/30 shrink-0">
                <Button type="button" variant="outline" onClick={() => setShowModal(false)}>Cancelar</Button>
                <Button type="submit" disabled={saving}>
                  {saving ? 'Guardando...' : editingId ? 'Actualizar' : 'Crear'}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Modal Confirmar Eliminación de Colaborador */}
      {employeeToDelete && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/65 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-employee-title"
        >
          <Card className="w-full max-w-md rounded-b-none rounded-t-3xl border-border/60 p-5 pb-safe shadow-2xl sm:rounded-2xl sm:p-6">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <AlertTriangle className="size-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="delete-employee-title" className="text-base font-bold text-foreground">
                  ¿Eliminar a {employeeToDelete.nombre}?
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Se borrarán sus citas, horarios y acceso al sistema. Los clientes del local se conservarán. Esta acción no se puede deshacer.
                </p>
              </div>
            </div>
            <div className="mt-5 flex gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={deletingEmployee}
                onClick={() => setEmployeeToDelete(null)}
                className="h-11 flex-1"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={deletingEmployee}
                onClick={confirmEliminarEmpleado}
                className="h-11 flex-1 font-bold"
              >
                {deletingEmployee ? 'Eliminando...' : 'Sí, eliminar'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      <UpgradePromptModal
        open={upgradeModal.open}
        onClose={() => setUpgradeModal({ open: false })}
        title="Agrega a todo tu equipo con Plan Pro"
        message={upgradeModal.message}
      />
    </div>
  );
}

export default function Empleados() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">Cargando equipo...</div>}>
      <EmpleadosContent />
    </Suspense>
  );
}
