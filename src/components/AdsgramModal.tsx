import React, { useEffect, useState } from 'react';
import { CheckCircle2, Play, X } from 'lucide-react';
import type { TaskItem } from '../../shared/types.ts';
import { LeafLogo } from './LeafLogo.tsx';

interface AdsgramModalProps {
  task: TaskItem | null;
  onClose: () => void;
  onRewardReady: (task: TaskItem) => void;
}

const AD_DURATION_SECONDS = 5;

export const AdsgramModal: React.FC<AdsgramModalProps> = ({
  task,
  onClose,
  onRewardReady,
}) => {
  const [remaining, setRemaining] = useState(AD_DURATION_SECONDS);
  const [claimed, setClaimed] = useState(false);

  useEffect(() => {
    if (!task) return;
    setRemaining(AD_DURATION_SECONDS);
    setClaimed(false);

    const timer = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [task]);

  if (!task) return null;

  const progress = ((AD_DURATION_SECONDS - remaining) / AD_DURATION_SECONDS) * 100;

  const handleClaim = () => {
    if (remaining > 0 || claimed) return;
    setClaimed(true);
    onRewardReady(task);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#102A1C]/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adsgram-modal-title"
    >
      <div className="w-full max-w-sm overflow-hidden rounded-3xl bg-white border border-[#D5E6D2] shadow-xl">
        <div className="flex items-center justify-between border-b border-[#EBF4EA] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Play className="h-4 w-4 text-[#16A34A]" />
            <span id="adsgram-modal-title" className="text-sm font-semibold text-[#102A1C]">
              Video Reward
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#4A6B57] hover:bg-[#EBF4EA] transition-colors"
            aria-label="Close ad"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 text-center">
          <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-3xl bg-[#EBF4EA]">
            <LeafLogo size={68} animated />
          </div>

          <h3 className="mt-4 text-lg font-bold text-[#102A1C]">{task.titleBn}</h3>
          <p className="mt-1 text-xs text-[#4A6B57]">{task.title}</p>

          <div className="mt-5 rounded-2xl bg-[#F4F9F3] px-4 py-3 border border-[#E2EFE0]">
            <div className="text-xs text-[#4A6B57]">Sponsored Reward</div>
            <div className="mt-0.5 text-2xl font-bold text-[#15803D] tabular-nums">
              +৳{task.rewardBdt.toFixed(2)}
            </div>
          </div>

          <div className="mt-5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#EBF4EA]">
              <div
                className="h-full rounded-full bg-[#16A34A] transition-all duration-700 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="mt-2 text-xs font-medium text-[#4A6B57] tabular-nums">
              {remaining > 0 ? `Please wait ${remaining}s to unlock reward` : 'Ad completed — claim your Taka'}
            </div>
          </div>

          <button
            type="button"
            disabled={remaining > 0 || claimed}
            onClick={handleClaim}
            className={`mt-5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold transition-all ${
              remaining === 0 && !claimed
                ? 'bg-[#16A34A] text-white hover:bg-[#15803D] active:scale-[0.98]'
                : 'bg-[#EBF4EA] text-[#6B8B76] cursor-not-allowed'
            }`}
          >
            {remaining === 0 ? (
              <>
                <CheckCircle2 className="h-4 w-4" />
                Claim ৳{task.rewardBdt.toFixed(2)} Now
              </>
            ) : (
              `Unlocking in ${remaining}s`
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
