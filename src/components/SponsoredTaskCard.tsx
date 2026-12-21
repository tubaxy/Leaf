import React, { useEffect, useRef, useState } from 'react';

interface SponsoredTaskCardProps {
  blockId: string;
  rewardBdt: number;
  onReward: () => void;
}

/**
 * Renders Adsgram's native `<adsgram-task>` web component (blockId format: `task-XXXX`)
 * styled to match the Leaf | তারু light-green SaaS card system without exposing
 * third-party network branding. Automatically hides itself if no task is available
 * or outside Telegram WebApp.
 */
export const SponsoredTaskCard: React.FC<SponsoredTaskCardProps> = ({
  blockId,
  rewardBdt,
  onReward,
}) => {
  const ref = useRef<HTMLElement | null>(null);
  const [hidden, setHidden] = useState(false);

  const cleanBlockId = blockId.trim();
  const isValidBlock = cleanBlockId.startsWith('task-');
  const isTelegram = typeof window !== 'undefined' && Boolean(window.Telegram?.WebApp?.initData);

  useEffect(() => {
    const el = ref.current;
    if (!el || !isValidBlock || !isTelegram) return;

    const handleReward = () => {
      onReward();
    };
    const handleHide = () => {
      setHidden(true);
    };

    el.addEventListener('reward', handleReward);
    el.addEventListener('onBannerNotFound', handleHide);
    el.addEventListener('onError', handleHide);
    el.addEventListener('onTooLongSession', handleHide);

    return () => {
      el.removeEventListener('reward', handleReward);
      el.removeEventListener('onBannerNotFound', handleHide);
      el.removeEventListener('onError', handleHide);
      el.removeEventListener('onTooLongSession', handleHide);
    };
  }, [isTelegram, isValidBlock, onReward]);

  if (!isValidBlock || !isTelegram || hidden) return null;

  return (
    <div className="leaf-card overflow-hidden p-4 md:col-span-2">
      {React.createElement(
        'adsgram-task',
        {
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
  );
};
