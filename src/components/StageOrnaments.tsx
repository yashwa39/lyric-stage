import React from 'react';

/**
 * Original flat SVG scalloped cloud edge band (two-tone, zero gradients/shadows).
 */
export const ScallopEdge: React.FC<{
  color: string;
  position: 'top' | 'bottom';
  className?: string;
}> = ({ color, position, className = '' }) => {
  const isTop = position === 'top';
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1200 54"
      preserveAspectRatio="none"
      className={`pointer-events-none select-none w-full h-[clamp(22px,4vh,48px)] ${
        isTop ? 'rotate-180' : ''
      } ${className}`}
      fill={color}
    >
      <path d="M0,54 L0,28 C32,28 40,2 75,2 C110,2 118,28 150,28 C182,28 190,2 225,2 C260,2 268,28 300,28 C332,28 340,2 375,2 C410,2 418,28 450,28 C482,28 490,2 525,2 C560,2 568,28 600,28 C632,28 640,2 675,2 C710,2 718,28 750,28 C782,28 790,2 825,2 C860,2 868,28 900,28 C932,28 940,2 975,2 C1010,2 1018,28 1050,28 C1082,28 1090,2 1125,2 C1160,2 1168,28 1200,28 L1200,54 Z" />
    </svg>
  );
};

/**
 * Original minimal flat radial spark lines echoing hand-cut lyric video marks.
 */
export const SparkBurst: React.FC<{
  color: string;
  className?: string;
}> = ({ color, className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 120 120"
    className={`pointer-events-none select-none ${className}`}
    stroke={color}
    strokeWidth="2.5"
    strokeLinecap="square"
    fill="none"
  >
    <line x1="60" y1="8" x2="60" y2="28" />
    <line x1="60" y1="92" x2="60" y2="112" />
    <line x1="8" y1="60" x2="28" y2="60" />
    <line x1="92" y1="60" x2="112" y2="60" />
    <line x1="23" y1="23" x2="36" y2="36" />
    <line x1="84" y1="84" x2="97" y2="97" />
    <line x1="97" y1="23" x2="84" y2="36" />
    <line x1="36" y1="84" x2="23" y2="97" />
  </svg>
);

/**
 * Flat rotating editorial emblem used on the Not Found / Ambient stage state.
 */
export const FlatVinylMotif: React.FC<{
  color: string;
  className?: string;
}> = ({ color, className = '' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 360 360"
    className={`pointer-events-none select-none motif-rotate ${className}`}
    fill="none"
    stroke={color}
  >
    <circle cx="180" cy="180" r="168" strokeWidth="1.5" strokeOpacity="0.45" />
    <circle cx="180" cy="180" r="134" strokeWidth="1" strokeDasharray="6 14" strokeOpacity="0.55" />
    <circle cx="180" cy="180" r="96" strokeWidth="1.5" strokeOpacity="0.65" />
    <circle cx="180" cy="180" r="54" strokeWidth="2" strokeOpacity="0.85" />
    <line x1="180" y1="12" x2="180" y2="48" strokeWidth="2" />
    <line x1="180" y1="312" x2="180" y2="348" strokeWidth="2" />
    <line x1="12" y1="180" x2="48" y2="180" strokeWidth="2" />
    <line x1="312" y1="180" x2="348" y2="180" strokeWidth="2" />
    <circle cx="180" cy="180" r="8" fill={color} stroke="none" />
  </svg>
);
