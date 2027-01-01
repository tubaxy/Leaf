import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { checkAdGuardDnsBlock, reloadAdsgramSdkScript } from '../lib/adguard.ts';
import { ADSGRAM_LOAD_TIMEOUT_MS } from '../lib/telegram.ts';

interface SponsoredTaskCardProps {
  blockId: string;
  rewardBdt: number;
  onReward: () => void;
  onAdGuardDetected?: () => void;
  onOpenAdGuardTutorial?: () => void;
  onAdLoadTimeout?: () => void;
}

type LoadStatus = 'loading' | 'ready' | 'dns_blocked';

const SESSION_COMPLETED_KEY = 'leaf_completed_adsgram_tasks_v1';
const ADV_LOADED_EVENT = 'leaf:adsgram-adv-loaded';
const completedTaskSignatures = new Set<string>();
const latestTaskSignatureByBlock = new Map<string, string>();
let fetchObserverAttempted = false;
let fetchObserverActive = false;

function hydrateCompletedSignatures() {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(SESSION_COMPLETED_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string' && item) completedTaskSignatures.add(item);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function persistCompletedSignature(sig: string) {
  if (!sig) return;
  completedTaskSignatures.add(sig);
  if (typeof window === 'undefined') return;
  try {
    const arr = Array.from(completedTaskSignatures).slice(-50);
    window.sessionStorage.setItem(SESSION_COMPLETED_KEY, JSON.stringify(arr));
  } catch {
    // Ignore storage errors
  }
}

function normalizeTaskKey(blockId: string): string {
  return blockId.trim().toLowerCase().replace(/^task-/, '');
}

function getLatestSignatureForBlock(blockId: string): string {
  const num = normalizeTaskKey(blockId);
  return (
    latestTaskSignatureByBlock.get(num) ||
    latestTaskSignatureByBlock.get(blockId.trim().toLowerCase()) ||
    ''
  );
}

function extractTaskSignatureFromAdvJson(json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const banners = (json as { banners?: unknown[] }).banners;
  if (!Array.isArray(banners) || banners.length === 0) return '';
  const first = banners[0] as {
    campaignId?: number | string;
    bannerType?: string;
    banner?: {
      bannerAssets?:
        | Array<{ name?: string; value?: string }>
        | Record<string, { name?: string; value?: string }>;
    };
  };
  if (!first || typeof first !== 'object') return '';
  if (first.bannerType && first.bannerType !== 'RewardTask' && first.bannerType !== 'AdsgramInline') {
    return '';
  }

  let title = '';
  let url = '';
  const assets = first.banner?.bannerAssets;
  if (assets && typeof assets === 'object') {
    const list = Array.isArray(assets) ? assets : Object.values(assets);
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      if (entry.name === 'title' && typeof entry.value === 'string') title = entry.value.trim();
      if (entry.name === 'url' && typeof entry.value === 'string') url = entry.value.trim();
    }
  }

  const cid = first.campaignId != null ? String(first.campaignId).trim() : '';
  if (!cid && !title && !url) return '';
  return `${cid}::${title}::${url}`;
}

function installAdsgramFetchObserver() {
  if (typeof window === 'undefined' || fetchObserverAttempted) return;
  fetchObserverAttempted = true;
  hydrateCompletedSignatures();

  try {
    const currentFetch = window.fetch;
    if (typeof currentFetch !== 'function') return;

    const origFetch = currentFetch.bind(window);
    const wrappedFetch = async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      let advBlockKey = '';
      try {
        const reqUrl =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (reqUrl && reqUrl.includes('api.adsgram.ai/adv')) {
          const parsedUrl = new URL(reqUrl);
          advBlockKey = normalizeTaskKey(parsedUrl.searchParams.get('blockId') || '');
          if (advBlockKey) {
            latestTaskSignatureByBlock.delete(advBlockKey);
          }
        }
      } catch {
        // Never interfere with network requests
      }

      const response = await origFetch(input, init);
      if (advBlockKey) {
        if (!response.ok) {
          latestTaskSignatureByBlock.delete(advBlockKey);
        } else {
          void response
            .clone()
            .json()
            .then((data) => {
              const sig = extractTaskSignatureFromAdvJson(data);
              if (sig) {
                latestTaskSignatureByBlock.set(advBlockKey, sig);
              } else {
                latestTaskSignatureByBlock.delete(advBlockKey);
              }
              window.dispatchEvent(new CustomEvent(ADV_LOADED_EVENT, { detail: advBlockKey }));
            })
            .catch(() => {
              latestTaskSignatureByBlock.delete(advBlockKey);
            });
        }
      }
      return response;
    };

    const desc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (!desc || desc.writable || desc.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: wrappedFetch,
        writable: true,
        configurable: true,
      });
      fetchObserverActive = window.fetch === wrappedFetch;
    }
  } catch {
    fetchObserverActive = false;
  }
}

if (typeof window !== 'undefined') {
  installAdsgramFetchObserver();
}

/**
 * Renders the native `<adsgram-task>` web component (blockId format: `task-XXXX`)
 * with clean loading until an uncompleted actionable task is ready, hides the
 * completed task immediately on reward, and auto-fetches the next genuinely new
 * task without requiring a page refresh.
 */
export const SponsoredTaskCard: React.FC<SponsoredTaskCardProps> = ({
  blockId,
  rewardBdt,
  onReward,
  onAdGuardDetected,
  onOpenAdGuardTutorial,
  onAdLoadTimeout,
}) => {
  const ref = useRef<HTMLElement | null>(null);
  const goSlotRef = useRef<HTMLDivElement | null>(null);
  const claimSlotRef = useRef<HTMLDivElement | null>(null);
  const doneSlotRef = useRef<HTMLDivElement | null>(null);
  const activeSignatureRef = useRef<string>('');
  const onRewardRef = useRef(onReward);
  onRewardRef.current = onReward;
  const onAdGuardDetectedRef = useRef(onAdGuardDetected);
  onAdGuardDetectedRef.current = onAdGuardDetected;
  const onAdLoadTimeoutRef = useRef(onAdLoadTimeout);
  onAdLoadTimeoutRef.current = onAdLoadTimeout;

  const [status, setStatus] = useState<LoadStatus>('loading');
  const [attempt, setAttempt] = useState(0);
  const [waitingNextTask, setWaitingNextTask] = useState(false);
  const waitingNextTaskRef = useRef(false);
  waitingNextTaskRef.current = waitingNextTask;
  const [freshTaskBanner, setFreshTaskBanner] = useState(false);

  const cleanBlockId = blockId.trim();
  const isValidBlock = /^task-\d+$/i.test(cleanBlockId);
  const isTelegram = typeof window !== 'undefined' && Boolean(window.Telegram?.WebApp?.initData);

  const handleRetryLoad = () => {
    setWaitingNextTask(false);
    setFreshTaskBanner(false);
    if (typeof customElements === 'undefined' || !customElements.get('adsgram-task')) {
      void reloadAdsgramSdkScript().then(() => {
        setAttempt((prev) => prev + 1);
      });
      return;
    }
    setAttempt((prev) => prev + 1);
  };

  useEffect(() => {
    const el = ref.current;
    if (!el || !isValidBlock || !isTelegram) return;

    let disposed = false;
    let rewardLockedUntil = 0;
    let nextPollTimeoutId: number | null = null;
    setStatus('loading');
    setWaitingNextTask(false);

    const hasRenderedContent = () => {
      const rect = el.getBoundingClientRect();
      return el.offsetHeight > 24 || rect.height > 24;
    };

    const isGoSlotActive = () => {
      const goEl = goSlotRef.current;
      const doneEl = doneSlotRef.current;
      if (!goEl) return false;
      const goH = goEl.getBoundingClientRect().height;
      const doneH = doneEl ? doneEl.getBoundingClientRect().height : 0;
      return goH > 10 && doneH <= 2;
    };

    const isClaimSlotActive = () => {
      const claimEl = claimSlotRef.current;
      const doneEl = doneSlotRef.current;
      if (!claimEl) return false;
      const claimH = claimEl.getBoundingClientRect().height;
      const doneH = doneEl ? doneEl.getBoundingClientRect().height : 0;
      return claimH > 10 && doneH <= 2;
    };

    const hasSkeletonInShadow = () => {
      try {
        return Boolean(el.shadowRoot?.querySelector('[class*="skeleton"]'));
      } catch {
        return false;
      }
    };

    const isUncompletedTask = () => {
      const sig = getLatestSignatureForBlock(cleanBlockId);
      if (!sig) {
        // Never treat Adsgram's initial pre-fetch skeleton state as ready when fetch observer is active
        return !fetchObserverActive;
      }
      return !completedTaskSignatures.has(sig);
    };

    const isActionableTaskVisible = () =>
      hasRenderedContent() &&
      !hasSkeletonInShadow() &&
      (isGoSlotActive() || isClaimSlotActive()) &&
      isUncompletedTask();

    const clearNextPoll = () => {
      if (nextPollTimeoutId !== null) {
        window.clearTimeout(nextPollTimeoutId);
        nextPollTimeoutId = null;
      }
    };

    const scheduleBackgroundRecheck = (delayMs: number) => {
      clearNextPoll();
      nextPollTimeoutId = window.setTimeout(() => {
        if (disposed) return;
        // Only remount while still hidden in loading so we check smoothly for a new task without refresh
        if (!isActionableTaskVisible()) {
          waitingNextTaskRef.current = false;
          setWaitingNextTask(false);
          setAttempt((prev) => prev + 1);
        }
      }, delayMs);
    };

    const handleReward = () => {
      onRewardRef.current();
      if (disposed) return;

      // Mark the just-completed task as completed so it can never be shown again
      const sig = activeSignatureRef.current || getLatestSignatureForBlock(cleanBlockId);
      if (sig) persistCompletedSignature(sig);
      activeSignatureRef.current = '';
      latestTaskSignatureByBlock.delete(normalizeTaskKey(cleanBlockId));

      rewardLockedUntil = Date.now() + 4000;
      setFreshTaskBanner(false);
      setWaitingNextTask(true);
      waitingNextTaskRef.current = true;
      setStatus('loading');

      // Adsgram refetches internally at 30s; if no new task appears by 35s, recheck cleanly
      scheduleBackgroundRecheck(35_000);
    };

    const handleNoFill = () => {
      if (disposed) return;
      latestTaskSignatureByBlock.delete(normalizeTaskKey(cleanBlockId));
      setStatus('loading');
      // Normal no-fill / session refresh — NEVER trigger AdGuard warning!
      scheduleBackgroundRecheck(35_000);
    };

    const handleError = () => {
      if (disposed) return;
      latestTaskSignatureByBlock.delete(normalizeTaskKey(cleanBlockId));
      setStatus('loading');
      void checkAdGuardDnsBlock().then((res) => {
        if (disposed) return;
        if (res.blocked) {
          clearNextPoll();
          waitingNextTaskRef.current = false;
          setWaitingNextTask(false);
          setStatus('dns_blocked');
          onAdGuardDetectedRef.current?.();
        } else {
          // Stay in loading and re-check smoothly for a new task without page refresh
          scheduleBackgroundRecheck(35_000);
        }
      });
    };

    const markReadyIfActive = () => {
      if (disposed) return;
      if (Date.now() < rewardLockedUntil) return;

      if (waitingNextTaskRef.current) {
        if (isGoSlotActive() && !hasSkeletonInShadow() && isUncompletedTask()) {
          clearNextPoll();
          waitingNextTaskRef.current = false;
          setWaitingNextTask(false);
          activeSignatureRef.current = getLatestSignatureForBlock(cleanBlockId);
          setStatus('ready');
          setFreshTaskBanner(true);
          window.setTimeout(() => {
            if (!disposed) setFreshTaskBanner(false);
          }, 3000);
        }
        return;
      }

      if (isActionableTaskVisible()) {
        clearNextPoll();
        activeSignatureRef.current = getLatestSignatureForBlock(cleanBlockId);
        setStatus('ready');
      }
    };

    const handleAdvLoaded = () => {
      if (!disposed) markReadyIfActive();
    };

    window.addEventListener(ADV_LOADED_EVENT, handleAdvLoaded);
    el.addEventListener('reward', handleReward);
    el.addEventListener('onBannerNotFound', handleNoFill);
    el.addEventListener('onError', handleError);
    el.addEventListener('onTooLongSession', handleNoFill);

    const mutationObserver = new MutationObserver(markReadyIfActive);
    mutationObserver.observe(el, { childList: true, subtree: true, attributes: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(markReadyIfActive);
      resizeObserver.observe(el);
    }

    if (typeof customElements !== 'undefined' && 'whenDefined' in customElements) {
      void customElements.whenDefined('adsgram-task').then(() => {
        if (!disposed) markReadyIfActive();
      });
    }

    markReadyIfActive();
    const interval = window.setInterval(() => {
      if (!disposed) markReadyIfActive();
    }, 250);

    // If after 5 minutes on initial attempt still no task loaded, verify DNS or trigger 5-min modal
    const timeout = window.setTimeout(() => {
      if (!disposed && !waitingNextTaskRef.current && !isActionableTaskVisible()) {
        void checkAdGuardDnsBlock().then((res) => {
          if (disposed) return;
          if (res.blocked) {
            clearNextPoll();
            setStatus('dns_blocked');
            onAdGuardDetectedRef.current?.();
          } else if (attempt === 0) {
            onAdLoadTimeoutRef.current?.();
          }
        });
      }
    }, ADSGRAM_LOAD_TIMEOUT_MS);

    return () => {
      disposed = true;
      clearNextPoll();
      window.removeEventListener(ADV_LOADED_EVENT, handleAdvLoaded);
      el.removeEventListener('reward', handleReward);
      el.removeEventListener('onBannerNotFound', handleNoFill);
      el.removeEventListener('onError', handleError);
      el.removeEventListener('onTooLongSession', handleNoFill);
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [attempt, cleanBlockId, isTelegram, isValidBlock]);

  if (!isValidBlock) return null;

  const hideNativeTask = status !== 'ready' || waitingNextTask;

  return (
    <div className="leaf-card relative overflow-hidden p-4 sm:p-5">
      {!isTelegram ? (
        <div className="flex flex-col items-center justify-center py-5 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E8F5EB] text-[#15803D]">
            <Loader2 className="h-5 w-5" />
          </div>
          <p className="mt-2.5 text-sm font-bold text-[#0C2316]">Partner Tasks</p>
          <p className="mt-1 max-w-xs text-xs text-[#506C5B]">
            Telegram Mini App এর ভেতরে ওপেন করলেই আনলিমিটেড টাস্ক লোড হবে।
          </p>
        </div>
      ) : (
        <div className="relative">
          {status === 'loading' && (
            <div className="flex flex-col items-center justify-center py-6 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E6F6EA] to-[#D1F2DC] text-[#15803D]">
                <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2.3} />
              </div>
              <p className="mt-3 text-sm font-bold text-[#0C2316]">
                নতুন টাস্ক লোড হচ্ছে...
              </p>
              <p className="mt-1 text-xs text-[#506C5B]">
                টাস্ক লোড হতে কিছুটা সময় লাগতে পারে, অনুগ্রহ করে অপেক্ষা করুন।
              </p>
            </div>
          )}

          {status === 'dns_blocked' && (
            <div className="flex flex-col items-center justify-center py-5 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FFF3E6] text-[#D97706] ring-1 ring-[#FCD9B6]">
                <ShieldAlert className="h-5 w-5" />
              </span>
              <p className="mt-2.5 text-sm font-extrabold text-[#92400E]">
                AdGuard / Private DNS চালু আছে!
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#78350F]">
                অ্যাড ও টাস্ক লোড করতে ফোনের Settings থেকে AdGuard / Private DNS বন্ধ (Off) করুন।
              </p>
              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                {onOpenAdGuardTutorial && (
                  <button
                    type="button"
                    onClick={onOpenAdGuardTutorial}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#D97706] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#B45309]"
                  >
                    বন্ধ করার নিয়ম দেখুন
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRetryLoad}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#CBE6D0] bg-white px-4 text-xs font-semibold text-[#0C2316]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry Load
                </button>
              </div>
            </div>
          )}

          {status === 'ready' && !waitingNextTask && freshTaskBanner && (
            <div className="mb-3 rounded-xl border border-[#BCE2C5] bg-[#EDF9F0] px-3 py-2 text-xs font-bold text-[#15803D]">
              ✨ নতুন টাস্ক লোড হয়েছে! এখনই সম্পন্ন করে বোনাস নিন।
            </div>
          )}

          {/* Keep full width layout during load/next-check so custom element measures and swaps smoothly */}
          <div
            aria-hidden={hideNativeTask}
            onClickCapture={(e) => {
              if (hideNativeTask) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            className={
              hideNativeTask
                ? 'pointer-events-none invisible absolute inset-x-0 top-0 w-full select-none opacity-0'
                : 'relative block w-full transition-opacity opacity-100'
            }
          >
            {React.createElement(
              'adsgram-task',
              {
                key: `${cleanBlockId}-${attempt}`,
                ref,
                'data-block-id': cleanBlockId,
                'data-debug': 'false',
                'data-debug-console': 'false',
                class: 'leaf-sponsored-task',
              },
              <span slot="reward" className="leaf-sponsored-reward tabular-nums">
                +৳{rewardBdt.toFixed(2)}
              </span>,
              <div
                ref={goSlotRef}
                slot="button"
                aria-disabled={hideNativeTask}
                tabIndex={hideNativeTask ? -1 : 0}
                onClickCapture={(e) => {
                  if (hideNativeTask) {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                className={`leaf-sponsored-btn leaf-btn-primary ${hideNativeTask ? 'pointer-events-none opacity-50' : ''}`}
              >
                Go
              </div>,
              <div
                ref={claimSlotRef}
                slot="claim"
                aria-disabled={hideNativeTask}
                tabIndex={hideNativeTask ? -1 : 0}
                onClickCapture={(e) => {
                  if (hideNativeTask) {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                className={`leaf-sponsored-btn leaf-sponsored-btn-claim ${hideNativeTask ? 'pointer-events-none opacity-50' : ''}`}
              >
                Claim
              </div>,
              <div
                ref={doneSlotRef}
                slot="done"
                className="leaf-sponsored-btn leaf-sponsored-btn-done"
              >
                Done
              </div>,
            )}
          </div>
        </div>
      )}
    </div>
  );
};
