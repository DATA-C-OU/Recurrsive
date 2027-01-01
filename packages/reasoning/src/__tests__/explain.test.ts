import { describe, it, expect } from 'vitest';
import type { Opportunity } from '#core';
import type { LLMAdapter, LLMMessage, LLMOptions, LLMResponse } from '../llm/adapter.js';
import { explainOpportunities, explainEntity, excerptedFiles, explanationInput, explanationInputHash, ungroundedFigures, withoutStaleExplanations } from '../explain.js';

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
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: 'rule:x' },
    locations: [{ file: 'src/ai.ts', start_line: 42 }], related: [], status: 'proposed',
    created_at: '2026-11-27T00:00:00.000Z', updated_at: '2026-11-27T00:00:00.000Z',
  };
}

const good = JSON.stringify({
  summary: 'The calls in src/ai.ts wait up to the SDK default of 10 minutes, so a stalled response blocks the request.',
  findings: [],
  priority: 'Medium severity at high confidence in one place, with a small fix: it ranks on breadth and ease rather than risk.',
  effort: 'One constructor option and its error handling; the estimate fits a single call site.',
  steps: ['Construct the client with a timeout.', 'Handle the timeout error in src/ai.ts line 42.'],
  caveats: [],
});

/** A valid answer with some parts replaced. */
const answer = (parts: Record<string, unknown>) => JSON.stringify({ ...JSON.parse(good), ...parts });
const READ_42 = [{ location: 'src/ai.ts:42', verdict: 'confirmed', reason: 'The client call passes no timeout option.' }];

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

  it.each([
    'It answers every request with a 403, signed in or not.', 'A missing role is refused (403) before the handler runs.', 'Map 401/403 to the sign-in page.',
    'The caller sees 404 when the row is another tenant\'s.', 'An unhandled rejection becomes a 500.', 'Give a 400 for a body that does not parse, and a 422 when it parses and is wrong.',
  ])('accept a status by what stands around it: %s', (text) => {
    expect(ungroundedFigures(text, 'The handler checks nothing.')).toEqual([]);
  });

  it.each([
    ['It affects 403 users.', '403'], ['That saves 404 hours.', '404'], ['A 500 ms delay follows.', '500'], ['The priority is 422.', '422'], ['With 403 calls a day it adds up.', '403'],
    ['It costs $403 and then some.', '$403'], ['About 400 in all.', '400'],
  ])('still refuse a quantity that could be one: %s', (text, figure) => {
    expect(ungroundedFigures(text, 'The handler checks nothing.')).toEqual([figure]);
  });
});

describe('explanations with the code at hand', () => {
  it('sends excerpts of the code with the evidence and asks for the schema, with no sampling parameters', async () => {
    const recording = new RecordingAdapter(answer({ summary: 'The call at src/ai.ts line 42 passes no timeout, so it can wait up to 600000 ms on a stalled response.', findings: READ_42 }));
    const r = await explainOpportunities([opp('a')], recording, { excerpt: (file, line) => `   42 | await client.messages.create({ timeout: 600000 }) // ${file}:${line}` });
    expect(r.explained).toBe(1); // 600000 is grounded: it is in the excerpt
    const { messages, options } = recording.sent[0]!;
    expect(messages[1]!.content).toContain('Code at src/ai.ts:42:');
    expect(options).toMatchObject({ response_format: 'json', json_schema: { type: 'object', required: ['summary', 'findings', 'priority', 'effort', 'steps', 'caveats'] } });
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
    const invented = answer({ summary: 'Fixing this saves $40,000 per year and cuts latency by 35% for users.' });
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

  it('explains every opportunity unless told which, and keeps order', async () => {
    const all = adapter([good]);
    const every = await explainOpportunities(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map(opp), all);
    expect(all.calls).toBe(12); // no cap: the 11th and 12th are explained too
    expect(every.opportunities.every((o) => o.explanation)).toBe(true);
    const some = adapter([good]);
    const r = await explainOpportunities([opp('a'), { ...opp('b'), status: 'rejected' }, opp('c')], some, { select: (o) => o.status !== 'rejected' });
    expect(some.calls).toBe(2);
    expect(r.opportunities.map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(r.opportunities[1]?.explanation).toBeUndefined();
  });
});

describe('what the model is given of a place', () => {
  it('is how it is reached too, when that is not at the place itself', () => {
    const o = opp('a');
    const way = [{ says: 'GET /cats', file: 'src/app.ts', start_line: 5 }, { says: 'ask()', file: 'src/app.ts', start_line: 6 }];
    expect(explanationInput(o)).toContain('Locations (1 total):\nsrc/ai.ts:42\n');
    expect(explanationInput({ ...o, locations: [{ ...o.locations[0]!, way }] })).toContain('Locations (1 total):\nsrc/ai.ts:42, reached by GET /cats (src/app.ts:5) → ask() (src/app.ts:6)\n');
  });
});

describe('what the model is given of a place read beside another', () => {
  it('is the code of both, the one after the other, and the fix the rule read', () => {
    const o = opp('a');
    const beside = { says: 'the same code since the fix in c0', file: 'src/orders.ts', start_line: 6 };
    const left = { ...o, locations: [{ ...o.locations[0]!, beside }] };
    expect(excerptedFiles(left)).toEqual(['src/ai.ts', 'src/orders.ts']);
    const input = explanationInput(left, (file, line) => `${line} | code of ${file}`);
    expect(input).toContain('Code at src/ai.ts:42:\n```\n42 | code of src/ai.ts\n```\n\nBeside it, the same code since the fix in c0 (src/orders.ts:6):\n```\n6 | code of src/orders.ts\n```');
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

describe('explanations across analyses', () => {
  const code = (body: string) => (_file: string, line: number) => `   ${line} | ${body}`;

  it('reuses an explanation while its input is unchanged, and asks again once the code changes', async () => {
    const first = new RecordingAdapter(answer({ findings: READ_42 }));
    const one = await explainOpportunities([opp('a')], first, { excerpt: code('await client.messages.create({})') });
    expect(one).toMatchObject({ explained: 1, reused: 0, model: 'recorded' });
    expect(one.opportunities[0]!.explanation!.input_hash).toMatch(/^[0-9a-f]{64}$/);

    // the next analysis: same evidence, same code → no call
    const second = new RecordingAdapter(good);
    const two = await explainOpportunities(one.opportunities, second, { excerpt: code('await client.messages.create({})') });
    expect(second.sent).toHaveLength(0);
    expect(two).toMatchObject({ explained: 0, reused: 1 });
    expect(two.opportunities[0]!.explanation).toEqual(one.opportunities[0]!.explanation);

    // the code at the location changed → asked again
    const third = new RecordingAdapter(answer({ findings: READ_42 }));
    const three = await explainOpportunities(one.opportunities, third, { excerpt: code('await client.messages.create({ timeout: 60_000 })') });
    expect(third.sent).toHaveLength(1);
    expect(three).toMatchObject({ explained: 1, reused: 0 });
  });

  it('drops explanations whose input changed, and keeps the rest', async () => {
    const written = (await explainOpportunities([opp('a'), opp('b')], new RecordingAdapter(good))).opportunities;
    const elsewhere = { ...written[1]!, locations: [{ file: 'src/other.ts', start_line: 42 }] };
    const r = withoutStaleExplanations([written[0]!, elsewhere, opp('c')]);
    expect(r.dropped).toBe(1);
    expect(r.opportunities.map((o) => !!o.explanation)).toEqual([true, false, false]);
  });

  describe('when the code only moved', () => {
    /** The file as it is read: the call at a line, with one line before and after it. */
    const file = (line: number, call = 'await client.messages.create({})') => (_: string, at: number) =>
      (at === line ? [`${line - 1} | const client = connect();`, `${line} | ${call}`, `${line + 1} | return answer;`].map((l) => l.padStart(l.length + 3)).join('\n') : null);
    const said = answer({
      summary: 'The call in src/ai.ts:42 waits without end, and line 43 returns what it gives.', findings: [{ location: 'src/ai.ts:42', verdict: 'confirmed', reason: 'The client made at line 41 has no timeout.' }],
      steps: ['Give ai.ts:42 a timeout.'],
    });
    const at = (o: Opportunity, line: number): Opportunity => ({ ...o, locations: [{ file: 'src/ai.ts', start_line: line }] });

    it('keeps what was written, and names its lines where they are now', async () => {
      const [written] = (await explainOpportunities([opp('a')], new RecordingAdapter(said), { excerpt: file(42) })).opportunities;
      const r = withoutStaleExplanations([at(written!, 45)], file(45));
      expect(r.dropped).toBe(0);
      expect(r.opportunities[0]!.explanation).toMatchObject({
        summary: 'The call in src/ai.ts:45 waits without end, and line 46 returns what it gives.', places: ['src/ai.ts:45', 'src/ai.ts:45'],
        findings: [{ location: 'src/ai.ts:45', reason: 'The client made at line 44 has no timeout.' }], steps: ['Give ai.ts:45 a timeout.'],
      });
      // And the model is not asked again, this time or when it moves once more
      const again = new RecordingAdapter(said);
      expect(await explainOpportunities(r.opportunities, again, { excerpt: file(45) })).toMatchObject({ reused: 1, explained: 0 });
      expect(withoutStaleExplanations([at(r.opportunities[0]!, 40)], file(40)).opportunities[0]!.explanation!.summary).toContain('src/ai.ts:40');
    });

    it('drops it when the code there says something else, or it names a line nobody can place', async () => {
      const [written] = (await explainOpportunities([opp('a')], new RecordingAdapter(said), { excerpt: file(42) })).opportunities;
      expect(withoutStaleExplanations([at(written!, 45)], file(45, 'await client.messages.create({ timeout: 60_000 })')).dropped).toBe(1);
      const unplaced = { ...written!, explanation: { ...written!.explanation!, caveats: ['See src/ai.ts:300 too.'] } };
      expect(withoutStaleExplanations([unplaced], file(42)).dropped).toBe(0); // nothing moved
      expect(withoutStaleExplanations([at(unplaced, 45)], file(45)).dropped).toBe(1);
    });

    it('keeps one written when the lines were part of the fingerprint, and lets it move from then on', async () => {
      const [written] = (await explainOpportunities([opp('a')], new RecordingAdapter(said), { excerpt: file(42) })).opportunities;
      const { places: _later, ...then } = written!.explanation!;
      const before = { ...written!, explanation: { ...then, input_hash: explanationInputHash(explanationInput(opp('a'), file(42))) } };
      const r = withoutStaleExplanations([before], file(42));
      expect(r.dropped).toBe(0);
      expect(r.opportunities).toEqual([written]); // as it would be written now
      expect(withoutStaleExplanations([at(r.opportunities[0]!, 45)], file(45)).dropped).toBe(0);
      expect(withoutStaleExplanations([at(before, 45)], file(45)).dropped).toBe(1); // moved before it was ever found to stand
    });
  });

  describe('a reading belongs to its place', () => {
    const CODE: Record<string, string> = { 'src/ai.ts:42': 'await client.messages.create({})', 'src/chat.ts:7': 'await client.complete(prompt)', 'src/new.ts:3': 'await client.embed(text)' };
    const excerpt = (over: Record<string, string> = {}) => (file: string, line: number) => `${String(line).padStart(5)} | ${{ ...CODE, ...over }[`${file}:${line}`]}`;
    const at = (...places: string[]): Opportunity => ({ ...opp('a'), title: `LLM calls without a timeout (${places.length})`, locations: places.map((p) => ({ file: p.split(':')[0]!, start_line: Number(p.split(':')[1]) })) });
    /** A model that reads each location it is asked about, and says which it was told were read before. */
    const reader = (verdict = 'confirmed') => {
      const asked: string[][] = [];
      const before: string[] = [];
      const a: LLMAdapter & { asked: string[][]; before: string[] } = {
        asked, before, getModel: () => 'reader', getProvider: () => 'test', chatJSON: async () => { throw new Error('not used'); },
        async chat(messages: LLMMessage[]): Promise<LLMResponse> {
          const input = messages.at(-1)!.content;
          const shown = [...input.matchAll(/^Code at (.+):$/gm)].map((m) => m[1]!);
          asked.push(shown);
          before.push(...[...input.matchAll(/^- (\S+): \w+\. /gm)].map((m) => m[1]!));
          return { content: answer({ findings: shown.map((location) => ({ location, verdict, reason: `Read as ${verdict}: no timeout is passed.` })) }), model: 'reader', finish_reason: 'stop', usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
        },
      };
      return a;
    };

    it('and outlives the explanation it was part of, when another place is found', async () => {
      const [first] = (await explainOpportunities([at('src/ai.ts:42', 'src/chat.ts:7')], reader(), { excerpt: excerpt() })).opportunities;
      const more = { ...at('src/ai.ts:42', 'src/chat.ts:7', 'src/new.ts:3'), explanation: first!.explanation! };
      // Not asked: the text is of two places and goes; what was read of each stays
      const kept = withoutStaleExplanations([more], excerpt());
      expect(kept.dropped).toBe(1);
      expect(kept.opportunities[0]!.explanation).toBeUndefined();
      expect(kept.opportunities[0]!.readings).toEqual(first!.explanation!.findings);
      expect(withoutStaleExplanations(kept.opportunities, excerpt()).opportunities).toEqual(kept.opportunities); // and through the next analysis too
      // Asked: it is told what was read, and its reading of the new place alone is taken
      const second = reader('unclear');
      const r = await explainOpportunities(kept.opportunities, second, { excerpt: excerpt() });
      expect(second.before).toEqual(['src/ai.ts:42', 'src/chat.ts:7']);
      expect(r.opportunities[0]!.explanation!.findings.map((f) => [f.location, f.verdict])).toEqual([['src/ai.ts:42', 'confirmed'], ['src/chat.ts:7', 'confirmed'], ['src/new.ts:3', 'unclear']]);
      expect(r.opportunities[0]).not.toHaveProperty('readings');
    });

    it('moves with it, and goes when its own code changes', async () => {
      const [first] = (await explainOpportunities([at('src/ai.ts:42', 'src/chat.ts:7')], reader(), { excerpt: excerpt() })).opportunities;
      const now = { 'src/ai.ts:50': CODE['src/ai.ts:42']!, 'src/chat.ts:7': 'await client.complete(prompt, { timeout: 60_000 })' };
      const r = withoutStaleExplanations([{ ...at('src/ai.ts:50', 'src/chat.ts:7'), explanation: first!.explanation! }], excerpt(now));
      expect(r.opportunities[0]!.readings!.map((f) => f.location)).toEqual(['src/ai.ts:50']);
      expect(withoutStaleExplanations([{ ...at('src/chat.ts:7'), explanation: first!.explanation! }], excerpt(now)).opportunities[0]).not.toHaveProperty('readings');
    });

    it('is read once where the place is shown twice, beside two others', async () => {
      const [a, b] = [{ says: 'the same function', file: 'src/chat.ts', start_line: 7 }, { says: 'the same function', file: 'src/new.ts', start_line: 3 }];
      const twice = { ...opp('a'), locations: [{ file: 'src/ai.ts', start_line: 42, beside: a }, { file: 'src/ai.ts', start_line: 42, beside: b }] };
      const model = reader();
      const r = await explainOpportunities([twice], model, { excerpt: excerpt() });
      expect(model.asked).toEqual([['src/ai.ts:42', 'src/ai.ts:42']]); // and the model answers each entry
      expect(r.failed).toEqual([]);
      expect(r.opportunities[0]!.explanation!.findings.map((f) => f.location)).toEqual(['src/ai.ts:42']);
    });
  });

  it('a failed attempt leaves no explanation rather than one written for different input', async () => {
    const written = (await explainOpportunities([opp('a')], new RecordingAdapter(good))).opportunities;
    const changed = { ...written[0]!, problem: `${written[0]!.problem} And another call.` };
    const r = await explainOpportunities([changed], adapter(['not json', 'still not json']));
    expect(r.failed).toHaveLength(1);
    expect(r.opportunities[0]!.explanation).toBeUndefined();
  });

  it('reports progress after each opportunity, explained, reused or failed', async () => {
    const seen: Array<[number, number]> = [];
    await explainOpportunities([opp('a'), opp('b'), opp('c')], new RecordingAdapter(good), { onProgress: (d, t) => seen.push([d, t]) });
    expect(seen.map(([d]) => d).sort()).toEqual([1, 2, 3]);
    expect(seen.every(([, t]) => t === 3)).toBe(true);
  });
});

describe('the findings the model checks', () => {
  const excerpt = (_file: string, line: number) => `   ${line} | await client.messages.create({})`;

  it('reads each location whose code is shown exactly once; an answer that skips one or names another gets one more try, told which', async () => {
    const two = { ...opp('a'), locations: [{ file: 'src/ai.ts', start_line: 42 }, { file: 'src/chat.ts', start_line: 7 }] };
    const both = [...READ_42, { location: 'src/chat.ts:7', verdict: 'likely_false_positive', reason: 'The call is in a test fixture that never runs in production.' }];
    const recording = new RecordingAdapter('unused');
    const answers = [answer({ findings: [READ_42[0], { location: 'src/other.ts:1', verdict: 'confirmed', reason: 'Not shown at all.' }] }), answer({ findings: both })];
    recording.chat = async (messages, options) => {
      recording.sent.push({ messages: [...messages], options });
      return { content: answers[recording.sent.length - 1]!, model: 'recorded', finish_reason: 'end_turn', usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
    };
    const r = await explainOpportunities([two], recording, { excerpt });
    expect(r.explained).toBe(1);
    expect(recording.sent[1]!.messages.at(-1)!.content).toMatch(/not shown: src\/other\.ts:1; missing: src\/chat\.ts:7/);
    expect(r.opportunities[0]!.explanation!.findings.map((f) => `${f.location} ${f.verdict}`)).toEqual(['src/ai.ts:42 confirmed', 'src/chat.ts:7 likely_false_positive']);
  });

  it('asks for the whole construct a location spans, and tells the model how a cut is marked', async () => {
    const ranged = { ...opp('a'), locations: [{ file: 'src/ai.ts', start_line: 42, end_line: 49 }, { file: 'src/chat.ts', start_line: 7 }] };
    const asked: Array<[string, number, number | undefined]> = [];
    const recording = new RecordingAdapter(answer({ findings: [...READ_42, { location: 'src/chat.ts:7', verdict: 'unclear', reason: 'The options object is built elsewhere.' }] }));
    const r = await explainOpportunities([ranged], recording, {
      excerpt: (file, line, endLine) => {
        asked.push([file, line, endLine]);
        return `   ${line} | await client.messages.create({})`;
      },
    });
    expect(r.explained).toBe(1);
    expect(asked).toEqual([['src/ai.ts', 42, 49], ['src/chat.ts', 7, undefined]]);
    const system = recording.sent[0]!.messages[0]!.content;
    expect(system).toContain('the whole construct the rule found');
    expect(system).toContain('"… lines A–B not shown …"');
  });

  it('with no code shown, reads no location', async () => {
    const r = await explainOpportunities([opp('a')], adapter([answer({ findings: READ_42 })]));
    expect(r.failed[0]?.error).toMatch(/exactly once \(none\); not shown: src\/ai\.ts:42/);
  });

  it('holds the priority and effort readings to the evidence like the rest', async () => {
    const r = await explainOpportunities([opp('a')], adapter([answer({ effort: 'Realistically this takes about 300 hours of work.' })]));
    expect(r.failed[0]?.error).toMatch(/figures not present in the evidence: 300/);
  });
});

describe('what the model is given', () => {
  it('the priority as the rules computed it, and the effort and how it was estimated', () => {
    const o = { ...opp('a'), assumptions: ['Effort = 1h + 0.75h × 1 occurrence = 1.75h (rule estimate, not measured).'] };
    const input = explanationInput(o);
    // one medium location (3) × 0.85 ÷ 1.75 hours = 1.46
    expect(input).toContain('Priority (rule engine; open opportunities are ranked by it, the risk a fix removes per hour of work): severity 3 (1 location) × confidence 85% ÷ 1.75 hours of effort = 1.46. Severity weights: critical 40, high 10, medium 3, low 1, info 0.');
    expect(input).toContain('Effort (rule engine): 1.75 hours, size XS. Effort = 1h + 0.75h × 1 occurrence = 1.75h (rule estimate, not measured).');
    expect(input).toContain('Risk of the change: medium');
    expect(input).not.toMatch(/rank \d+ of/i); // its rank moves with other opportunities: never part of its input
  });

  it('deciding an opportunity does not change its input, so its explanation stays', () => {
    const o = opp('a');
    expect(explanationInput({ ...o, status: 'rejected' })).toBe(explanationInput(o));
  });

  it('names the rule, so a suppression it suggests can be used as written', () => {
    const o = { ...opp('a'), reasoning: { ...opp('a').reasoning, proposer: 'rule:ai.llm-call-without-timeout' } };
    expect(explanationInput(o)).toContain('Rule id: ai.llm-call-without-timeout');
  });

  it('every location up to forty, so the fix plan can cover them all', () => {
    const many = { ...opp('a'), locations: Array.from({ length: 45 }, (_, i) => ({ file: `src/f${i}.ts`, start_line: i + 1 })) };
    const input = explanationInput(many);
    expect(input).toContain('Locations (45 total, first 40):');
    expect(input).toContain('src/f39.ts:40');
    expect(input).not.toContain('src/f40.ts:41');
    expect(explanationInput(opp('a'))).toContain('Locations (1 total):');
  });

  it('the commits a finding made from the history counted, for the files whose code is shown', async () => {
    const commits = [
      { id: '5f3a2b1c9d', at: '2026-03-08T10:00:00.000Z', subject: 'fix: upload fails for docx', fix: true },
      { id: '0a1b2c3d4e', at: '2026-02-27T09:00:00.000Z', subject: 'fix: retry when the upload stalls', fix: true },
    ];
    const history = (file: string) => ({
      id: '00000000-0000-4000-8000-000000000001', type: 'historical' as const, source: 'rule:reliability.defect-prone-file',
      description: `${file}: the 2 commits the rule read as fixes since 2025-06-23`, data: { file, commits, total: 2 },
      entity_ids: [], collected_at: '2026-11-27T00:00:00.000Z', confidence: 0.6,
    });
    const o = { ...opp('a'), locations: [{ file: 'src/upload.ts', start_line: 1, end_line: 3 }], evidence: [history('src/upload.ts'), history('src/elsewhere.ts')] };
    const excerpt = (file: string) => (file === 'src/upload.ts' ? '    1 | export const upload = () => {}' : null);
    const input = explanationInput(o, excerpt);
    expect(input).toContain([
      'History (from git, as the rule counted it). src/upload.ts: the 2 commits the rule read as fixes since 2025-06-23:',
      '```',
      '2026-03-08 5f3a2b1c9d [fix] fix: upload fails for docx',
      '2026-02-27 0a1b2c3d4e [fix] fix: retry when the upload stalls',
      '```',
    ].join('\n'));
    // Only for files whose code is shown: a file the model does not read is not judged by its commits either
    expect(input).not.toContain('src/elsewhere.ts: the 2 commits');
    expect(explanationInput(o)).not.toContain('History (from git');
    // A commit's day and id are in the evidence, so an answer may quote them; and a changed history asks again
    const quoted = answer({ summary: 'Both fixes (5f3a2b1c9d on 2026-03-08 and 0a1b2c3d4e) repair the upload path, which has no test.', findings: [{ location: 'src/upload.ts:1', verdict: 'confirmed', reason: 'Both subjects name a fault in uploading.' }], steps: ['Cover the upload path with a test, then fix what the two repairs have in common.'] });
    const first = await explainOpportunities([o], new RecordingAdapter(quoted), { excerpt });
    expect(first.failed).toEqual([]);
    expect(first.explained).toBe(1);
    const more = { ...first.opportunities[0]!, evidence: [{ ...history('src/upload.ts'), data: { file: 'src/upload.ts', commits: [{ id: 'ffffffffff', at: '2026-04-01T00:00:00.000Z', subject: 'fix: upload again', fix: true }, ...commits], total: 3 } }] };
    expect(withoutStaleExplanations([more], excerpt).dropped).toBe(1);
  });

  it('the impact measured from runtime evidence, whose figures the model may then use', async () => {
    const quantified = {
      ...opp('a'),
      expected_impact: {
        summary: 'Output is unbounded.', metrics: [], affected_services: [],
        quantification: { status: 'quantified' as const, metric: 'AI spend these calls are part of', unit: 'USD', low: 0, high: 4.98, period: 'day', formula: '0 ≤ spend ≤ measured AI spend over 24 h (app_ai_cost_usd_24h = 4.98 USD)', assumptions: ['Read from https://app.example.com/metrics.'], evidence_ids: [] },
      },
    };
    expect(explanationInput(quantified)).toContain('Measured impact (from runtime evidence): AI spend these calls are part of: 0–4.98 USD per day');
    const spend = answer({ summary: 'These calls are part of an AI spend measured at up to $4.98 per day, so a runaway answer costs money.' });
    expect((await explainOpportunities([quantified], new RecordingAdapter(spend))).explained).toBe(1);
  });
});
