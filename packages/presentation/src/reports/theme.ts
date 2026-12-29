/**
 * @module presentation/reports/theme
 *
 * The colors a report is drawn in: the product's own (packages/brand/tokens.css,
 * which a test holds these to), written into the page because a report is one
 * file that loads nothing. A file has no menu to choose a theme in, so it
 * follows the device it is opened on, and paper is always light.
 *
 * @packageDocumentation
 */

import { PRODUCT } from '#core';

/** The product's mark (packages/brand/mark.svg), for the browser's tab. */
export const REPORT_MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="${PRODUCT.name}">
  <rect width="64" height="64" rx="15" fill="#5c42ca"/>
  <rect x="8.16" y="8.16" width="47.68" height="47.68" rx="11.18" fill="#f7f5f0" transform="rotate(22 32 32)"/>
  <rect x="14.24" y="14.24" width="35.52" height="35.52" rx="8.33" fill="#5c42ca" transform="rotate(44 32 32)"/>
  <rect x="18.77" y="18.77" width="26.46" height="26.46" rx="6.2" fill="#70d4da" transform="rotate(66 32 32)"/>
</svg>`;

/** The roles a report draws with, light and dark. */
export const REPORT_COLORS = {
  'bg-canvas': 'light-dark(oklch(0.984 0.002 265), oklch(0.17 0.012 262))',
  'bg-surface': 'light-dark(oklch(1 0 0), oklch(0.215 0.016 262))',
  'border-subtle': 'light-dark(oklch(0.925 0.004 265), oklch(0.29 0.016 262))',
  'border': 'light-dark(oklch(0.88 0.006 265), oklch(0.35 0.018 262))',
  'text-primary': 'light-dark(oklch(0.225 0.018 265), oklch(0.965 0.005 262))',
  'text-secondary': 'light-dark(oklch(0.42 0.018 265), oklch(0.79 0.018 262))',
  'text-tertiary': 'light-dark(oklch(0.495 0.018 265), oklch(0.715 0.02 262))',
  'fill': 'light-dark(oklch(0.3 0.03 265 / 0.055), oklch(0.9 0.03 265 / 0.07))',
  'brand': 'light-dark(oklch(0.49 0.2 285), oklch(0.74 0.135 290))',
  'severity-critical': 'light-dark(oklch(0.47 0.19 20), oklch(0.74 0.14 18))',
  'severity-high': 'light-dark(oklch(0.51 0.145 42), oklch(0.77 0.12 45))',
  'severity-medium': 'light-dark(oklch(0.5 0.1 78), oklch(0.83 0.115 80))',
  'severity-low': 'light-dark(oklch(0.48 0.13 250), oklch(0.78 0.095 253))',
  'severity-info': 'light-dark(oklch(0.48 0.02 265), oklch(0.74 0.03 262))',
  'code-bg': 'light-dark(oklch(0.988 0.002 265), oklch(0.185 0.014 262))',
  'code-mark': 'light-dark(oklch(0.65 0.14 70), oklch(0.83 0.115 80))',
} as const;

/** The stylesheet's first rule: the names and their values. */
export const REPORT_THEME = `:root { color-scheme: light dark; ${Object.entries(REPORT_COLORS).map(([role, color]) => `--rc-${role}: ${color};`).join(' ')} }
@media print { :root { color-scheme: light; } }`;
