import React from 'react';

interface LeafWatermarkProps {
  className?: string;
  opacity?: number;
}

/**
 * Subtle botanical leaf-vein watermark placed inside corners of cards
 * so every surface carries the Leaf | তারু (পাতা) visual signature.
 */
export const LeafWatermark: React.FC<LeafWatermarkProps> = ({
  className = 'h-24 w-24 -right-4 -bottom-4',
  opacity = 0.14,
}) => (
  <svg
    viewBox="0 0 120 120"
    fill="none"
    aria-hidden="true"
    style={{ opacity }}
    className={`pointer-events-none absolute select-none ${className}`}
  >
    <path
      d="M22 98C18 58 40 20 100 14C104 66 76 102 32 102C28 102 24.5 100.5 22 98Z"
      fill="#16A34A"
    />
    <path d="M14 108C30 92 54 68 92 26" stroke="#14532D" strokeWidth="4" strokeLinecap="round" />
    <path d="M44 74C42 58 44 46 54 36" stroke="#14532D" strokeWidth="3" strokeLinecap="round" />
    <path d="M62 56C61 44 64 34 72 26" stroke="#14532D" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M48 72C62 74 74 72 86 64" stroke="#14532D" strokeWidth="3" strokeLinecap="round" />
    <path d="M66 54C78 56 88 53 96 47" stroke="#14532D" strokeWidth="2.8" strokeLinecap="round" />
  </svg>
);

/**
 * Soft drifting background leaf accents rendered subtly behind content.
 */
export const AmbientLeafBackdrop: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
    <svg
      viewBox="0 0 140 140"
      className="absolute -top-8 -left-10 h-44 w-44 rotate-[18deg] opacity-[0.09]"
      fill="none"
    >
      <path d="M22 114C18 68 44 26 116 18C122 76 90 118 36 118C30 118 25 116 22 114Z" fill="#16A34A" />
      <path d="M14 126C36 104 66 76 108 28" stroke="#14532D" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
    <svg
      viewBox="0 0 140 140"
      className="absolute top-[36%] -right-12 h-48 w-48 -rotate-[32deg] opacity-[0.08]"
      fill="none"
    >
      <path d="M22 114C18 68 44 26 116 18C122 76 90 118 36 118C30 118 25 116 22 114Z" fill="#65A30D" />
      <path d="M14 126C36 104 66 76 108 28" stroke="#365314" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
    <svg
      viewBox="0 0 140 140"
      className="absolute bottom-16 -left-8 h-36 w-36 rotate-[55deg] opacity-[0.07]"
      fill="none"
    >
      <path d="M22 114C18 68 44 26 116 18C122 76 90 118 36 118C30 118 25 116 22 114Z" fill="#14B8A6" />
      <path d="M14 126C36 104 66 76 108 28" stroke="#115E59" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  </div>
);
