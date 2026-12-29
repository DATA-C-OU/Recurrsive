/**
 * A count that moves between two analyses is always said, on the real server
 * and engine: an open opportunity that gains a place is recorded as grown
 * (the ledger, the timeline, the opportunity, the inbox, a system's webhook and,
 * for a critical one, a channel's), and a part of one fixed before anyone accepted it
 * is progress. Only the network boundary (safeFetch) is replaced.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { FastifyInstance } from 'fastify';

const net = vi.hoisted(() => ({ calls: [] as Array<{ url: string; body: Record<string, unknown> }> }));

vi.mock('../security/outbound.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../security/outbound.js')>();
  return {
    ...actual,
    assertPublicUrl: async (raw: string) => new URL(raw),
    safeFetch: async (url: string, init: RequestInit = {}) => {
      net.calls.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      return new Response('ok', { status: 200 });
    },
  };
});

const FIXTURE = resolve(__dirname, '../../../../packages/engine/src/__tests__/fixtures/sample-app');
const SLACK = 'https://hooks.slack.com/services/T0/B0/x';
const CREDENTIALS = 'security.hardcoded-credential';
const TOKENS = 'security.insecure-random-token';

import { createServer } from '../index.js';
import { flushEventDispatch } from '../deliveries/dispatch.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

let app: FastifyInstance;
let dir = '';
const auth = { authorization: `Bearer ${(await signIn('admin', 'count-admin')).token}` };

async function analyze(): Promise<void> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { path: dir } });
  expect(res.statusCode, res.body).toBe(202);
  await eventually(async () => {
    const s = (await app.inject({ method: 'GET', url: '/api/v1/analysis/status', headers: auth })).json().data;
    if (s.phase === 'complete' && !s.running) return true;
    if (s.phase === 'error') throw new Error(s.error);
  }, 'the analysis to finish');
  await flushEventDispatch();
}

const get = async (url: string) => {
  const res = await app.inject({ method: 'GET', url, headers: auth });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().data;
};

type Listed = { id: string; title: string; status: string; tags: string[]; locations: unknown[]; actual_impact?: { summary: string } };
const opportunityOf = async (rule: string): Promise<Listed> => {
  const data = await get('/api/v1/opportunities?limit=200');
  return ((Array.isArray(data) ? data : data.opportunities) as Listed[]).find((o) => o.tags.includes(rule))!;
};
type Recorded = { kind: string; ruleId: string; before: number; after: number; counts: string };
const outcomesOf = async (rule: string): Promise<Recorded[]> => ((await get('/api/v1/outcomes')) as Recorded[]).filter((o) => o.ruleId === rule);

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'count-'));
  await cp(FIXTURE, dir, { recursive: true });
  process.env[PRODUCT.setting('ALLOWED_PATHS')] = tmpdir();
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('a count that moves between two analyses', () => {
  it('more places of an open opportunity are said everywhere a person or a system would look', async () => {
    const reg = await app.inject({ method: 'POST', url: '/api/v1/webhooks', headers: auth, payload: { url: 'https://hooks.example.com/grown', events: ['outcome.grown'] } });
    expect(reg.statusCode, reg.body).toBe(201);
    // A channel is told of what somebody has something to do about, with nothing said but its address
    expect((await app.inject({ method: 'POST', url: '/api/v1/webhooks', headers: auth, payload: { url: SLACK } })).json().data).toMatchObject({ format: 'slack', min_severity: 'high' });

    await analyze();
    const first = await opportunityOf(CREDENTIALS);
    expect(first).toMatchObject({ status: 'proposed' });
    expect(first.locations).toHaveLength(1);
    expect(await opportunityOf(TOKENS)).toMatchObject({ status: 'proposed' });
    net.calls.length = 0;

    // Two files written since: another access key (written in parts: no account has it), and another guessable token
    await writeFile(join(dir, 'src/backup.ts'), `export const backupKey = '${'AKIA'}${'Q3RM8ZT5WK2N'}${'LX7D'}';\n`);
    await writeFile(join(dir, 'src/reset.ts'), 'export const resetToken = Math.random().toString(36);\n');
    await analyze();

    // The ledger, with the counts in the words every surface uses
    expect(await outcomesOf(CREDENTIALS)).toEqual([expect.objectContaining({ kind: 'grown', before: 1, after: 2, counts: '1 → 2 occurrences' })]);
    expect(await outcomesOf(TOKENS)).toEqual([expect.objectContaining({ kind: 'grown', before: 1, after: 2 })]);

    // The opportunity says it, still undecided, and so does what to do next
    const grown = await opportunityOf(CREDENTIALS);
    expect(grown).toMatchObject({ id: first.id, status: 'proposed' });
    expect(grown.actual_impact?.summary).toMatch(/^Grew on \d{4}-\d{2}-\d{2}: 1 → 2 occurrences\.$/);
    const inbox = (await get('/api/v1/inbox')) as { sections: Array<{ items: Array<{ id: string; why: string }> }> };
    expect(inbox.sections.flatMap((s) => s.items).find((i) => i.id === first.id)!.why).toMatch(/Grew on \d{4}-\d{2}-\d{2}: 1 → 2 occurrences\. /);

    // The timeline: an event of its own, and counted in the run that saw it
    const timeline = (await get('/api/v1/timeline')) as { snapshots: Array<{ changes: Record<string, number> }>; events: Array<{ type: string; title: string; description: string }> };
    // (three grew: both new exports are also exports nothing uses)
    expect(timeline.snapshots.at(-1)!.changes).toMatchObject({ grown: 3, progress: 0, regressed: 0, recounted: 0 });
    expect(timeline.events.filter((e) => e.type === 'grew').map((e) => e.title)).toContain(`More occurrences: ${grown.title}`);
    expect(timeline.events.find((e) => e.title === `More occurrences: ${grown.title}`)!.description).toBe('1 → 2 occurrences.');

    // The system's webhook for each, and the channel for the critical one alone
    const sent = net.calls.filter((c) => c.body['event'] === 'outcome.grown').map((c) => c.body['data'] as Record<string, unknown>);
    expect(sent.map((d) => d['ruleId']).sort()).toEqual(['architecture.unused-export', CREDENTIALS, TOKENS]);
    expect(sent.find((d) => d['ruleId'] === CREDENTIALS)).toMatchObject({ opportunityId: first.id, kind: 'grown', before: 1, after: 2 });
    const said = net.calls.filter((c) => c.url === SLACK).map((c) => String(c.body['text']));
    const urgent = said.filter((text) => text.includes('more occurrences'));
    expect(urgent).toHaveLength(1);
    expect(urgent[0]!.split('\n').slice(1)).toEqual([`• critical: ${grown.title}`, '• 1 → 2 occurrences']);
  });

  it('a part fixed before anyone accepted it is progress, and the same count again is no change', async () => {
    // The token written above is fixed; the one the project began with stays
    await writeFile(join(dir, 'src/reset.ts'), "import { randomUUID } from 'node:crypto';\nexport const resetToken = randomUUID();\n");
    await analyze();
    const tokens = await outcomesOf(TOKENS);
    expect(tokens[0]).toMatchObject({ kind: 'progress', before: 2, after: 1, counts: '2 → 1 occurrence' });
    expect(await opportunityOf(TOKENS)).toMatchObject({ status: 'proposed', actual_impact: { summary: expect.stringMatching(/^Progress on \d{4}-\d{2}-\d{2}: 2 → 1 occurrence\.$/) } });

    const recorded = ((await get('/api/v1/outcomes')) as Recorded[]).length;
    await analyze();
    expect(((await get('/api/v1/outcomes')) as Recorded[]).length).toBe(recorded);
  });

  it('a rejection as a false positive covers the places it was made about; one as not worth doing covers the rule', async () => {
    const reject = async (rule: string, falsePositive: boolean): Promise<Listed> => {
      const o = await opportunityOf(rule);
      const res = await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${o.id}`, headers: auth, payload: { status: 'rejected', reason: 'judged', false_positive: falsePositive } });
      expect(res.statusCode, res.body).toBe(200);
      return o;
    };
    const wrong = await reject(CREDENTIALS, true);
    const unwanted = await reject(TOKENS, false);
    net.calls.length = 0;

    // One more of each is written
    await writeFile(join(dir, 'src/third.ts'), `export const thirdKey = '${'AKIA'}${'W8ND2KV6PX4J'}${'TR5B'}';\nexport const inviteToken = Math.random().toString(36);\n`);
    await analyze();

    // What was judged wrong where it stood is open again, first in what to do, with why; the gate judges it
    const reopened = await opportunityOf(CREDENTIALS);
    expect(reopened).toMatchObject({ id: wrong.id, status: 'proposed' });
    expect((reopened as Listed & { decision_reason: string }).decision_reason).toMatch(/^Open again on \d{4}-\d{2}-\d{2}: found in 1 more place than when it was rejected as a false positive \(2 → 3 occurrences\)\./);
    expect((await outcomesOf(CREDENTIALS))[0]).toMatchObject({ kind: 'grown', before: 2, after: 3 });
    const inbox = (await get('/api/v1/inbox')) as { sections: Array<{ key: string; items: Array<{ id: string }> }>; next: { id: string } };
    expect(inbox.sections[0]).toMatchObject({ key: 'came_back', items: [expect.objectContaining({ id: wrong.id })] });
    expect(inbox.next.id).toBe(wrong.id);
    expect(net.calls.filter((c) => c.body['event'] === 'outcome.grown').map((c) => (c.body['data'] as Record<string, unknown>)['ruleId'])).toContain(CREDENTIALS);

    // What was set aside as real but not worth doing stays set aside, and nothing is recorded of it
    expect(await opportunityOf(TOKENS)).toMatchObject({ id: unwanted.id, status: 'rejected' });
    expect((await outcomesOf(TOKENS))[0]).toMatchObject({ kind: 'progress' });
  });
});
