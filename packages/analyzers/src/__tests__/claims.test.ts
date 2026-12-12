/**
 * How many rules and analyzers the product has, as its documents and its
 * website say it: every statement in the present tense equals the count of
 * the rules there are. (The roadmap and the changelog's history are dated
 * records of what was true then, and are not read here.)
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { allRules, ANALYZER_DEFINITIONS } from '../index.js';

const ROOT = resolve(__dirname, '../../../..');
const RULES = allRules().length;
const ANALYZERS = ANALYZER_DEFINITIONS.length;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (['node_modules', '__tests__', '.next', 'dist'].includes(name)) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : /\.(tsx?|md)$/.test(name) ? [path] : [];
  });
}

/** What states the product as it is: the READMEs, the architecture and the strategy, and the website's pages. */
const DOCUMENTS = [
  'README.md', 'docs/ARCHITECTURE.md', 'docs/STRATEGY.md',
  ...['packages', 'apps'].flatMap((top) => readdirSync(join(ROOT, top)).map((name) => join(top, name, 'README.md'))).filter((p) => { try { return statSync(join(ROOT, p)).isFile(); } catch { return false; } }),
  ...sources(join(ROOT, 'apps/website/src/app')).map((p) => relative(ROOT, p)),
];

describe('how many rules the product says it has', () => {
  it('reads the documents that say it', () => {
    expect(DOCUMENTS).toEqual(expect.arrayContaining(['README.md', 'docs/STRATEGY.md', 'packages/analyzers/README.md', join('apps', 'website', 'src', 'app', 'page.tsx')]));
  });

  it(`every count of rules is ${RULES}, and of analyzers ${ANALYZERS}`, () => {
    const wrong: string[] = [];
    const said = { rules: 0, analyzers: 0 };
    for (const doc of DOCUMENTS) {
      // Read as text, not line by line: a count and its noun wrapped onto two lines ("the 41\nrules") is still a count
      const text = readFileSync(join(ROOT, doc), 'utf8');
      const check = (found: RegExpMatchArray, kind: 'rules' | 'analyzers') => {
        said[kind]++;
        if (Number(found[1]) === (kind === 'rules' ? RULES : ANALYZERS)) return;
        const at = found.index ?? 0;
        const line = text.slice(0, at).split('\n').length;
        wrong.push(`${doc}:${line}: says ${found[1]} ${kind}: ${text.slice(Math.max(0, at - 50), at + 60).replace(/\s+/g, ' ').trim()}`);
      };
      // "48 rules", "48 evidence-based rules", "7 of the 48 rules", and the website's figure beside its label
      for (const m of text.matchAll(/\b(\d+)\s+(?:evidence-based\s+)?rules\b/g)) check(m, 'rules');
      for (const m of text.matchAll(/value: '(\d+)', label: 'evidence-based rules/g)) check(m, 'rules');
      for (const m of text.matchAll(/\b(\d+)\s+analyzers\b/g)) check(m, 'analyzers');
    }
    expect(wrong).toEqual([]);
    // The check is of something: the documents do state the counts
    expect(said.rules).toBeGreaterThan(5);
    expect(said.analyzers).toBeGreaterThan(2);
  });

  it('each analyzer\'s count in the README\'s table and on the website\'s home page is the number of its rules', () => {
    const byName = new Map(ANALYZER_DEFINITIONS.map((d) => [d.name.toLowerCase(), d.rules.length]));
    const readme = [...readFileSync(join(ROOT, 'README.md'), 'utf8').matchAll(/^\| ([A-Za-z ]+) \| (\d+) \|/gm)].map((m) => [m[1]!.toLowerCase(), Number(m[2])] as const);
    const site = [...readFileSync(join(ROOT, 'apps/website/src/app/page.tsx'), 'utf8').matchAll(/\{ name: '([A-Za-z ]+)', rules: (\d+),/g)].map((m) => [m[1]!.toLowerCase(), Number(m[2])] as const);
    for (const [where, rows] of [['README.md', readme], ['the website', site]] as const) {
      expect(rows.map(([name]) => name).sort(), where).toEqual([...byName.keys()].sort());
      for (const [name, count] of rows) expect(count, `${where}: ${name}`).toBe(byName.get(name));
      expect(rows.reduce((n, [, count]) => n + count, 0), where).toBe(RULES);
    }
  });
});

/**
 * What the product says was measured is what the measurement gave. The
 * precision figures come from one run of scripts/precision.mjs, kept as
 * evaluation/precision/results.json: a page that quotes them quotes that run.
 */
describe('what the product says was measured', () => {
  const results = JSON.parse(readFileSync(join(ROOT, 'evaluation/precision/results.json'), 'utf8')) as {
    overall: { true_positive: number; false_positive: number; debatable: number; rules_measured: number };
    false_negatives: { total: number; caught: number; each: { file: string; line: number; expects: string[]; caught_by: string[] }[] };
  };
  const labels = JSON.parse(readFileSync(join(ROOT, 'evaluation/precision/labels.json'), 'utf8')) as {
    false_negatives: { file: string; line: number; what: string; expects?: string[] }[];
  };
  const { true_positive: right, false_positive: wrong, debatable, rules_measured: measured } = results.overall;
  const judged = right + wrong;
  const said = [
    // the home page's figure sits beside its label: read as the sentence a visitor reads
    ['apps/website/src/app/page.tsx', readFileSync(join(ROOT, 'apps/website/src/app/page.tsx'), 'utf8').replace(/', label: '/g, ' ')],
    ['docs/STRATEGY.md', readFileSync(join(ROOT, 'docs/STRATEGY.md'), 'utf8').replace(/\s+/g, ' ')],
    ['README.md', readFileSync(join(ROOT, 'README.md'), 'utf8').replace(/\s+/g, ' ')],
  ] as const;

  it('the results are of every label, and of a run that judged something', () => {
    expect(judged).toBeGreaterThan(0);
    expect(measured).toBeGreaterThan(0);
    expect(measured).toBeLessThanOrEqual(RULES);
  });

  it('a known miss counts as caught only when a rule about that problem reports it', () => {
    const ids = new Set(ANALYZER_DEFINITIONS.flatMap((d) => d.rules.map((r) => r.id)));
    // every known miss says which rules are about it (none, when no rule is), and names rules that exist
    for (const miss of labels.false_negatives) {
      expect(Array.isArray(miss.expects), `${miss.file}:${miss.line}`).toBe(true);
      for (const id of miss.expects ?? []) expect(ids.has(id), `${miss.file}:${miss.line} expects ${id}`).toBe(true);
    }
    // the kept results are of those labels, and count a miss as caught by nothing else
    expect(results.false_negatives.each.map((c) => `${c.file}:${c.line}`)).toEqual(labels.false_negatives.map((m) => `${m.file}:${m.line}`));
    for (const [i, c] of results.false_negatives.each.entries()) {
      expect(c.expects, `${c.file}:${c.line}`).toEqual(labels.false_negatives[i]!.expects);
      for (const id of c.caught_by) expect(c.expects, `${c.file}:${c.line} caught by ${id}`).toContain(id);
    }
    expect(results.false_negatives.total).toBe(results.false_negatives.each.length);
    expect(results.false_negatives.caught).toBe(results.false_negatives.each.filter((c) => c.caught_by.length > 0).length);
  });

  it.each(said)('%s quotes the precision that was measured, with how little of the product it covers', (_doc, text) => {
    // every "N of M" about findings found true is the run's
    const quoted = [...text.matchAll(/\b(\d+) of (\d+)(?= were true| flagged findings)/g)].map((m) => `${m[1]} of ${m[2]}`);
    expect(quoted.length).toBeGreaterThan(0);
    for (const q of quoted) expect(q).toBe(`${right} of ${judged}`);
    // said with its reach: for how many of the rules, how many were debatable, how many known misses remain
    expect(text).toContain(`${measured} of the ${RULES} rules`);
    expect(text).toContain(`${debatable} more were debatable`);
    expect(text).toContain(`of ${results.false_negatives.total} known misses in that corpus, ${results.false_negatives.total - results.false_negatives.caught} are still missed`);
    expect(text).toContain(`the other ${RULES - measured} `);
  });
});
