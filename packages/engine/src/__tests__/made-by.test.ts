/**
 * A kept result says which code made it, and nothing else changes that: a
 * release that touches a rule or how a file is read makes other findings
 * possible; one that words a report, reorders an inbox or explains itself in
 * a comment does not. The modules are found by following what is imported,
 * so what is tested is that none is missed and none is dragged in.
 */

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { engineVersion, extractorVersion, standingVersion } from '../code-version.js';

interface MadeBy { version: string; modules: string[] }
type Answers = Record<'findings' | 'facts' | 'standing', MadeBy>;
const { madeBy } = (await import(new URL('../../scripts/made-by.mjs', import.meta.url).href)) as { madeBy(read?: (module: string, file: string) => string): Answers };

const PACKAGES = resolve(__dirname, '../../..');
const now = madeBy();
/** The answers, were one module other than it is. */
const were = (module: string, change: (text: string) => string): Answers => madeBy((name, file) => {
  const text = readFileSync(file, 'utf8');
  return name === module ? change(text) : text;
});
const changed = (after: Answers): string[] => (Object.keys(now) as Array<keyof Answers>).filter((q) => after[q].version !== now[q].version);

describe('the version of the code behind a kept result', () => {
  it('is what the build wrote', () => {
    expect([engineVersion(), extractorVersion(), standingVersion()]).toEqual([now.findings.version, now.facts.version, now.standing.version]);
  });

  it('of findings: every rule, every reader of code and what builds opportunities; not what judges, orders or words them', () => {
    const { modules } = now.findings;
    const under = (dir: string) => readdirSync(resolve(PACKAGES, dir), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.includes('__tests__') && !/(^|\/)index\.ts$/.test(f)).map((f) => `${dir}/${f}`);
    // An example shows what a rule finds, and changes nothing of it
    expect(under('analyzers/src').filter((m) => !m.startsWith('analyzers/src/examples/') && !modules.includes(m))).toEqual([]);
    expect(modules.filter((m) => m.startsWith('analyzers/src/examples/'))).toEqual([]);
    expect(under('engine/src/extract').filter((m) => !modules.includes(m))).toEqual([]);
    for (const module of ['engine/src/pipeline.ts', 'engine/src/suppressions.ts', 'engine/src/project-config.ts', 'engine/src/vulnerabilities.ts', 'opportunities/src/builder.ts', 'opportunities/src/ranking.ts', 'core/src/file-kinds.ts']) expect(modules).toContain(module);
    for (const module of ['engine/src/inbox.ts', 'engine/src/gate.ts', 'engine/src/change.ts', 'opportunities/src/sarif.ts', 'opportunities/src/cases.ts', 'opportunities/src/outcomes.ts', 'core/src/utils/logger.ts']) expect(modules).not.toContain(module);
  });

  it('of where a project stands: the inbox, the gate and the rules they name; nothing that reads code', () => {
    expect(now.standing.modules).toEqual(expect.arrayContaining(['engine/src/inbox.ts', 'engine/src/gate.ts', 'opportunities/src/inbox.ts']));
    expect(now.standing.modules.filter((m) => m.startsWith('engine/src/extract/'))).toEqual([]);
  });

  it('changes with the code that can change the answer, and with no other', () => {
    const add = (text: string) => `${text}\nexport const another = 1;\n`;
    expect(changed(were('analyzers/src/rules/security.ts', add))).toContain('findings');
    expect(changed(were('engine/src/extract/python.ts', add))).toEqual(['findings', 'facts']);
    expect(changed(were('engine/src/gate.ts', add))).toEqual(['standing']);
    expect(changed(were('opportunities/src/sarif.ts', add))).toEqual([]);
    expect(changed(were('engine/src/pipeline.ts', (text) => `/** Said better. */\n${text}\n// and here\nexport interface Another { a: string }\n`))).toEqual([]);
  });
});
