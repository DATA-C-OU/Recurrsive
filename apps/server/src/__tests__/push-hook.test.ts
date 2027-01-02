/**
 * Re-analysis on push, on the real server and engine against a real git
 * server: signed GitHub deliveries queue the project's analysis, a fix pushed
 * to the default branch is verified with nobody clicking anything, and
 * unsigned, mis-signed, replayed or irrelevant deliveries change nothing.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env['OUTBOUND_ALLOW_PRIVATE'] = 'true'; // the test git server listens on 127.0.0.1
  process.env['PUBLIC_URL'] = 'https://code.example.com';
});

import { createServer } from '../index.js';
import { PUSH_HOSTS, canonicalRepository, type PushHostId } from '#core';
import { hostOf, pushHost } from '../push-hosts.js';
import { projects } from '../project-states.js';
import { startGitServer, type GitServer } from './helpers/git-server.js';
import { signIn } from './helpers/sign-in.js';
import { eventually, waitWhile } from './helpers/eventually.js';

let app: FastifyInstance;
let git: GitServer;
let secret = '';
const admin = { authorization: `Bearer ${(await signIn('admin', 'hook-admin')).token}` };

interface Delivery { id: string; result: string; message: string; project?: { id: string; name: string } }

function payload(over: Record<string, unknown> = {}) {
  return {
    ref: 'refs/heads/main',
    repository: { full_name: 'org/app', clone_url: git.url, html_url: git.url.replace(/\.git$/, ''), default_branch: 'main' },
    ...over,
  };
}

async function deliver(body: unknown, opts: { event?: string; id?: string; key?: string; signature?: string } = {}) {
  const raw = JSON.stringify(body);
  const signature = opts.signature ?? `sha256=${createHmac('sha256', opts.key ?? secret).update(raw).digest('hex')}`;
  return app.inject({
    method: 'POST', url: '/api/v1/hooks/github', payload: raw,
    headers: {
      'content-type': 'application/json', 'x-github-event': opts.event ?? 'push',
      'x-github-delivery': opts.id ?? `d-${Math.random().toString(36).slice(2)}`, 'x-hub-signature-256': signature,
    },
  });
}

async function idle(): Promise<void> {
  await eventually(async () => {
    if (!projects.runningAnalysis() && projects.queued() === 0) return true;
  }, 'analyses to finish');
}

async function opportunities(projectId: string) {
  return (await app.inject({ method: 'GET', url: `/api/v1/opportunities?limit=200&project=${projectId}`, headers: admin })).json().data as Array<{ id: string; status: string; tags: string[] }>;
}

beforeAll(async () => {
  git = await startGitServer({
    'src/index.ts': 'export const token = Math.random().toString(36);\n',
    'package.json': JSON.stringify({ name: 'pushed-app', private: true, dependencies: {} }),
  });
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await git.close();
});

describe('re-analysis on push', () => {
  it('is off until an admin generates a secret, which is shown once', async () => {
    expect((await deliver(payload(), { key: 'anything' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/v1/push-hook', headers: admin })).json().data)
      .toMatchObject({ configured: false, url: 'https://code.example.com/api/v1/hooks/push' });

    const viewer = { authorization: `Bearer ${(await signIn('viewer', 'hook-viewer')).token}` };
    expect((await app.inject({ method: 'GET', url: '/api/v1/push-hook', headers: viewer })).statusCode).toBe(403);

    const created = await app.inject({ method: 'POST', url: '/api/v1/push-hook/secret', headers: admin });
    expect(created.statusCode).toBe(201);
    secret = created.json().data.secret;
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    const info = (await app.inject({ method: 'GET', url: '/api/v1/push-hook', headers: admin })).body;
    expect(info).toContain('"configured":true');
    expect(info).not.toContain(secret);
  });

  it('rejects deliveries without the right signature, before reading them', async () => {
    expect((await deliver(payload(), { signature: '' })).statusCode).toBe(401);
    expect((await deliver(payload(), { key: 'wrong-secret' })).statusCode).toBe(401);
    expect((await deliver(payload(), { signature: 'sha256=00' })).statusCode).toBe(401);
  });

  it('answers pings, and ignores other events, other branches and unknown repositories, saying why', async () => {
    expect((await deliver({ zen: 'hi' }, { event: 'ping' })).json()).toMatchObject({ result: 'ignored', message: expect.stringMatching(/verified/) });
    expect((await deliver(payload(), { event: 'issues' })).json().message).toMatch(/Only push events/);
    expect((await deliver(payload({ ref: 'refs/tags/v1' }))).json().message).toMatch(/Only pushes to branches/);
    expect((await deliver(payload())).json()).toMatchObject({ result: 'ignored', message: expect.stringMatching(/No project here has the repository org\/app/) });
  });

  it('a push to the default branch re-analyses the project and verifies the fix', async () => {
    // The project, analyzed once by a person
    const first = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url } });
    expect(first.statusCode, first.body).toBe(202);
    const projectId = first.json().project.id as string;
    await idle();
    const target = (await opportunities(projectId)).find((o) => o.tags.includes('security.insecure-random-token'))!;
    for (const status of ['accepted', 'in_progress', 'implemented']) {
      await app.inject({ method: 'PATCH', url: `/api/v1/opportunities/${target.id}?project=${projectId}`, headers: admin, payload: { status } });
    }

    // The fix lands on main; GitHub delivers the push (by its SSH URL here, which must match too)
    await git.commit({ 'src/index.ts': 'export const token = crypto.randomUUID();\n' }, 'use crypto for tokens');
    const res = await deliver(payload({ repository: { full_name: 'org/app', ssh_url: `git@${git.host.split(':')[0]}:app.git`, clone_url: git.url, default_branch: 'main' } }), { id: 'delivery-1' });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({ result: 'queued', projects: [{ id: projectId }] });
    await idle();

    expect((await opportunities(projectId)).find((o) => o.id === target.id)?.status).toBe('validated');
    const status = (await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${projectId}`, headers: admin })).json();
    expect(status.total).toBe(2);

    // GitHub retries (or someone replays) the same delivery: nothing happens twice
    const again = await deliver(payload(), { id: 'delivery-1' });
    expect(again.json().result).toBe('duplicate');
    await idle();
    expect((await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${projectId}`, headers: admin })).json().total).toBe(2);

    // The delivery says how its analysis ended, not "queued" for good
    const deliveriesNow = async () => (await app.inject({ method: 'GET', url: '/api/v1/push-hook/deliveries', headers: admin })).json().data as Delivery[];
    await waitWhile(async () => (await deliveriesNow()).find((d) => d.id === 'delivery-1')?.result === 'queued', '(await deliveriesNow()).find((d) => d.id === \'delivery-1\')?.result === \'queued\'');
    const deliveries = await deliveriesNow();
    expect(deliveries.find((d) => d.id === 'delivery-1')).toMatchObject({ result: 'analyzed', message: 'Analyzed app.', projects: [{ id: projectId }] });
    expect(deliveries.some((d) => d.result === 'ignored')).toBe(true);
  });

  it('a project on another branch is analyzed from that branch, and only pushes to it re-analyze it', async () => {
    await git.commit({ 'src/release.ts': 'export const nonce = Math.random();\n' }, 'release work', 'release');
    const created = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url, branch: 'release' } });
    expect(created.statusCode, created.body).toBe(202);
    const release = created.json().project as { id: string; name: string };
    expect(release.name).toBe('app (release)');
    await idle();
    const files = (await opportunities(release.id)).flatMap((o) => (o as unknown as { locations: Array<{ file: string }> }).locations?.map((l) => l.file) ?? []);
    expect(files).toContain('src/release.ts'); // only on the release branch

    // a push to main does not touch the release project; a push to release does
    const historyOf = async () => (await app.inject({ method: 'GET', url: `/api/v1/analysis/history?project=${release.id}`, headers: admin })).json().total as number;
    const before = await historyOf();
    const toMain = await deliver(payload(), { id: 'branch-main' });
    expect(toMain.json().projects.map((p: { id: string }) => p.id)).not.toContain(release.id);
    await idle();
    expect(await historyOf()).toBe(before);
    const toRelease = await deliver(payload({ ref: 'refs/heads/release' }), { id: 'branch-release' });
    expect(toRelease.json()).toMatchObject({ result: 'queued', projects: [{ id: release.id }] });
    await idle();
    expect(await historyOf()).toBe(before + 1);
    expect((await deliver(payload({ ref: 'refs/heads/other' }), { id: 'branch-other' })).json().message).toMatch(/No project here tracks the branch other/);

    const missing = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url, branch: 'nope' } });
    expect(missing.json().message).toMatch(/has no branch nope/);
    const bad = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url, branch: '--upload-pack=evil' } });
    expect(bad.statusCode).toBe(400);
  });

  it('turning it off stops deliveries', async () => {
    expect((await app.inject({ method: 'DELETE', url: '/api/v1/push-hook', headers: admin })).statusCode).toBe(204);
    expect((await deliver(payload())).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/v1/push-hook/deliveries', headers: admin })).json().data).toEqual([]);
  });
});

/** What the makers publish of a push, its parts that are read here, and how each proves that it has the secret. */
const SAMPLES = JSON.parse(readFileSync(new URL('./descriptions/pushes.json', import.meta.url), 'utf8')) as Record<PushHostId, { headers: Record<string, string>; sent: Record<string, unknown> }>;
const hmac = (key: string, raw: string): string => createHmac('sha256', key).update(raw).digest('hex');
const PROOF: Record<PushHostId, (key: string, raw: string) => Record<string, string>> = {
  github: (key, raw) => ({ 'x-hub-signature-256': `sha256=${hmac(key, raw)}` }),
  gitlab: (key) => ({ 'x-gitlab-token': key }),
  bitbucket: (key, raw) => ({ 'x-hub-signature': `sha256=${hmac(key, raw)}` }),
  azure: (key) => ({ authorization: `Basic ${Buffer.from(`push:${key}`).toString('base64')}` }),
  gitea: (key, raw) => ({ 'x-gitea-signature': hmac(key, raw), 'x-hub-signature-256': `sha256=${hmac(key, raw)}` }),
};
/** What each calls the project's repository, and the branch that was pushed. */
const OURS: Record<PushHostId, (url: string, branch: string, commit: string) => Record<string, unknown>> = {
  github: (url, branch, commit) => ({ ref: `refs/heads/${branch}`, after: commit, repository: { full_name: 'org/app', clone_url: url, default_branch: 'main' } }),
  gitlab: (url, branch, commit) => ({ ref: `refs/heads/${branch}`, after: commit, project: { path_with_namespace: 'org/app', git_http_url: url, default_branch: 'main' } }),
  bitbucket: (url, branch, commit) => ({ repository: { full_name: 'org/app', links: { html: { href: url.replace(/\.git$/, '') } } }, push: { changes: [{ old: null, new: { type: 'branch', name: branch, target: { hash: commit } } }] } }),
  azure: (url, branch, commit) => ({ id: `azure-${commit}-${branch}`, eventType: 'git.push', resource: { refUpdates: [{ name: `refs/heads/${branch}`, newObjectId: commit }], repository: { name: 'app', defaultBranch: 'refs/heads/main', remoteUrl: url } } }),
  gitea: (url, branch, commit) => ({ ref: `refs/heads/${branch}`, after: commit, repository: { full_name: 'org/app', clone_url: url, default_branch: 'main' } }),
};

describe.each(PUSH_HOSTS.map(({ id, names }) => [names.join(' or '), id] as const))('a push told of by %s', (_name, id) => {
  const host = pushHost(id);
  const tell = (sent: unknown, { key = secret, delivery, without }: { key?: string; delivery?: string; without?: string } = {}) => {
    const raw = JSON.stringify(sent);
    const headers = Object.fromEntries(Object.entries({ 'content-type': 'application/json', ...SAMPLES[id].headers, ...PROOF[id](key, raw) })
      .filter(([name]) => name !== without).map(([name, value]) => [name, delivery && /delivery$|uuid$|^webhook-id$/.test(name) ? delivery : value]));
    return app.inject({ method: 'POST', url: '/api/v1/hooks/push', payload: raw, headers });
  };

  it("is read as its maker's own sample says it", () => {
    const { headers, sent } = SAMPLES[id];
    expect(hostOf({ ...headers, ...PROOF[id]('a-secret', '') })).toBe(host);
    const told = host.reads(headers, sent);
    expect(told.what).toBe('push');
    expect(told.delivery).toMatch(/^[\w-]{36}$/);
    expect(told.refs).toEqual([{ ref: expect.stringMatching(/^refs\//), commit: expect.stringMatching(/^[0-9a-f-]{36,40}$/), isDeleted: id === 'github' }]); // GitHub's sample is of a tag that was deleted
    expect(told.repository.name).toMatch(/\w/);
    expect(told.repository.addresses.map(canonicalRepository)).not.toContain(null);
    expect(told.repository.defaultBranch).toBe(id === 'bitbucket' ? null : id === 'azure' ? 'main' : 'master');
    expect(host.reads(headers, 'nothing it knows')).toMatchObject({ refs: [], repository: { name: null, addresses: [] } });
  });

  it('says what to enter in it: the address and the secret, once each', () => {
    const values = host.enters.map((e) => e.value);
    expect(values.filter((v) => v === '{url}')).toHaveLength(1);
    expect(values.filter((v) => v === '{secret}')).toHaveLength(1);
  });

  it('is taken only from who has the secret, and analyzes the project that tracks the branch', async () => {
    secret = (await app.inject({ method: 'POST', url: '/api/v1/push-hook/secret', headers: admin })).json().data.secret;
    const started = await app.inject({ method: 'POST', url: '/api/v1/analyze', headers: admin, payload: { gitUrl: git.url } });
    const project = started.json().project.id as string;
    await idle();
    const head = async (): Promise<string> => execFileSync('git', ['-C', git.repository, 'rev-parse', 'main'], { encoding: 'utf8' }).trim();
    const proof = Object.keys(PROOF[id]('x', ''))[0]!;
    for (const refused of [await tell(OURS[id](git.url, 'main', await head()), { key: 'another-secret' }), await tell(OURS[id](git.url, 'main', await head()), { without: proof })]) expect(refused.statusCode).toBe(401);

    // At the commit it was analyzed at there is nothing to do; once the branch moved there is
    expect((await tell(OURS[id](git.url, 'main', await head()), { delivery: `${id}-same` })).json()).toMatchObject({ result: 'analyzed', message: 'app: analyzed at this commit already.' });
    await git.commit({ 'README.md': `# Pushed by ${id}\n` }, `a push to ${id}`);
    expect((await tell(OURS[id](git.url, 'another', await head()), { delivery: `${id}-other` })).json().message).toBe(`No project here tracks the branch another in ${id === 'azure' ? 'app' : 'org/app'}.`);
    const moved = OURS[id](git.url, 'main', await head());
    expect((await tell(moved, { delivery: `${id}-moved` })).json()).toMatchObject({ result: 'queued', projects: [{ id: project }] });
    expect((await tell(moved, { delivery: `${id}-moved` })).json().result).toBe('duplicate');
    await idle();
    expect((await app.inject({ url: '/api/v1/push-hook/deliveries', headers: admin })).json().data.filter((d: { host?: string }) => d.host === id)).toHaveLength(3);
    const trail = (await app.inject({ url: '/api/v1/audit?kind=changes&limit=20', headers: admin })).json().data as Array<{ url: string; statusCode: number; resourceId: string }>;
    expect(trail.find((e) => e.url === '/api/v1/hooks/push' && e.statusCode === 202)?.resourceId).toBe(PUSH_HOSTS.find((h) => h.id === id)!.names.join(' or '));
    expect(JSON.stringify(trail)).not.toContain(secret);
  });
});

describe('canonicalRepository', () => {
  it('reads every way Azure DevOps writes one address', () => {
    const forms = ['https://acme@dev.azure.com/Acme/Back%20office/_git/Shop', 'https://dev.azure.com/acme/Back office/_git/shop/', 'https://acme.visualstudio.com/DefaultCollection/Back%20office/_git/shop', 'git@ssh.dev.azure.com:v3/acme/Back%20office/shop', 'acme@vs-ssh.visualstudio.com:v3/acme/Back%20office/shop'];
    expect(new Set(forms.map(canonicalRepository))).toEqual(new Set(['dev.azure.com/acme/back%20office/_git/shop']));
    // Where both have one name it is written once
    expect(canonicalRepository('https://dev.azure.com/fabrikam-fiber-inc/DefaultCollection/_git/Fabrikam')).toBe(canonicalRepository('https://fabrikam-fiber-inc@dev.azure.com/fabrikam-fiber-inc/Fabrikam/_git/Fabrikam'));
  });

  it('treats the forms GitHub sends for one repository as the same', () => {
    const forms = ['https://github.com/Org/App.git', 'https://github.com/org/app', 'git@github.com:org/app.git', 'https://github.com/org/app/', 'ssh://git@github.com/org/app.git'];
    expect(new Set(forms.map(canonicalRepository))).toEqual(new Set(['github.com/org/app']));
    expect(canonicalRepository('https://github.com/org/other')).not.toBe('github.com/org/app');
    expect(canonicalRepository('/srv/repos/app')).toBeNull();
  });
});
