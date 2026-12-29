/**
 * The explanation (reasoning) step of an analysis, on the real server, engine
 * and Anthropic SDK; only the network is replaced: a local server answers like
 * the Messages API. Each run records what the step did; an explanation is
 * reused while its input is unchanged, asked again when the code it describes
 * changes, dropped when stale; a failing model or a missing key never fails
 * the analysis.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server listens on 127.0.0.1
});

import type { FindingReading } from '#core';
import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

let app: FastifyInstance;
let git: GitServer;
let model: Server;
type ModelRequest = { path: string; body: { model: string; system?: string; messages: Array<{ content: string }> } };
/** Explanation requests (one per opportunity asked about). */
let calls: ModelRequest[] = [];
/** Brief requests (one per analysis that writes one). */
const briefCalls: ModelRequest[] = [];
/** Debate requests: a challenge for each opportunity whose verdicts were debated in a round. */
let debateCalls: ModelRequest[] = [];
let modelStatus = 200;
const admin = { authorization: `Bearer ${(await signIn('admin', 'reason-admin')).token}` };

/**
 * An explanation that reads each location whose code it was shown, as the
 * step requires: the model call in src/llm.ts is "unclear" (worth more
 * evidence, so it is debated), the rest confirmed.
 */
function answer(input: string): string {
  const shown = [...input.matchAll(/^Code at (\S+):$/gm)].map((m) => m[1]!);
  return JSON.stringify({
    summary: 'The code at the given location does what the rule describes, which matters for this project.',
    findings: shown.map((location) => (location.startsWith('src/llm.ts')
      ? { location, verdict: 'unclear', reason: 'The lines shown cannot tell what the call sends.' }
      : { location, verdict: 'confirmed', reason: 'The shown line does what the rule describes.' })),
    priority: 'Its weight comes from its severity and confidence; nothing here makes it more urgent than its rank.',
    effort: 'A change at each location and a re-run; the estimate fits the code shown.',
    steps: ['Change the call at the given location as the rule recommends.', 'Re-run the analysis to confirm it is gone.'],
    caveats: ['Only the lines shown were read.'],
  });
}

/** A challenger that lets every verdict under review stand: the evidence it was shown changes none of them. */
function challenge(input: string): string {
  const asked = [...input.matchAll(/^Location (\S+): current verdict (\w+)\./gm)];
  return JSON.stringify({ readings: asked.map((m) => ({ location: m[1], stands: true, verdict: m[2], reason: 'The evidence shown does not change it.', cites: [], look_for: [] })) });
}

/** A brief naming the first open opportunity it was given. */
function brief(input: string): string {
  const first = /^#1 \[([0-9a-f-]+)\]/m.exec(input)?.[1] ?? 'none';
  return JSON.stringify({
    summary: 'One analysis of a small repository; its open opportunities are listed in rank order with their readings.',
    start_with: [{ opportunity: first, why: 'Ranked first and confirmed where its code was read.' }],
    likely_noise: [],
    health: 'The findings of the first opportunity carry the most health weight of this analysis.',
  });
}

function message(text: string) {
  return {
    id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
    content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null,
    usage: { input_tokens: 400, output_tokens: 120 },
  };
}

async function analyze(includeReasoning: boolean) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url, include_reasoning: includeReasoning } });
  expect(res.statusCode, res.body).toBe(202);
  const projectId = res.json().project.id as string;
  const messages = new Set<string>();
  await eventually(async () => {
    const s = (await app.inject({ method: 'GET', url: `/api/v1/analysis/status?project=${projectId}`, headers: admin })).json().data;
    if (s.message) messages.add(s.message as string);
    if (!projects.runningAnalysis() && projects.queued() === 0) return true;
  }, 'the analysis to finish');
  const history = (await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${projectId}`, headers: admin })).json().data;
  const opportunities = (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&project=${projectId}`, headers: admin })).json().data as Array<{ id: string; tags: string[]; explanation?: { model: string; input_hash?: string; summary: string; findings: FindingReading[] } }>;
  return { run: history[0], opportunities, messages: [...messages], projectId };
}

beforeAll(async () => {
  model = createHttpServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      const request: ModelRequest = { path: req.url ?? '', body: JSON.parse(raw || '{}') };
      const system = String(request.body.system ?? '');
      const isBrief = system.startsWith('You brief');
      const isChallenge = system.startsWith('You check readings');
      (isBrief ? briefCalls : isChallenge ? debateCalls : calls).push(request);
      const input = request.body.messages[0]?.content ?? '';
      // a little latency, so the progress of the step can be seen
      setTimeout(() => {
        if (modelStatus !== 200) {
          res.writeHead(modelStatus, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(message(isBrief ? brief(input) : isChallenge ? challenge(input) : answer(input))));
      }, 40);
    });
  });
  await new Promise<void>((r) => model.listen(0, '127.0.0.1', r));
  process.env[PRODUCT.setting('LLM_PROVIDER')] = 'anthropic';
  process.env[PRODUCT.setting('LLM_BASE_URL')] = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;
  process.env[PRODUCT.setting('LLM_API_KEY')] = 'test-key';

  git = await startGitServer({
    'src/token.ts': 'export const token = Math.random().toString(36);\n',
    'src/llm.ts': [
      "import OpenAI from 'openai';",
      'const openai = new OpenAI({ timeout: 10_000 });',
      'export async function summarize(text: string) {',
      "  const res = await openai.chat.completions.create({ model: 'gpt-4.1-mini', messages: [{ role: 'user', content: text }] });",
      "  return res.choices[0]?.message.content ?? '';",
      '}',
      '',
    ].join('\n'),
    'package.json': JSON.stringify({ name: 'reasoned-app', private: true, dependencies: { openai: '^4.0.0' } }),
  });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  delete process.env[PRODUCT.setting('LLM_API_KEY')];
  delete process.env[PRODUCT.setting('LLM_BASE_URL')];
  delete process.env[PRODUCT.setting('LLM_PROVIDER')];
  await app.close();
  await git.close();
  model.closeAllConnections();
  await new Promise<void>((r) => model.close(() => r()));
});

describe('the explanation step of an analysis', () => {
  let first: Awaited<ReturnType<typeof analyze>>;

  it('is asked for with include_reasoning; a misspelled or mistyped option is refused, never ignored', async () => {
    const post = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload });
    const misspelled = await post({ gitUrl: git.url, includeReasoning: true });
    expect(misspelled.statusCode).toBe(400);
    expect(misspelled.json().message).toBe('Unknown field "includeReasoning" in the body.');
    expect((await post({ gitUrl: git.url, include_reasoning: 'yes' })).statusCode).toBe(400);
    expect((await post({ gitUrl: git.url, config: {} })).json().message).toBe('Unknown field "config" in the body.');
    expect((await post({ path: '' })).statusCode).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('explains every open opportunity with the code at hand, shows its progress and records what it did and used', async () => {
    first = await analyze(true);
    const n = first.opportunities.length; // all open in a first analysis
    expect(n).toBeGreaterThanOrEqual(2);
    expect(calls).toHaveLength(n);
    expect(calls[0]!.body.model).toBe('claude-opus-5-5');
    expect(calls.some((c) => c.body.messages[0]!.content.includes('Code at src/token.ts:1:'))).toBe(true);
    expect(first.messages).toContain(`Explaining ${n} open opportunities…`);
    expect(first.messages.some((m) => /^Explained \d+ of \d+ open opportunities…$/.test(m))).toBe(true);
    expect(first.run).toMatchObject({
      status: 'success', includeReasoning: true,
      // n explanations, the challenges of the debate and one brief
      explanations: {
        requested: true, considered: n, explained: n, reused: 0, failed: 0, stale_dropped: 0, model: 'claude-opus-5-5',
        usage: { input_tokens: 400 * (n + debateCalls.length + 1), output_tokens: 120 * (n + debateCalls.length + 1) }, brief: { status: 'written' },
      },
    });
    expect(first.run.explanations.failures).toBeUndefined();
    expect(first.messages).toContain('Writing the brief of this analysis…');
    const explained = first.opportunities.filter((o) => o.explanation);
    expect(explained).toHaveLength(n);
    expect(explained.every((o) => o.explanation!.model === 'claude-opus-5-5' && /^[0-9a-f]{64}$/.test(o.explanation!.input_hash ?? ''))).toBe(true);
  });

  it('debates the verdicts worth more evidence against more of the repository, and records how each ended', async () => {
    const unclear = first.opportunities.flatMap((o) => (o.explanation?.findings ?? []).filter((f) => f.debate).map((f) => ({ o, f })));
    expect(unclear.length).toBeGreaterThanOrEqual(1);
    expect(unclear.every(({ f }) => f.location.startsWith('src/llm.ts'))).toBe(true);
    expect(first.run.explanations.debate).toEqual({ debated: unclear.length, reused: 0, upheld: unclear.length, changed: 0, disputed: 0, unresolved: 0, stale_dropped: 0 });
    expect(debateCalls).toHaveLength(new Set(unclear.map(({ o }) => o.id)).size); // one challenge per opportunity per round
    // The challenger was shown what the first reader had not: where the model name the call sends appears
    expect(debateCalls[0]!.body.messages[0]!.content).toContain('"gpt-4.1-mini"');
    const { f } = unclear[0]!;
    expect(f).toMatchObject({ verdict: 'unclear', debate: { outcome: 'upheld', first: { verdict: 'unclear' }, model: 'claude-opus-5-5' } });
    expect(f.debate!.rounds[0]!.lookups).toContainEqual({ kind: 'mentions', term: 'gpt-4.1-mini' });
    expect(f.debate!.rounds[0]!.challenge).toMatchObject({ stands: true, verdict: 'unclear' });
    expect(first.messages.some((m) => /^Debating verdicts against more of the code: \d+ of \d+ (opportunity|opportunities) done…$/.test(m))).toBe(true);
  });

  it('an unchanged repository is explained without asking the model again', async () => {
    calls = [];
    debateCalls = [];
    const again = await analyze(true);
    expect(calls).toHaveLength(0);
    expect(debateCalls).toHaveLength(0);
    // nothing debated again, and the record still says how the debated verdicts stand
    expect(again.run.explanations.debate).toEqual({ ...first.run.explanations.debate, debated: 0, reused: first.run.explanations.debate!.debated });
    expect(again.run.explanations).toMatchObject({ explained: 0, reused: first.run.explanations.considered, failed: 0 });
    // the brief is written once more: it now has a previous analysis to compare with (the health index, unchanged)
    expect(again.run.explanations.brief).toEqual({ status: 'written' });
    expect(briefCalls.at(-1)!.body.messages[0]!.content).toMatch(/of 100; previous analysis \d+\./);
    const briefsSent = briefCalls.length;
    const third = await analyze(true);
    expect(calls).toHaveLength(0);
    expect(third.run.explanations).toMatchObject({ explained: 0, failed: 0, brief: { status: 'reused' } });
    expect(briefCalls).toHaveLength(briefsSent); // same input: not asked again
    expect(third.run.explanations.usage).toBeUndefined(); // nothing was sent
    expect(again.opportunities.filter((o) => o.explanation).map((o) => o.explanation!.input_hash).sort())
      .toEqual(first.opportunities.filter((o) => o.explanation).map((o) => o.explanation!.input_hash).sort());
  });

  it('the brief names the opportunities it starts with, with their current title, rank and status', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/v1/analysis/brief?project=${first.projectId}`, headers: admin });
    expect(res.statusCode).toBe(200);
    const brief = res.json().data;
    const top = first.opportunities[0]!;
    expect(brief).toMatchObject({ model: 'claude-opus-5-5', start_with: [{ opportunity_id: top.id, rank: 1, status: 'proposed', title: (top as unknown as { title: string }).title }], likely_noise: [] });
    expect(briefCalls[0]!.body.messages[0]!.content).toMatch(/^Health index \(rule engine\): \d+ of 100/m);
    // the rules' ranking reaches the API too
    expect((first.opportunities[0] as unknown as { ranking: { rank: number } }).ranking.rank).toBe(1);
  });

  it('only the opportunity whose code changed is explained again', async () => {
    await git.commit({ 'src/token.ts': 'export const token = Math.random().toString(36); // session token\n' }, 'comment the token');
    calls = [];
    const changed = await analyze(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body.messages[0]!.content).toContain('// session token');
    expect(changed.run.explanations).toMatchObject({ explained: 1, reused: first.run.explanations.considered - 1, stale_dropped: 1 });
  });

  it('with explanations off, an explanation whose code changed is dropped, the others kept', async () => {
    await git.commit({ 'src/token.ts': 'export const token = Math.random().toString(16);\n' }, 'hex token');
    calls = [];
    const off = await analyze(false);
    expect(calls).toHaveLength(0);
    expect(off.run.explanations).toMatchObject({ requested: false, explained: 0, stale_dropped: 1 });
    expect(off.run.explanations.brief).toBeUndefined();
    // the analysis changed and nothing rewrote the brief: it no longer describes it, so it is not served
    expect((await app.inject({ method: 'GET', url: `/api/v1/analysis/brief?project=${off.projectId}`, headers: admin })).json().data).toBeNull();
    const token = off.opportunities.find((o) => o.tags.includes('security.insecure-random-token'));
    expect(token?.explanation).toBeUndefined();
    expect(off.opportunities.filter((o) => o.explanation)).toHaveLength(first.run.explanations.considered - 1);
  });

  it('a model that refuses the key fails the step, not the analysis, and says why', async () => {
    modelStatus = 401;
    await git.commit({ 'src/token.ts': 'export const token = Math.random().toString(32);\n' }, 'base 32');
    calls = [];
    const failing = await analyze(true);
    modelStatus = 200;
    expect(failing.run.status).toBe('success');
    expect(failing.run.explanations).toMatchObject({ requested: true, explained: 0, reused: first.run.explanations.considered - 1, failed: 1, error: 'The Anthropic API key was refused' });
    const token = failing.opportunities.find((o) => o.tags.includes('security.insecure-random-token'))!;
    expect(failing.run.explanations.failures).toEqual([{ opportunity_id: token.id, error: 'The Anthropic API key was refused' }]);
    expect(token.explanation).toBeUndefined();
    expect(calls).toHaveLength(1); // only the changed one was asked
  });

  it('without a key the run records why nothing was explained', async () => {
    const key = process.env[PRODUCT.setting('LLM_API_KEY')];
    delete process.env[PRODUCT.setting('LLM_API_KEY')];
    try {
      const none = await analyze(true);
      expect(none.run).toMatchObject({ status: 'success', explanations: { requested: true, explained: 0, error: `${PRODUCT.setting('LLM_API_KEY')} is not set` } });
    } finally {
      process.env[PRODUCT.setting('LLM_API_KEY')] = key;
    }
  });

  it('a decided opportunity is not asked about again', async () => {
    const before = await analyze(false);
    const token = before.opportunities.find((o) => o.tags.includes('security.insecure-random-token'))!;
    expect(token.explanation).toBeUndefined(); // its explanation failed above
    const projectId = (await app.inject({ method: 'GET', url: '/api/v1/projects', headers: admin })).json().data[0].id as string;
    const decided = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${token.id}?project=${projectId}`, headers: admin, payload: { status: 'rejected', reason: 'a test token' } });
    expect(decided.statusCode, decided.body).toBe(200);
    calls = [];
    const after = await analyze(true);
    expect(calls).toHaveLength(0);
    expect(after.run.explanations).toMatchObject({ requested: true, considered: before.opportunities.length - 1, explained: 0, failed: 0 });
  });
});
