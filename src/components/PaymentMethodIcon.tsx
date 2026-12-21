import React, { useState } from 'react';
import type { WithdrawMethodConfig } from '../../shared/types.ts';

interface PaymentMethodIconProps {
  method: WithdrawMethodConfig;
  size?: 'sm' | 'md';
}

export const TelegramStarSvg: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => {
  const gradId = React.useId();
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Telegram Stars"
    >
      <defs>
        <linearGradient id={gradId} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFE15A" />
          <stop offset="55%" stopColor="#FFB800" />
          <stop offset="100%" stopColor="#EA8C00" />
        </linearGradient>
      </defs>
      <path
        d="M12 2.4c.5 0 .96.27 1.21.71l2.33 4.18c.18.33.5.56.87.64l4.66.96c1.09.22 1.52 1.56.74 2.35l-3.25 3.31c-.27.27-.4.65-.35 1.03l.59 4.71c.14 1.11-.99 1.94-2 1.47l-4.27-1.99a1.4 1.4 0 0 0-1.18 0l-4.27 1.99c-1.01.47-2.14-.36-2-1.47l.59-4.71a1.4 1.4 0 0 0-.35-1.03L2.07 11.24c-.78-.79-.35-2.13.74-2.35l4.66-.96c.37-.08.69-.31.87-.64l2.33-4.18c.25-.44.71-.71 1.33-.71Z"
        fill={`url(#${gradId})`}
        stroke="#D97706"
        strokeWidth="0.6"
      />
      <path
        d="M12 5.4l1.45 2.75c.14.27.4.46.7.52l2.93.62c.36.08.45.55.15.77l-2.06 1.55c-.24.18-.35.48-.3.77l.39 2.27"
        stroke="#FFFBEB"
        strokeWidth="0.9"
        strokeLinecap="round"
        strokeOpacity="0.65"
      />
    </svg>
  );
};

export const PaymentMethodIcon: React.FC<PaymentMethodIconProps> = ({ method, size = 'md' }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const boxClass = size === 'sm' ? 'h-7 w-7 rounded-lg' : 'h-9 w-9 rounded-xl';
  const starClass = size === 'sm' ? 'h-4.5 w-4.5' : 'h-5.5 w-5.5';

  if (method.id === 'telegram_stars') {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center border border-[#FDE68A] bg-[#FFFBEB] ${boxClass}`}
      >
        <TelegramStarSvg className={starClass} />
      </span>
    );
  }

  if (method.logoUrl && !imgFailed) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden border border-[#DCECE0] bg-white p-0.5 ${boxClass}`}
      >
        <img
          src={method.logoUrl}
          alt={method.name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full rounded-[6px] object-contain"
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center text-[11px] font-bold ${boxClass}`}
      style={{ backgroundColor: method.softBg, color: method.accentColor }}
    >
      {method.shortTag}
    </span>
  );
};
