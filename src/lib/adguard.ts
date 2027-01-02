export function isAnyAdSdkLoaded(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Adsgram?: unknown;
    CleanAds?: unknown;
    show_12596147?: unknown;
  };
  return Boolean(w.Adsgram) || Boolean(w.CleanAds) || typeof w.show_12596147 === 'function';
}

let inFlightReload: Promise<boolean> | null = null;

/**
 * Waits for an already-present Adsgram `<script>` tag to finish loading, or
 * dynamically reloads it if no valid tag is loading.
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

let inFlightCleanAdsLoad: Promise<boolean> | null = null;

export async function reloadCleanAdsSdkScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { CleanAds?: { init?: unknown } };
  if (w.CleanAds && typeof w.CleanAds.init === 'function') return true;
  if (inFlightCleanAdsLoad) return inFlightCleanAdsLoad;

  inFlightCleanAdsLoad = new Promise<boolean>((resolve) => {
    const isReady = () => Boolean(w.CleanAds && typeof w.CleanAds.init === 'function');
    const finish = () => {
      inFlightCleanAdsLoad = null;
      resolve(isReady());
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="api.cleanads.ai/sdk/v1.js"]',
    );
    if (existing && existing.dataset.cleanadsFailed !== '1') {
      const start = Date.now();
      const poll = window.setInterval(() => {
        if (isReady()) {
          window.clearInterval(poll);
          finish();
          return;
        }
        if (existing.dataset.cleanadsFailed === '1' || Date.now() - start > 7000) {
          window.clearInterval(poll);
          existing.dataset.cleanadsFailed = '1';
          finish();
        }
      }, 150);
      existing.addEventListener(
        'error',
        () => {
          existing.dataset.cleanadsFailed = '1';
        },
        { once: true },
      );
      return;
    }

    const oldFailed = document.querySelectorAll<HTMLScriptElement>(
      'script[src*="api.cleanads.ai/sdk/v1.js"][data-cleanads-failed="1"]',
    );
    oldFailed.forEach((node) => node.remove());

    const script = document.createElement('script');
    script.src = 'https://api.cleanads.ai/sdk/v1.js';
    script.async = true;

    const timeout = window.setTimeout(() => {
      if (!isReady()) {
        script.dataset.cleanadsFailed = '1';
      }
      finish();
    }, 7000);

    script.onload = () => {
      window.clearTimeout(timeout);
      finish();
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      script.dataset.cleanadsFailed = '1';
      finish();
    };
    document.head.appendChild(script);
  });

  return inFlightCleanAdsLoad;
}


