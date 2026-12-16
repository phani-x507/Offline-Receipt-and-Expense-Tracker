/**
 * Design tokens for the dark, midnight-purple visual system
 * (see "Reference UI/expense_tracker_design_system.md").
 */
export const colors = {
  /** Deep obsidian app canvas. */
  bg: '#0B0D17',
  /** Elevated surfaces: modals, dropdowns, recap cards. */
  bgElevated: '#1A1D2E',
  /** Floating bottom navigation pill. */
  navPill: 'rgba(28,30,43,0.92)',
  /** Standard frosted card surface. */
  card: 'rgba(255,255,255,0.05)',
  /** Opaque card surface (used where transparency stacks badly). */
  cardSolid: '#151828',
  /** Inputs sitting on an elevated sheet. */
  canvasInput: 'rgba(255,255,255,0.06)',
  /** Secondary buttons, inactive segments, icon badges. */
  interactive: 'rgba(255,255,255,0.08)',
  text: '#FFFFFF',
  muted: '#9CA3AF',
  faint: '#6B7280',
  border: 'rgba(255,255,255,0.08)',
  /** Opaque border for solid cards (no alpha compositing). */
  borderSolid: '#23263A',
  borderHighlight: 'rgba(167,139,250,0.25)',
  primary: '#8B5CF6',
  primarySoft: 'rgba(139,92,246,0.18)',
  onPrimary: '#FFFFFF',
  onWhite: '#0B0D17',
  success: '#34D399',
  successSoft: 'rgba(52,211,153,0.15)',
  warning: '#FB923C',
  warningSoft: 'rgba(251,146,60,0.16)',
  danger: '#F43F5E',
  dangerSoft: 'rgba(244,63,94,0.16)',
  overlay: 'rgba(0,0,0,0.6)',
};

export const gradients = {
  /** Primary CTA: purple → blue. */
  primary: ['#9368FF', '#3B82F6'] as const,
  /** Hero spend card. */
  hero: ['#2D1F63', '#1B1D36', '#16182B'] as const,
  /** Ambient glows on the canvas. */
  glowPurple: ['rgba(139,92,246,0.28)', 'rgba(139,92,246,0)'] as const,
  glowBlue: ['rgba(59,130,246,0.18)', 'rgba(59,130,246,0)'] as const,
};

export const radius = {
  sm: 12,
  md: 16,
  lg: 24,
  pill: 999,
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
};

/** Dark-mode-optimized category accents. */
export const CATEGORY_COLORS: Record<string, string> = {
  Groceries: '#34D399',
  Dining: '#FB923C',
  Transport: '#60A5FA',
  Shopping: '#A78BFA',
  'Bills & Utilities': '#F472B6',
  Health: '#FB7185',
  Entertainment: '#FBBF24',
  Other: '#38BDF8',
};

export function getCategoryColor(categoryName: string): string {
  return CATEGORY_COLORS[categoryName] ?? CATEGORY_COLORS.Other;
}

/** `rgba()` tint of a category color, e.g. 15% backgrounds for icon badges. */
export function categoryTint(categoryName: string, alpha = 0.15): string {
  const hex = getCategoryColor(categoryName).replace('#', '');
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Opaque hex tint of a category color over a solid surface (avoids alpha compositing). */
export function categorySolidTint(
  categoryName: string,
  alpha = 0.15,
  base = colors.cardSolid
): string {
  const accent = getCategoryColor(categoryName).replace('#', '');
  const baseHex = base.replace('#', '');
  const mix = (a: string, b: string, i: number) =>
    Math.round(
      parseInt(a.slice(i, i + 2), 16) * alpha +
        parseInt(b.slice(i, i + 2), 16) * (1 - alpha)
    );
  const r = mix(accent, baseHex, 0);
  const g = mix(accent, baseHex, 2);
  const b = mix(accent, baseHex, 4);
  return `#${[r, g, b]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

/** Tabular numerals keep currency/percent columns aligned. */
export const tabularNumbers = {
  fontVariant: ['tabular-nums' as const],
};
