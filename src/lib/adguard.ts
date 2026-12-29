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

let inFlightReload: Promise<boolean> | null = null;

/**
 * Waits for an already-present Adsgram `<script>` tag to finish loading, or
 * dynamically reloads it if no valid tag is loading (e.g. after AdGuard DNS is turned off).
 * Never injects duplicate `sad.min.js` tags concurrently.
 */
export async function reloadAdsgramSdkScript(forceReplace = false): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Adsgram) return true;
  if (inFlightReload) return inFlightReload;

  inFlightReload = new Promise<boolean>((resolve) => {
    const finish = (ok: boolean) => {
      inFlightReload = null;
      resolve(ok || Boolean(window.Adsgram));
    };

    const existingPrimary = document.querySelector<HTMLScriptElement>(
      'script[src*="sad.adsgram.ai/js/sad.min.js"]',
    );

    if (existingPrimary && !forceReplace && existingPrimary.dataset.adsgramFailed !== '1') {
      const start = Date.now();
      const poll = window.setInterval(() => {
        if (window.Adsgram) {
          window.clearInterval(poll);
          finish(true);
          return;
        }
        if (existingPrimary.dataset.adsgramFailed === '1' || Date.now() - start > 8000) {
          window.clearInterval(poll);
          // Existing script stalled or failed; replace cleanly
          existingPrimary.dataset.adsgramFailed = '1';
          inFlightReload = null;
          void reloadAdsgramSdkScript(true).then(resolve);
        }
      }, 150);

      existingPrimary.addEventListener(
        'error',
        () => {
          existingPrimary.dataset.adsgramFailed = '1';
        },
        { once: true },
      );
      return;
    }

    const oldRetries = document.querySelectorAll<HTMLScriptElement>('script[data-adsgram-retry="1"]');
    oldRetries.forEach((node) => node.remove());
    if (forceReplace && existingPrimary) {
      existingPrimary.remove();
    }

    const script = document.createElement('script');
    script.src = `https://sad.adsgram.ai/js/sad.min.js?retry=${Date.now()}`;
    script.async = true;
    script.dataset.adsgramRetry = '1';

    const timeout = window.setTimeout(() => {
      if (!window.Adsgram) {
        script.dataset.adsgramFailed = '1';
      }
      finish(Boolean(window.Adsgram));
    }, 7000);

    script.onload = () => {
      window.clearTimeout(timeout);
      finish(Boolean(window.Adsgram));
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      script.dataset.adsgramFailed = '1';
      finish(false);
    };
    document.head.appendChild(script);
  });

  return inFlightReload;
}

let inFlightMonetagLoad: Promise<boolean> | null = null;

export async function reloadMonetagSdkScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { show_12596147?: () => Promise<unknown> };
  if (typeof w.show_12596147 === 'function') return true;
  if (inFlightMonetagLoad) return inFlightMonetagLoad;

  inFlightMonetagLoad = new Promise<boolean>((resolve) => {
    const finish = () => {
      inFlightMonetagLoad = null;
      resolve(typeof w.show_12596147 === 'function');
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-sdk="show_12596147"]',
    );
    if (existing && existing.dataset.monetagFailed !== '1') {
      const start = Date.now();
      const poll = window.setInterval(() => {
        if (typeof w.show_12596147 === 'function') {
          window.clearInterval(poll);
          finish();
          return;
        }
        if (existing.dataset.monetagFailed === '1' || Date.now() - start > 7000) {
          window.clearInterval(poll);
          existing.dataset.monetagFailed = '1';
          finish();
        }
      }, 150);
      existing.addEventListener(
        'error',
        () => {
          existing.dataset.monetagFailed = '1';
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://libtl.com/sdk.js';
    script.async = true;
    script.dataset.zone = '12596147';
    script.dataset.sdk = 'show_12596147';

    const timeout = window.setTimeout(() => {
      if (typeof w.show_12596147 !== 'function') {
        script.dataset.monetagFailed = '1';
      }
      finish();
    }, 7000);

    script.onload = () => {
      window.clearTimeout(timeout);
      finish();
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      script.dataset.monetagFailed = '1';
      finish();
    };
    document.head.appendChild(script);
  });

  return inFlightMonetagLoad;
}

