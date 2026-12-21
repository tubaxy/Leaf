import React, { useState } from 'react';
import { Leaf } from 'lucide-react';
import { LeafLogo } from './LeafLogo.tsx';

interface UserAvatarProps {
  avatarUrl?: string | null;
  firstName: string;
  streak: number;
  size?: 'lg' | 'md';
  animated?: boolean;
}

/**
 * Displays the user's Telegram DP inside the emerald avatar ring when available,
 * with a small Leaf icon next to the streak badge. Falls back to the Leaf logo
 * inside the ring and streak count only when no DP is present or loading fails.
 */
export const UserAvatar: React.FC<UserAvatarProps> = ({
  avatarUrl,
  firstName,
  streak,
  size = 'lg',
  animated = true,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const safeUrl =
    avatarUrl && avatarUrl.startsWith('https://') && !imgFailed ? avatarUrl : null;
  const ringClass = size === 'lg' ? 'h-[86px] w-[86px]' : 'h-[78px] w-[78px]';
  const leafSize = size === 'lg' ? 42 : 38;
  const badgeClass =
    size === 'lg' ? '-bottom-2 h-6 px-2' : '-bottom-1.5 h-5 px-1.5';

  return (
    <div
      className={`relative flex ${ringClass} shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#15803D] via-[#10B981] to-[#6EE7B7] p-[3px] shadow-[0_12px_28px_-10px_rgba(16,185,129,0.55)]`}
    >
      <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-gradient-to-b from-[#FFFFFF] to-[#EDF9F0]">
        {safeUrl ? (
          <img
            src={safeUrl}
            alt={firstName}
            className="h-full w-full object-cover"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <LeafLogo size={leafSize} animated={animated} />
        )}
      </div>

      <span
        className={`absolute ${badgeClass} flex min-w-[26px] items-center justify-center gap-0.5 rounded-full bg-gradient-to-r from-[#0F3D24] to-[#15803D] text-[10px] font-bold text-white ring-2 ring-white tabular-nums`}
      >
        {safeUrl && <Leaf className="h-2.5 w-2.5 text-[#86EFAC]" strokeWidth={2.5} />}
        <span>{streak}d</span>
      </span>
    </div>
  );
};
