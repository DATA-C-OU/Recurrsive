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
      readFileSync(join(ROOT, doc), 'utf8').split('\n').forEach((line, i) => {
        const check = (found: string | undefined, kind: 'rules' | 'analyzers') => {
          if (found === undefined) return;
          said[kind]++;
          if (Number(found) !== (kind === 'rules' ? RULES : ANALYZERS)) wrong.push(`${doc}:${i + 1}: says ${found} ${kind}: ${line.trim().slice(0, 110)}`);
        };
        // "48 rules", "48 evidence-based rules", "7 of the 48 rules", and the website's figure beside its label
        for (const m of line.matchAll(/\b(\d+) (?:evidence-based )?rules\b/g)) check(m[1], 'rules');
        check(/value: '(\d+)', label: 'evidence-based rules/.exec(line)?.[1], 'rules');
        for (const m of line.matchAll(/\b(\d+) analyzers\b/g)) check(m[1], 'analyzers');
      });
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
