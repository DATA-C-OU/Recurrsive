/**
 * What an analysis did not check is never a verified fix, on the real server,
 * engine and a real git server: a worked-on opportunity whose rule is turned
 * off keeps its state; one whose locations are all suppressed in the
 * repository is closed as suppressed (and the suppression, with its reason,
 * is listed); only a real change to the code validates, and a fix made next to
 * a suppression is still a fix, with both counted.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the git server listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { projects } from '../project-states.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { waitWhile } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const RULE = 'security.insecure-random-token';
let app: FastifyInstance;
let git: GitServer;
let projectId = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'scope-admin')).token}` };

async function analyze(): Promise<void> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url, include_reasoning: false } });
  expect(res.statusCode, res.body).toBe(202);
  projectId = res.json().project.id;
  await waitWhile(() => (projects.runningAnalysis() || projects.queued() > 0), '(projects.runningAnalysis() || projects.queued() > 0)');
}
async function target() {
  const list = (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&project=${projectId}`, headers: admin })).json().data as Array<{ id: string; status: string; tags: string[]; actual_impact?: { summary: string }; resolution?: string; decision_reason?: string }>;
  return list.find((o) => o.tags.includes(RULE))!;
}
async function outcomes() {
  return (await app.inject({ method: 'GET', url: `/api/v1/outcomes?project=${projectId}`, headers: admin })).json().data as Array<{ kind: string; ruleId: string; before: number; after: number; suppressed?: number; counts: string }>;
}

beforeAll(async () => {
  git = await startGitServer({
    'src/token.ts': 'export const resetToken = Math.random().toString(36);\n',
    'package.json': JSON.stringify({ name: 'scoped-app', private: true }),
  });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.inject({ method: 'PUT', url: `/api/v1/rules/${RULE}`, headers: admin, payload: { enabled: true } });
  await app.close();
  await git.close();
});

describe('what an analysis did not check', () => {
  it('a worked-on opportunity whose rule is turned off keeps its state: not checked is not fixed', async () => {
    await analyze();
    const o = await target();
    for (const status of ['accepted', 'in_progress', 'implemented']) {
      await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${o.id}?project=${projectId}`, headers: admin, payload: { status } });
    }
    expect((await app.inject({ method: 'PUT', url: `/api/v1/rules/${RULE}`, headers: admin, payload: { enabled: false } })).statusCode).toBe(200);
    await analyze();
    expect(await target()).toMatchObject({ id: o.id, status: 'implemented' });
    expect((await outcomes()).filter((x) => x.ruleId === RULE)).toEqual([]);
    await app.inject({ method: 'PUT', url: `/api/v1/rules/${RULE}`, headers: admin, payload: { enabled: true } });
  });

  it('every location suppressed in the repository closes it as suppressed, never as a fix, and the reason is listed', async () => {
    await git.commit({ 'src/token.ts': `// ${PRODUCT.ignoreMarker} security.insecure-random-token -- display-only nonce, never used for auth\nexport const resetToken = Math.random().toString(36);\n` }, 'accept the nonce');
    await analyze();
    const o = await target();
    expect(o).toMatchObject({ status: 'archived', resolution: 'suppressed' });
    expect(o.decision_reason).toMatch(/Not counted as a fix/);
    const kinds = (await outcomes()).filter((x) => x.ruleId === RULE).map((x) => x.kind);
    expect(kinds).toContain('suppressed');
    expect(kinds).not.toContain('validated');
    const suppressed = (await app.inject({ method: 'GET', url: `/api/v1/findings/suppressed?project=${projectId}`, headers: admin })).json().data;
    expect(suppressed).toEqual({ applied: [{ rule_id: RULE, file: 'src/token.ts', line: 2, reason: 'display-only nonce, never used for auth', by: 'src/token.ts:1' }], unused: [], invalid: [] });
    const history = (await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${projectId}`, headers: admin })).json().data;
    expect(history[0].suppressed).toBe(1);
  });

  it('removing the suppression opens it again', async () => {
    await git.commit({ 'src/token.ts': 'export const resetToken = Math.random().toString(36);\n' }, 'drop the suppression');
    await analyze();
    expect((await target()).status).toBe('proposed');
  });

  it('fixes made next to a suppression are fixes: validated, with how many were fixed and how many suppressed, said the same everywhere', async () => {
    // Three weak tokens in three files
    await git.commit({
      'src/session.ts': 'export const sessionToken = Math.random().toString(36);\n',
      'src/invite.ts': 'export const inviteToken = Math.random().toString(36);\n',
    }, 'two more tokens');
    await analyze();
    const o = await target();
    expect(o.status).toBe('proposed');
    await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${o.id}?project=${projectId}`, headers: admin, payload: { status: 'accepted' } });
    // Two are fixed; the third is kept on purpose, with its reason
    await git.commit({
      'src/token.ts': "import { randomUUID } from 'node:crypto';\nexport const resetToken = randomUUID();\n",
      'src/session.ts': "import { randomUUID } from 'node:crypto';\nexport const sessionToken = randomUUID();\n",
      'src/invite.ts': `// ${PRODUCT.ignoreMarker} security.insecure-random-token -- a display code read aloud, not a credential\nexport const inviteToken = Math.random().toString(36);\n`,
    }, 'fix two, keep one');
    await analyze();
    const after = await target();
    expect(after).toMatchObject({ id: o.id, status: 'validated', resolution: 'verified' });
    expect(after.actual_impact?.summary).toBe('Verified by re-analysis: 3 → 0 occurrences (2 fixed, 1 suppressed in the repository).');
    const [latest] = (await outcomes()).filter((x) => x.ruleId === RULE);
    expect(latest).toMatchObject({ kind: 'validated', before: 3, after: 0, suppressed: 1, counts: '3 → 0 occurrences (2 fixed, 1 suppressed in the repository)' });
    // The timeline says the same sentence of the same outcome
    const timeline = (await app.inject({ method: 'GET', url: `/api/v1/timeline?project=${projectId}`, headers: admin })).json().data as { events: Array<{ type: string; description: string }> };
    expect(timeline.events.filter((e) => e.type === 'fix_verified').map((e) => e.description)).toContain('3 → 0 occurrences (2 fixed, 1 suppressed in the repository).');
  });
});
