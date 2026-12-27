/**
 * One theme from one set of names (packages/brand/tokens.css), light and
 * dark: every color a page is drawn in is a role with a value in each, every
 * pair that is read meets WCAG AA in both, and neither the website nor the
 * product writes a color of its own beside them.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MARK } from '../../../../packages/brand/mark';
import { PRINT } from '../../../../packages/brand/print';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

type Rgb = readonly [number, number, number];
interface Color {
  rgb: Rgb;
  alpha: number;
}

/** sRGB (0 to 1, encoded) of an OKLCH color: CSS Color 4's conversion, clipped to what a screen shows. */
function oklch(text: string): Color {
  const m = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(text);
  if (!m) throw new Error(`Not an OKLCH color: ${text}`);
  const [L, C, H] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const [a, b] = [C * Math.cos(H), C * Math.sin(H)];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const n = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const encoded = (x: number) => {
    const c = Math.min(1, Math.max(0, x));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  };
  return {
    rgb: [
      encoded(4.0767416621 * l - 3.3077115913 * n + 0.2309699292 * s),
      encoded(-1.2684380046 * l + 2.6097574011 * n - 0.3413193965 * s),
      encoded(-0.0041960863 * l - 0.7034186147 * n + 1.707614701 * s),
    ],
    alpha: m[4] === undefined ? 1 : Number(m[4]),
  };
}

const over = (top: Rgb, alpha: number, under: Rgb): Rgb => [0, 1, 2].map((i) => top[i]! * alpha + under[i]! * (1 - alpha)) as unknown as Rgb;

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(x: Rgb, y: Rgb): number {
  const [light, dark] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (light! + 0.05) / (dark! + 0.05);
}

const CSS = read('packages/brand/tokens.css');
const PAIRS = [...CSS.matchAll(/--rc-([\w-]+): light-dark\((oklch\([^)]*\)), (oklch\([^)]*\))\);/g)];
const THEMES = {
  light: new Map(PAIRS.map((m) => [m[1]!, oklch(m[2]!)])),
  dark: new Map(PAIRS.map((m) => [m[1]!, oklch(m[3]!)])),
};

const STATES = ['success', 'warning', 'danger', 'info', 'severity-critical', 'severity-high', 'severity-medium', 'severity-low', 'severity-info'];
const CODE = ['code-keyword', 'code-string', 'code-number', 'code-comment', 'code-name'];
const BACKGROUNDS = ['bg-canvas', 'bg-sidebar', 'bg-surface', 'bg-raised', 'bg-overlay', 'bg-input', 'code-bg'];
const TEXT = ['text-primary', 'text-secondary', 'text-tertiary', 'text-disabled', 'brand', 'brand-hover', 'brand-secondary', ...STATES];

describe.each(['light', 'dark'] as const)('the %s theme', (name) => {
  const theme = THEMES[name];
  const color = (role: string): Color => {
    const c = theme.get(role);
    if (!c) throw new Error(`No color has the role ${role}`);
    return c;
  };
  /** The pairs whose contrast is under `least`: a sentence for each, so that a failure names them. */
  const under = (least: number, pairs: ReadonlyArray<readonly [what: string, front: Rgb, back: Rgb]>) =>
    pairs.map(([what, front, back]) => ({ what, ratio: contrast(front, back) })).filter((p) => p.ratio < least).map((p) => `${p.what}: ${p.ratio.toFixed(2)}`);

  it('is read on every surface: text, states and code at 4.5:1', () => {
    expect(under(4.5, [...TEXT, ...CODE].flatMap((t) => BACKGROUNDS.map((b) => [`${t} on ${b}`, color(t).rgb, color(b).rgb] as const)))).toEqual([]);
  });

  it('is read on a tint of a state or of the brand, and on a quiet fill', () => {
    const behind = ['bg-canvas', 'bg-surface', 'bg-raised'];
    const tints = ['brand', ...STATES].flatMap((t) =>
      behind.flatMap((b) => [t, 'text-primary', 'text-secondary'].map((x) => [`${x} on a tint of ${t} over ${b}`, color(x).rgb, over(color(t).rgb, 0.12, color(b).rgb)] as const)),
    );
    const fills = ['fill', 'fill-strong'].flatMap((f) =>
      behind.flatMap((b) => ['text-primary', 'text-secondary', 'text-tertiary', 'brand'].map((x) => [`${x} on ${f} over ${b}`, color(x).rgb, over(color(f).rgb, color(f).alpha, color(b).rgb)] as const)),
    );
    const marked = over(color('code-mark').rgb, 0.1, color('code-bg').rgb);
    expect(under(4.5, [...tints, ...fills, ...[...CODE, 'text-primary'].map((x) => [`${x} on a marked line`, color(x).rgb, marked] as const)])).toEqual([]);
  });

  it('is read on a fill of the brand or of a state', () => {
    expect(under(4.5, ['brand', 'brand-hover', 'brand-pressed', 'danger', 'success'].map((f) => [`inverse text on ${f}`, color('text-inverse').rgb, color(f).rgb] as const))).toEqual([]);
  });

  it('shows the edge of a field, a series of a chart and the mark of a line of code at 3:1', () => {
    const drawn = ['border-strong', 'chart-1', 'chart-2', 'code-mark'];
    expect(under(3, drawn.flatMap((d) => ['bg-canvas', 'bg-surface', 'bg-input'].map((b) => [`${d} on ${b}`, color(d).rgb, color(b).rgb] as const)))).toEqual([]);
  });
});

/** The style and page files of an app, tests apart. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return ['node_modules', '__tests__'].includes(entry) ? [] : sources(path);
    return /\.(css|tsx?)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [path] : [];
  });
}

/** A color written out, or a class of Tailwind's own palette, instead of the name of a role. */
const OWN_COLOR = /#[0-9a-f]{3}(?:[0-9a-f]{3})?(?:[0-9a-f]{2})?\b(?=['";,)\s\]])|\b(?:rgba?|hsla?|oklch|oklab|hwb|lab|lch)\(\s*[\d.]|\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|divide|decoration|accent|caret|shadow)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/gi;

describe('the shared brand', () => {
  it('has every color in both themes, and both interfaces draw with it', () => {
    expect(PAIRS.length).toBeGreaterThan(40);
    // a color given one value would stay as it is when the theme changes
    expect([...CSS.matchAll(/--rc-([\w-]+): (?:oklch|#|rgb)/g)].map((m) => m[1])).toEqual([]);
    for (const app of ['dashboard', 'website']) expect(read(`apps/${app}/src/app/globals.css`)).toContain('@import "../../../../packages/brand/tokens.css";');
  });

  it('is the only place a color is written', () => {
    expect('bg-white text-[#fff] text-red-500 rgba(0, 0, 0, 0.4) color: #6366f1;'.match(OWN_COLOR)).toHaveLength(5);
    const own = ['apps/website/src', 'apps/dashboard/src'].flatMap((app) =>
      sources(join(root, app)).flatMap((path) => [...readFileSync(path, 'utf8').matchAll(OWN_COLOR)].map((m) => `${relative(root, path)}: ${m[0]}`)),
    );
    // The browser's own bar is told its color in a page's head, before any style is read: the light canvas, as a number
    expect(own.filter((c) => !/app\/layout\.tsx: #f9fafb$/.test(c))).toEqual([]);
    expect(THEMES.light.get('bg-canvas')!.rgb.map((x) => Math.round(x * 255))).toEqual([0xf9, 0xfa, 0xfb]);
  });

  it('draws the picture of a link in the light theme\'s own colors', () => {
    const hex = (role: string): string => `#${THEMES.light.get(role)!.rgb.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
    expect(PRINT).toEqual(Object.fromEntries(Object.keys(PRINT).map((role) => [role, hex(role)])));
  });

  it('writes the one thing to press as the inverse text on the brand, in both interfaces', () => {
    const primary = /\.btn-primary \{([^}]*)\}/.exec(read('apps/website/src/app/globals.css'))?.[1] ?? '';
    expect(primary).toContain('background: var(--rc-brand);');
    expect(primary).toContain('color: var(--rc-text-inverse);');
    expect(read('apps/dashboard/src/components/button-class.ts')).toMatch(/primary: '[^']*\bbg-brand\b[^']*\btext-inverse\b/);
  });

  it('uses the canonical mark on the website and dashboard', () => {
    const canonical = read('packages/brand/mark.svg');
    expect(read('apps/dashboard/src/app/icon.svg')).toBe(canonical);
    expect(read('apps/website/src/app/icon.svg')).toBe(canonical);
  });

  it('draws the mark with the page and never asks for it as a file, which came after everything around it', () => {
    expect(decodeURIComponent(MARK.replace('data:image/svg+xml,', ''))).toBe(read('packages/brand/mark.svg'));
    const asked = ['apps/website/src', 'apps/dashboard/src'].flatMap((app) => sources(join(root, app)).filter((path) => readFileSync(path, 'utf8').includes('/icon.svg')).map((path) => relative(root, path)));
    expect(asked).toEqual([]);
  });
});
