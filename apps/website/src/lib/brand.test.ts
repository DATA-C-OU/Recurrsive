import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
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

  it('uses one identical app mark on the website and dashboard', () => {
    expect(read('apps/dashboard/src/app/icon.svg')).toBe(read('apps/website/src/app/icon.svg'));
  });
});
