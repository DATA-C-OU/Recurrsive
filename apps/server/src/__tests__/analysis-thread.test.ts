/**
 * An analysis runs on its own thread: the server's keeps answering while
 * it runs. Measured, not assumed: the delay of this thread's event loop
 * during a real analysis of a real source tree (the engine's own).
 */

import { describe, expect, it } from 'vitest';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { analyzeInWorker } from '../analysis-thread.js';
import type { AnalysisRequest } from '../analysis-messages.js';

const ENGINE = resolve(__dirname, '../../../../packages/engine/src');
const request = (root: string): AnalysisRequest => ({ root, disabledRules: [], ruleFeedback: {}, lookup: { chosen: false, byDefault: false }, signals: null });

describe('an analysis on its own thread', () => {
  it('leaves this thread free while it runs, and says its progress', async () => {
    const delay = monitorEventLoopDelay({ resolution: 10 });
    delay.enable();
    const stages: string[] = [];
    const started = Date.now();
    const run = await analyzeInWorker(request(ENGINE), (stage) => stages.push(stage));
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
    await expect(analyzeInWorker(request('/nonexistent/recurrsive-analysis-root'), () => {})).rejects.toThrow();
    const again = await analyzeInWorker(request(resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app')), () => {});
    expect(again.findings.length).toBeGreaterThan(0);
  }, 120_000);
});
