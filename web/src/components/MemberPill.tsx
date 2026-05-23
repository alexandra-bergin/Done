import type { CSSProperties } from 'react';

/**
 * Tiny color-coded badge for a family member. Used as a column header
 * on the Today view and as an inline marker inside event cards.
 */
export interface MemberPillProps {
  name: string;
  color: string;
  size?: 'sm' | 'md';
}

export function MemberPill({ name, color, size = 'md' }: MemberPillProps) {
  const style: CSSProperties = {
    backgroundColor: color,
    color: pickContrastingText(color),
  };
  return (
    <span className={`member-pill member-pill-${size}`} style={style}>
      <span className="member-pill-dot" aria-hidden="true" />
      <span className="member-pill-name">{name}</span>
    </span>
  );
}

/**
 * Choose black or white text based on the relative luminance of the
 * background color. Matches the WCAG AA contrast formula closely
 * enough for our small pill labels.
 */
function pickContrastingText(hex: string): string {
  const normalized = hex.startsWith('#') ? hex.slice(1) : hex;
  if (normalized.length !== 3 && normalized.length !== 6) return '#0b1020';
  const expand =
    normalized.length === 3
      ? normalized
          .split('')
          .map((c) => c + c)
          .join('')
      : normalized;
  const r = parseInt(expand.slice(0, 2), 16);
  const g = parseInt(expand.slice(2, 4), 16);
  const b = parseInt(expand.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return '#0b1020';
  // Perceived luminance.
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#0b1020' : '#ffffff';
}
