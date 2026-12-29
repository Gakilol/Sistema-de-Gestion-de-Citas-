'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  BarChart3,
  Calendar,
  CalendarClock,
  ChevronRight,
  Crown,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Scissors,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Tag,
  UserRound,
  Users,
  UserX,
  Accessibility,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import { PushNotificationsToggle } from '@/components/mobile/PushNotificationsToggle';
import { clearMobileTokens, getMobileTokens } from '@/lib/platform/secure-storage';
import { BRAND } from '@/lib/brand';
import { cn } from '@/lib/utils';

interface MenuItem {
  title: string;
  href: string;
  icon: React.ElementType;
  roles: string[];
  badge?: string;
}

interface MenuGroup {
  label: string;
  items: MenuItem[];
}

const menuGroups: MenuGroup[] = [
  {
    label: 'Día a día',
    items: [
      { title: 'Agenda', href: '/citas', icon: Calendar, roles: ['ADMIN', 'EMPLEADO', 'TECH_SUPPORT'] },
      { title: 'Inicio', href: '/dashboard', icon: LayoutDashboard, roles: ['ADMIN', 'EMPLEADO', 'TECH_SUPPORT'] },
      { title: 'Clientes', href: '/clientes', icon: Users, roles: ['ADMIN', 'EMPLEADO', 'TECH_SUPPORT'] },
      { title: 'Asistente IA', href: '/asistente', icon: Sparkles, roles: ['ADMIN', 'EMPLEADO', 'TECH_SUPPORT'] },
      { title: 'Modo recepción', href: '/recepcion', icon: Accessibility, roles: ['ADMIN', 'EMPLEADO'] },
    ],
  },
  {
    label: 'Mi local',
    items: [
      { title: 'Personal e invitaciones', href: '/empleados', icon: UserRound, roles: ['ADMIN', 'TECH_SUPPORT'] },
      { title: 'Servicios', href: '/servicios', icon: Scissors, roles: ['ADMIN', 'TECH_SUPPORT'] },
      { title: 'Categorías', href: '/categorias', icon: Tag, roles: ['ADMIN', 'TECH_SUPPORT'] },
      { title: 'Reportes', href: '/reportes', icon: BarChart3, roles: ['ADMIN', 'TECH_SUPPORT'] },
      { title: 'Clientes inactivos', href: '/clientes-inactivos', icon: UserX, roles: ['ADMIN', 'EMPLEADO', 'TECH_SUPPORT'] },
      { title: 'Mi Plan Pro', href: '/planes', icon: Crown, roles: ['ADMIN', 'EMPLEADO', 'TECH_SUPPORT'] },
      { title: 'Instalar App', href: '/descargar', icon: Smartphone, roles: ['ADMIN', 'EMPLEADO', 'TECH_SUPPORT'] },
      { title: 'Configuración', href: '/configuracion', icon: Settings, roles: ['ADMIN', 'EMPLEADO', 'TECH_SUPPORT'] },
      { title: 'Auditoría', href: '/auditoria', icon: ShieldCheck, roles: ['ADMIN', 'TECH_SUPPORT'] },
    ],
  },
];

const pageNames: Record<string, string> = {
  '/dashboard': 'Inicio',
  '/recepcion': 'Modo recepción',
  '/citas': 'Agenda',
  '/asistente': 'Asistente IA',
  '/clientes': 'Clientes',
  '/clientes-inactivos': 'Clientes inactivos',
  '/servicios': 'Servicios',
  '/categorias': 'Categorías',
  '/empleados': 'Personal',
  '/reportes': 'Reportes',
  '/planes': 'Mi Plan',
  '/descargar': 'Instalar App',
  '/configuracion': 'Configuración',
  '/auditoria': 'Auditoría',
};

const roleLabels: Record<string, string> = {
  ADMIN: 'Dueño / Admin',
  EMPLEADO: 'Colaborador',
  TECH_SUPPORT: 'Soporte técnico',
};

function isCurrentPath(pathname: string, href: string) {
  return pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));
}

function getPageName(pathname: string, fallbackName: string) {
  const route = Object.keys(pageNames)
    .sort((a, b) => b.length - a.length)
    .find((href) => isCurrentPath(pathname, href));

  return route ? pageNames[route] : fallbackName;
}

function BrandMark({ compact = false, title, subtitle }: { compact?: boolean; title: string; subtitle: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="relative flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-primary/25 bg-primary/10 text-primary">
        <CalendarClock className="size-[18px]" strokeWidth={1.8} />
        <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full border-2 border-sidebar bg-primary" />
      </span>
      {!compact && (
        <span className="min-w-0">
          <span className="block truncate text-[18px] font-black leading-none tracking-[-0.04em] text-sidebar-foreground">
            {title}
          </span>
          <span className="mt-1 block truncate text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            {subtitle}
          </span>
        </span>
      )}
    </div>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const isDark = mounted && theme === 'dark';
  const nextTheme = isDark ? 'light' : 'dark';
  const Icon = isDark ? Moon : Sun;

  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme)}
      aria-label={mounted ? `Tema ${isDark ? 'Oscuro' : 'Claro'}. Cambiar a ${isDark ? 'Claro' : 'Oscuro'}` : 'Cambiar tema'}
      className="group flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-sm font-semibold text-muted-foreground transition-[background-color,color,transform] duration-150 hover:bg-sidebar-accent hover:text-sidebar-foreground active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-sidebar-ring/45"
    >
      <Icon className="size-4" strokeWidth={1.8} />
      <span className="flex-1 text-left">Tema {isDark ? 'oscuro' : 'claro'}</span>
      <ChevronRight className="size-3.5 opacity-45" />
    </button>
  );
}

function UserCard({ nombre, rol, planLabel }: { nombre: string; rol: string; planLabel: string }) {
  const initials = nombre
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  return (
    <Link
      href="/configuracion"
      className="group mx-3 flex items-center gap-3 rounded-xl border border-sidebar-border/70 bg-card/55 p-2.5 transition-[background-color,border-color,transform] duration-150 hover:border-primary/20 hover:bg-card active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-sidebar-ring/45"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-primary/12 text-xs font-extrabold text-primary">
        {initials || <UserRound className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-bold leading-tight text-sidebar-foreground">{nombre}</span>
        <span className="mt-1 block truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          {roleLabels[rol] ?? rol} · {planLabel}
        </span>
      </span>
      <ChevronRight className="size-3.5 text-muted-foreground/60 transition-transform duration-150 group-hover:translate-x-0.5" />
    </Link>
  );
}

function SidebarContent({ onClose }: { onClose?: () => void }) {
  const pathname = usePathname();
  const { user, negocio, suscripcion } = useAuth();

  const businessTitle = negocio?.nombre || BRAND.appName;
  const businessSub = negocio?.subtitulo || 'NovaCita';
  const planCode = suscripcion?.entitlements?.effectivePlan || 'FREE';
  const planLabel =
    planCode === 'FOUNDER'
      ? 'Fundador'
      : planCode === 'PRO_ANUAL'
        ? 'Pro Anual'
        : planCode === 'PRO_MENSUAL'
          ? 'Pro Mensual'
          : 'Gratis';

  const handleLogout = async () => {
    try {
      const tokens = await getMobileTokens();
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rememberToken: tokens.rememberToken || undefined }),
      });
    } finally {
      await clearMobileTokens();
      window.location.href = '/login';
    }
  };

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-20 shrink-0 items-center justify-between px-5">
        <Link href="/citas" onClick={onClose} aria-label={`Ir a la agenda de ${businessTitle}`}>
          <BrandMark title={businessTitle} subtitle={businessSub} />
        </Link>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú"
            className="flex size-10 items-center justify-center rounded-[10px] text-muted-foreground transition-[background-color,color,transform] duration-150 hover:bg-sidebar-accent hover:text-sidebar-foreground active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-sidebar-ring/45"
          >
            <X className="size-5" />
          </button>
        )}
      </div>

      <nav aria-label="Navegación principal" className="flex-1 overflow-y-auto px-3 pb-3 pt-2">
        {menuGroups.map((group) => {
          const visibleItems = group.items.filter((item) => item.roles.includes(user?.rol ?? 'EMPLEADO'));
          if (visibleItems.length === 0) return null;

          return (
            <section key={group.label} aria-labelledby={`nav-${group.label}`} className="mb-5">
              <h2 id={`nav-${group.label}`} className="mb-2 px-3 text-xs font-bold text-muted-foreground/75">
                {group.label}
              </h2>
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const active = isCurrentPath(pathname, item.href);
                  const isPlanItem = item.href === '/planes';
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onClose}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'group relative flex h-12 items-center gap-3 rounded-xl px-3 text-[15px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-sidebar-ring/45',
                        active
                          ? 'bg-sidebar-accent text-sidebar-foreground'
                          : 'text-muted-foreground hover:bg-sidebar-accent/65 hover:text-sidebar-foreground',
                      )}
                    >
                      {active && (
                        <span aria-hidden="true" className="absolute inset-y-2 left-0 w-px bg-primary">
                          <span className="absolute left-1/2 top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-sidebar" />
                        </span>
                      )}
                      <item.icon
                        className={cn('size-[17px] shrink-0', active || isPlanItem ? 'text-primary' : 'text-muted-foreground/80 group-hover:text-sidebar-foreground')}
                        strokeWidth={active ? 2 : 1.7}
                      />
                      <span className="flex-1 truncate">{item.title}</span>
                      {isPlanItem && (
                        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-extrabold text-primary">
                          {planLabel}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}

        <div className="px-2 pb-2">
          <PushNotificationsToggle />
        </div>
      </nav>

      <div className="shrink-0 border-t border-sidebar-border/70 px-3 pb-3 pt-2.5">
        {user && (
          <div className="-mx-3 mb-2">
            <UserCard nombre={user.nombre} rol={user.rol} planLabel={planLabel} />
          </div>
        )}
        <ThemeToggle />
        <button
          type="button"
          onClick={handleLogout}
          className="group flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-sm font-semibold text-muted-foreground transition-[background-color,color,transform] duration-150 hover:bg-destructive/8 hover:text-destructive active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-destructive/35"
        >
          <LogOut className="size-4" strokeWidth={1.8} />
          <span>Cerrar sesión</span>
        </button>
        <p className="px-3 pt-2 text-[9px] font-semibold tracking-[0.08em] text-muted-foreground/45">
          {BRAND.appName} v{BRAND.version}
        </p>
      </div>
    </div>
  );
}

function MobileHeader({ onOpen }: { onOpen: () => void }) {
  const pathname = usePathname();
  const { negocio } = useAuth();
  const businessName = negocio?.nombre || BRAND.appName;

  return (
    <header
      data-agenda-header={pathname === '/citas' ? true : undefined}
      className="pt-safe fixed inset-x-0 top-0 z-40 flex h-16 items-center gap-3 border-b border-sidebar-border/70 bg-sidebar/94 px-3 backdrop-blur-xl lg:hidden"
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label="Abrir menú de navegación"
        className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-[background-color,color,transform] duration-150 hover:bg-sidebar-accent hover:text-sidebar-foreground active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-sidebar-ring/45"
      >
        <Menu className="size-5" strokeWidth={1.8} />
      </button>
      <div className="min-w-0 flex-1">
        {pathname !== '/citas' && (
          <span className="block truncate text-[10px] font-bold uppercase tracking-[0.15em] text-primary">
            {businessName}
          </span>
        )}
        {pathname === '/citas' ? (
          <h1 className="truncate text-center text-lg font-extrabold">{businessName}</h1>
        ) : (
          <span className="block truncate text-sm font-bold text-sidebar-foreground">
            {getPageName(pathname, businessName)}
          </span>
        )}
      </div>
      <Link
        href="/planes"
        aria-label="Ver plan del local"
        className="flex size-11 items-center justify-center rounded-xl text-primary transition-[background-color,color,transform] duration-150 hover:bg-sidebar-accent active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-sidebar-ring/45"
      >
        <Crown className="size-5" strokeWidth={1.8} />
      </Link>
    </header>
  );
}

function MobileBottomNav({ onOpen }: { onOpen: () => void }) {
  const pathname = usePathname();
  const items = [
    { title: 'Agenda', href: '/citas', icon: Calendar },
    { title: 'Clientes', href: '/clientes', icon: Users },
    { title: 'Asistente', href: '/asistente', icon: Sparkles },
  ];

  return (
    <nav
      data-mobile-bottom-nav
      aria-label="Navegación rápida"
      className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-sidebar-border/75 bg-sidebar/96 px-2 backdrop-blur-xl md:hidden"
    >
      <div className="grid h-[4.5rem] grid-cols-4">
        {items.map((item) => {
          const active = isCurrentPath(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex min-w-0 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-[background-color,color,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring/45',
                active ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              {active && (
                <span aria-hidden="true" className="absolute inset-x-4 top-0 h-px bg-primary">
                  <span className="absolute left-1/2 top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-sidebar" />
                </span>
              )}
              <item.icon className="size-[21px]" strokeWidth={active ? 2.1 : 1.7} />
              <span className="truncate">{item.title}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={onOpen}
          aria-label="Abrir todos los módulos"
          className="flex min-w-0 flex-col items-center justify-center gap-1 text-[11px] font-semibold text-muted-foreground transition-[background-color,color,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring/45"
        >
          <Menu className="size-[21px]" strokeWidth={1.7} />
          <span>Más</span>
        </button>
      </div>
    </nav>
  );
}

export function AdminSidebar() {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onOpenMobileMenu = () => setMobileOpen(true);
    window.addEventListener('novacita:open-mobile-menu', onOpenMobileMenu);
    return () => window.removeEventListener('novacita:open-mobile-menu', onOpenMobileMenu);
  }, []);

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileOpen]);

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-[18rem] shrink-0 overflow-hidden border-r border-sidebar-border/70 bg-sidebar lg:flex">
        <SidebarContent />
      </aside>

      <MobileHeader onOpen={() => setMobileOpen(true)} />
      <MobileBottomNav onOpen={() => setMobileOpen(true)} />

      {mobileOpen && (
        <>
          <button
            type="button"
            aria-label="Cerrar menú"
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] animate-in fade-in duration-150 lg:hidden"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="pb-safe pt-safe fixed inset-y-0 left-0 z-50 w-72 overflow-hidden border-r border-sidebar-border bg-sidebar shadow-2xl animate-in slide-in-from-left duration-200 lg:hidden">
            <SidebarContent onClose={() => setMobileOpen(false)} />
          </aside>
        </>
      )}
    </>
  );
}
