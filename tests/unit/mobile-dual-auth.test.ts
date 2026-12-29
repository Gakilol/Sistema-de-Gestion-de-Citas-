import { describe, expect, test } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '@/proxy';
import { signToken } from '@/lib/jwt';
import { extractRequestToken } from '@/lib/auth-helpers';

describe('Dual Auth (Cookie + Bearer JWT) & Mobile CORS in proxy.ts', () => {
  const prevSecret = process.env.JWT_SECRET;

  test('extractRequestToken prefers Authorization Bearer over cookie', () => {
    const req = new NextRequest('https://novacita.test/api/citas', {
      headers: {
        authorization: 'Bearer mobile-token-123',
        cookie: 'access_token=cookie-token-456',
      },
    });
    expect(extractRequestToken(req)).toBe('mobile-token-123');
  });

  test('allows CORS preflight from Capacitor origins and rejects untrusted origins', async () => {
    const capReq = new NextRequest('https://novacita.test/api/citas', {
      method: 'OPTIONS',
      headers: { origin: 'capacitor://localhost' },
    });
    const capRes = await proxy(capReq);
    expect(capRes.status).toBe(204);
    expect(capRes.headers.get('Access-Control-Allow-Origin')).toBe('capacitor://localhost');

    const evilReq = new NextRequest('https://novacita.test/api/citas', {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example' },
    });
    const evilRes = await proxy(evilReq);
    expect(evilRes.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  test('accepts Bearer JWT in proxy and blocks spoofed x-negocio-id / x-user-* headers', async () => {
    process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
    try {
      const realTenant = '55555555-5555-4555-8555-555555555555';
      const spoofedTenant = '99999999-9999-4999-8999-999999999999';
      const token = await signToken({
        id: 'emp-mobile-1',
        email: 'barbero@local.cr',
        rol: 'EMPLEADO',
        negocioId: realTenant,
      });

      const req = new NextRequest('https://novacita.test/api/citas', {
        headers: {
          authorization: `Bearer ${token}`,
          origin: 'https://localhost',
          'x-user-id': 'spoofed-admin',
          'x-user-role': 'ADMIN',
          'x-negocio-id': spoofedTenant,
        },
      });

      const res = await proxy(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://localhost');
      // NextResponse.next({ request: { headers } }) stores overridden request headers in x-middleware-request-*
      expect(res.headers.get('x-middleware-request-x-user-id')).toBe('emp-mobile-1');
      expect(res.headers.get('x-middleware-request-x-user-role')).toBe('EMPLEADO');
      expect(res.headers.get('x-middleware-request-x-negocio-id')).toBe(realTenant);
    } finally {
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;
    }
  });
});
