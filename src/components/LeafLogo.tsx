import React from 'react';

interface LeafLogoProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

/**
 * Animated SVG botanical leaf drawing icon (পাতা) for Leaf | তারু.
 * Uses CSS stroke-dashoffset animation to sketch the outer contour,
 * midrib, and delicate veins before blooming softly into fresh leaf green.
 */
export const LeafLogo: React.FC<LeafLogoProps> = ({
  size = 40,
  animated = true,
  className = '',
}) => {
  const gradId = React.useId();

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${animated ? 'animate-leaf-sway' : ''} ${className}`}
      aria-label="Leaf তারু logo"
    >
      <defs>
        <linearGradient id={gradId} x1="12" y1="52" x2="52" y2="10" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#15803D" />
          <stop offset="55%" stopColor="#16A34A" />
          <stop offset="100%" stopColor="#4ADE80" />
        </linearGradient>
      </defs>

      {/* Soft bloom fill */}
      <path
        d="M15 49C13 31 23 14 50 11C52 34 40 50 20 50C18 50 16.2 49.6 15 49Z"
        fill={`url(#${gradId})`}
        fillOpacity="0.22"
        className={animated ? 'animate-leaf-fill' : ''}
      />

      {/* Main drawn leaf contour */}
      <path
        d="M15 49C13 31 23 14 50 11C52 34 40 50 20 50C18 50 16.2 49.6 15 49Z"
        stroke={`url(#${gradId})`}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={animated ? 'animate-leaf-outline' : ''}
      />

      {/* Stem & central midrib */}
      <path
        d="M10 55C16 49 27 38 45 17"
        stroke="#15803D"
        strokeWidth="2.8"
        strokeLinecap="round"
        className={animated ? 'animate-leaf-vein' : ''}
      />

      {/* Lateral leaf veins */}
      <path
        d="M24 39C23.5 32.5 24 28 27 24.5"
        stroke="#16A34A"
        strokeWidth="2.1"
        strokeLinecap="round"
        className={animated ? 'animate-leaf-vein' : ''}
      />
      <path
        d="M32 31C32 25 32.8 21.5 36 18.5"
        stroke="#16A34A"
        strokeWidth="1.9"
        strokeLinecap="round"
        className={animated ? 'animate-leaf-vein' : ''}
      />
      <path
        d="M27 38C32.5 39 36.5 38.2 41 35"
        stroke="#16A34A"
        strokeWidth="2.0"
        strokeLinecap="round"
        className={animated ? 'animate-leaf-vein' : ''}
      />
      <path
        d="M34 30C38.5 30.8 41.8 30 45 27.5"
        stroke="#16A34A"
        strokeWidth="1.8"
        strokeLinecap="round"
        className={animated ? 'animate-leaf-vein' : ''}
      />
    </svg>
  );
};
