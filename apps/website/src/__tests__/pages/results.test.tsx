/**
 * What the site shows of the product is what the product says now: the rules
 * printed on it are the analyzers' own, and the example was found by them.
 * A rule that changes asks for both scripts named below.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ANALYZER_DEFINITIONS, examplesOf as shownOf, languagesRead } from '#analyzers';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ExamplePage from '@/app/example/page';
import ProductPage from '@/app/product/page';
import LimitsPage from '@/app/docs/limits/page';
import RulesPage from '@/app/docs/rules/page';
import { Formula, Held, Precision } from '@/components/Figures';
import { RulePage } from '@/components/RulePage';
import { PAGES, rulePageOf } from '@/lib/pages';
import { ANALYZERS, EXAMPLE, examplesOf, PROJECTS, REVIEWED, RULES } from '@/lib/results';
import { drawnPage } from '@/lib/twins';
import { PRODUCT } from '@/lib/product';

const AGAIN = 'run `pnpm build`, then apps/website/scripts/references.mjs and results.mjs';
const PUBLIC = join(__dirname, '../../../public');

afterEach(cleanup);

describe('what the site shows of the product', () => {
  it('prints the catalog the product runs', () => {
    expect(ANALYZERS, AGAIN).toEqual(ANALYZER_DEFINITIONS.map((a) => ({
      id: a.id, name: a.name, description: a.description,
      rules: a.rules.map((r) => ({
        id: r.id, page: `/docs/rules/${r.id.replace('.', '/')}`, title: r.title, severity: r.severity, precision: r.precision, judged: r.judged !== undefined, basis: r.basis,
        // The address of an entry of a public catalog is held by core's own test
        knownAs: r.knownAs.map((name) => expect.objectContaining({ name })), why: r.rationale, fix: r.fix, checkYourself: r.checkYourself ?? null, languages: languagesRead(r) ?? null,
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
    expect(new Set(PROJECTS.map((p) => p.name))).toEqual(new Set(['Go Test Bench', 'OWASP Juice Shop', 'OWASP NodeGoat', 'PyGoat', PRODUCT.name]));
  });

  it('has the files its pages lead to', () => {
    expect(existsSync(join(PUBLIC, 'example/report.html'))).toBe(true);
    expect(readFileSync(join(PUBLIC, 'example/report.html'), 'utf8')).toContain(EXAMPLE.project.commit.slice(0, 10));
  });

  it('shows every picture there is of it, in both themes, and each leads to a file', () => {
    const asked = new Set(PAGES.flatMap((p) => {
      const dom = document.createElement('div');
      dom.innerHTML = renderToStaticMarkup(drawnPage(p));
      return [...dom.querySelectorAll('img, source')].map((e) => (e.getAttribute('src') ?? e.getAttribute('srcset'))!).filter((src) => !src.startsWith('data:'));
    }));
    asked.add('/art/missing.webp'); // the page that is not there is no page of the list
    const there = readdirSync(PUBLIC, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.webp')).map((f) => `/${f}`);
    expect([...asked].sort()).toEqual(there.sort());
  });

  it('counts what it draws: a square for each finding, a box for each thing to do, and a number in the picture for each part named beside it', () => {
    for (const p of PROJECTS) {
      expect(p.holds, p.name).toHaveLength(p.opportunities);
      const { container } = render(<Held list={p.holds} />);
      expect(container.querySelectorAll('.held-box'), p.name).toHaveLength(p.opportunities);
      expect(container.querySelectorAll('.held-boxes .square'), p.name).toHaveLength(p.findings);
      cleanup();
    }
    const { held, wrong, debatable, findings } = REVIEWED;
    expect(held + wrong + debatable).toBe(findings);
    const { container: read } = render(<Precision />);
    expect(read.querySelectorAll('.squares .square')).toHaveLength(findings);
    for (const part of [`${held} true`, `${debatable} debatable`, `${wrong} false`]) expect(read).toHaveTextContent(part);
    cleanup();
    const { container: rank } = render(<Formula formula="severity 120 (3 locations) × confidence 90% ÷ 7 hours of effort = 15.43" />);
    expect([...rank.querySelectorAll('.term')].map((t) => t.textContent)).toEqual(['120severity (3 locations)', '×90%confidence', '÷7hours of effort', '=15.43puts it first']);
    cleanup();
    const { container: product } = render(<ProductPage />);
    const parts = product.querySelectorAll('.numbers > li').length;
    for (const kind of ['wide', 'phone']) expect(product.querySelectorAll(`.anatomy .shot-point-${kind}`), kind).toHaveLength(parts);
  });

  it('gives the whole of one analysis on a page', () => {
    render(<ExamplePage />);
    const all = screen.getAllByRole('article');
    expect(all).toHaveLength(EXAMPLE.opportunities.length);
    const [first] = EXAMPLE.opportunities;
    expect(within(all[0]!).getByRole('region', { name: `Code at ${first!.cases[0]!.places[0]!.name}` })).toHaveTextContent('eval(req.body.preTax)');
    expect(all[0]).toHaveTextContent(first!.formula);
    expect(within(all[0]!).getByRole('link', { name: first!.rule })).toHaveAttribute('href', rulePageOf(first!.rule)!.path);
  });

  it('has an entry for every rule, reached by its id', () => {
    const { container } = render(<RulesPage />);
    for (const r of RULES) expect(container.querySelector(`[id="${r.id}"]`), r.id).toHaveTextContent(r.title);
  });

  it('shows of each rule the examples the product has, line by line, in every language', () => {
    const signs: Record<string, string> = { removed: '-', added: '+', kept: ' ' };
    for (const r of RULES) {
      const drawn = examplesOf(r).map((e) => ({ ...e, files: e.files.map((f) => ({ file: f.file, change: f.lines.map((l) => signs[l.is]! + l.pieces.map((p) => p.text).join('')).join('\n') })) }));
      expect(drawn, `${r.id}: ${AGAIN}`).toEqual(shownOf(r.id));
      expect(drawn.length, r.id).toBeGreaterThan(0);
    }
  });

  it('gives every rule a page: what it finds, what it advises, how it knows and how to leave it out', () => {
    expect(PAGES.filter((p) => 'rule' in p).map((p) => p.path)).toEqual(RULES.map((r) => r.page));
    const page = rulePageOf('architecture.hotspot')!;
    render(<RulePage page={page} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(page.rule.title);
    expect(screen.getAllByRole('region', { name: /^The change to / }).length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: 'Its history, when it is found' })).toHaveTextContent('commits');
    expect(document.body).toHaveTextContent(`${PRODUCT.ignoreMarker} architecture.hotspot -- the reason`);
    expect(screen.getAllByRole('link', { name: 'Rules' }).map((a) => a.getAttribute('href'))).toContain('/docs/rules');
  });

  it('counts in its limits what the catalog holds', () => {
    render(<LimitsPage />);
    const go = RULES.filter((r) => r.languages?.includes('Go')).length;
    expect(document.body).toHaveTextContent(`${go} of the ${RULES.filter((r) => r.languages).length} rules that read code check it so far`);
  });
});
