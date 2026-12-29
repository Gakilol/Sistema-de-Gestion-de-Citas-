'use client';

interface CapacitorSharePlugin {
  share(opts: { title?: string; text?: string; url?: string; dialogTitle?: string }): Promise<void>;
}

function getCapacitorShare(): CapacitorSharePlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as {
    Capacitor?: { Plugins?: { Share?: CapacitorSharePlugin } };
  }).Capacitor;
  return cap?.Plugins?.Share ?? null;
}

/**
 * Shares text/URLs using Capacitor Share Sheet in APK, Web Share API on mobile PWA,
 * or clipboard fallback on desktop browsers.
 */
export async function shareOrCopy(params: {
  title: string;
  text: string;
  url?: string;
}): Promise<'shared' | 'copied' | 'failed'> {
  const capShare = getCapacitorShare();
  if (capShare) {
    try {
      await capShare.share({
        title: params.title,
        text: params.text,
        url: params.url,
        dialogTitle: params.title,
      });
      return 'shared';
    } catch {
      // Fall through to clipboard
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: params.title,
        text: params.text,
        url: params.url,
      });
      return 'shared';
    } catch {
      // User cancelled or unsupported payload; fall through
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      const content = params.url ? `${params.text}\n${params.url}` : params.text;
      await navigator.clipboard.writeText(content);
      return 'copied';
    } catch {
      return 'failed';
    }
  }

  return 'failed';
}

export function openExternalAppUrl(url: string): void {
  if (typeof window === 'undefined') return;
  window.open(url, '_blank', 'noopener,noreferrer');
}
