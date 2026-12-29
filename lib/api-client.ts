'use client';

import { buildMobileAuthHeaders, detectClientRuntime, resolveApiUrl } from './platform/runtime';
import { clearMobileTokens, getMobileTokens, saveMobileTokens } from './platform/secure-storage';

let sessionRenewal: Promise<boolean> | null = null;

async function renewSession(): Promise<boolean> {
  try {
    const runtime = detectClientRuntime();
    const isMobile = runtime.isCapacitorNative;
    const tokens = isMobile ? await getMobileTokens() : {};

    const refreshResponse = await fetch(resolveApiUrl('/api/auth/refresh'), {
      method: 'POST',
      credentials: isMobile ? 'include' : 'same-origin',
      cache: 'no-store',
      headers: isMobile
        ? { 'Content-Type': 'application/json', 'X-Client-Platform': runtime.platformHeader }
        : undefined,
      body: isMobile && tokens.refreshToken
        ? JSON.stringify({ refreshToken: tokens.refreshToken, clientType: 'mobile' })
        : undefined,
    });

    if (refreshResponse.ok) {
      if (isMobile) {
        const data = await refreshResponse.json().catch(() => null);
        if (data?.accessToken) {
          await saveMobileTokens({ accessToken: data.accessToken });
        }
      }
      return true;
    }

    const autoLoginResponse = await fetch(resolveApiUrl('/api/auth/auto-login'), {
      method: 'POST',
      credentials: isMobile ? 'include' : 'same-origin',
      cache: 'no-store',
      headers: isMobile
        ? { 'Content-Type': 'application/json', 'X-Client-Platform': runtime.platformHeader }
        : undefined,
      body: isMobile && tokens.rememberToken
        ? JSON.stringify({ rememberToken: tokens.rememberToken, clientType: 'mobile' })
        : undefined,
    });

    if (autoLoginResponse.ok) {
      if (isMobile) {
        const data = await autoLoginResponse.json().catch(() => null);
        if (data?.accessToken) {
          await saveMobileTokens({
            accessToken: data.accessToken,
            refreshToken: data.refreshToken,
            rememberToken: data.rememberToken,
          });
        }
      }
      return true;
    }

    if (isMobile) {
      await clearMobileTokens();
    }
    return false;
  } catch {
    return false;
  }
}

function isSessionRenewalRequest(input: RequestInfo | URL): boolean {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  return (
    url.includes('/api/auth/refresh') ||
    url.includes('/api/auth/auto-login') ||
    url.includes('/api/auth/login') ||
    url.includes('/api/auth/logout')
  );
}

/**
 * Ejecuta solicitudes autenticadas (web cookies + Capacitor Bearer) y recupera
 * una sesión vencida una sola vez compartiendo la renovación en curso.
 */
export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const runtime = detectClientRuntime();
  const isMobile = runtime.isCapacitorNative;
  const target = typeof input === 'string' ? resolveApiUrl(input) : input;

  const buildRequestInit = async (): Promise<RequestInit> => {
    if (!isMobile) {
      return {
        ...init,
        credentials: init.credentials ?? 'same-origin',
      };
    }

    const tokens = await getMobileTokens();
    const mergedHeaders = new Headers(init.headers);
    const mobileHeaders = buildMobileAuthHeaders(tokens.accessToken, runtime.platformHeader);
    for (const [k, v] of Object.entries(mobileHeaders)) {
      if (!mergedHeaders.has(k)) mergedHeaders.set(k, v);
    }

    return {
      ...init,
      headers: mergedHeaders,
      credentials: init.credentials ?? 'include',
    };
  };

  const response = await fetch(target, await buildRequestInit());

  if (response.status !== 401 || isSessionRenewalRequest(input)) {
    return response;
  }

  if (!sessionRenewal) {
    sessionRenewal = renewSession().finally(() => {
      sessionRenewal = null;
    });
  }

  const renewed = await sessionRenewal;
  if (!renewed) return response;

  return fetch(target, await buildRequestInit());
}
