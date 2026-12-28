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

export function isValidAdsgramVideoBlockId(blockId?: string | null): boolean {
  const clean = (blockId || '').trim();
  return /^(int-)?\d+$/i.test(clean) && clean.toLowerCase() !== 'int-1234';
}

export function normalizeAdsgramVideoBlockId(blockId?: string | null): string {
  const clean = (blockId || '').trim();
  if (!clean || clean.toLowerCase() === 'int-1234') return '';
  if (/^\d+$/.test(clean)) return clean;
  if (/^int-\d+$/i.test(clean)) return clean.toLowerCase();
  return '';
}

/**
 * Displays a real Adsgram rewarded video/interstitial ad inside Telegram WebApp.
 * Never falls back to a fake timer payout when a real ad fails, is skipped, or
 * has no fill, and never passes non-video blockIds (such as `task-XXXX`) to
 * `window.Adsgram.init`.
 */
export async function tryShowAdsgramSdk(
  blockId: string,
  fallbackBlockId?: string | null,
): Promise<{
  usedSdk: boolean;
  done: boolean;
  reason?: 'unconfigured' | 'outside_telegram' | 'adblock';
  message?: string;
}> {
  const cleanBlockId =
    normalizeAdsgramVideoBlockId(blockId) || normalizeAdsgramVideoBlockId(fallbackBlockId);
  if (!cleanBlockId) {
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
    if (loaded && !window.Adsgram) {
      loaded = await waitForAdsgramSdk(2000);
    }
  }

  if (!loaded || !window.Adsgram) {
    return {
      usedSdk: true,
      done: false,
      message: 'অ্যাড লোড হচ্ছে — কয়েক সেকেন্ড পর আবার চেষ্টা করুন।',
    };
  }

  try {
    const controller = window.Adsgram.init({ blockId: cleanBlockId, debug: false });
    const res = await controller.show();
    if (res?.done) {
      return { usedSdk: true, done: true, message: '' };
    }

    const rawMsg = typeof res?.description === 'string' ? res.description : '';
    if (res?.error && (!rawMsg || /fetch|network|error|failed|load|blocked/i.test(rawMsg))) {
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

    const friendlyMsg =
      !rawMsg || /adsgram|http|\/\/|moderation|unit|fill|not ready|no ad/i.test(rawMsg)
        ? 'এই মুহূর্তে কোনো অ্যাড লোড হয়নি। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।'
        : rawMsg;
    return {
      usedSdk: true,
      done: false,
      message: friendlyMsg,
    };
  } catch (err) {
    const rawMsg =
      err && typeof err === 'object' && 'description' in err && typeof err.description === 'string'
        ? err.description
        : err instanceof Error
          ? err.message
          : '';
    if (!rawMsg || /fetch|network|error|failed|load|blocked/i.test(rawMsg)) {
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
      ? 'অ্যাড ইউনিট রিভিউতে আছে, কিছুক্ষণ পর আবার চেষ্টা করুন।'
      : !rawMsg || /adsgram|http|\/\/|unit|blockid|fill|not ready|no ad/i.test(rawMsg)
        ? 'এই মুহূর্তে কোনো অ্যাড লোড হয়নি। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।'
        : rawMsg;
    return { usedSdk: true, done: false, message: friendlyMsg };
  }
}
