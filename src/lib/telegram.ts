import {
  reloadAdsgramSdkScript,
  reloadCleanAdsSdkScript,
  reloadMonetagSdkScript,
} from './adguard.ts';

interface TelegramCloudStorage {
  setItem?: (key: string, value: string, cb?: (err: unknown, ok?: boolean) => void) => void;
  getItem?: (key: string, cb?: (err: unknown, val?: string) => void) => void;
  getItems?: (keys: string[], cb?: (err: unknown, vals?: Record<string, string>) => void) => void;
  removeItem?: (key: string, cb?: (err: unknown, ok?: boolean) => void) => void;
  removeItems?: (keys: string[], cb?: (err: unknown, ok?: boolean) => void) => void;
  getKeys?: (cb?: (err: unknown, keys?: string[]) => void) => void;
}

interface TelegramWebAppInstance {
  ready: () => void;
  expand: () => void;
  close?: () => void;
  version?: string;
  isVersionAtLeast?: (version: string) => boolean;
  CloudStorage?: TelegramCloudStorage;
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
    CleanAds?: {
      init: (opts: { placementId: string; userId?: string; test?: boolean }) => {
        show: () => Promise<unknown>;
      };
    };
    show_12596147?: () => Promise<unknown>;
  }
}

export function initTelegramWebApp() {
  const tg = window.Telegram?.WebApp;
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    if (!tg.isVersionAtLeast || tg.isVersionAtLeast('6.1')) {
      tg.setHeaderColor?.('#F4F9F3');
      tg.setBackgroundColor?.('#F4F9F3');
    }

    if (tg.isVersionAtLeast && !tg.isVersionAtLeast('6.9')) {
      const existing = tg.CloudStorage as (TelegramCloudStorage & { __leafShimmed?: boolean }) | undefined;
      if (existing?.__leafShimmed) return;

      const prefix = 'tg_cs_fallback_';
      const shim: TelegramCloudStorage & { __leafShimmed: boolean } = {
        __leafShimmed: true,
        getItem: (key, cb) => {
          try {
            cb?.(null, window.localStorage.getItem(prefix + key) || '');
          } catch {
            cb?.(null, '');
          }
        },
        getItems: (keys, cb) => {
          const out: Record<string, string> = {};
          for (const k of keys || []) {
            try {
              out[k] = window.localStorage.getItem(prefix + k) || '';
            } catch {
              out[k] = '';
            }
          }
          cb?.(null, out);
        },
        setItem: (key, value, cb) => {
          try {
            window.localStorage.setItem(prefix + key, String(value ?? ''));
            cb?.(null, true);
          } catch {
            cb?.(null, false);
          }
        },
        removeItem: (key, cb) => {
          try {
            window.localStorage.removeItem(prefix + key);
            cb?.(null, true);
          } catch {
            cb?.(null, false);
          }
        },
        removeItems: (keys, cb) => {
          for (const k of keys || []) {
            try {
              window.localStorage.removeItem(prefix + k);
            } catch {
              // Ignore
            }
          }
          cb?.(null, true);
        },
        getKeys: (cb) => {
          const keys: string[] = [];
          try {
            for (let i = 0; i < window.localStorage.length; i++) {
              const k = window.localStorage.key(i);
              if (k && k.startsWith(prefix)) keys.push(k.slice(prefix.length));
            }
          } catch {
            // Ignore
          }
          cb?.(null, keys);
        },
      };

      try {
        Object.defineProperty(tg, 'CloudStorage', {
          configurable: true,
          enumerable: true,
          get: () => shim,
        });
      } catch {
        if (existing) {
          existing.getItem = shim.getItem;
          existing.getItems = shim.getItems;
          existing.setItem = shim.setItem;
          existing.removeItem = shim.removeItem;
          existing.removeItems = shim.removeItems;
          existing.getKeys = shim.getKeys;
        }
      }
    }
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

export const PRIMARY_AD_NETWORK: 'monetag_only' | 'monetag' | 'adsgram' = 'adsgram';
export const ADSGRAM_FALLBACK_AFTER_MS = 12_000;
export const ADSGRAM_LOAD_TIMEOUT_MS = 300_000;

export function closeOrRestartMiniApp() {
  const tg = window.Telegram?.WebApp;
  if (tg?.close) {
    try {
      tg.close();
      return;
    } catch {
      // Fallback to reload if close is unavailable
    }
  }
  window.location.reload();
}

export function warmUpAdsgramController(
  blockId?: string | null,
  fallbackBlockId?: string | null,
): boolean {
  if (typeof window === 'undefined' || !window.Adsgram) return false;
  const primaryId = normalizeAdsgramVideoBlockId(blockId);
  const secondaryId = normalizeAdsgramVideoBlockId(fallbackBlockId);
  try {
    if (primaryId) {
      window.Adsgram.init({ blockId: primaryId, debug: false });
    }
    if (secondaryId && secondaryId !== primaryId) {
      window.Adsgram.init({ blockId: secondaryId, debug: false });
    }
    return Boolean(primaryId || secondaryId);
  } catch {
    return false;
  }
}

let lastAdCompletedAt = 0;

export function getAdsgramCooldownRemainingMs(): number {
  if (lastAdCompletedAt <= 0) return 0;
  return Math.max(0, 5200 - (Date.now() - lastAdCompletedAt));
}

export function markAdFlowCompleted(): void {
  lastAdCompletedAt = Date.now();
}

interface SingleAttemptResult {
  done: boolean;
  adStarted: boolean;
  skipped: boolean;
  bannerNotFound: boolean;
  nonStopShow: boolean;
  tooLongSession: boolean;
  timedOut: boolean;
  rawMsg: string;
}

function isAdsgramOverlayVisible(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const videos = document.querySelectorAll<HTMLVideoElement>('video');
    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      if (rect.width >= 100 && rect.height >= 100) {
        return true;
      }
    }

    const candidates = document.querySelectorAll<HTMLElement>(
      'iframe[src*="adsgram"], [id*="adsgram"], [class*="adsgram"]',
    );
    for (const el of candidates) {
      if (el.tagName.toLowerCase() === 'adsgram-task') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width >= 200 && rect.height >= 200) {
        return true;
      }
    }

    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      const tag = child.tagName.toLowerCase();
      if (child.id === 'root' || tag === 'script' || tag === 'style' || tag === 'link') continue;
      const style = window.getComputedStyle(child);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        Number(style.opacity || '1') <= 0.05
      ) {
        continue;
      }
      const rect = child.getBoundingClientRect();
      if (rect.width >= window.innerWidth * 0.75 && rect.height >= window.innerHeight * 0.65) {
        return true;
      }
    }
  } catch {
    // Ignore DOM query errors
  }
  return false;
}

async function runSingleAdsgramAttempt(
  targetBlockId: string,
  loadTimeoutMs = ADSGRAM_LOAD_TIMEOUT_MS,
): Promise<SingleAttemptResult> {
  if (!window.Adsgram) {
    return {
      done: false,
      adStarted: false,
      skipped: false,
      bannerNotFound: false,
      nonStopShow: false,
      tooLongSession: false,
      timedOut: false,
      rawMsg: 'Adsgram not loaded',
    };
  }

  let adStarted = false;
  let rewarded = false;
  let bannerNotFound = false;
  let nonStopShow = false;
  let tooLongSession = false;
  let skipped = false;
  let timedOut = false;
  let finished = false;
  let loadTimerId: number | null = null;
  let playbackSafetyTimerId: number | null = null;

  const controller = window.Adsgram.init({ blockId: targetBlockId, debug: false });

  let rejectWait: ((err: Error) => void) | null = null;

  const clearTimers = () => {
    if (loadTimerId !== null) {
      window.clearTimeout(loadTimerId);
      loadTimerId = null;
    }
    if (playbackSafetyTimerId !== null) {
      window.clearTimeout(playbackSafetyTimerId);
      playbackSafetyTimerId = null;
    }
  };

  const markAdStarted = () => {
    if (adStarted || finished) return;
    adStarted = true;
    if (loadTimerId !== null) {
      window.clearTimeout(loadTimerId);
      loadTimerId = null;
    }
    // Give actively playing Adsgram ads plenty of time to finish (never cut off at 15-60s)
    if (playbackSafetyTimerId === null) {
      playbackSafetyTimerId = window.setTimeout(() => {
        if (finished) return;
        timedOut = true;
        try {
          controller.destroy?.();
        } catch {
          // Ignore cleanup failure
        }
        rejectWait?.(new Error('Ad playback timed out'));
      }, 180_000);
    }
  };

  const handleStart = () => {
    markAdStarted();
  };
  const handleReward = () => {
    rewarded = true;
    markAdStarted();
  };
  const handleComplete = () => {
    markAdStarted();
  };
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
    controller.addEventListener?.('onStart', handleStart);
    controller.addEventListener?.('onReward', handleReward);
    controller.addEventListener?.('onComplete', handleComplete);
    controller.addEventListener?.('onBannerNotFound', handleBannerNotFound);
    controller.addEventListener?.('onNonStopShow', handleNonStopShow);
    controller.addEventListener?.('onTooLongSession', handleTooLongSession);
    controller.addEventListener?.('onSkip', handleSkip);
    controller.addEventListener?.('onError', handleError);

    // Call show() synchronously without prior awaits when SDK is loaded so mobile
    // WebViews keep user gesture activation intact for smooth video playback.
    const showPromise = controller.show();
    const timeoutPromise = new Promise<never>((_, reject) => {
      rejectWait = reject;
      const scheduleLoadCheck = (delayMs: number) => {
        loadTimerId = window.setTimeout(() => {
          if (finished) return;
          if (adStarted || isAdsgramOverlayVisible()) {
            markAdStarted();
            return;
          }
          timedOut = true;
          try {
            controller.destroy?.();
          } catch {
            // Ignore cleanup failure on stalled load
          }
          reject(new Error('Ad load timed out'));
        }, delayMs);
      };
      scheduleLoadCheck(loadTimeoutMs);
    });

    const res = await Promise.race([showPromise, timeoutPromise]);
    finished = true;

    const rawMsg = typeof res?.description === 'string' ? res.description : '';
    if (res?.done || rewarded) {
      return {
        done: true,
        adStarted: true,
        skipped: false,
        bannerNotFound: false,
        nonStopShow: false,
        tooLongSession: false,
        timedOut: false,
        rawMsg: '',
      };
    }
    return {
      done: false,
      adStarted,
      skipped: skipped || /skip/i.test(rawMsg),
      bannerNotFound:
        bannerNotFound || /no available ad|no ads|no banner|not found/i.test(rawMsg),
      nonStopShow: nonStopShow || /too often|non-?stop/i.test(rawMsg),
      tooLongSession: tooLongSession || /session.*old|too long/i.test(rawMsg),
      timedOut,
      rawMsg,
    };
  } catch (err) {
    finished = true;
    if (rewarded) {
      return {
        done: true,
        adStarted: true,
        skipped: false,
        bannerNotFound: false,
        nonStopShow: false,
        tooLongSession: false,
        timedOut: false,
        rawMsg: '',
      };
    }
    const rawMsg =
      err && typeof err === 'object' && 'description' in err && typeof err.description === 'string'
        ? err.description
        : err instanceof Error
          ? err.message
          : '';
    return {
      done: false,
      adStarted,
      skipped: skipped || /skip/i.test(rawMsg),
      bannerNotFound:
        bannerNotFound || /no available ad|no ads|no banner|not found/i.test(rawMsg),
      nonStopShow: nonStopShow || /too often|non-?stop/i.test(rawMsg),
      tooLongSession: tooLongSession || /session.*old|too long/i.test(rawMsg),
      timedOut,
      rawMsg,
    };
  } finally {
    finished = true;
    clearTimers();
    try {
      controller.removeEventListener?.('onStart', handleStart);
      controller.removeEventListener?.('onReward', handleReward);
      controller.removeEventListener?.('onComplete', handleComplete);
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

export async function tryShowMonetagRewardedInterstitial(): Promise<{
  usedSdk: boolean;
  done: boolean;
  noFillOrError?: boolean;
  message?: string;
}> {
  if (typeof window === 'undefined') {
    return { usedSdk: false, done: false, noFillOrError: true };
  }
  if (typeof window.show_12596147 !== 'function') {
    await reloadMonetagSdkScript();
  }
  if (typeof window.show_12596147 !== 'function') {
    return {
      usedSdk: false,
      done: false,
      noFillOrError: true,
      message: 'এই মুহূর্তে কোনো অ্যাড লোড হয়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
    };
  }

  let timeoutId: number | null = null;
  try {
    await Promise.race([
      window.show_12596147(),
      new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(new Error('Monetag ad timed out'));
        }, 180_000);
      }),
    ]);
    return { usedSdk: true, done: true, message: '' };
  } catch (err) {
    const raw =
      err instanceof Error
        ? err.message
        : typeof err === 'string'
          ? err
          : err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
            ? err.message
            : '';
    if (raw) {
      console.warn('[Monetag] show_12596147 rejected:', raw);
    }
    const isRealError = /no ad|no fill|empty|not found|domain|referer|block|network|fetch|timeout|limit|cap|error|fail/i.test(raw);
    return {
      usedSdk: true,
      done: false,
      noFillOrError: isRealError,
      message: isRealError
        ? 'এই মুহূর্তে কোনো অ্যাড (Monetag/Adsgram) পাওয়া যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।'
        : 'পুরো অ্যাড দেখার পর বোনাস যোগ হবে, অনুগ্রহ করে আবার চেষ্টা করুন।',
    };
  } finally {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
  }
}

export const CLEANADS_PLACEMENT_ID = 'pl_P2Oy1mrwLASv';
export const CLEANADS_ENABLED = false; // Set to true once CleanAds approves the app
export const CLEANADS_TEST_MODE = false;

export async function tryShowCleanAdsRewarded(
  userId?: number | string,
  testMode = CLEANADS_TEST_MODE,
): Promise<{
  usedSdk: boolean;
  done: boolean;
  noFillOrError?: boolean;
  message?: string;
}> {
  if (typeof window === 'undefined') {
    return { usedSdk: false, done: false, noFillOrError: true };
  }
  if (!window.CleanAds || typeof window.CleanAds.init !== 'function') {
    await reloadCleanAdsSdkScript();
  }
  if (!window.CleanAds || typeof window.CleanAds.init !== 'function') {
    return {
      usedSdk: false,
      done: false,
      noFillOrError: true,
      message: 'এই মুহূর্তে কোনো অ্যাড লোড হয়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
    };
  }

  let timeoutId: number | null = null;
  try {
    const cleanUserId = userId !== undefined && userId !== null ? String(userId).trim() : '';
    const ad = window.CleanAds.init({
      placementId: CLEANADS_PLACEMENT_ID,
      userId: cleanUserId,
      test: testMode,
    });
    await Promise.race([
      ad.show(),
      new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject({ reason: 'error', message: 'CleanAds ad timed out' });
        }, 180_000);
      }),
    ]);
    return { usedSdk: true, done: true, message: '' };
  } catch (err) {
    const reason =
      err && typeof err === 'object' && 'reason' in err && typeof err.reason === 'string'
        ? err.reason.toLowerCase()
        : '';
    if (reason === 'closed_early') {
      return {
        usedSdk: true,
        done: false,
        noFillOrError: false,
        message: 'অ্যাড সম্পূর্ণ দেখার আগেই বন্ধ করা হয়েছে। বোনাস পেতে পুরো অ্যাড দেখুন।',
      };
    }
    if (reason) {
      console.warn('[CleanAds] show() rejected:', reason);
    }
    return {
      usedSdk: true,
      done: false,
      noFillOrError: true,
      message: 'এই মুহূর্তে কোনো অ্যাড পাওয়া যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
    };
  } finally {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
  }
}

let adFlowInProgress = false;
let lastAdsgramFailureAt = 0;

export function isAdFlowActive(): boolean {
  return adFlowInProgress;
}

export function acquireAdFlowLock(): boolean {
  if (adFlowInProgress) return false;
  adFlowInProgress = true;
  return true;
}

export function releaseAdFlowLock(): void {
  adFlowInProgress = false;
}

/**
 * Always prioritizes Adsgram first. Tries Adsgram for up to 12 seconds
 * (ADSGRAM_FALLBACK_AFTER_MS — or 4s if Adsgram just timed out within 90s);
 * if an Adsgram ad starts playing, it runs uninterrupted for up to 3 minutes.
 * If Adsgram fails to start / has no fill / api.adsgram.ai is down, it falls
 * back to CleanAds Rewarded (pl_P2Oy1mrwLASv), then Monetag Rewarded Interstitial.
 */
export async function tryShowAdsgramSdk(
  blockId: string,
  fallbackBlockId?: string | null,
  userId?: number | string,
): Promise<{
  usedSdk: boolean;
  done: boolean;
  network?: 'adsgram' | 'cleanads' | 'monetag';
  reason?:
    | 'unconfigured'
    | 'outside_telegram'
    | 'no_fill'
    | 'too_long_session'
    | 'rate_limit'
    | 'timeout';
  message?: string;
}> {
  if (adFlowInProgress) {
    return {
      usedSdk: true,
      done: false,
      reason: 'rate_limit',
      message: 'একটি অ্যাড ইতোমধ্যে চলছে, অনুগ্রহ করে অপেক্ষা করুন।',
    };
  }

  adFlowInProgress = true;
  try {
    const primaryId = normalizeAdsgramVideoBlockId(blockId);
    const secondaryId = normalizeAdsgramVideoBlockId(fallbackBlockId);
    const initialId = primaryId || secondaryId;

    const tgPresent = Boolean(window.Telegram?.WebApp?.initData);
    if (!tgPresent) {
      return { usedSdk: false, done: false, reason: 'outside_telegram' };
    }

    const remainingCooldown = getAdsgramCooldownRemainingMs();
    if (remainingCooldown > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, remainingCooldown));
    }

    const runBackupWaterfall = async (): Promise<{
      usedSdk: boolean;
      done: boolean;
      network?: 'cleanads' | 'monetag';
      message?: string;
    }> => {
      if (CLEANADS_ENABLED) {
        const cleanAdsRes = await tryShowCleanAdsRewarded(userId);
        if (cleanAdsRes.done) {
          lastAdCompletedAt = Date.now();
          return { usedSdk: true, done: true, network: 'cleanads', message: '' };
        }
        // If a real CleanAds ad played and user closed early, never stack Monetag on top
        if (cleanAdsRes.usedSdk && !cleanAdsRes.noFillOrError) {
          return { ...cleanAdsRes, network: 'cleanads' };
        }
      }

      const monetagRes = await tryShowMonetagRewardedInterstitial();
      if (monetagRes.done) {
        lastAdCompletedAt = Date.now();
        return { usedSdk: true, done: true, network: 'monetag', message: '' };
      }
      if (monetagRes.usedSdk) {
        return { ...monetagRes, network: 'monetag' };
      }
      return { usedSdk: false, done: false };
    };

    // Temporary switch: Monetag only (change PRIMARY_AD_NETWORK to 'adsgram' to restore)
    if (PRIMARY_AD_NETWORK === 'monetag_only') {
      const monetagOnly = await tryShowMonetagRewardedInterstitial();
      if (monetagOnly.done) {
        lastAdCompletedAt = Date.now();
        return { usedSdk: true, done: true, network: 'monetag', message: '' };
      }
      return monetagOnly.usedSdk
        ? { ...monetagOnly, network: 'monetag' }
        : {
            usedSdk: true,
            done: false,
            reason: 'timeout',
            message: 'Monetag অ্যাড এই মুহূর্তে লোড হয়নি। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।',
          };
    }

    // Temporary switch: Monetag primary, Adsgram + CleanAds backup
    if (PRIMARY_AD_NETWORK === 'monetag') {
      const monetagPrimary = await tryShowMonetagRewardedInterstitial();
      if (monetagPrimary.done) {
        lastAdCompletedAt = Date.now();
        return { usedSdk: true, done: true, network: 'monetag', message: '' };
      }
      if (monetagPrimary.usedSdk && !monetagPrimary.noFillOrError) {
        return { ...monetagPrimary, network: 'monetag' };
      }
      if (!initialId) {
        if (CLEANADS_ENABLED) {
          const cleanAdsBackup = await tryShowCleanAdsRewarded(userId);
          if (cleanAdsBackup.done) {
            lastAdCompletedAt = Date.now();
            return { usedSdk: true, done: true, network: 'cleanads', message: '' };
          }
          if (cleanAdsBackup.usedSdk) return { ...cleanAdsBackup, network: 'cleanads' };
        }
        return monetagPrimary.usedSdk
          ? { ...monetagPrimary, network: 'monetag' }
          : { usedSdk: false, done: false, reason: 'unconfigured' };
      }
    }

    // If Adsgram isn't configured at all, try CleanAds -> Monetag directly
    if (!initialId) {
      const backupRes = await runBackupWaterfall();
      if (backupRes.usedSdk) return backupRes;
      return { usedSdk: false, done: false, reason: 'unconfigured' };
    }

    const recentlyDown =
      lastAdsgramFailureAt > 0 && Date.now() - lastAdsgramFailureAt < 90_000;
    const priorityBudgetMs = recentlyDown ? 4_000 : ADSGRAM_FALLBACK_AFTER_MS;
    const adsgramDeadline = Date.now() + priorityBudgetMs;

    // Ensure Adsgram SDK is loaded first (give Adsgram priority before falling back)
    if (!window.Adsgram) {
      let loaded = await waitForAdsgramSdk(recentlyDown ? 2000 : 4000);
      if (!loaded || !window.Adsgram) {
        loaded = await reloadAdsgramSdkScript(false);
        if (loaded && !window.Adsgram) {
          loaded = await waitForAdsgramSdk(2000);
        }
      }

      if (!loaded || !window.Adsgram) {
        if (PRIMARY_AD_NETWORK !== 'monetag') {
          const backupRes = await runBackupWaterfall();
          if (backupRes.usedSdk) return backupRes;
        }

        return {
          usedSdk: true,
          done: false,
          reason: 'timeout',
          message: 'এই মুহূর্তে কোনো অ্যাড (Adsgram/CleanAds/Monetag) লোড হয়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
        };
      }
    }

    // Try Adsgram (primary -> backup) within the priority load budget; running ads are never cut off
    const roundTargets =
      secondaryId && secondaryId !== initialId ? [initialId, secondaryId] : [initialId];

    let lastResult: SingleAttemptResult | null = null;
    let stopTryingAdsgram = false;
    let reloadedSession = false;

    for (let i = 0; i < roundTargets.length; i++) {
      const remainingBudget = adsgramDeadline - Date.now();
      if (remainingBudget <= 800) {
        break;
      }

      if (i > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
      }

      const budgetAfterPause = adsgramDeadline - Date.now();
      if (budgetAfterPause <= 800) {
        break;
      }

      const attemptLoadTimeoutMs =
        roundTargets.length > 1 && i === 0
          ? Math.min(budgetAfterPause, Math.max(2500, Math.floor(priorityBudgetMs * 0.6)))
          : budgetAfterPause;
      const res = await runSingleAdsgramAttempt(roundTargets[i], attemptLoadTimeoutMs);
      lastResult = res;

      if (res.done) {
        lastAdsgramFailureAt = 0;
        lastAdCompletedAt = Date.now();
        return { usedSdk: true, done: true, network: 'adsgram', message: '' };
      }

      // If an Adsgram ad actually started (or user skipped it), NEVER launch another ad on top!
      if (res.skipped || res.adStarted) {
        lastAdsgramFailureAt = 0;
        stopTryingAdsgram = true;
        break;
      }

      // Rate-limited by Adsgram — fall back immediately
      if (res.nonStopShow) {
        stopTryingAdsgram = true;
        break;
      }

      if (res.tooLongSession && !reloadedSession) {
        reloadedSession = true;
        await reloadAdsgramSdkScript(true);
      }
    }

    if (lastResult?.skipped || lastResult?.adStarted) {
      return {
        usedSdk: true,
        done: false,
        network: 'adsgram',
        message: 'অ্যাড সম্পূর্ণ দেখার আগেই বন্ধ করা হয়েছে। বোনাস পেতে পুরো অ্যাড দেখুন।',
      };
    }

    if (!stopTryingAdsgram) {
      lastAdsgramFailureAt = Date.now();
    }

    // Fallback waterfall: CleanAds -> Monetag
    if (PRIMARY_AD_NETWORK !== 'monetag') {
      const backupRes = await runBackupWaterfall();
      if (backupRes.usedSdk) return backupRes;
    }

    if (lastResult?.nonStopShow) {
      return {
        usedSdk: true,
        done: false,
        reason: 'rate_limit',
        message: 'খুব দ্রুত ক্লিক করা হয়েছে! ৫ সেকেন্ড পর আবার চেষ্টা করুন।',
      };
    }

    if (lastResult?.timedOut) {
      return {
        usedSdk: true,
        done: false,
        reason: 'timeout',
        message: '৫ মিনিটের মধ্যে অ্যাড লোড হয়নি। অনুগ্রহ করে অ্যাপ থেকে বের হয়ে আবার ঢুকুন।',
      };
    }

    if (lastResult?.tooLongSession) {
      return {
        usedSdk: true,
        done: false,
        reason: 'too_long_session',
        message: 'সেশন পুরনো হয়ে গেছে — অনুগ্রহ করে অ্যাপ থেকে বের হয়ে আবার ঢুকুন।',
      };
    }

    const rawMsg = lastResult?.rawMsg || '';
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
  } finally {
    adFlowInProgress = false;
  }
}
