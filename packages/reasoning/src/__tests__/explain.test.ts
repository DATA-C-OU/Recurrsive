import { describe, it, expect } from 'vitest';
import type { Opportunity } from '@recurrsive/core';
import type { LLMAdapter, LLMMessage, LLMOptions, LLMResponse } from '../llm/adapter.js';
import { explainOpportunities, explainEntity, ungroundedFigures } from '../explain.js';

function adapter(replies: string[]): LLMAdapter & { calls: number } {
  let i = 0;
  const a = {
    calls: 0,
    async chat(): Promise<LLMResponse> {
      a.calls++;
      const content = replies[Math.min(i++, replies.length - 1)]!;
      return { content, model: 'test-model', finish_reason: 'stop', usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } };
    },
    async chatJSON<T>(): Promise<T> {
      throw new Error('not used');
    },
  };
  return a as unknown as LLMAdapter & { calls: number };
}

function opp(id: string): Opportunity {
  return {
    id, title: 'LLM calls without a timeout (3 in 2 files)', type: 'risk', category: 'reliability', severity: 'medium',
    problem: '3 anthropic call(s) in src/ai.ts run without a timeout.', evidence: [], recommendation: 'Set a timeout of 60 seconds.',
    expected_impact: { summary: 'SDK default is 10 minutes.', metrics: [], affected_services: [] }, confidence: 0.85,
    effort: { t_shirt: 'xs', estimated_hours: 1.75, skills_required: [], dependencies: [] },
    risk: { level: 'medium', description: '', mitigations: [] }, validation: { steps: [], success_criteria: [] },
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: 'rule:x', supporters: [], dissenters: [], consensus_score: 1 },
    locations: [{ file: 'src/ai.ts', start_line: 42 }], related: [], status: 'proposed',
    created_at: '2026-11-27T00:00:00.000Z', updated_at: '2026-11-27T00:00:00.000Z',
  };
}

const good = JSON.stringify({
  summary: 'The calls in src/ai.ts wait up to the SDK default of 10 minutes, so a stalled response blocks the request.',
  steps: ['Construct the client with a timeout.', 'Handle the timeout error in src/ai.ts line 42.'],
  caveats: [],
});

/** Records what the explanation step sends (the model's side is a fixed answer). */
class RecordingAdapter implements LLMAdapter {
  readonly sent: Array<{ messages: LLMMessage[]; options: LLMOptions | undefined }> = [];
  constructor(private readonly answer: string) {}
  async chat(messages: LLMMessage[], options?: LLMOptions): Promise<LLMResponse> {
    this.sent.push({ messages, options });
    return { content: this.answer, model: 'recorded', finish_reason: 'end_turn', usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
  }
  async chatJSON<T>(): Promise<T> {
    throw new Error('explanations use chat with a JSON schema');
  }
  getModel(): string { return 'recorded'; }
  getProvider(): string { return 'test'; }
}

describe('explanations that are rejected once', () => {
  it('get one more try, told why, and the second answer is kept when it is clean', async () => {
    const invented = JSON.stringify({ summary: 'Fixing this saves $40,000 per year for this project and its users.', steps: ['Do it.'], caveats: [] });
    const a = adapter([invented, good]);
    const r = await explainOpportunities([opp('a')], a);
    expect(a.calls).toBe(2);
    expect(r.explained).toBe(1);
  });

  it('accept HTTP status codes named as such, which are protocol constants, not quantities', () => {
    expect(ungroundedFigures('Return HTTP 400 for invalid bodies and 429 Too Many Requests when limited.', 'Validate request bodies.')).toEqual([]);
    expect(ungroundedFigures('This affects 400 users.', 'Validate request bodies.')).toEqual(['400']);
  });
});

describe('explanations with the code at hand', () => {
  it('sends excerpts of the code with the evidence and asks for the schema, with no sampling parameters', async () => {
    const answer = JSON.stringify({ summary: 'The call at src/ai.ts line 42 passes no timeout, so it can wait up to 600000 ms on a stalled response.', steps: ['Pass a timeout.'], caveats: [] });
    const recording = new RecordingAdapter(answer);
    const r = await explainOpportunities([opp('a')], recording, { excerpt: (file, line) => `   42 | await client.messages.create({ timeout: 600000 }) // ${file}:${line}` });
    expect(r.explained).toBe(1); // 600000 is grounded: it is in the excerpt
    const { messages, options } = recording.sent[0]!;
    expect(messages[1]!.content).toContain('Code at src/ai.ts:42:');
    expect(options).toMatchObject({ response_format: 'json', json_schema: { type: 'object', required: ['summary', 'steps', 'caveats'] } });
    expect(options).not.toHaveProperty('temperature');
  });
});

describe('explainOpportunities', () => {
  it('attaches a validated explanation without touching scores or numbers', async () => {
    const o = opp('a');
    const r = await explainOpportunities([o], adapter([good]));
    expect(r.explained).toBe(1);
    expect(r.failed).toEqual([]);
    const e = r.opportunities[0]!;
    expect(e.explanation?.model).toBe('test-model');
    expect(e.explanation?.steps).toHaveLength(2);
    expect({ ...e, explanation: undefined }).toEqual({ ...o, explanation: undefined });
  });

  it('rejects explanations that invent figures', async () => {
    const invented = JSON.stringify({ summary: 'Fixing this saves $40,000 per year and cuts latency by 35% for users.', steps: ['Do it.'], caveats: [] });
    const r = await explainOpportunities([opp('a')], adapter([invented]));
    expect(r.explained).toBe(0);
    expect(r.failed[0]?.error).toMatch(/figures not present/);
    expect(r.opportunities[0]?.explanation).toBeUndefined();
  });

  it('rejects malformed or off-schema output', async () => {
    const r = await explainOpportunities([opp('a'), opp('b')], adapter(['no json here', JSON.stringify({ summary: 'short', steps: [] })]));
    expect(r.explained).toBe(0);
    expect(r.failed).toHaveLength(2);
  });

  it('only explains up to the limit and keeps order', async () => {
    const a = adapter([good]);
    const r = await explainOpportunities([opp('a'), opp('b'), opp('c')], a, { limit: 2 });
    expect(a.calls).toBe(2);
    expect(r.opportunities.map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(r.opportunities[2]?.explanation).toBeUndefined();
  });
});

describe('ungroundedFigures', () => {
  it('accepts figures from the input (line numbers, durations) and flags new ones', () => {
    const input = 'src/a.ts:42 waits 10 minutes; 3 calls';
    expect(ungroundedFigures('line 42 waits 10 minutes', input)).toEqual([]);
    expect(ungroundedFigures('saves 25% and $300', input)).toEqual(['25%', '$300']);
  });
});

describe('explainEntity', () => {
  it('returns a grounded explanation', async () => {
    const e = await explainEntity('file src/auth.ts imports jose and exports verifyToken', adapter([
      JSON.stringify({ summary: 'src/auth.ts verifies tokens using the jose library and exposes verifyToken.', responsibilities: ['Token verification'], risks: [] }),
    ]));
    expect(e.summary).toContain('jose');
    expect(e.model).toBe('test-model');
  });

  it('throws on invented figures', async () => {
    await expect(explainEntity('file src/a.ts', adapter([
      JSON.stringify({ summary: 'This file handles 5000 requests per second at 99.9% availability.', responsibilities: [], risks: [] }),
    ]))).rejects.toThrow(/figures/);
  });
});
