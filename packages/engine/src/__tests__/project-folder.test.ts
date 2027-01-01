/**
 * The folder a project's analyses are kept in: what is written is read back
 * as it was, whoever reads it; what cannot be read is nothing, never half.
 */

import { appendFile, cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PRODUCT } from '#core';
import { OpportunityManager, type Outcome } from '#opportunities';
import {
  analyzeProject, keepCodeIn, keepOpportunities, keepRun, loadOpportunityManager, outputDirectoryOf, readAnalysisSummary, readFindings, readRunHistory,
  readStoredAnalysis, readStoredCode, scoreFindings, stampOf, type AnalysisRun,
} from '../index.js';

const FIXTURE = resolve(__dirname, 'fixtures/sample-app');
let root = '';
let folder = '';
let run: AnalysisRun;
const keep = (id: string, outcomes: Outcome[] = [], opportunities = run.opportunities) =>
  keepRun(folder, { id, run, opportunities, outcomes, graph: { entities: run.entities.length, relationships: run.relationships.length } });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'folder-'));
  await cp(FIXTURE, root, { recursive: true });
  run = await analyzeProject(root, { gitHistory: false });
});
afterAll(() => rm(root, { recursive: true, force: true }));
beforeEach(async () => {
  folder = await outputDirectoryOf(root);
  await rm(folder, { recursive: true, force: true });
});

describe('a run that is kept', () => {
  it('is read back as it was: what was found, decided, checked and shown', async () => {
    const manager = new OpportunityManager(run.opportunities);
    const [first] = run.opportunities as [AnalysisRun['opportunities'][number]];
    manager.updateStatus(first.id, 'rejected', 'Known');
    await keep('one', [], manager.list());

    expect(await readFindings(folder)).toEqual(JSON.parse(JSON.stringify(run.findings)));
    expect((await loadOpportunityManager(folder))!.get(first.id)).toMatchObject({ status: 'rejected', decision_reason: 'Known' });
    expect(await readStoredCode(folder)).toEqual(run.code);
    expect(await readAnalysisSummary(folder)).toMatchObject({
      run_id: 'one', project: run.facts.name, engine_version: run.engineVersion, gate: run.gate,
      counts: { findings: run.findings.length, opportunities: run.opportunities.length - 1 }, graph: { entities: run.entities.length },
    });
    expect(await readStoredAnalysis(folder)).toMatchObject({ engineVersion: run.engineVersion, suppressedByRule: {} });
  });

  it('adds its line to the history, with its health and what it verified of the ones before it', async () => {
    const verified: Outcome = { opportunityId: 'o', ruleId: 'r', kind: 'validated', before: 1, after: 0, at: '2027-01-01T00:00:00.000Z' };
    await keep('one', [{ ...verified, kind: 'new' }]);
    await keep('two', [verified]);
    await appendFile(join(folder, 'history.jsonl'), 'half a li', 'utf8');
    const runs = await readRunHistory(folder);
    expect(runs.map(({ run_id, outcomes }) => [run_id, outcomes])).toEqual([['one', []], ['two', [verified]]]);
    expect(runs[0]!.health).toBe(scoreFindings(run.findings, run.coverage.productLines).overall);
  });

  it('leaves nothing of its writing behind, and nothing of it in git', async () => {
    await keep('one');
    expect((await readdir(folder)).sort()).toEqual(['.gitignore', 'analysis.json', 'code.json', 'findings.json', 'history.jsonl', 'opportunities.json']);
    expect(await readFile(join(folder, '.gitignore'), 'utf8')).toContain('!config.json');
  });
});

describe('a folder somebody else writes too', () => {
  it('says by its stamp that it holds something else, and is the same until it does', async () => {
    expect(await stampOf(folder)).toBeNull();
    await keep('one');
    const before = await stampOf(folder);
    await keepCodeIn(folder, { files: {}, off: 'workspace' });
    expect(await stampOf(folder)).toBe(before);
    await keepOpportunities(folder, run.opportunities.slice(1));
    expect(await stampOf(folder)).not.toBe(before);
    expect((await loadOpportunityManager(folder))!.list()).toHaveLength(run.opportunities.length - 1);
  });

  it('is nothing where it cannot be read: never half of something', async () => {
    await keep('one');
    await writeFile(join(folder, 'opportunities.json'), '[{"id":', 'utf8');
    expect(await loadOpportunityManager(folder)).toBeNull();
    expect(await readStoredAnalysis(folder)).toBeNull();
    expect(await readFindings(join(root, 'nowhere'))).toBeNull();
    expect(await readAnalysisSummary(join(root, PRODUCT.folder, 'nowhere'))).toBeNull();
  });
});
