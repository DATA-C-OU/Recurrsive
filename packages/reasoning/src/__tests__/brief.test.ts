/**
 * The analysis brief: what the model is given (the ranked open opportunities
 * with the rules' numbers, health weight per opportunity, the explanations'
 * readings), what it may answer (only open opportunities, only figures from
 * its input), and reuse while its input is unchanged. Only the model is
 * replaced.
 */

import { describe, it, expect } from 'vitest';
import type { Finding, Opportunity, OpportunityStatus } from '#core';
import type { LLMAdapter, LLMMessage, LLMOptions, LLMResponse } from '../llm/adapter.js';
import { briefInput, briefProject, briefStillStands, type BriefSource } from '../brief.js';
import { healthOfWeight } from '#engine';

function opp(id: string, rule: string, severity: Opportunity['severity'], locations: number, status: OpportunityStatus = 'proposed'): Opportunity {
  return {
    id, title: `${rule} (${locations})`, type: 'risk', category: 'reliability', severity,
    problem: `${locations} occurrence(s).`, evidence: [], recommendation: 'Fix it.',
    expected_impact: { summary: 'Matters.', metrics: [], affected_services: [], quantification: { status: 'not_quantified', missing_data: ['runtime metrics'] } },
    confidence: 0.9,
    effort: { t_shirt: 's', estimated_hours: 4, skills_required: [], dependencies: [] },
    risk: { level: 'low', description: '', mitigations: [] }, validation: { steps: [], success_criteria: [] },
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: `rule:${rule}` },
    locations: Array.from({ length: locations }, (_, i) => ({ file: `src/f${i}.ts`, start_line: i + 1 })), related: [], status, tags: [rule],
    created_at: '2026-12-07T00:00:00.000Z', updated_at: '2026-12-07T00:00:00.000Z',
  };
}

const finding = (rule: string, severity: Finding['severity']) => ({ severity, metadata: { rule_id: rule } });

const A = '11111111-aaaa-4aaa-8aaa-000000000001';
const B = '22222222-bbbb-4bbb-8bbb-000000000002';
const C = '33333333-cccc-4ccc-8ccc-000000000003';

function source(overrides: Partial<BriefSource> = {}): BriefSource {
  return {
    project: 'shop',
    opportunities: [opp(B, 'ai.llm-call-without-timeout', 'medium', 2), opp(A, 'security.sql-injection', 'high', 3), opp(C, 'docs.no-readme', 'low', 1, 'rejected')],
    findings: [
      finding('security.sql-injection', 'high'), finding('security.sql-injection', 'high'), finding('security.sql-injection', 'high'),
      finding('ai.llm-call-without-timeout', 'medium'), finding('ai.llm-call-without-timeout', 'medium'), finding('docs.no-readme', 'low'),
    ],
    health: { overall: 90, previous: 88, size: 1, dimensions: [{ dimension: 'security', score: 74 }, { dimension: 'ai', score: 82 }] },
    severityWeight: { critical: 10, high: 5, medium: 2, low: 0.5, info: 0 },
    indexOfWeight: (points) => healthOfWeight(points, undefined),
    ...overrides,
  };
}

class Model implements LLMAdapter {
  readonly sent: LLMMessage[][] = [];
  constructor(private readonly answers: string[]) {}
  async chat(messages: LLMMessage[], _options?: LLMOptions): Promise<LLMResponse> {
    this.sent.push([...messages]);
    return { content: this.answers[Math.min(this.sent.length, this.answers.length) - 1]!, model: 'claude-opus-5-5', finish_reason: 'end_turn', usage: { prompt_tokens: 100, completion_tokens: 40, total_tokens: 140 } };
  }
  async chatJSON<T>(): Promise<T> { throw new Error('the brief uses chat with a JSON schema'); }
  getModel(): string { return 'claude-opus-5-5'; }
  getProvider(): string { return 'test'; }
}

const GOOD = JSON.stringify({
  summary: 'The health index rose from 88 to 90; the SQL built from request input is the one high-severity risk left open.',
  start_with: [{ opportunity: '[11111111]', why: 'High severity and the largest share of the health weight; a small fix.' }, { opportunity: '22222222', why: 'Two calls, a one-line timeout each.' }],
  likely_noise: [],
  health: 'The 3 SQL findings carry 15 of the 19.5 points; fixing them would move the index most.',
});

describe('what the brief is written from', () => {
  it('the open opportunities in rank order, with the rules\' numbers, health weight and decided ones counted', () => {
    const { open, text } = briefInput(source());
    expect(open.map((o) => o.id)).toEqual([A, B]);
    expect(text).toContain('Health index (rule engine): 90 of 100; previous analysis 88.');
    expect(text).toContain('Total weight: 19.5, from 6 findings.');
    expect(text).toMatch(/#1 \[11111111\] security\.sql-injection \(3\): proposed; severity high; confidence 90%; priority 6\.75; effort 4 hours \(S\); 3 occurrences; health weight 15 \(index 98 without them\); impact not quantified/);
    // What the brief is asked (what would move the index most) is computed by the engine, opportunity by opportunity:
    // 19.5 points give 91, 4.5 without the SQL findings give 98, 15.5 without the two timeouts give 93
    expect(healthOfWeight(19.5, undefined)).toBe(91);
    expect(text).toMatch(/#2 \[22222222\] [^\n]*health weight 4 \(index 93 without them\)/);
    // An opportunity whose findings carry no points says so, and nothing about the index
    const none = briefInput(source({ opportunities: [opp(A, 'dependency.version-drift', 'info', 2)], findings: [finding('dependency.version-drift', 'info')] })).text;
    expect(none).toMatch(/health weight 0; impact/);
    expect(text).toMatch(/#2 \[22222222\] ai\.llm-call-without-timeout/);
    expect(text).toContain('Decided opportunities: 1 rejected.');
    expect(text).not.toContain('docs.no-readme (1):'); // a decided one is counted, not described
  });

  it('carries each explanation\'s summary and what its findings check found', () => {
    const explained = opp(A, 'security.sql-injection', 'high', 3);
    explained.explanation = {
      summary: 'Request input reaches the query text.', priority: 'High and broad.', effort: 'Parameterise three queries.', steps: ['Bind parameters.'], caveats: [],
      findings: [{ location: 'src/f0.ts:1', verdict: 'confirmed', reason: 'Concatenated.' }, { location: 'src/f1.ts:2', verdict: 'likely_false_positive', reason: 'A constant.' }],
      model: 'claude-opus-5-5', generated_at: '2026-12-07T00:00:00.000Z', input_hash: 'x',
    };
    const { text } = briefInput(source({ opportunities: [explained] }));
    expect(text).toContain('Explanation: Request input reaches the query text.');
    expect(text).toContain('findings checked by the model: 1 confirmed, 1 likely false positive, 0 unclear (of 2 shown)');
  });
});

describe('briefProject', () => {
  it('prose names opportunities by title, even when the model wrote an id', async () => {
    const withId = JSON.stringify({ ...JSON.parse(GOOD), health: '[11111111] carries 15 of the 19.5 points.' });
    const r = await briefProject(source(), new Model([withId]));
    expect(r.brief!.health).toBe('"security.sql-injection (3)" carries 15 of the 19.5 points.');
  });

  it('keeps a brief whose sentences are short: a line is an answer, and only an empty one is asked for again', async () => {
    // Found in production on 2026-12-30: a whole brief was dropped because its health line had fewer than 20 characters
    const short = JSON.stringify({ ...JSON.parse(GOOD), summary: 'Fix the SQL first.', health: 'Mostly the SQL.' });
    const kept = await briefProject(source(), new Model([short]));
    expect(kept.error).toBeUndefined();
    expect(kept.brief).toMatchObject({ summary: 'Fix the SQL first.', health: 'Mostly the SQL.' });
    const empty = JSON.stringify({ ...JSON.parse(GOOD), health: '   ' });
    const model = new Model([empty, GOOD]);
    expect((await briefProject(source(), model)).brief).not.toBeNull();
    expect(model.sent).toHaveLength(2);
  });

  it('names only open opportunities, mapped back to their full ids', async () => {
    const r = await briefProject(source(), new Model([GOOD]));
    expect(r.error).toBeUndefined();
    expect(r.brief).toMatchObject({ start_with: [{ opportunity_id: A }, { opportunity_id: B }], likely_noise: [], model: 'claude-opus-5-5' });
    expect(r.brief!.input_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.usage).toEqual({ prompt_tokens: 100, completion_tokens: 40 });
  });

  it('an answer naming a decided or unknown opportunity, or inventing a figure, gets one more try told why, then fails', async () => {
    const decided = JSON.stringify({ ...JSON.parse(GOOD), start_with: [{ opportunity: '33333333', why: 'Write the README first.' }] });
    const model = new Model([decided, GOOD]);
    const r = await briefProject(source(), model);
    expect(r.brief).not.toBeNull();
    expect(model.sent[1]!.at(-1)!.content).toMatch(/not among the open ones given: 33333333/);

    const invented = JSON.stringify({ ...JSON.parse(GOOD), health: 'Fixing the SQL findings would lift the index to 97.' });
    const failing = await briefProject(source(), new Model([invented, invented]));
    expect(failing.brief).toBeNull();
    expect(failing.error).toMatch(/figures not present in the input: 97/);
    // The second try is told that a figure worked out from the ones given is not one of them
    const told = new Model([invented, GOOD]);
    expect((await briefProject(source(), told)).brief).not.toBeNull();
    expect(told.sent[1]!.at(-1)!.content).toContain('figures not present in the input: 97. Answer again');
    expect(told.sent[1]!.at(-1)!.content).toContain('one you worked out from them (a sum, a difference, a share) does not');
  });

  it('is reused while its input is unchanged, and stands only for the analysis it was written from', async () => {
    const first = await briefProject(source(), new Model([GOOD]));
    const again = new Model([GOOD]);
    const second = await briefProject(source(), again, { previous: first.brief! });
    expect(again.sent).toHaveLength(0);
    expect(second).toMatchObject({ reused: true, brief: first.brief });
    expect(briefStillStands(first.brief!, source())).toBe(true);
    expect(briefStillStands(first.brief!, source({ health: { ...source().health, overall: 91 } }))).toBe(false);
  });

  it('writes nothing when no opportunity is open', async () => {
    const model = new Model([GOOD]);
    const r = await briefProject(source({ opportunities: [opp(C, 'docs.no-readme', 'low', 1, 'rejected')] }), model);
    expect(r).toMatchObject({ brief: null, error: 'no open opportunity to brief' });
    expect(model.sent).toHaveLength(0);
  });
});
