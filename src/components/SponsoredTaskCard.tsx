import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { checkAdGuardDnsBlock, reloadAdsgramSdkScript } from '../lib/adguard.ts';

interface SponsoredTaskCardProps {
  blockId: string;
  rewardBdt: number;
  onReward: () => void;
  onAdGuardDetected?: () => void;
  onOpenAdGuardTutorial?: () => void;
}

type LoadStatus = 'loading' | 'ready' | 'empty';

/**
 * Renders the native `<adsgram-task>` web component (blockId format: `task-XXXX`)
 * with fast readiness detection, full-width off-opacity layout while fetching
 * (avoiding `sr-only` 1px collapse), and stable event listeners via ref so
 * parent re-renders never reset the loading state.
 */
export const SponsoredTaskCard: React.FC<SponsoredTaskCardProps> = ({
  blockId,
  rewardBdt,
  onReward,
  onAdGuardDetected,
  onOpenAdGuardTutorial,
}) => {
  const ref = useRef<HTMLElement | null>(null);
  const goSlotRef = useRef<HTMLDivElement | null>(null);
  const doneSlotRef = useRef<HTMLDivElement | null>(null);
  const onRewardRef = useRef(onReward);
  onRewardRef.current = onReward;
  const onAdGuardDetectedRef = useRef(onAdGuardDetected);
  onAdGuardDetectedRef.current = onAdGuardDetected;

  const [status, setStatus] = useState<LoadStatus>('loading');
  const [dnsBlocked, setDnsBlocked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [waitingNextTask, setWaitingNextTask] = useState(false);
  const waitingNextTaskRef = useRef(false);
  waitingNextTaskRef.current = waitingNextTask;
  const [nextTaskSeconds, setNextTaskSeconds] = useState(0);
  const [freshTaskBanner, setFreshTaskBanner] = useState(false);
  const [autoRetrySeconds, setAutoRetrySeconds] = useState(0);

  const cleanBlockId = blockId.trim();
  const isValidBlock = /^task-\d+$/i.test(cleanBlockId);
  const isTelegram = typeof window !== 'undefined' && Boolean(window.Telegram?.WebApp?.initData);

  const handleRetryLoad = () => {
    setWaitingNextTask(false);
    setNextTaskSeconds(0);
    setAutoRetrySeconds(0);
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
    setStatus('loading');
    setDnsBlocked(false);
    setWaitingNextTask(false);
    setNextTaskSeconds(0);
    setAutoRetrySeconds(0);

    const handleReward = () => {
      onRewardRef.current();
      if (!disposed) {
        setFreshTaskBanner(false);
        setWaitingNextTask(true);
        setNextTaskSeconds(32);
      }
    };
    const handleEmpty = () => {
      if (disposed) return;
      setWaitingNextTask(false);
      setNextTaskSeconds(0);
      setStatus('empty');
      void checkAdGuardDnsBlock().then((res) => {
        if (!disposed && res.blocked) {
          setDnsBlocked(true);
          onAdGuardDetectedRef.current?.();
        }
      });
    };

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

    const markReadyIfRendered = () => {
      if (disposed) return;
      if (hasRenderedContent()) {
        setStatus('ready');
      }
    };

    el.addEventListener('reward', handleReward);
    el.addEventListener('onBannerNotFound', handleEmpty);
    el.addEventListener('onError', handleEmpty);
    el.addEventListener('onTooLongSession', handleEmpty);

    const mutationObserver = new MutationObserver(markReadyIfRendered);
    mutationObserver.observe(el, { childList: true, subtree: true, attributes: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(markReadyIfRendered);
      resizeObserver.observe(el);
    }

    if (typeof customElements !== 'undefined' && 'whenDefined' in customElements) {
      void customElements.whenDefined('adsgram-task').then(() => {
        if (!disposed) markReadyIfRendered();
      });
    }

    // Immediate + fast polling so ready tasks reveal without delay and
    // new tasks after completion are detected immediately.
    markReadyIfRendered();
    const interval = window.setInterval(() => {
      if (disposed) return;
      markReadyIfRendered();
      if (waitingNextTaskRef.current && isGoSlotActive()) {
        waitingNextTaskRef.current = false;
        setWaitingNextTask(false);
        setNextTaskSeconds(0);
        setFreshTaskBanner(true);
        window.setTimeout(() => {
          if (!disposed) setFreshTaskBanner(false);
        }, 3000);
      }
    }, 250);

    // Stop spinning after 2 minutes if no banner event fired
    const timeout = window.setTimeout(() => {
      if (!disposed && !hasRenderedContent()) {
        setStatus('empty');
      }
    }, 120_000);

    return () => {
      disposed = true;
      el.removeEventListener('reward', handleReward);
      el.removeEventListener('onBannerNotFound', handleEmpty);
      el.removeEventListener('onError', handleEmpty);
      el.removeEventListener('onTooLongSession', handleEmpty);
      mutationObserver.disconnect();
      resizeObserver?.disconnect();
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [attempt, cleanBlockId, isTelegram, isValidBlock]);

  // Countdown while Adsgram prepares the next task (~30s) after completing one
  useEffect(() => {
    if (!waitingNextTask) return;
    const timer = window.setInterval(() => {
      setNextTaskSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          // Fallback force-reload if the closed shadow DOM didn't switch to Go yet
          setWaitingNextTask(false);
          setAttempt((a) => a + 1);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [waitingNextTask]);

  // Auto-retry in background if temporarily empty (not DNS blocked)
  useEffect(() => {
    if (status !== 'empty' || dnsBlocked || attempt >= 5) {
      setAutoRetrySeconds(0);
      return;
    }
    setAutoRetrySeconds(15);
    const timer = window.setInterval(() => {
      setAutoRetrySeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setAttempt((a) => a + 1);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [attempt, dnsBlocked, status]);

  if (!isValidBlock) return null;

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
            <div className="flex flex-col items-center justify-center py-4 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E6F6EA] to-[#D1F2DC] text-[#15803D]">
                <Loader2 className="h-5 w-5 animate-spin" strokeWidth={2.3} />
              </div>
              <p className="mt-3 text-sm font-bold text-[#0C2316]">
                নতুন টাস্ক লোড হচ্ছে...
              </p>
              <p className="mt-1 text-xs text-[#506C5B]">
                লোড হতে ৩০ সেকেন্ড থেকে ২ মিনিট সময় লাগতে পারে, অনুগ্রহ করে অপেক্ষা করুন।
              </p>
              <div className="mt-4 w-full space-y-2.5">
                <div className="flex items-center gap-3 rounded-xl border border-[#DCECE0] bg-[#EFF7F1] p-3">
                  <div className="h-11 w-11 shrink-0 animate-pulse rounded-xl bg-[#D2E8D6]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-3/5 animate-pulse rounded-full bg-[#D2E8D6]" />
                    <div className="h-2.5 w-2/5 animate-pulse rounded-full bg-[#DCECE0]" />
                  </div>
                  <button
                    type="button"
                    disabled
                    className="inline-flex h-9 w-[92px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#16A34A]/85 px-2 text-[11px] font-bold text-white cursor-wait"
                  >
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Loading...
                  </button>
                </div>
                <div className="flex items-center gap-3 rounded-xl border border-[#DCECE0] bg-[#EFF7F1]/80 p-3 opacity-80">
                  <div className="h-11 w-11 shrink-0 animate-pulse rounded-xl bg-[#D2E8D6]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-2/4 animate-pulse rounded-full bg-[#D2E8D6]" />
                    <div className="h-2.5 w-1/3 animate-pulse rounded-full bg-[#DCECE0]" />
                  </div>
                  <button
                    type="button"
                    disabled
                    className="inline-flex h-9 w-[92px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#16A34A]/70 px-2 text-[11px] font-bold text-white cursor-wait"
                  >
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Loading...
                  </button>
                </div>
              </div>
            </div>
          )}

          {status === 'empty' && (
            <div className="flex flex-col items-center justify-center py-5 text-center">
              {dnsBlocked ? (
                <>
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
                </>
              ) : (
                <>
                  <p className="text-sm font-bold text-[#0C2316]">এই মুহূর্তে নতুন টাস্ক পাওয়া যায়নি</p>
                  <p className="mt-1 text-xs text-[#506C5B]">
                    {autoRetrySeconds > 0
                      ? `${autoRetrySeconds} সেকেন্ড পর রিফ্রেশ ছাড়াই অটো নতুন টাস্ক চেক করা হবে...`
                      : 'কিছুক্ষণ পর আবার চেষ্টা করুন — নতুন টাস্ক এলেই এখানে দেখা যাবে।'}
                  </p>
                  <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleRetryLoad}
                      className="leaf-btn-primary inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry Load
                    </button>
                    {onOpenAdGuardTutorial && (
                      <button
                        type="button"
                        onClick={onOpenAdGuardTutorial}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#F5D799] bg-[#FFFBEB] px-3.5 text-xs font-bold text-[#B45309]"
                      >
                        AdGuard DNS? নিয়ম দেখুন
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {status === 'ready' && waitingNextTask && (
            <div className="mb-3 flex items-center justify-between gap-2.5 rounded-xl border border-[#BCE2C5] bg-[#EDF9F0] px-3 py-2.5 text-xs text-[#15803D]">
              <div className="flex items-center gap-2 font-bold">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>টাস্ক সম্পন্ন! পরের টাস্ক অটো লোড হচ্ছে...</span>
              </div>
              <span className="shrink-0 rounded-lg bg-white px-2 py-0.5 font-mono text-[11px] font-extrabold tabular-nums ring-1 ring-[#CBE6D0]">
                {nextTaskSeconds}s
              </span>
            </div>
          )}

          {status === 'ready' && !waitingNextTask && freshTaskBanner && (
            <div className="mb-3 rounded-xl border border-[#BCE2C5] bg-[#EDF9F0] px-3 py-2 text-xs font-bold text-[#15803D]">
              ✨ নতুন টাস্ক লোড হয়েছে! এখনই সম্পন্ন করে বোনাস নিন।
            </div>
          )}

          {/* Keep full width layout during load so custom element measures and reveals instantly */}
          <div
            className={
              status === 'ready'
                ? `relative block w-full transition-opacity ${
                    waitingNextTask ? 'pointer-events-none opacity-55' : 'opacity-100'
                  }`
                : 'pointer-events-none absolute inset-x-0 top-0 w-full opacity-0'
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
                className="leaf-sponsored-btn leaf-btn-primary"
              >
                Go
              </div>,
              <div slot="claim" className="leaf-sponsored-btn leaf-sponsored-btn-claim">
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
