/**
 * Private repositories, end to end against a real git server: git's own
 * http-backend behind HTTPS with Basic auth (a throwaway certificate trusted
 * only by this test through GIT_SSL_CAINFO).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the test git server listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { store } from '../store.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { eventually } from './helpers/eventually.js';

const TOKEN = 'ghp_test_token_0123456789';
let gitServer: GitServer;
let host = '';
let app: FastifyInstance;
const auth = { authorization: `Bearer ${(await signIn('admin', 'git-admin')).token}` };

async function analyze(gitUrl: string): Promise<{ status: number; message?: string }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { gitUrl } });
  if (res.statusCode !== 202) return { status: res.statusCode, message: res.json().message };
  return await eventually(async () => {
    const s = (await app.inject({ method: 'GET', url: '/api/v1/analysis/status', headers: auth })).json().data;
    if (s.phase === 'complete' && !s.running) return { status: 202 };
    if (s.phase === 'error') return { status: 500, message: s.error };
  }, 'the analysis to finish');
}

beforeAll(async () => {
  gitServer = await startGitServer({
    'src/index.ts': 'export const token = Math.random().toString(36);\n',
    'package.json': JSON.stringify({ name: 'private-app', private: true, dependencies: {} }),
  }, { username: 'x-access-token', token: TOKEN });
  host = gitServer.host;
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await gitServer.close();
});

describe('private repositories', () => {
  it('explains what to do when the repository needs a token', async () => {
    const r = await analyze(`https://${host}/app.git`);
    expect(r.status).not.toBe(202);
    expect(r.message).toMatch(/private or does not exist.*Settings → Repository access/);
  });

  it('refuses credentials embedded in the URL', async () => {
    const r = await analyze(`https://x-access-token:${TOKEN}@${host}/app.git`);
    expect(r.status).not.toBe(202);
    expect(r.message).toMatch(/holds credentials: remove them; an admin can add a read-only token/);
    expect(JSON.stringify(await store.all('projects'))).not.toContain(TOKEN);
  });

  it('takes the user name a host expects (x-access-token), and refuses one git cannot carry (a colon, a space)', async () => {
    const put = (username: string) => app.inject({ method: 'PUT', url: '/api/v1/git-credentials/names.example.test', headers: auth, payload: { token: TOKEN, username } });
    // The pattern was escaped twice and refused every name with an "s" in it, the documented one included
    expect((await put('x-access-token')).statusCode).toBe(200);
    expect((await put('oauth2')).statusCode).toBe(200);
    expect((await put('a:b')).statusCode).toBe(400);
    expect((await put('a b')).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: '/api/v1/git-credentials/names.example.test', headers: auth })).statusCode).toBe(204);
  });

  it('clones and analyses with a stored token, which is never returned or stored in clear', async () => {
    const put = await app.inject({ method: 'PUT', url: `/api/v1/git-credentials/${encodeURIComponent(host)}`, headers: auth, payload: { token: TOKEN } });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.body).not.toContain(TOKEN);

    const list = await app.inject({ method: 'GET', url: '/api/v1/git-credentials', headers: auth });
    expect(list.json().data).toEqual([expect.objectContaining({ host, username: 'x-access-token', lastUsedAt: null })]);
    expect(list.body).not.toContain(TOKEN);
    expect(JSON.stringify(await store.all('git_credentials'))).not.toContain(TOKEN);

    expect(await analyze(`https://${host}/app.git`)).toEqual({ status: 202 });
    const opportunities = (await app.inject({ method: 'GET', url: '/api/v1/opportunities?limit=50', headers: auth })).json().data as Array<{ tags: string[] }>;
    expect(opportunities.some((o) => o.tags.includes('security.insecure-random-token'))).toBe(true);
    const used = (await app.inject({ method: 'GET', url: '/api/v1/git-credentials', headers: auth })).json().data[0];
    expect(used.lastUsedAt).not.toBeNull();

    const projects = await store.all<{ repository: string }>('projects');
    expect(projects.some((p) => p.repository === `https://${host}/app.git`)).toBe(true);
    expect(JSON.stringify(projects)).not.toContain(TOKEN);

    expect((await app.inject({ method: 'DELETE', url: `/api/v1/git-credentials/${encodeURIComponent(host)}`, headers: auth })).statusCode).toBe(204);
  });

  it('fetches the older versions of files a rule reads, with the same token, and finds the copy a fix missed', async () => {
    const sum = (name: string, skipped: string): string => `export function ${name}(rows) {\n  let sum = 0;\n  let seen = 0;\n  for (const row of rows) {\n    seen = seen + 1;\n    if (${skipped}) continue;\n    sum = sum + row.price * row.count;\n    note(seen, row.name, sum);\n  }\n  if (sum > LIMIT) throw new Error('over the limit');\n  report(seen, sum, rows.length);\n  return Math.round(sum * 100) / 100;\n}\n`;
    await gitServer.commit({ 'src/orders.js': sum('orders', 'row.deleted'), 'src/refunds.js': sum('refunds', 'row.deleted') }, 'Two sums');
    await gitServer.commit({ 'src/orders.js': sum('orders', 'row.deleted || row.archived') }, 'fix: archived orders were counted');
    await app.inject({ method: 'PUT', url: `/api/v1/git-credentials/${encodeURIComponent(host)}`, headers: auth, payload: { token: TOKEN } });
    expect(await analyze(`https://${host}/app.git`)).toEqual({ status: 202 });
    const opportunities = (await app.inject({ method: 'GET', url: '/api/v1/opportunities?limit=50', headers: auth })).json().data as Array<{ tags: string[]; locations: Array<{ file: string; start_line: number; beside: { file: string; start_line: number } }> }>;
    const [missed] = opportunities.filter((o) => o.tags.includes('reliability.fix-missed-copy'));
    expect(missed?.locations).toMatchObject([{ file: 'src/refunds.js', start_line: 6, beside: { file: 'src/orders.js', start_line: 6 } }]);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/git-credentials/${encodeURIComponent(host)}`, headers: auth })).statusCode).toBe(204);
  });

  it('says what to do when a stored token can no longer be decrypted', async () => {
    await app.inject({ method: 'PUT', url: `/api/v1/git-credentials/${encodeURIComponent(host)}`, headers: auth, payload: { token: TOKEN } });
    const stored = await store.get<Record<string, unknown>>('git_credentials', host);
    await store.set('git_credentials', host, { ...stored, token: Buffer.from('saved under another key').toString('base64') });
    const r = await analyze(`https://${host}/app.git`);
    expect(r.message).toMatch(/cannot be read.*save it again under Settings → Repository access/);
    await app.inject({ method: 'DELETE', url: `/api/v1/git-credentials/${encodeURIComponent(host)}`, headers: auth });
  });

  it('validates hosts and tokens, and only admins may manage them', async () => {
    expect((await app.inject({ method: 'PUT', url: '/api/v1/git-credentials/not%20a%20host', headers: auth, payload: { token: TOKEN } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/v1/git-credentials/github.com', headers: auth, payload: { token: 'short' } })).statusCode).toBe(400);
    const viewer = { authorization: `Bearer ${(await signIn('viewer', 'git-viewer')).token}` };
    expect((await app.inject({ method: 'GET', url: '/api/v1/git-credentials', headers: viewer })).statusCode).toBe(403);
  });
});
