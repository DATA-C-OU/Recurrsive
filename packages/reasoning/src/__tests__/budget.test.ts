/**
 * A spending limit on the model, put in front of every call of the reasoning
 * step by wrapping its adapter. Only the provider is scripted (the network
 * boundary); the step, its explanations, debate and brief are real.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Opportunity } from '@recurrsive/core';
import type { LLMAdapter, LLMMessage, LLMOptions, LLMResponse } from '../llm/adapter.js';
import { TokenBudgetSpentError, tokensOf, withTokenBudget } from '../llm/budget.js';
import { reasonOverAnalysis, type ReasoningInput } from '../step.js';

const REASON = 'the daily model budget of 1,000 tokens is spent; it renews at 00:00 UTC';

/** A provider that answers every call with a valid explanation, after a moment, costing 150 tokens. */
class Provider implements LLMAdapter {
  calls = 0;
  async chat(_messages: LLMMessage[], _options?: LLMOptions): Promise<LLMResponse> {
    this.calls++;
    await new Promise((r) => setTimeout(r, 5));
    const content = JSON.stringify({
      summary: 'The calls in src/ai.ts wait up to the SDK default, so a stalled response blocks the request.',
      findings: [],
      priority: 'Medium severity at high confidence in one place, with a small fix: it ranks on ease rather than risk.',
      effort: 'One constructor option and its error handling; the estimate fits a single call site.',
      steps: ['Construct the client with a timeout.', 'Handle the timeout error.'],
      caveats: [],
    });
    return { content, model: 'test-model', finish_reason: 'end_turn', usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } };
  }
  async chatJSON<T>(messages: LLMMessage[]): Promise<T> {
    return JSON.parse((await this.chat(messages)).content) as T;
  }
  getModel(): string { return 'test-model'; }
  getProvider(): string { return 'test'; }
}

function opp(id: string): Opportunity {
  return {
    id, title: `LLM calls without a timeout (${id})`, type: 'risk', category: 'reliability', severity: 'medium',
    problem: 'Anthropic calls in src/ai.ts run without a timeout.', evidence: [], recommendation: 'Set a timeout.',
    expected_impact: { summary: 'The SDK default is long.', metrics: [], affected_services: [] }, confidence: 0.85,
    effort: { t_shirt: 'xs', estimated_hours: 1.75, skills_required: [], dependencies: [] },
    risk: { level: 'medium', description: '', mitigations: [] }, validation: { steps: [], success_criteria: [] },
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: 'rule:x' },
    locations: [], related: [], status: 'proposed',
    created_at: '2026-11-27T00:00:00.000Z', updated_at: '2026-11-27T00:00:00.000Z',
  };
}

let root = '';
const input = (n: number): ReasoningInput => ({
  root,
  facts: { files: [], symbols: [], imports: [], packages: [] },
  opportunities: Array.from({ length: n }, (_, i) => opp(`o${i}`)),
  brief: { project: 'app', findings: [], health: { overall: 90, size: 1, dimensions: [] }, severityWeight: { medium: 2 }, indexOfWeight: () => 90 },
});

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'budget-'));
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe('withTokenBudget', () => {
  it('makes calls while the tokens are not used up, then refuses them before they reach the provider', async () => {
    const provider = new Provider();
    const budgeted = withTokenBudget(provider, { tokens: 300, reason: REASON });
    await budgeted.chat([{ role: 'user', content: 'a' }]);
    expect(budgeted.spent).toBe(false);
    await budgeted.chatJSON([{ role: 'user', content: 'b' }], { type: 'object' }); // JSON calls are counted too
    expect(budgeted.tokensUsed).toBe(300);
    expect(budgeted.spent).toBe(true);
    await expect(budgeted.chat([{ role: 'user', content: 'c' }])).rejects.toThrow(TokenBudgetSpentError);
    await expect(budgeted.chat([{ role: 'user', content: 'c' }])).rejects.toThrow(REASON);
    expect(provider.calls).toBe(2);
    expect(budgeted.refused).toBe(2);
    expect(budgeted.getModel()).toBe('test-model');
  });

  it('tells where spend is kept what each call used, as it answers', async () => {
    const recorded: number[] = [];
    const budgeted = withTokenBudget(new Provider(), { tokens: Infinity, reason: REASON, record: async (t) => { recorded.push(t); } });
    await budgeted.chat([{ role: 'user', content: 'a' }]);
    await budgeted.chat([{ role: 'user', content: 'b' }]);
    expect(recorded).toEqual([150, 150]);
  });

  it('counts a call whose provider reports no usage from its text, never as free', () => {
    const response: LLMResponse = { content: 'x'.repeat(40), model: 'm', finish_reason: 'stop', usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } };
    expect(tokensOf([{ role: 'user', content: 'y'.repeat(360) }], response)).toBe(100); // 400 characters, four a token
    expect(tokensOf([], { ...response, usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } })).toBe(10);
  });

  it('with no tokens left, makes no call at all', async () => {
    const provider = new Provider();
    await expect(withTokenBudget(provider, { tokens: 0, reason: REASON }).chat([])).rejects.toThrow(REASON);
    expect(provider.calls).toBe(0);
  });
});

describe('the reasoning step with a budget', () => {
  it('asks the model nothing when the budget is already spent, and the record says why', async () => {
    const provider = new Provider();
    const result = await reasonOverAnalysis(input(3), { requested: true, llm: { adapter: withTokenBudget(provider, { tokens: 0, reason: REASON }), model: 'test-model' } });
    expect(provider.calls).toBe(0);
    expect(result.record).toMatchObject({ requested: true, explained: 0, failed: 0, error: REASON });
    // the model was not asked, so none of the run's time was its
    expect(result.record.duration_ms).toBeUndefined();
    expect(result.opportunities.every((o) => !o.explanation)).toBe(true);
  });

  it('stops where the budget runs out: no call past it, the debate and the brief not asked for, the reason recorded', async () => {
    const provider = new Provider();
    // Room for less than one answer: the four calls that start together go (they were checked before any
    // answered), every later one is refused before it is sent
    const result = await reasonOverAnalysis(input(6), { requested: true, llm: { adapter: withTokenBudget(provider, { tokens: 1, reason: REASON }), model: 'test-model' } });
    expect(provider.calls).toBe(4);
    expect(result.record).toMatchObject({
      requested: true, considered: 6, explained: 4, failed: 2, error: REASON,
      usage: { input_tokens: 400, output_tokens: 200 },
      debate: { debated: 0, error: REASON },
      brief: { status: 'failed', error: REASON },
    });
    expect(result.record.failures).toEqual([{ opportunity_id: 'o4', error: REASON }, { opportunity_id: 'o5', error: REASON }]);
  });

  it('within its budget, the step runs whole', async () => {
    const provider = new Provider();
    const result = await reasonOverAnalysis(input(2), { requested: true, llm: { adapter: withTokenBudget(provider, { tokens: 1_000_000, reason: REASON }), model: 'test-model' } });
    expect(result.record).toMatchObject({ explained: 2, failed: 0, duration_ms: expect.any(Number) });
    expect(result.record.error).toBeUndefined();
    // two explanations and the brief were asked for (this provider answers a brief with an explanation, which is refused)
    expect(provider.calls).toBeGreaterThanOrEqual(3);
    expect(result.record.brief?.error).not.toBe(REASON);
  });
});
