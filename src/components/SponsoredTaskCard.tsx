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

/**
 * Renders the native `<adsgram-task>` web component (blockId format: `task-XXXX`)
 * with fast readiness detection, clean loading state whenever no task is ready,
 * and stable event listeners via ref so parent re-renders never reset loading state.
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

    const isActionableTaskVisible = () =>
      hasRenderedContent() && (isGoSlotActive() || isClaimSlotActive());

    const handleReward = () => {
      onRewardRef.current();
      if (disposed) return;
      // Hide completed task and keep showing loading while Adsgram fetches the next task
      setFreshTaskBanner(false);
      setWaitingNextTask(true);
      waitingNextTaskRef.current = true;
      setStatus('loading');
    };

    const handleEmpty = () => {
      if (disposed) return;
      // Never show "no task found" — stay in loading unless AdGuard DNS is detected
      setStatus('loading');
      void checkAdGuardDnsBlock().then((res) => {
        if (!disposed && res.blocked) {
          waitingNextTaskRef.current = false;
          setWaitingNextTask(false);
          setStatus('dns_blocked');
          onAdGuardDetectedRef.current?.();
        }
      });
    };

    const markReadyIfActive = () => {
      if (disposed) return;
      if (waitingNextTaskRef.current) {
        if (isGoSlotActive()) {
          waitingNextTaskRef.current = false;
          setWaitingNextTask(false);
          setStatus('ready');
          setFreshTaskBanner(true);
          window.setTimeout(() => {
            if (!disposed) setFreshTaskBanner(false);
          }, 3000);
        }
        return;
      }
      if (isActionableTaskVisible()) {
        setStatus('ready');
      }
    };

    el.addEventListener('reward', handleReward);
    el.addEventListener('onBannerNotFound', handleEmpty);
    el.addEventListener('onError', handleEmpty);
    el.addEventListener('onTooLongSession', handleEmpty);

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

    // After 5 minutes on initial load, check DNS or prompt exit/reopen while still showing loading
    const timeout = window.setTimeout(() => {
      if (!disposed && !waitingNextTaskRef.current && !isActionableTaskVisible()) {
        void checkAdGuardDnsBlock().then((res) => {
          if (disposed) return;
          if (res.blocked) {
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
                টাস্ক পাওয়া গেলে এখানেই দেখা যাবে, অনুগ্রহ করে অপেক্ষা করুন।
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

          {/* Keep full width layout during load/next-check so custom element measures and swaps without remounting */}
          <div
            className={
              hideNativeTask
                ? 'pointer-events-none absolute inset-x-0 top-0 w-full opacity-0'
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
                className="leaf-sponsored-btn leaf-btn-primary"
              >
                Go
              </div>,
              <div
                ref={claimSlotRef}
                slot="claim"
                className="leaf-sponsored-btn leaf-sponsored-btn-claim"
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
