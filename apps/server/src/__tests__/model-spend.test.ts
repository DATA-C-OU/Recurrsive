/**
 * Model spend on the real server, engine and Anthropic SDK; only the network
 * is replaced (a local server answers like the Messages API, a real git
 * server holds the repository). An analyst cannot ask for the model's
 * reasoning while the admin's setting has it off; the day's tokens, counted
 * as each model call answers, are capped by
 * LLM_DAILY_TOKENS: past it the model is not asked, the analysis
 * still completes and its record says why.
 */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { modelTokensUsedToday } from '../model-budget.js';
import { LimitConfigError, limitProblems } from '../config/limits.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';
import { PRODUCT } from '#core';

let app: FastifyInstance;
let git: GitServer;
let model: Server;
let calls = 0;
const admin = { authorization: `Bearer ${(await signIn('admin', 'spend-admin')).token}` };
const analyst = { authorization: `Bearer ${(await signIn('analyst', 'spend-analyst')).token}` };

/** Any answer: what matters here is whether the model is asked, and what it costs. */
function message(input: string) {
  const shown = [...input.matchAll(/^Code at (\S+):$/gm)].map((m) => m[1]!);
  const text = JSON.stringify({
    summary: 'The code at the given location does what the rule describes, which matters for this project.',
    findings: shown.map((location) => ({ location, verdict: 'confirmed', reason: 'The shown line does what the rule describes.' })),
    priority: 'Its weight comes from its severity and confidence; nothing here makes it more urgent than its rank.',
    effort: 'A change at each location and a re-run; the estimate fits the code shown.',
    steps: ['Change the call at the given location as the rule recommends.', 'Re-run the analysis to confirm it is gone.'],
    caveats: ['Only the lines shown were read.'],
  });
  return { id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 400, output_tokens: 120 } };
}

async function waitForIdle(): Promise<void> {
  await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), '(projects.runningAnalysis() || projects.queued() > 0)');
}

async function analyze(headers: Record<string, string>, includeReasoning: boolean) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers, payload: { gitUrl: git.url, include_reasoning: includeReasoning } });
  if (res.statusCode !== 202) return { status: res.statusCode, body: res.json() as { message: string; code?: string } };
  const projectId = res.json().project.id as string;
  await waitForIdle();
  const history = (await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${projectId}`, headers: admin })).json().data;
  return { status: 202, run: history[0], body: res.json() as { message: string; code?: string } };
}

beforeAll(async () => {
  model = createHttpServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      calls++;
      const body = JSON.parse(raw || '{}') as { messages: Array<{ content: string }> };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(message(body.messages[0]?.content ?? '')));
    });
  });
  await new Promise<void>((r) => model.listen(0, '127.0.0.1', r));
  process.env[PRODUCT.setting('LLM_PROVIDER')] = 'anthropic';
  process.env[PRODUCT.setting('LLM_BASE_URL')] = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;
  process.env[PRODUCT.setting('LLM_API_KEY')] = 'test-key';
  git = await startGitServer({ 'src/token.ts': 'export const token = Math.random().toString(36);\n', 'package.json': JSON.stringify({ name: 'spend-app', private: true }) });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterEach(() => {
  delete process.env[PRODUCT.setting('LLM_DAILY_TOKENS')];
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

describe('asking for the model\'s reasoning', () => {
  it('is refused to an analyst while the admin\'s setting has it off, naming the setting; turning it off is always accepted', async () => {
    const refused = await analyze(analyst, true);
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ code: 'REASONING_OFF' });
    expect(refused.body.message).toContain('enable_reasoning');
    expect(calls).toBe(0);
    const off = await analyze(analyst, false);
    expect(off.status).toBe(202);
    expect(off.run).toMatchObject({ status: 'success', includeReasoning: false });
    expect(calls).toBe(0);
  });

  it('is an admin\'s to ask for whatever the setting, and an analyst\'s once the setting has it on', async () => {
    const asAdmin = await analyze(admin, true);
    expect(asAdmin.status).toBe(202);
    expect(asAdmin.run).toMatchObject({ status: 'success', includeReasoning: true, explanations: { requested: true } });
    expect(asAdmin.run.explanations.error).toBeUndefined();
    expect(calls).toBeGreaterThan(0);

    const on = await app.inject({ method: 'PATCH', url: '/api/v1/config', headers: admin, payload: { enable_reasoning: true } });
    expect(on.statusCode, on.body).toBe(200);
    try {
      expect((await analyze(analyst, true)).status).toBe(202);
    } finally {
      await app.inject({ method: 'PATCH', url: '/api/v1/config', headers: admin, payload: { enable_reasoning: false } });
    }
  });
});

describe('the daily model budget', () => {
  it('counts every call\'s tokens as it answers, apart from the history: removing runs gives nothing back', async () => {
    const before = await modelTokensUsedToday();
    const callsBefore = calls;
    await git.commit({ 'src/token.ts': 'export const token = Math.random().toString(8);\n' }, 'octal token');
    const run = await analyze(admin, true);
    expect(run.status).toBe(202);
    const made = calls - callsBefore;
    expect(made).toBeGreaterThan(0);
    expect(await modelTokensUsedToday()).toBe(before + made * (400 + 120)); // each answer reports 400 read, 120 written
    // The project's history goes; the day's count stays
    const projectId = (await app.inject({ method: 'GET', url: '/api/v1/projects', headers: admin })).json().data[0].id as string;
    const deleted = await app.inject({ method: 'DELETE', url: `/api/v1/projects/${projectId}`, headers: admin });
    expect(deleted.statusCode, deleted.body).toBeLessThan(300);
    expect(await modelTokensUsedToday()).toBe(before + made * 520);
    // another day has used nothing
    expect(await modelTokensUsedToday(new Date(Date.now() + 2 * 86_400_000))).toBe(0);
  });

  it('once spent, the model is not asked: the analysis completes and its record says why and when the budget renews', async () => {
    const used = await modelTokensUsedToday();
    process.env[PRODUCT.setting('LLM_DAILY_TOKENS')] = String(used);
    await git.commit({ 'src/token.ts': 'export const token = Math.random().toString(16);\n' }, 'hex token');
    const before = calls;
    const spent = await analyze(admin, true);
    expect(calls).toBe(before);
    expect(spent.run).toMatchObject({
      status: 'success',
      explanations: { requested: true, explained: 0, error: `the daily model budget of ${used.toLocaleString('en-US')} tokens is spent; it renews at 00:00 UTC` },
    });
  });

  it('with LLM_DAILY_TOKENS=0 there is no limit', async () => {
    process.env[PRODUCT.setting('LLM_DAILY_TOKENS')] = '0';
    await git.commit({ 'src/token.ts': 'export const token = Math.random().toString(32);\n' }, 'base 32');
    const before = calls;
    const free = await analyze(admin, true);
    expect(calls).toBeGreaterThan(before);
    expect(free.run.explanations.error).toBeUndefined();
  });

  it('a value that is not a whole number stops the server at boot, naming the variable', async () => {
    expect(limitProblems({ [PRODUCT.setting('LLM_DAILY_TOKENS')]: 'lots' })).toEqual([`${PRODUCT.setting('LLM_DAILY_TOKENS')} must be a whole number (model tokens per UTC day (0: no limit)); it is "lots"`]);
    expect(limitProblems({ [PRODUCT.setting('LLM_DAILY_TOKENS')]: '-5' })).toHaveLength(1);
    expect(limitProblems({ [PRODUCT.setting('LLM_DAILY_TOKENS')]: '0' })).toEqual([]);
    expect(limitProblems({ [PRODUCT.setting('LLM_DAILY_TOKENS')]: '' })).toEqual([]);
    // What the log says is a choice of four
    expect(limitProblems({ LOG_LEVEL: 'warn' })).toEqual([]);
    expect(limitProblems({ LOG_LEVEL: 'quiet' })).toEqual(['LOG_LEVEL must be debug, info, warn or error; it is "quiet"']);
    process.env[PRODUCT.setting('LLM_DAILY_TOKENS')] = '3e6';
    await expect(createServer({ logger: false })).rejects.toThrow(LimitConfigError);
  });
});
