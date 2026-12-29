'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { authFetch } from '@/lib/api-client';
import type { BusinessSubscriptionOverview } from '@/lib/subscriptions/entitlements';

export type AuthUser = {
  id: string;
  negocioId?: string;
  nombre: string;
  email: string;
  rol: string;
  telefono?: string | null;
  especialidad?: string | null;
};

export type AuthBusiness = {
  id: string;
  slug: string;
  nombre: string;
  subtitulo?: string | null;
  tipoNegocio?: string;
  telefonoWhatsapp?: string | null;
  zonaHoraria?: string;
  esFundador?: boolean;
};

type AuthContextType = {
  user: AuthUser | null;
  negocio: AuthBusiness | null;
  suscripcion: BusinessSubscriptionOverview | null;
  isLoading: boolean;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  user: null,
  negocio: null,
  suscripcion: null,
  isLoading: true,
  refreshUser: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [negocio, setNegocio] = useState<AuthBusiness | null>(null);
  const [suscripcion, setSuscripcion] = useState<BusinessSubscriptionOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchUser = async () => {
    try {
      const res = await authFetch('/api/auth/me', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setUser(data.usuario ?? null);
        setNegocio(data.negocio ?? null);
        setSuscripcion(data.suscripcion ?? null);
      } else {
        setUser(null);
        setNegocio(null);
        setSuscripcion(null);
      }
    } catch (error) {
      console.error('Error fetching user:', error);
      setUser(null);
      setNegocio(null);
      setSuscripcion(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchUser();
  }, []);

  return (
    <AuthContext.Provider value={{ user, negocio, suscripcion, isLoading, refreshUser: fetchUser }}>
      {children}
    </AuthContext.Provider>
  );
}
