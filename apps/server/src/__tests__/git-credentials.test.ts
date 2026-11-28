/**
 * Private repositories, end to end against a real git server: git's own
 * http-backend behind HTTPS with Basic auth (a throwaway certificate trusted
 * only by this test through GIT_SSL_CAINFO).
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { createServer as createHttpsServer, type Server } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the test git server listens on 127.0.0.1
});

import { createServer } from '../index.js';
import { createToken } from '../middleware/auth.js';
import { store } from '../store.js';

const TOKEN = 'ghp_test_token_0123456789';
let dir = '';
let gitServer: Server;
let host = '';
let app: FastifyInstance;
const auth = { authorization: `Bearer ${createToken('git-admin', 'admin')}` };

async function analyze(gitUrl: string): Promise<{ status: number; message?: string }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: auth, payload: { gitUrl } });
  if (res.statusCode !== 202) return { status: res.statusCode, message: res.json().message };
  for (let i = 0; i < 150; i++) {
    const s = (await app.inject({ method: 'GET', url: '/api/v1/analysis/status', headers: auth })).json().data;
    if (s.phase === 'complete' && !s.running) return { status: 202 };
    if (s.phase === 'error') return { status: 500, message: s.error };
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('analysis did not finish');
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-git-'));
  // A private repository with a little TypeScript in it
  const work = join(dir, 'work');
  await mkdir(join(work, 'src'), { recursive: true });
  await writeFile(join(work, 'src', 'index.ts'), 'export const token = Math.random().toString(36);\n');
  await writeFile(join(work, 'package.json'), JSON.stringify({ name: 'private-app', private: true, dependencies: {} }));
  const git = (args: string[], cwd: string) => execFileSync('git', args, { cwd, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  git(['init', '-q', '-b', 'main'], work);
  git(['add', '.'], work);
  git(['commit', '-q', '-m', 'init'], work);
  git(['clone', '-q', '--bare', work, join(dir, 'repos', 'app.git')], dir);

  // Throwaway TLS certificate for 127.0.0.1
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'pipe' });
  process.env['GIT_SSL_CAINFO'] = join(dir, 'cert.pem');

  const expected = `Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`;
  gitServer = createHttpsServer({ key: await readFile(join(dir, 'key.pem')), cert: await readFile(join(dir, 'cert.pem')) }, (req, res) => {
    if (req.headers.authorization !== expected) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' }).end('authentication required');
      return;
    }
    const url = new URL(req.url ?? '/', 'https://x');
    const cgi = spawn('git', ['http-backend'], {
      env: {
        ...process.env, GIT_PROJECT_ROOT: join(dir, 'repos'), GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1), REQUEST_METHOD: req.method ?? 'GET', CONTENT_TYPE: req.headers['content-type'] ?? '',
        REMOTE_USER: 'x-access-token', REMOTE_ADDR: '127.0.0.1',
      },
    });
    req.pipe(cgi.stdin);
    const chunks: Buffer[] = [];
    cgi.stdout.on('data', (c: Buffer) => chunks.push(c));
    cgi.on('close', () => {
      const out = Buffer.concat(chunks);
      const split = out.indexOf('\r\n\r\n');
      const head = out.subarray(0, split).toString().split('\r\n');
      const headers: Record<string, string> = {};
      let status = 200;
      for (const line of head) {
        const [k, ...v] = line.split(':');
        if (k!.toLowerCase() === 'status') status = parseInt(v.join(':').trim(), 10);
        else headers[k!] = v.join(':').trim();
      }
      res.writeHead(status, headers).end(out.subarray(split + 4));
    });
  });
  await new Promise<void>((r) => gitServer.listen(0, '127.0.0.1', r));
  host = `127.0.0.1:${(gitServer.address() as AddressInfo).port}`;

  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  gitServer.close();
  delete process.env['GIT_SSL_CAINFO'];
  await rm(dir, { recursive: true, force: true });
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
    expect(r.message).toMatch(/Remove the credentials/);
    expect(JSON.stringify(await store.all('projects'))).not.toContain(TOKEN);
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
    const viewer = { authorization: `Bearer ${createToken('git-viewer', 'viewer')}` };
    expect((await app.inject({ method: 'GET', url: '/api/v1/git-credentials', headers: viewer })).statusCode).toBe(403);
  });
});
