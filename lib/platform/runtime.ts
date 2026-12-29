export type ClientOS = 'ios' | 'android' | 'desktop';

export interface ClientRuntimeInfo {
  os: ClientOS;
  isStandalone: boolean;
  isCapacitorNative: boolean;
  platformHeader: string;
}

export function detectClientRuntime(input?: {
  userAgent?: string;
  isStandalone?: boolean;
  isCapacitorNative?: boolean;
}): ClientRuntimeInfo {
  const ua =
    input?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');

  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const os: ClientOS = isIos ? 'ios' : isAndroid ? 'android' : 'desktop';

  const isCapacitorNative =
    input?.isCapacitorNative ??
    (typeof window !== 'undefined' &&
      Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()));

  const isStandalone =
    input?.isStandalone ??
    (isCapacitorNative ||
      (typeof window !== 'undefined' &&
        (window.matchMedia?.('(display-mode: standalone)').matches ||
          Boolean((window.navigator as unknown as { standalone?: boolean }).standalone))));

  const platformHeader = isCapacitorNative
    ? `capacitor-${os}`
    : isStandalone
      ? `pwa-${os}`
      : `web-${os}`;

  return {
    os,
    isStandalone,
    isCapacitorNative,
    platformHeader,
  };
}

export function buildMobileAuthHeaders(
  accessToken: string | null | undefined,
  platformHeader?: string,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  if (platformHeader) {
    headers['X-Client-Platform'] = platformHeader;
  }
  return headers;
}

export function resolveApiUrl(path: string, apiBaseUrl?: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = (apiBaseUrl ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!base) return path;
  return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
}
