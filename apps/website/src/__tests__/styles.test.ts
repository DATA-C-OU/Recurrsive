/**
 * The stylesheet holds what the pages use and nothing else: a class no page
 * names is one that was left behind.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !f.startsWith('__tests__'))
  .map((f) => readFileSync(join(SRC, f), 'utf8'))
  .join('\n');

describe('the stylesheet', () => {
  it('styles no class that no page names', () => {
    const css = readFileSync(join(SRC, 'app/globals.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const classes = new Set([...css.matchAll(/\.([a-z][a-z0-9-]+)(?=[^{};]*\{)/g)].map((m) => m[1]!));
    // `severity-${severity}` names each class that begins so
    const begun = [...sources.matchAll(/([a-z][a-z0-9-]*-)\$\{/g)].map((m) => m[1]!);
    expect(classes.size).toBeGreaterThan(50);
    expect([...classes].filter((c) => !new RegExp(`(?<![a-z0-9-])${c}(?![a-z0-9-])`).test(sources) && !begun.some((b) => c.startsWith(b)))).toEqual([]);
  });
});
