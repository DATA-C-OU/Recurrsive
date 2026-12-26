/**
 * What a rule advises settles what it finds. Every rule has an example in
 * every language it reads (evaluation/examples), and the rules themselves
 * say whether it is right: the rule finds it as it was found, finds nothing
 * once it is done as advised, and no other rule finds something new then.
 * What people are shown of a rule is what is checked here.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { allRules, exampleFor, examplesOf, needsOf } from '@recurrsive/analyzers';
import { analyzeProject } from '../index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const DIR = join(ROOT, 'evaluation/examples');
interface Example { language: string }
interface Examples {
  readExamples(text: string, name: string): Example[];
  shownExample(example: Example): unknown;
  checkExample(rule: string, example: Example, analyze: typeof analyzeProject): Promise<string[]>;
}
const { readExamples, shownExample, checkExample } = await import(join(ROOT, 'scripts/lib/examples.mjs')) as Examples;

const files = readdirSync(DIR).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();
const read = new Map(files.map((f) => [f.slice(0, -3), readExamples(readFileSync(join(DIR, f), 'utf8'), f)]));

/** How the languages a rule reads are called in the examples. */
const CALLED: Record<string, string> = { js: 'TypeScript', python: 'Python', go: 'Go' };

describe('the examples of the rules', () => {
  it('are of every rule, in every language it reads; of one that reads the git history, in one', () => {
    const missing = allRules().flatMap((r) => {
      const has = (read.get(r.id) ?? []).map((e) => e.language);
      if (has.length === 0) return [r.id];
      if (r.reads === 'repository' || needsOf(r).some((need) => need.startsWith('git.'))) return [];
      return r.languages.map((l) => CALLED[l]!).filter((l) => !has.includes(l)).map((l) => `${r.id}: ${l}`);
    });
    expect(missing).toEqual([]);
    expect([...read.keys()].filter((id) => !allRules().some((r) => r.id === id))).toEqual([]);
  });

  it('are what the product shows (node scripts/examples.mjs writes them)', () => {
    for (const [rule, examples] of read) expect(examplesOf(rule), rule).toEqual(examples.map(shownExample));
  });

  it('are shown in the language of the file a finding is in', () => {
    expect(exampleFor('security.sql-built-from-input', 'app/orders.py')?.language).toBe('Python');
    expect(exampleFor('security.sql-built-from-input', 'web/orders.mjs')?.language).toBe('TypeScript');
    expect(exampleFor('security.unpinned-base-image', 'docker/Dockerfile')?.language).toBe('Dockerfile');
    expect(exampleFor('no.such-rule', 'a.ts')).toBeNull();
  });
});

describe('what a rule advises settles what it finds', () => {
  for (const [rule, examples] of read) {
    it.each(examples)(`${rule}, in $language`, async (example) => { expect(await checkExample(rule, example, analyzeProject)).toEqual([]); });
  }
});
