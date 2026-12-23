/**
 * A style variable nothing defines is no error anywhere: the browser drops
 * the declaration and the page loses a border or a color without a word. The
 * documentation's tables were drawn without a line for as long as they
 * existed, because they asked for `--border`, which no stylesheet has.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../../../..');

function styled(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return ['node_modules', 'dist', '__tests__'].includes(name) ? [] : styled(path);
    return /\.(css|tsx?)$/.test(name) ? [path] : [];
  });
}

describe.each(['apps/website/src', 'apps/dashboard/src'])('%s', (app) => {
  it('uses no style variable that nothing defines, unless it says what to use instead', () => {
    const files = [...styled(join(ROOT, app)), ...styled(join(ROOT, 'packages/brand'))].map((path) => ({ path, text: readFileSync(path, 'utf8') }));
    // written in a stylesheet or a style, or given by a font (`variable: '--font-inter'`)
    const defined = new Set(files.flatMap(({ text }) => [...text.matchAll(/(--[\w-]+)['"]?\s*:|variable:\s*['"](--[\w-]+)/g)].map((m) => m[1] ?? m[2])));
    const missing = files.flatMap(({ path, text }) => [...text.matchAll(/var\((--[\w-]+)\s*\)/g)].filter((m) => !defined.has(m[1])).map((m) => `${relative(ROOT, path)}: ${m[1]}`));
    expect(defined.size).toBeGreaterThan(20);
    expect(missing).toEqual([]);
  });
});
