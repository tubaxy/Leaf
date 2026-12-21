interface TelegramWebAppInstance {
  ready: () => void;
  expand: () => void;
  initData?: string;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy') => void;
    notificationOccurred: (type: 'success' | 'warning' | 'error') => void;
  };
}

interface AdsgramController {
  show: () => Promise<{ done: boolean; description?: string; state?: string; error?: boolean }>;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebAppInstance };
    Adsgram?: { init: (opts: { blockId: string; debug?: boolean }) => AdsgramController };
  }
}

export function initTelegramWebApp() {
  const tg = window.Telegram?.WebApp;
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    tg.setHeaderColor?.('#F4F9F3');
    tg.setBackgroundColor?.('#F4F9F3');
  } catch {
    // Ignore outside Telegram environment
  }
}

export function getTelegramInitData(): string {
  return window.Telegram?.WebApp?.initData || '';
}

export function triggerHaptic(type: 'light' | 'success' | 'error' = 'light') {
  const hf = window.Telegram?.WebApp?.HapticFeedback;
  if (!hf) return;
  try {
    if (type === 'light') hf.impactOccurred('light');
    else hf.notificationOccurred(type);
  } catch {
    // No-op outside Telegram
  }
}

export function shareTelegramUrl(url: string, text: string) {
  const shareHref = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  const tg = window.Telegram?.WebApp;
  if (tg?.openTelegramLink) {
    tg.openTelegramLink(shareHref);
    return;
  }
  window.open(shareHref, '_blank', 'noopener,noreferrer');
}

export function openExternalLink(url: string) {
  const tg = window.Telegram?.WebApp;
  if (tg?.openTelegramLink && url.startsWith('https://t.me/')) {
    tg.openTelegramLink(url);
    return;
  }
  if (tg?.openLink) {
    tg.openLink(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Attempts to display a real Adsgram rewarded video/interstitial ad when
 * running inside Telegram WebApp with a valid blockId.
 * Returns { usedSdk: false } when Adsgram SDK cannot display in browser preview,
 * allowing the UI to run the timed ad viewer smoothly.
 */
export async function tryShowAdsgramSdk(
  blockId: string,
): Promise<{ usedSdk: boolean; done: boolean; message?: string }> {
  const tgPresent = Boolean(window.Telegram?.WebApp?.initData);
  if (!tgPresent || !window.Adsgram || !blockId || blockId === 'int-1234') {
    return { usedSdk: false, done: false };
  }
  try {
    const controller = window.Adsgram.init({ blockId });
    const res = await controller.show();
    return { usedSdk: true, done: Boolean(res?.done), message: res?.description };
  } catch {
    return { usedSdk: false, done: false };
  }
}
