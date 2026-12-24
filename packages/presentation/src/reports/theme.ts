/**
 * @module @recurrsive/presentation/reports/theme
 *
 * The colors a report is drawn in: the product's own (packages/brand/tokens.css,
 * which a test holds these to), written into the page because a report is one
 * file that loads nothing. A file has no menu to choose a theme in, so it
 * follows the device it is opened on, and paper is always light.
 *
 * @packageDocumentation
 */

/** The product's mark (packages/brand/mark.svg), for the browser's tab. */
export const REPORT_MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Recurrsive">
  <rect width="64" height="64" rx="15" fill="#111a26"/>
  <path d="M17 29a16 16 0 0 1 26-11l4 4" fill="none" stroke="#a99bff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M47 13v9H38" fill="none" stroke="#a99bff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M47 35a16 16 0 0 1-26 11l-4-4" fill="none" stroke="#70d4da" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M17 51v-9h9" fill="none" stroke="#70d4da" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="32" cy="32" r="4" fill="#f2f5f9"/>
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
