'use client';

const ACCESS_KEY = 'novacita_mobile_access_token';
const REFRESH_KEY = 'novacita_mobile_refresh_token';
const REMEMBER_KEY = 'novacita_mobile_remember_token';

interface MobileTokenBundle {
  accessToken?: string | null;
  refreshToken?: string | null;
  rememberToken?: string | null;
}

interface CapacitorPreferencesPlugin {
  get(opts: { key: string }): Promise<{ value: string | null }>;
  set(opts: { key: string; value: string }): Promise<void>;
  remove(opts: { key: string }): Promise<void>;
}

function getCapacitorPreferences(): CapacitorPreferencesPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as {
    Capacitor?: { Plugins?: { Preferences?: CapacitorPreferencesPlugin } };
  }).Capacitor;
  return cap?.Plugins?.Preferences ?? null;
}

async function readItem(key: string): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const prefs = getCapacitorPreferences();
  if (prefs) {
    try {
      const res = await prefs.get({ key });
      return res.value ?? null;
    } catch {
      return null;
    }
  }
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writeItem(key: string, value: string | null | undefined): Promise<void> {
  if (typeof window === 'undefined') return;
  const prefs = getCapacitorPreferences();
  if (!value) {
    if (prefs) {
      await prefs.remove({ key }).catch(() => {});
    } else {
      try {
        window.sessionStorage.removeItem(key);
      } catch {}
    }
    return;
  }
  if (prefs) {
    await prefs.set({ key, value }).catch(() => {});
  } else {
    try {
      window.sessionStorage.setItem(key, value);
    } catch {}
  }
}

export async function saveMobileTokens(bundle: MobileTokenBundle): Promise<void> {
  if (bundle.accessToken !== undefined) await writeItem(ACCESS_KEY, bundle.accessToken);
  if (bundle.refreshToken !== undefined) await writeItem(REFRESH_KEY, bundle.refreshToken);
  if (bundle.rememberToken !== undefined) await writeItem(REMEMBER_KEY, bundle.rememberToken);
}

export async function getMobileTokens(): Promise<MobileTokenBundle> {
  const [accessToken, refreshToken, rememberToken] = await Promise.all([
    readItem(ACCESS_KEY),
    readItem(REFRESH_KEY),
    readItem(REMEMBER_KEY),
  ]);
  return { accessToken, refreshToken, rememberToken };
}

export async function clearMobileTokens(): Promise<void> {
  await Promise.all([
    writeItem(ACCESS_KEY, null),
    writeItem(REFRESH_KEY, null),
    writeItem(REMEMBER_KEY, null),
  ]);
}
