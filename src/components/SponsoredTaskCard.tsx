import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';

interface SponsoredTaskCardProps {
  blockId: string;
  rewardBdt: number;
  onReward: () => void;
}

type LoadStatus = 'loading' | 'ready' | 'empty';

/**
 * Renders the native `<adsgram-task>` web component (blockId format: `task-XXXX`)
 * with a polished emerald loading skeleton while tasks fetch (30s–2m on slow networks),
 * automatic ready detection, and a Retry state if no task is returned.
 */
export const SponsoredTaskCard: React.FC<SponsoredTaskCardProps> = ({
  blockId,
  rewardBdt,
  onReward,
}) => {
  const ref = useRef<HTMLElement | null>(null);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [attempt, setAttempt] = useState(0);

  const cleanBlockId = blockId.trim();
  const isValidBlock = cleanBlockId.startsWith('task-');
  const isTelegram = typeof window !== 'undefined' && Boolean(window.Telegram?.WebApp?.initData);

  useEffect(() => {
    const el = ref.current;
    if (!el || !isValidBlock || !isTelegram) return;

    setStatus('loading');

    const handleReward = () => {
      onReward();
    };
    const handleEmpty = () => {
      setStatus('empty');
    };

    const markReadyIfRendered = () => {
      if (el.offsetHeight > 28) {
        setStatus('ready');
      }
    };

    el.addEventListener('reward', handleReward);
    el.addEventListener('onBannerNotFound', handleEmpty);
    el.addEventListener('onError', handleEmpty);
    el.addEventListener('onTooLongSession', handleEmpty);

    const observer = new MutationObserver(markReadyIfRendered);
    observer.observe(el, { childList: true, subtree: true, attributes: true });

    const interval = window.setInterval(markReadyIfRendered, 600);
    // Stop spinning after 2 minutes if no banner event fired
    const timeout = window.setTimeout(() => {
      setStatus((prev) => (prev === 'loading' && el.offsetHeight <= 28 ? 'empty' : prev));
    }, 120_000);

    return () => {
      el.removeEventListener('reward', handleReward);
      el.removeEventListener('onBannerNotFound', handleEmpty);
      el.removeEventListener('onError', handleEmpty);
      el.removeEventListener('onTooLongSession', handleEmpty);
      observer.disconnect();
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [attempt, cleanBlockId, isTelegram, isValidBlock, onReward]);

  if (!isValidBlock) return null;

  return (
    <div className="leaf-card overflow-hidden p-4 sm:p-5 md:col-span-2">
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
        <>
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
                <div className="flex animate-pulse items-center gap-3 rounded-xl bg-[#EFF7F1] p-3">
                  <div className="h-11 w-11 shrink-0 rounded-xl bg-[#D2E8D6]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-3/5 rounded-full bg-[#D2E8D6]" />
                    <div className="h-2.5 w-2/5 rounded-full bg-[#DCECE0]" />
                  </div>
                  <div className="h-9 w-[74px] shrink-0 rounded-xl bg-[#CBE4D0]" />
                </div>
                <div className="flex animate-pulse items-center gap-3 rounded-xl bg-[#EFF7F1] p-3 opacity-70">
                  <div className="h-11 w-11 shrink-0 rounded-xl bg-[#D2E8D6]" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-2/4 rounded-full bg-[#D2E8D6]" />
                    <div className="h-2.5 w-1/3 rounded-full bg-[#DCECE0]" />
                  </div>
                  <div className="h-9 w-[74px] shrink-0 rounded-xl bg-[#CBE4D0]" />
                </div>
              </div>
            </div>
          )}

          {status === 'empty' && (
            <div className="flex flex-col items-center justify-center py-5 text-center">
              <p className="text-sm font-bold text-[#0C2316]">এই মুহূর্তে নতুন টাস্ক পাওয়া যায়নি</p>
              <p className="mt-1 text-xs text-[#506C5B]">
                কিছুক্ষণ পর আবার চেষ্টা করুন — নতুন টাস্ক এলেই এখানে দেখা যাবে।
              </p>
              <button
                type="button"
                onClick={() => setAttempt((prev) => prev + 1)}
                className="leaf-btn-primary mt-3.5 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Load
              </button>
            </div>
          )}

          <div className={status === 'ready' ? 'block' : 'sr-only'}>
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
              <div slot="button" className="leaf-sponsored-btn leaf-btn-primary">
                Go
              </div>,
              <div slot="claim" className="leaf-sponsored-btn leaf-sponsored-btn-claim">
                Claim
              </div>,
              <div slot="done" className="leaf-sponsored-btn leaf-sponsored-btn-done">
                Done
              </div>,
            )}
          </div>
        </>
      )}
    </div>
  );
};
