import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
function tokenHex(source: string, name: string): string {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, 'i').exec(source);
  if (!match?.[1]) throw new Error(`Missing color token: ${name}`);
  return match[1];
}

function relativeLuminance(hex: string): number {
  const channels = hex.slice(1).match(/.{2}/g);
  if (!channels || channels.length !== 3) throw new Error(`Invalid hex color: ${hex}`);
  const [r, g, b] = channels.map((channel) => Number.parseInt(channel, 16) / 255).map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(foreground: string, background: string): number {
  const values = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

describe('shared Recurrsive brand system', () => {
  it('is the single token source imported by both first-party interfaces', () => {
    const tokens = read('packages/brand/tokens.css');
    const dashboard = read('apps/dashboard/src/app/globals.css');
    const website = read('apps/website/src/app/globals.css');

    expect(dashboard).toContain('@import "../../../../packages/brand/tokens.css";');
    expect(website).toContain('@import "../../../../packages/brand/tokens.css";');
    for (const token of [
      '--rc-bg-canvas',
      '--rc-bg-surface',
      '--rc-text-primary',
      '--rc-brand',
      '--rc-brand-secondary',
      '--rc-success',
      '--rc-warning',
      '--rc-danger',
      '--rc-severity-critical',
      '--rc-font-sans',
      '--rc-font-mono',
      '--rc-focus-ring',
    ]) {
      expect(tokens).toContain(token);
    }
    expect(dashboard).toContain('--color-base: var(--rc-bg-canvas);');
    expect(website).toContain('--bg-primary: var(--rc-bg-canvas);');
  });

  it('keeps shared text and action colors readable on core surfaces', () => {
    const tokens = read('packages/brand/tokens.css');
    const backgrounds = ['bg-canvas', 'bg-surface'].map((name) => tokenHex(tokens, `rc-${name}`));
    const foregrounds = [
      'text-primary',
      'text-secondary',
      'text-tertiary',
      'text-disabled',
      'brand',
      'brand-secondary',
    ].map((name) => tokenHex(tokens, `rc-${name}`));

    for (const foreground of foregrounds) {
      for (const background of backgrounds) {
        expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps text on a brand fill readable, and both interfaces write their primary action with it', () => {
    const tokens = read('packages/brand/tokens.css');
    const onBrand = tokenHex(tokens, 'rc-text-inverse');
    for (const fill of ['brand', 'brand-hover', 'brand-pressed', 'brand-secondary']) {
      expect(contrastRatio(onBrand, tokenHex(tokens, `rc-${fill}`)), fill).toBeGreaterThanOrEqual(4.5);
    }
    // white on the brand fill is what the sweep found on every page of the website: under 3:1
    expect(contrastRatio('#ffffff', tokenHex(tokens, 'rc-brand'))).toBeLessThan(4.5);
    const website = read('apps/website/src/app/globals.css');
    const primary = /\.btn-primary \{([^}]*)\}/.exec(website)?.[1] ?? '';
    expect(primary).toContain('color: var(--rc-text-inverse);');
    expect(read('apps/dashboard/src/components/button-class.ts')).toMatch(/primary: '[^']*bg-accent-purple[^']*text-text-inverse/);
  });

  it('maps legacy utility color families to semantic states', () => {
    const dashboard = read('apps/dashboard/src/app/globals.css');
    for (const mapping of [
      '--color-blue-500: var(--rc-info)',
      '--color-red-500: var(--rc-danger)',
      '--color-amber-500: var(--rc-warning)',
      '--color-emerald-500: var(--rc-success)',
      '--color-purple-500: var(--rc-brand)',
    ]) {
      expect(dashboard).toContain(mapping);
    }
  });

  it('uses the canonical mark on the website and dashboard', () => {
    const canonical = read('packages/brand/mark.svg');
    expect(read('apps/dashboard/src/app/icon.svg')).toBe(canonical);
    expect(read('apps/website/src/app/icon.svg')).toBe(canonical);
  });
});
