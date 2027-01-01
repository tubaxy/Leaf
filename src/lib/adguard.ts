/**
 * Detects whether AdGuard DNS / Private DNS / AdBlocker is blocking Adsgram
 * domains while the user's normal internet connection is active.
 */
type ProbeStatus = 'ok' | 'timeout' | 'error';

async function probeUrlStatus(url: string, timeoutMs = 6000): Promise<ProbeStatus> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch(url, {
      method: 'HEAD',
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    return 'ok';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'timeout';
    }
    if (controller.signal.aborted) {
      return 'timeout';
    }
    return 'error';
  } finally {
    window.clearTimeout(timer);
  }
}

export function isAnyAdSdkLoaded(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Adsgram?: unknown;
    show_12596147?: unknown;
  };
  return Boolean(w.Adsgram) || typeof w.show_12596147 === 'function';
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

  // If either Adsgram or Monetag SDK is already loaded, ads are NOT DNS-blocked.
  if (isAnyAdSdkLoaded()) {
    return { blocked: false, offline: false };
  }

  // First confirm general internet connectivity via our own origin
  const appStatus = await probeUrlStatus(`${window.location.origin}/?ping=${Date.now()}`, 4500);
  if (appStatus !== 'ok') {
    return { blocked: false, offline: true };
  }

  // Re-check in case an SDK finished loading during the ping
  if (isAnyAdSdkLoaded()) {
    return { blocked: false, offline: false };
  }

  // Probe Adsgram CDN (do NOT probe api.adsgram.ai HEAD /, which causes false positives on mobile ISPs)
  const cdnFirst = await probeUrlStatus(`https://sad.adsgram.ai/js/sad.min.js?t=${Date.now()}`, 6000);
  if (cdnFirst !== 'error') {
    // 'ok' means reachable; 'timeout' means slow network (NOT AdGuard DNS)
    return { blocked: false, offline: false };
  }

  // Also probe Monetag CDN — real AdGuard/Private DNS blocks ad networks broadly with immediate DNS error
  const monetagStatus = await probeUrlStatus(`https://libtl.com/sdk.js?t=${Date.now()}`, 6000);
  if (monetagStatus !== 'error') {
    return { blocked: false, offline: false };
  }

  // Confirm with a second probe after a short delay to rule out transient mobile packet drops
  await new Promise((resolve) => window.setTimeout(resolve, 400));
  if (isAnyAdSdkLoaded()) {
    return { blocked: false, offline: false };
  }
  const cdnConfirm = await probeUrlStatus(`https://sad.adsgram.ai/js/sad.min.js?t=${Date.now()}`, 5000);
  if (cdnConfirm !== 'error') {
    return { blocked: false, offline: false };
  }

  return { blocked: true, offline: false };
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

    const oldFailed = document.querySelectorAll<HTMLScriptElement>(
      'script[data-sdk="show_12596147"][data-monetag-failed="1"]',
    );
    oldFailed.forEach((node) => node.remove());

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

