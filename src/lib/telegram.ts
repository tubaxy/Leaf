import { checkAdGuardDnsBlock, reloadAdsgramSdkScript } from './adguard.ts';

interface TelegramWebAppInstance {
  ready: () => void;
  expand: () => void;
  initData?: string;
  initDataUnsafe?: {
    start_param?: string;
  };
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

export function getTelegramStartParam(): string {
  return window.Telegram?.WebApp?.initDataUnsafe?.start_param || '';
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

async function waitForAdsgramSdk(timeoutMs = 3500): Promise<boolean> {
  if (window.Adsgram) return true;
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await new Promise((resolve) => window.setTimeout(resolve, 100));
    if (window.Adsgram) return true;
  }
  return false;
}

/**
 * Displays a real Adsgram rewarded video/interstitial ad inside Telegram WebApp.
 * Never falls back to a fake timer payout when a real ad fails, is skipped, or
 * has no fill.
 */
export async function tryShowAdsgramSdk(
  blockId: string,
): Promise<{
  usedSdk: boolean;
  done: boolean;
  reason?: 'unconfigured' | 'outside_telegram' | 'adblock';
  message?: string;
}> {
  const cleanBlockId = blockId.trim();
  if (!cleanBlockId || cleanBlockId === 'int-1234') {
    return { usedSdk: false, done: false, reason: 'unconfigured' };
  }

  const tgPresent = Boolean(window.Telegram?.WebApp?.initData);
  if (!tgPresent) {
    return { usedSdk: false, done: false, reason: 'outside_telegram' };
  }

  let loaded = await waitForAdsgramSdk();
  if (!loaded || !window.Adsgram) {
    const dnsCheck = await checkAdGuardDnsBlock();
    if (dnsCheck.blocked) {
      return {
        usedSdk: false,
        done: false,
        reason: 'adblock',
        message: 'AdGuard / Private DNS চালু আছে! অ্যাড দেখতে এটি বন্ধ করুন।',
      };
    }
    loaded = await reloadAdsgramSdkScript();
  }

  if (!loaded || !window.Adsgram) {
    return {
      usedSdk: true,
      done: false,
      message: 'Video service is still loading. Please try again in a moment.',
    };
  }

  try {
    const controller = window.Adsgram.init({ blockId: cleanBlockId, debug: false });
    const res = await controller.show();
    const rawMsg = typeof res?.description === 'string' ? res.description : '';
    const friendlyMsg =
      !rawMsg || /adsgram|http|\/\/|moderation|unit/i.test(rawMsg)
        ? 'No video available right now. Please try again shortly.'
        : rawMsg;
    return {
      usedSdk: true,
      done: Boolean(res?.done),
      message: res?.done ? '' : friendlyMsg,
    };
  } catch (err) {
    const rawMsg =
      err && typeof err === 'object' && 'description' in err && typeof err.description === 'string'
        ? err.description
        : '';
    if (!rawMsg || /fetch|network|error|failed|load/i.test(rawMsg)) {
      const dnsCheck = await checkAdGuardDnsBlock();
      if (dnsCheck.blocked) {
        return {
          usedSdk: false,
          done: false,
          reason: 'adblock',
          message: 'AdGuard / Private DNS চালু আছে! অ্যাড দেখতে এটি বন্ধ করুন।',
        };
      }
    }
    const friendlyMsg = /moderation/i.test(rawMsg)
      ? 'Video ads are currently under review. Please try again soon.'
      : !rawMsg || /adsgram|http|\/\/|unit/i.test(rawMsg)
        ? 'No video available right now. Please try again shortly.'
        : rawMsg;
    return { usedSdk: true, done: false, message: friendlyMsg };
  }
}
