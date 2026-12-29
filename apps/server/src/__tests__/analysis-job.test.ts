/**
 * An analysis runs beside the server, which keeps answering while it runs
 * and takes of it only what it reads. Measured, not assumed: the delay of
 * this thread's event loop during a real analysis of a real source tree (the
 * engine's own).
 */

import { describe, expect, it } from 'vitest';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createGraphClient } from '#graph';
import { analyzeBeside } from '../analysis-job.js';
import type { AnalysisRequest } from '../analysis-messages.js';
import { PRODUCT } from '#core';

const ENGINE = resolve(__dirname, '../../../../packages/engine/src');
const request = (root: string): AnalysisRequest => ({ root, disabledRules: [], ruleFeedback: {}, lookup: { chosen: false, byDefault: false }, keepCode: false, isRead: false, signals: null });

describe('an analysis beside the server', () => {
  it('leaves this thread free while it runs, and says its progress', async () => {
    const delay = monitorEventLoopDelay({ resolution: 10 });
    delay.enable();
    const stages: string[] = [];
    const started = Date.now();
    const { run } = await analyzeBeside(request(ENGINE), (stage) => stages.push(stage));
    const took = Date.now() - started;
    delay.disable();
    expect(run.facts.stats.files).toBeGreaterThan(50);
    // The rules ran (in a shallow checkout, as CI's is, the ones that read the git history run on part of it: not this test's concern)
    expect(run.rulesRun.length).toBeGreaterThan(40);
    expect(new Set(stages)).toEqual(new Set(['extract', 'graph', 'analyze', 'opportunities']));
    // The analysis took seconds; this thread was never held for more than a fraction of them (receiving the result is the longest)
    const longestMs = delay.max / 1e6;
    console.info(`analysis ${took} ms; longest hold of this thread ${Math.round(longestMs)} ms`);
    expect(longestMs).toBeLessThan(Math.max(250, took / 4));
  }, 120_000);

  it('says why when the analysis cannot finish, and this thread goes on', async () => {
    await expect(analyzeBeside(request(`/nonexistent/${PRODUCT.id}-analysis-root`), () => {})).rejects.toThrow();
    const again = await analyzeBeside(request(resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app')), () => {});
    expect(again.run.findings.length).toBeGreaterThan(0);
  }, 120_000);

  it('writes the knowledge graph into the project\'s graph file itself, and sends back neither the graph nor the facts nobody reads', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'worker-graph-'));
    try {
      const graphFile = join(dir, 'graph.db');
      const result = await analyzeBeside({ ...request(ENGINE), graphFile }, () => {});
      if (!('written' in result.graph)) throw new Error('the worker handed the graph back instead of writing it');
      expect(result.graph.written.entities).toBeGreaterThan(100);
      expect('entities' in result.run).toBe(false);
      // Of the facts, those the server reads; the symbols and imports for a model that will read, below
      expect(Object.keys(result.run.facts).sort()).toEqual(['aiProviders', 'commit', 'files', 'frameworks', 'imports', 'languages', 'name', 'packages', 'stats', 'symbols'].filter((key) => key !== 'commit' || result.run.facts.commit !== undefined));
      expect(result.run.facts.files.length).toBe(result.run.facts.stats.files);
      expect(result.run.facts.symbols).toEqual([]);
      expect(result.run.facts.imports).toEqual([]);
      // What the worker wrote is there for the server thread to read
      const graph = await createGraphClient({ provider: 'sqlite', sqlitePath: graphFile, autoMigrate: true });
      try {
        const stats = await graph.getStats();
        expect(stats.totalEntities).toBe(result.graph.written.entities);
        expect(stats.totalRelationships).toBe(result.graph.written.relationships);
      } finally {
        await graph.dispose();
      }
      // Without a graph file (a graph kept in memory, on the server thread), the graph comes back to be written there
      const inMemory = await analyzeBeside({ ...request(ENGINE), isRead: true }, () => {});
      expect('entities' in inMemory.graph && inMemory.graph.entities.length).toBe(result.graph.written.entities);
      expect(inMemory.run.facts.symbols.length).toBeGreaterThan(100);
      expect(inMemory.run.facts.imports.length).toBeGreaterThan(100);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 180_000);
});
