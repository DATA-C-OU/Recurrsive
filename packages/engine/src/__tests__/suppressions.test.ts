/**
 * Suppressions written in the repository: inline ignore comments
 * and the ignore file, parsed and applied by the real pipeline on a real
 * project directory.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyzeProject, extractInlineSuppressions, parseIgnoreFile } from '../index.js';
import { PRODUCT } from '#core';

describe('extractInlineSuppressions', () => {
  it('after code covers its own line; alone, the next line of code', () => {
    const src = [
      `const a = Math.random(); // ${PRODUCT.ignoreMarker} security.insecure-random-token -- display jitter, not a secret`,
      `// ${PRODUCT.ignoreMarker} security.insecure-random-token, reliability.swallowed-error -- shuffle for a demo`,
      '',
      '/**',
      ' * comment lines are skipped',
      ' */',
      'const b = Math.random();',
      `x = 1  # ${PRODUCT.ignoreMarker} * -- generated fixture`,
    ].join('\n');
    const { suppressions, invalid } = extractInlineSuppressions('src/a.ts', src);
    expect(invalid).toEqual([]);
    expect(suppressions.map((s) => [s.rules, s.scope, s.reason])).toEqual([
      [['security.insecure-random-token'], { kind: 'line', file: 'src/a.ts', line: 1 }, 'display jitter, not a secret'],
      [['security.insecure-random-token', 'reliability.swallowed-error'], { kind: 'line', file: 'src/a.ts', line: 7 }, 'shuffle for a demo'],
      [['*'], { kind: 'line', file: 'src/a.ts', line: 8 }, 'generated fixture'],
    ]);
  });

  it('a marker inside a string, template or JSX text is text, not a suppression', () => {
    const src = [
      `const example = 'f(); // ${PRODUCT.ignoreMarker} security.insecure-random-token -- in a string';`,
      'const lines = `',
      `// ${PRODUCT.ignoreMarker} -- inside a template literal`,
      '`;',
      `const el = <p>see # ${PRODUCT.ignoreMarker} docs</p>;`,
      `const real = Math.random(); // ${PRODUCT.ignoreMarker} security.insecure-random-token -- display jitter`,
    ].join('\n');
    const { suppressions, invalid } = extractInlineSuppressions('src/fixtures.tsx', src);
    expect(invalid).toEqual([]);
    expect(suppressions.map((s) => s.scope)).toEqual([{ kind: 'line', file: 'src/fixtures.tsx', line: 6 }]);
  });

  it('a suppression without a reason or a rule is reported, not applied', () => {
    const { suppressions, invalid } = extractInlineSuppressions('src/b.ts', `f(); // ${PRODUCT.ignoreMarker} security.x\ng(); // ${PRODUCT.ignoreMarker} -- why\n// ${PRODUCT.ignoreMarker} a.b -- at the end`);
    expect(suppressions).toEqual([]);
    expect(invalid.map((i) => i.problem)).toEqual([
      expect.stringMatching(/Give the reason/),
      expect.stringMatching(/Name the rule/),
      expect.stringMatching(/No line of code follows/),
    ]);
  });

  it('a mention in a string, a regular expression or prose is not a suppression', () => {
    const src = `const MARKER = /(\\/\\/+)[ \\t]*${PRODUCT.ignoreMarker}\\b/;\nconst doc = 'write \`${PRODUCT.ignoreMarker} <rule> -- why\`';`;
    expect(extractInlineSuppressions('src/c.ts', src)).toEqual({ suppressions: [], invalid: [] });
  });
});

describe('parseIgnoreFile', () => {
  it('reads rules, a path pattern and a reason per line', () => {
    const { suppressions, invalid } = parseIgnoreFile('# comment\n\ndependency.version-drift apps/legacy/** -- frozen, replaced next quarter\nux.x examples/\n');
    expect(suppressions).toEqual([{ rules: ['dependency.version-drift'], reason: 'frozen, replaced next quarter', loc: { file: PRODUCT.ignoreFile, line: 3, column: 1 }, scope: { kind: 'path', pattern: 'apps/legacy/**' } }]);
    expect(invalid[0]).toMatchObject({ loc: { line: 4 }, problem: expect.stringMatching(/Give the reason/) });
  });
});

describe('suppressions in an analysis', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'suppress-'));
    await mkdir(join(dir, 'src'), { recursive: true });
    await mkdir(join(dir, 'legacy'), { recursive: true });
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'suppressed-app', private: true }));
    await writeFile(join(dir, 'src', 'tokens.ts'), [
      'export const sessionToken = Math.random().toString(36);',
      `// ${PRODUCT.ignoreMarker} security.insecure-random-token -- cache-busting suffix, not a credential`,
      'export const bustToken = Math.random().toString(36);',
      `// ${PRODUCT.ignoreMarker} security.insecure-random-token -- stale: nothing here any more`,
      'export const nothing = 1;',
      `// ${PRODUCT.ignoreMarker} no.such-rule -- typo in the rule id`,
      'export const other = 2;',
    ].join('\n'));
    await writeFile(join(dir, 'legacy', 'token.ts'), 'export const demoToken = Math.random().toString(36);\n');
    await writeFile(join(dir, PRODUCT.ignoreFile), 'security.insecure-random-token legacy/ -- frozen module, removed next release\n');
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('takes suppressed locations out, keeps the rest, and reports what it did', async () => {
    const run = await analyzeProject(dir);
    const tokens = run.findings.filter((f) => f.metadata?.['rule_id'] === 'security.insecure-random-token');
    expect(tokens.flatMap((f) => f.locations.map((l) => `${l.file}:${l.start_line}`))).toEqual(['src/tokens.ts:1']);
    expect(run.suppressions.applied.map((a) => [a.file, a.line, a.by, a.reason]).sort()).toEqual([
      ['legacy/token.ts', 1, `${PRODUCT.ignoreFile}:1`, 'frozen module, removed next release'],
      ['src/tokens.ts', 3, 'src/tokens.ts:2', 'cache-busting suffix, not a credential'],
    ]);
    expect(run.suppressions.unused.map((u) => u.loc.line)).toEqual([4]);
    expect(run.suppressions.invalid.map((i) => i.problem)).toEqual([expect.stringMatching(/No rule no\.such-rule/)]);
    expect(run.opportunities.find((o) => o.tags.includes('security.insecure-random-token'))?.locations).toHaveLength(1);
  });
});
