/**
 * Detects whether AdGuard DNS / Private DNS / AdBlocker is blocking Adsgram
 * domains while the user's normal internet connection is active.
 */
async function probeUrlReachable(url: string, timeoutMs = 3500): Promise<boolean> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch(url, {
      method: 'HEAD',
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkAdGuardDnsBlock(): Promise<{
  blocked: boolean;
  offline: boolean;
}> {
  if (typeof window === 'undefined') {
    return { blocked: false, offline: false };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { blocked: false, offline: true };
  }

  // First confirm general internet connectivity via our own origin
  const appReachable = await probeUrlReachable(`${window.location.origin}/?ping=${Date.now()}`, 3000);
  if (!appReachable) {
    return { blocked: false, offline: true };
  }

  // Probe both Adsgram CDN & API endpoints (blocked by AdGuard DNS / Private DNS)
  const [cdnReachable, apiReachable] = await Promise.all([
    probeUrlReachable(`https://sad.adsgram.ai/js/sad.min.js?t=${Date.now()}`, 4000),
    probeUrlReachable(`https://api.adsgram.ai/?t=${Date.now()}`, 4000),
  ]);

  if (!cdnReachable || !apiReachable) {
    return { blocked: true, offline: false };
  }

  return { blocked: false, offline: false };
}

/**
 * Attempts to dynamically reload the Adsgram SDK script after the user turns off AdGuard DNS.
 */
export async function reloadAdsgramSdkScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Adsgram) return true;

  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-adsgram-retry="1"]');
    existing?.remove();

    const script = document.createElement('script');
    script.src = `https://sad.adsgram.ai/js/sad.min.js?retry=${Date.now()}`;
    script.async = true;
    script.dataset.adsgramRetry = '1';

    const timeout = window.setTimeout(() => resolve(Boolean(window.Adsgram)), 4000);
    script.onload = () => {
      window.clearTimeout(timeout);
      resolve(Boolean(window.Adsgram));
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      resolve(false);
    };
    document.head.appendChild(script);
  });
}
