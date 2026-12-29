/**
 * The first thing a person does with an analysis is fix what it shows and
 * analyze again. That is a fix, whether or not they accepted the opportunity
 * first: the rule no longer reports it and the code it was found in changed.
 * A real repository, analyzed twice, compared as the CLI and the server do.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allRules } from '#analyzers';
import { reconcileOpportunities, ruleOf } from '#opportunities';
import { analyzeProject, reconcileScopeOf } from '../index.js';
import type { AnalysisRun } from '../index.js';
import { PRODUCT } from '#core';

const UNSAFE = "import express from 'express';\nimport { exec } from 'node:child_process';\n\nconst app = express();\napp.post('/run', (req, res) => {\n  exec('ls ' + req.query.dir, () => res.send('ok'));\n});\napp.listen(3000);\n";
const SAFE = "import express from 'express';\n\nconst app = express();\napp.post('/run', (_req, res) => {\n  res.send('ok');\n});\napp.listen(3000);\n";
const RULE = 'security.shell-command-from-input';

describe('fixing what an analysis showed, and analyzing again', () => {
  let root: string;
  let first: AnalysisRun;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'fix-'));
    await mkdir(join(root, 'src'));
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'loop', version: '1.0.0', private: true, dependencies: { express: '^4.19.0' } }));
    await writeFile(join(root, 'src', 'server.ts'), UNSAFE);
    await writeFile(join(root, 'src', 'other.ts'), 'export const unrelated = 1;\n');
    first = await analyzeProject(root);
  });
  afterAll(async () => rm(root, { recursive: true, force: true }));

  const compare = (before: AnalysisRun, after: AnalysisRun) => reconcileOpportunities(before.opportunities, after.opportunities, '2026-12-22T00:00:00.000Z', reconcileScopeOf(after, undefined, before.engineVersion).scope);

  it('every opportunity records what the files it was found in held', () => {
    const shell = first.opportunities.find((o) => ruleOf(o) === RULE)!;
    const file = first.facts.files.find((f) => f.path === 'src/server.ts')!;
    expect(shell.found_in).toEqual({ 'src/server.ts': file.hash });
    for (const o of first.opportunities) expect(Object.keys(o.found_in ?? {}).sort(), o.title).toEqual([...new Set(o.locations.map((l) => l.file))].sort());
  });

  it('an analysis of the same code changes nothing', () => {
    expect(compare(first, first).outcomes).toEqual([]);
  });

  it('the opportunity nobody had accepted is validated once its code is fixed', async () => {
    await writeFile(join(root, 'src', 'server.ts'), SAFE);
    const second = await analyzeProject(root);
    const { opportunities, outcomes } = compare(first, second);
    const shell = opportunities.find((o) => ruleOf(o) === RULE)!;
    expect(shell).toMatchObject({ status: 'validated', resolution: 'verified' });
    expect(shell.decision_reason).toBe('Fixed on 2026-12-22 (1 → 0 occurrences) before it was accepted: the rule no longer reports it, and src/server.ts changed since it did.');
    expect(outcomes.filter((o) => o.ruleId === RULE)).toEqual([{ opportunityId: shell.id, ruleId: RULE, kind: 'validated', before: 1, after: 0, since: shell.created_at, at: '2026-12-22T00:00:00.000Z' }]);
    // Another version of the engine made the analysis before, or which one did was not recorded: what it no longer reports shows no fix
    for (const madeBefore of ['an-earlier-engine', null]) {
      const other = reconcileOpportunities(first.opportunities, second.opportunities, '2026-12-22T00:00:00.000Z', reconcileScopeOf(second, undefined, madeBefore).scope).opportunities.find((o) => ruleOf(o) === RULE)!;
      expect(other).toMatchObject({ status: 'archived', resolution: 'no_longer_detected' });
      expect(other.decision_reason).toBe(`No longer detected on 2026-12-22 (1 → 0 occurrences): another version of ${PRODUCT.name} made the analysis before, so this does not show a fix. Not counted as a fix.`);
    }
    await writeFile(join(root, 'src', 'server.ts'), UNSAFE);
  });

  it('an opportunity of a rule that is gone is closed, naming the rule that took its place', () => {
    const [kept] = first.opportunities;
    const gone = { ...kept!, id: 'gone', tags: ['performance.blocking-io-in-async'], status: 'proposed' as const };
    const { opportunities } = reconcileOpportunities([...first.opportunities, gone], first.opportunities, '2026-12-22T00:00:00.000Z', reconcileScopeOf(first, undefined, first.engineVersion).scope);
    expect(opportunities.find((o) => o.id === 'gone')).toMatchObject({
      status: 'archived',
      decision_reason: `Closed on 2026-12-22: this version of ${PRODUCT.name} no longer has the rule that found it (performance.blocking-io-in-async), so no analysis checks it. "Work that holds the server's thread" looks for this now. Not counted as a fix.`,
    });
  });

  it('the rules that count commits in a window of the history are never credited that way', () => {
    const { scope } = reconcileScopeOf(first);
    const history = allRules().filter((rule) => (rule.needs ?? []).some((need) => need.startsWith('git.history'))).map((rule) => rule.id).sort();
    expect(history.length).toBeGreaterThan(0);
    expect([...(scope.leaveWithTime ?? [])].sort()).toEqual(history);
  });
});
