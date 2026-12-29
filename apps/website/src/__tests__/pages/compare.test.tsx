/**
 * What is said of other tools (src/data/alternatives.json): each is asked the
 * same, every answer rests on its maker's own words, and every figure in it is
 * in them. That the words are still there is for `scripts/alternatives.mjs`,
 * which reads the pages; this reads nothing but what is kept.
 */

import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ComparePage from '@/app/compare/page';
import { AlternativePage } from '@/components/AlternativePage';
import { ALTERNATIVES, QUESTIONS, READ_ON, type Source } from '@/lib/alternatives';
import { alternativePageOf, PAGES } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

afterEach(cleanup);

/** Where each maker speaks for itself. */
const ITS_OWN: Readonly<Record<string, RegExp>> = {
  sonarqube: /^https:\/\/(www|docs)\.sonarsource\.com\//,
  semgrep: /^https:\/\/((docs\.)?semgrep\.dev|raw\.githubusercontent\.com\/semgrep)\//,
  'snyk-code': /^https:\/\/((docs\.)?snyk\.io|raw\.githubusercontent\.com\/snyk)\//,
  'github-code-security': /^https:\/\/((docs\.)?github\.com|codeql\.github\.com)\//,
  coderabbit: /^https:\/\/(www|docs)\.coderabbit\.ai\//,
  codescene: /^https:\/\/codescene\.(com|io)\//,
};

/** The figures of a sentence, however they are written: "100,000", "100k" and "100000" are one. */
const figures = (words: string): string[] => [...words.replaceAll(/(?<=\d),(?=\d{3})/g, '').replaceAll(/(\d+)k\b/gi, '$1000').matchAll(/\d+(?:\.\d+)?/g)].map(([n]) => n);

describe.each(ALTERNATIVES)('what is said of $name', (tool) => {
  const said: Array<{ says: string; from: readonly Source[] }> = [
    ...QUESTIONS.map((q) => ({ says: `${tool.answers[q.id].says} ${tool.answers[q.id].short ?? ''}`, from: tool.answers[q.id].from })),
    ...tool.better.map((b) => ({ says: b.says, from: [b] })),
  ];

  it('answers every question, and in a few words those that all tools are lined up by', () => {
    expect(Object.keys(tool.answers).sort()).toEqual(QUESTIONS.map((q) => q.id).sort());
    for (const q of QUESTIONS) expect(tool.answers[q.id].short !== undefined, q.id).toBe(q.glance !== undefined);
  });

  it('rests on its maker\'s own pages, quoted briefly', () => {
    for (const { says, from } of said) {
      expect(from.length, says).toBeGreaterThan(0);
      for (const { url, quote } of from) {
        expect(url).toMatch(ITS_OWN[tool.id]!);
        expect(quote.trim().split(/\s+/).length, quote).toBeLessThanOrEqual(25);
      }
    }
  });

  it('has no figure that its maker\'s words do not have', () => {
    for (const { says, from } of said) {
      const theirs = new Set(from.flatMap((s) => figures(`${s.quote} ${s.url}`)));
      expect(figures(says).filter((n) => !theirs.has(n)), says).toEqual([]);
    }
  });

  it('says when it is the better choice, before anything else is compared', () => {
    render(<AlternativePage page={alternativePageOf(tool.id)!} />);
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings.slice(0, 3)).toEqual([`${PRODUCT.name} vs ${tool.name}`, `Choose ${tool.name} when`, `Choose ${PRODUCT.name} when`]);
    expect(tool.better.length).toBeGreaterThan(1);
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(QUESTIONS.length);
    for (const row of rows) expect(within(row).getAllByRole('link').some((a) => ITS_OWN[tool.id]!.test(a.getAttribute('href') ?? ''))).toBe(true);
  });
});

describe('the comparison', () => {
  it('lines up every tool by the same questions, the product first, and leads to each', () => {
    render(<ComparePage />);
    const [head, ...rows] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(head!).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Tool', ...QUESTIONS.flatMap((q) => q.glance ?? [])]);
    expect(rows.map((r) => within(r).getAllByRole('cell')[0]!.textContent)).toEqual([PRODUCT.name, ...ALTERNATIVES.map((t) => t.name)]);
    for (const cell of rows.flatMap((r) => within(r).getAllByRole('cell'))) expect(cell.textContent).not.toBe('');
    for (const t of ALTERNATIVES) expect(screen.getAllByRole('link', { name: new RegExp(t.name) }).some((a) => a.getAttribute('href') === `/compare/${t.id}`)).toBe(true);
    expect(PAGES.filter((p) => 'tool' in p).map((p) => p.path)).toEqual(ALTERNATIVES.map((t) => `/compare/${t.id}`));
  });

  it('says what it is: read by one side, on a day, and measured by nobody', () => {
    const { container } = render(<ComparePage />);
    const words = container.textContent!;
    for (const part of ['we have a side in this', 'not that the tool cannot do it', 'Nothing here was measured by running the other tools']) expect(words.replace(/\s+/g, ' ')).toContain(part);
    expect(READ_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
