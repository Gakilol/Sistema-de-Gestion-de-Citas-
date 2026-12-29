import { describe, expect, test } from 'vitest';
import { NextRequest } from 'next/server';
import {
  FOUNDER_NEGOCIO_ID,
  generateBusinessSlug,
} from '@/lib/tenant/constants';
import {
  getScopedAppointmentWhere,
  getUserContext,
} from '@/lib/auth-helpers';
import { signToken, verifyJwtSync, verifyToken } from '@/lib/jwt';

describe('Multi-tenant isolation & JWT tenant context', () => {
  const prevSecret = process.env.JWT_SECRET;

  test('generateBusinessSlug normalizes accents, spaces, and punctuation', () => {
    expect(generateBusinessSlug('Barbería El Rey — San José!')).toBe('barberia-el-rey-san-jose');
    expect(generateBusinessSlug('  Salón & Spa Ñandú  ')).toBe('salon-spa-nandu');
    expect(generateBusinessSlug('!!!')).toBe('mi-negocio');
  });

  test('signToken and verifyToken preserve negocioId for non-founder tenants', async () => {
    process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
    try {
      const tenantB = '22222222-2222-4222-8222-222222222222';
      const token = await signToken({
        id: 'emp-b-1',
        email: 'jefe@barberiab.cr',
        rol: 'ADMIN',
        negocioId: tenantB,
      });

      const verified = await verifyToken(token);
      expect(verified?.negocioId).toBe(tenantB);

      const syncVerified = verifyJwtSync(token);
      expect(syncVerified?.negocioId).toBe(tenantB);
    } finally {
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;
    }
  });

  test('getUserContext reads x-negocio-id injected by proxy and defaults legacy JWT without negocioId to founder', async () => {
    process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
    try {
      const tenantB = '33333333-3333-4333-8333-333333333333';
      const reqWithHeaders = new NextRequest('https://novacita.test/api/citas', {
        headers: {
          'x-user-id': 'emp-b-1',
          'x-user-role': 'ADMIN',
          'x-user-email': 'jefe@barberiab.cr',
          'x-negocio-id': tenantB,
        },
      });
      expect(getUserContext(reqWithHeaders)).toEqual({
        userId: 'emp-b-1',
        userRole: 'ADMIN',
        userEmail: 'jefe@barberiab.cr',
        negocioId: tenantB,
      });

      // Legacy JWT issued before multi-tenant migration
      const legacyToken = await signToken({
        id: 'emp-legacy',
        email: 'legacy@hairstyle.cr',
        rol: 'ADMIN',
      });
      const reqLegacy = new NextRequest('https://novacita.test/api/citas', {
        headers: { cookie: `access_token=${legacyToken}` },
      });
      expect(getUserContext(reqLegacy).negocioId).toBe(FOUNDER_NEGOCIO_ID);
    } finally {
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;
    }
  });

  test('getScopedAppointmentWhere enforces negocioId isolation across ADMIN and EMPLEADO', () => {
    const tenantB = '44444444-4444-4444-8444-444444444444';

    expect(getScopedAppointmentWhere('emp-1', 'ADMIN', 'all', null, tenantB)).toEqual({
      negocioId: tenantB,
    });

    expect(getScopedAppointmentWhere('emp-1', 'EMPLEADO', 'all', 'emp-2', tenantB)).toEqual({
      negocioId: tenantB,
      empleado_id: 'emp-1',
    });

    expect(getScopedAppointmentWhere('emp-1', 'ADMIN', 'all', 'emp-2', tenantB)).toEqual({
      negocioId: tenantB,
      empleado_id: 'emp-2',
    });
  });
});
