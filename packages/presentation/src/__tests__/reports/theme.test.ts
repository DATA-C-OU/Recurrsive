/**
 * A report is one file, so the colors it is drawn in are written into it.
 * They are the product's: the names and values of packages/brand/tokens.css,
 * whose contrast is measured in both themes (apps/website/src/lib/brand.test.ts).
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeProject } from '@recurrsive/engine';
import { generateReport } from '../../reports/index.js';
import { REPORT_COLORS, REPORT_MARK } from '../../reports/theme.js';

const brand = (file: string): string => readFileSync(resolve(__dirname, '../../../../brand', file), 'utf8');
const TOKENS = brand('tokens.css');

describe('the theme of a report', () => {
  it('is the product\'s: every role has the value it has there', () => {
    for (const [role, color] of Object.entries(REPORT_COLORS)) expect(TOKENS, role).toContain(`--rc-${role}: ${color};`);
    expect(REPORT_MARK).toBe(brand('mark.svg'));
  });

  it('is all a page is drawn in: it names only roles it carries, and writes no color beside them', async () => {
    const run = await analyzeProject(resolve(__dirname, '../../../../engine/src/__tests__/fixtures/sample-app'));
    const page = generateReport({ project: { name: 'sample-app' }, analyzedAt: '2026-12-24T00:00:00.000Z', findings: run.findings, code: run.code, opportunities: run.opportunities, coverage: run.coverage }, 'html');
    const named = [...new Set([...page.matchAll(/var\(--rc-([\w-]+)\)/g)].map((m) => m[1]!))];
    expect(named.length).toBeGreaterThan(10);
    expect(named.filter((role) => !(role in REPORT_COLORS))).toEqual([]);
    expect(Object.keys(REPORT_COLORS).filter((role) => !named.includes(role))).toEqual([]);
    // The mark in the browser's tab is written into the page, which asks for nothing
    expect(page).toContain(`<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(REPORT_MARK)}">`);
    const style = /<style>([\s\S]*?)<\/style>/.exec(page)![1]!.replace(/:root \{[^}]*\}/g, '');
    expect(style).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|oklch\(/i);
    // What scrolls is reached by the keyboard, whatever the width of the letters where it is read
    expect([...page.matchAll(/<(?:div class="scroll"|pre class="code")([^>]*)>/g)].filter(([, rest = '']) => !/tabindex="0" role="(?:region|group)" aria-label="[^"]+"/.test(rest))).toEqual([]);
    // the same number of cells under every table's head
    for (const [, head = '', body = ''] of page.matchAll(/<thead><tr>(.*?)<\/tr><\/thead><tbody>([\s\S]*?)<\/tbody>/g)) {
      const columns = head.split('<th ').length - 1;
      for (const row of body.split('<tr>').slice(1)) expect(row.split('<td>').length - 1, head).toBe(columns);
    }
  }, 60_000);
});
