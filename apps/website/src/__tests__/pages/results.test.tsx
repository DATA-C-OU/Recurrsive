/**
 * What the site shows of the product is what the product says now: the rules
 * printed on it are the analyzers' own, and the example was found by them.
 * A rule that changes asks for both scripts named below.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ANALYZER_DEFINITIONS, languagesRead } from '@recurrsive/analyzers';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ExamplePage from '@/app/example/page';
import LimitsPage from '@/app/docs/limits/page';
import RulesPage from '@/app/docs/rules/page';
import { ANALYZERS, EXAMPLE, PROJECTS, RULES } from '@/lib/results';

const AGAIN = 'run `pnpm build`, then apps/website/scripts/references.mjs and results.mjs';
const PUBLIC = join(__dirname, '../../../public');

afterEach(cleanup);

describe('what the site shows of the product', () => {
  it('prints the catalog the product runs', () => {
    expect(ANALYZERS, AGAIN).toEqual(ANALYZER_DEFINITIONS.map((a) => ({
      id: a.id, name: a.name, description: a.description,
      rules: a.rules.map((r) => ({
        id: r.id, title: r.title, severity: r.severity, precision: r.precision, judged: r.judged !== undefined, basis: r.basis,
        // The address of an entry of a public catalog is held by core's own test
        knownAs: r.knownAs.map((name) => expect.objectContaining({ name })), why: r.rationale, fix: r.fix, languages: languagesRead(r) ?? null,
      })),
    })));
  });

  it('shows an example its rules would write today, with the code of what each points at', () => {
    for (const o of EXAMPLE.opportunities) {
      const rule = RULES.find((r) => r.id === o.rule);
      expect(rule, `${o.rule}: ${AGAIN}`).toBeDefined();
      expect([o.title.replace(/ \(.*\)$/, ''), o.why, o.fix], AGAIN).toEqual([rule!.title, rule!.why, rule!.fix]);
      for (const place of o.cases.flatMap((c) => c.places)) {
        if (place.about) continue;
        const shown = new Set(place.lines!.map((l) => l.n));
        expect(place.marks!.every((m) => shown.has(m.from) && (shown.has(m.to) || place.gap)), place.name).toBe(true);
      }
    }
    expect(EXAMPLE.opportunities.map((o) => o.rank)).toEqual(EXAMPLE.opportunities.map((_, i) => i + 1));
    expect(EXAMPLE.fixed.says).toContain('fixes 1 finding. It passes.');
  });

  it('names no project but training ones and its own: a finding about anybody else\'s code is not ours to publish', () => {
    expect(PROJECTS.map((p) => p.name).sort()).toEqual(['Go Test Bench', 'OWASP Juice Shop', 'OWASP NodeGoat', 'PyGoat', 'Recurrsive']);
  });

  it('has the files its pages lead to', () => {
    for (const file of ['example/report.html', 'product/overview-light.webp', 'product/overview-dark.webp']) expect(existsSync(join(PUBLIC, file)), file).toBe(true);
    expect(readFileSync(join(PUBLIC, 'example/report.html'), 'utf8')).toContain(EXAMPLE.project.commit.slice(0, 10));
  });

  it('gives the whole of one analysis on a page', () => {
    render(<ExamplePage />);
    const all = screen.getAllByRole('article');
    expect(all).toHaveLength(EXAMPLE.opportunities.length);
    const [first] = EXAMPLE.opportunities;
    expect(within(all[0]!).getByRole('region', { name: `Code at ${first!.cases[0]!.places[0]!.name}` })).toHaveTextContent('eval(req.body.preTax)');
    expect(all[0]).toHaveTextContent(first!.formula);
    expect(within(all[0]!).getByRole('link', { name: first!.rule })).toHaveAttribute('href', `/docs/rules#${first!.rule}`);
  });

  it('has an entry for every rule, reached by its id', () => {
    const { container } = render(<RulesPage />);
    for (const r of RULES) expect(container.querySelector(`[id="${r.id}"]`), r.id).toHaveTextContent(r.title);
  });

  it('counts in its limits what the catalog holds', () => {
    render(<LimitsPage />);
    const go = RULES.filter((r) => r.languages?.includes('Go')).length;
    expect(document.body).toHaveTextContent(`${go} of the ${RULES.filter((r) => r.languages).length} rules that read code check it so far`);
  });
});
