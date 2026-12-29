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

type AdsgramEventType =
  | 'onBannerNotFound'
  | 'onNonStopShow'
  | 'onTooLongSession'
  | 'onError'
  | 'onSkip'
  | 'onReward'
  | 'onComplete'
  | 'onStart'
  | 'onNotSuitable';

interface AdsgramController {
  show: () => Promise<{ done: boolean; description?: string; state?: string; error?: boolean }>;
  addEventListener?: (event: AdsgramEventType, cb: () => void) => void;
  removeEventListener?: (event: AdsgramEventType, cb: () => void) => void;
  destroy?: () => void;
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

let lastAdCompletedAt = 0;

interface SingleAttemptResult {
  done: boolean;
  skipped: boolean;
  bannerNotFound: boolean;
  nonStopShow: boolean;
  tooLongSession: boolean;
  rawMsg: string;
}

async function runSingleAdsgramAttempt(targetBlockId: string): Promise<SingleAttemptResult> {
  if (!window.Adsgram) {
    return {
      done: false,
      skipped: false,
      bannerNotFound: false,
      nonStopShow: false,
      tooLongSession: false,
      rawMsg: 'Adsgram not loaded',
    };
  }

  let bannerNotFound = false;
  let nonStopShow = false;
  let tooLongSession = false;
  let skipped = false;

  const controller = window.Adsgram.init({ blockId: targetBlockId, debug: false });
  const handleBannerNotFound = () => {
    bannerNotFound = true;
  };
  const handleNonStopShow = () => {
    nonStopShow = true;
  };
  const handleTooLongSession = () => {
    tooLongSession = true;
  };
  const handleSkip = () => {
    skipped = true;
  };
  const handleError = () => {
    // Tracked cleanly without allowing uncaptured native popups
  };

  // Register listeners so Adsgram SDK emits events cleanly instead of opening
  // blocking native "Oops! No ads available..." Telegram alert dialogs.
  try {
    controller.addEventListener?.('onBannerNotFound', handleBannerNotFound);
    controller.addEventListener?.('onNonStopShow', handleNonStopShow);
    controller.addEventListener?.('onTooLongSession', handleTooLongSession);
    controller.addEventListener?.('onSkip', handleSkip);
    controller.addEventListener?.('onError', handleError);

    const res = await controller.show();
    const rawMsg = typeof res?.description === 'string' ? res.description : '';
    if (res?.done) {
      return {
        done: true,
        skipped: false,
        bannerNotFound: false,
        nonStopShow: false,
        tooLongSession: false,
        rawMsg: '',
      };
    }
    return {
      done: false,
      skipped: skipped || /skip/i.test(rawMsg),
      bannerNotFound:
        bannerNotFound || /no available ad|no ads|no banner|not found/i.test(rawMsg),
      nonStopShow: nonStopShow || /too often|non-?stop/i.test(rawMsg),
      tooLongSession: tooLongSession || /session.*old|too long/i.test(rawMsg),
      rawMsg,
    };
  } catch (err) {
    const rawMsg =
      err && typeof err === 'object' && 'description' in err && typeof err.description === 'string'
        ? err.description
        : err instanceof Error
          ? err.message
          : '';
    return {
      done: false,
      skipped: skipped || /skip/i.test(rawMsg),
      bannerNotFound:
        bannerNotFound || /no available ad|no ads|no banner|not found/i.test(rawMsg),
      nonStopShow: nonStopShow || /too often|non-?stop/i.test(rawMsg),
      tooLongSession: tooLongSession || /session.*old|too long/i.test(rawMsg),
      rawMsg,
    };
  } finally {
    try {
      controller.removeEventListener?.('onBannerNotFound', handleBannerNotFound);
      controller.removeEventListener?.('onNonStopShow', handleNonStopShow);
      controller.removeEventListener?.('onTooLongSession', handleTooLongSession);
      controller.removeEventListener?.('onSkip', handleSkip);
      controller.removeEventListener?.('onError', handleError);
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Displays a real Adsgram rewarded video/interstitial ad inside Telegram WebApp.
 * Automatically retries transient no-fills, switches to backup blockId when
 * available, suppresses blocking native Adsgram alert modals, and never grants
 * fake rewards when no real ad completes.
 */
export async function tryShowAdsgramSdk(
  blockId: string,
  fallbackBlockId?: string | null,
): Promise<{
  usedSdk: boolean;
  done: boolean;
  reason?: 'unconfigured' | 'outside_telegram' | 'adblock' | 'no_fill' | 'too_long_session' | 'rate_limit';
  message?: string;
}> {
  const primaryId = normalizeAdsgramVideoBlockId(blockId);
  const secondaryId = normalizeAdsgramVideoBlockId(fallbackBlockId);
  const initialId = primaryId || secondaryId;
  if (!initialId) {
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

  // Respect Adsgram's 5-second cooldown between consecutive rewards so users
  // never hit "trying to watch ads too often" errors when tapping right away.
  if (lastAdCompletedAt > 0) {
    const sinceLast = Date.now() - lastAdCompletedAt;
    if (sinceLast < 5200) {
      await new Promise((resolve) => window.setTimeout(resolve, 5200 - sinceLast));
    }
  }

  // Attempt sequence:
  // 1) Primary block
  // 2) Short delay + automatic retry of primary on transient no-fill/load error
  // 3) Distinct backup block (if configured in Admin Settings / .env)
  const attempts: string[] = [initialId, initialId];
  if (secondaryId && secondaryId !== initialId) {
    attempts.push(secondaryId);
  }

  let lastResult: SingleAttemptResult | null = null;
  for (let i = 0; i < attempts.length; i++) {
    if (i > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, 750));
    }
    const res = await runSingleAdsgramAttempt(attempts[i]);
    lastResult = res;

    if (res.done) {
      lastAdCompletedAt = Date.now();
      return { usedSdk: true, done: true, message: '' };
    }
    if (res.skipped || res.tooLongSession || res.nonStopShow) {
      break;
    }
  }

  if (lastResult?.skipped) {
    return {
      usedSdk: true,
      done: false,
      message: 'অ্যাড সম্পূর্ণ দেখার আগেই বন্ধ করা হয়েছে। বোনাস পেতে পুরো অ্যাড দেখুন।',
    };
  }

  if (lastResult?.tooLongSession) {
    return {
      usedSdk: true,
      done: false,
      reason: 'too_long_session',
      message: 'সেশন পুরনো হয়ে গেছে — উপরে ⋮ থেকে Reload দিয়ে আবার চেষ্টা করুন।',
    };
  }

  if (lastResult?.nonStopShow) {
    return {
      usedSdk: true,
      done: false,
      reason: 'rate_limit',
      message: 'খুব দ্রুত ক্লিক করা হয়েছে! ৫ সেকেন্ড পর আবার চেষ্টা করুন।',
    };
  }

  const rawMsg = lastResult?.rawMsg || '';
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

  if (lastResult?.bannerNotFound) {
    return {
      usedSdk: true,
      done: false,
      reason: 'no_fill',
      message: 'এই মুহূর্তে কোনো অ্যাড পাওয়া যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন বা Tasks থেকে টাস্ক করুন।',
    };
  }

  const friendlyMsg = /moderation/i.test(rawMsg)
    ? 'অ্যাড ইউনিট রিভিউতে আছে, কিছুক্ষণ পর আবার চেষ্টা করুন।'
    : /wrong referer|not equal/i.test(rawMsg)
      ? 'অ্যাড ইউনিট কনফিগারেশন মিলছে না। Admin Settings থেকে Block ID যাচাই করুন।'
      : !rawMsg || /adsgram|http|\/\/|unit|blockid|fill|not ready|no ad|render|play/i.test(rawMsg)
        ? 'এই মুহূর্তে কোনো অ্যাড লোড হয়নি। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।'
        : rawMsg;

  return { usedSdk: true, done: false, message: friendlyMsg };
}
