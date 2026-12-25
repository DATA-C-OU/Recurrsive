/**
 * The program beside an agent, on a computer where somebody ran
 * `recurrsive login`: nothing is configured, and it asks the real server as
 * them, about the repository it runs in.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { keepLogin, savedLogin, userConfigPath } from '@recurrsive/client';
import { createServer as createApiServer } from '@recurrsive/server';
import { agree, collect, endAgentsOf } from '@recurrsive/server/dist/agents/grants.js';
import { createUser } from '@recurrsive/server/dist/middleware/users.js';
import { store } from '@recurrsive/server/dist/store.js';
import { createServer } from '../server.js';

let app: Awaited<ReturnType<typeof createApiServer>>;
let server = '';
let home = '';
let person = '';

beforeAll(async () => {
  vi.stubEnv('JWT_SECRET', 'x'.repeat(48));
  app = await createApiServer({ logger: false, rateLimitMax: 0 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  server = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  person = (await createUser({ username: 'ada', email: 'ada@example.test', password: 'a long enough password', role: 'admin' })).id;
});
afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
});

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'recurrsive-mcp-home-'));
  vi.stubEnv('RECURRSIVE_CONFIG_DIR', join(home, '.recurrsive'));
  for (const name of ['RECURRSIVE_API_URL', 'RECURRSIVE_API_KEY', 'RECURRSIVE_API_TOKEN', 'RECURRSIVE_PROJECT']) vi.stubEnv(name, undefined);
  // What `recurrsive login` leaves on a computer once its person said yes
  const [verifier, redirect, clientId] = ['v'.repeat(43), 'http://127.0.0.1/callback', 'the-command-line'];
  const code = await agree({ userId: person, opens: 'api', role: 'admin', client: { id: clientId, name: 'Recurrsive command line', site: null }, redirect, challenge: createHash('sha256').update(verifier).digest('base64url') });
  const passes = (await collect({ code, clientId, redirect, verifier }))!;
  keepLogin({ server, token: passes.access, refresh: passes.refresh, clientId, until: Date.now() + passes.seconds * 1000 }, 'ada');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await endAgentsOf(person);
  await store.clear('projects');
  await rm(home, { recursive: true, force: true });
});

/** An agent's client connected to the program as it starts now. */
async function connected<T>(work: (client: Client) => Promise<T>): Promise<T> {
  const [toServer, toClient] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'an-agent', version: '1.0.0' });
  await Promise.all([createServer().connect(toServer), client.connect(toClient)]);
  try {
    return await work(client);
  } finally {
    await client.close();
  }
}
const call = (client: Client, name: string): Promise<string> => client.callTool({ name, arguments: {} }).then((r) => (r.content as Array<{ text: string }>)[0]!.text);

describe('an agent on a computer whose person is signed in', () => {
  it('asks as them with nothing configured, for longer than one pass lasts', async () => {
    await connected(async (client) => {
      expect(JSON.parse(await call(client, 'list_projects'))).toEqual({ projects: [], total: 0 });
      const before = savedLogin()!;
      keepLogin({ ...before, until: Date.now() + 1000 });
      expect(JSON.parse(await call(client, 'list_projects'))).toEqual({ projects: [], total: 0 });
      expect(savedLogin()!.token).not.toBe(before.token);
    });
  });

  it('means the project of the repository it runs in, where there are several', async () => {
    const headers = { authorization: `Bearer ${savedLogin()!.token}` };
    for (const name of ['api', 'web']) {
      const made = await app.inject({ method: 'POST', url: '/api/v1/projects', headers, payload: { name, repository: `https://github.com/acme/${name}.git` } });
      expect(made.statusCode, made.body).toBe(201);
    }
    execFileSync('git', ['-C', home, 'init', '--quiet']);
    await connected(async (client) => {
      vi.spyOn(process, 'cwd').mockReturnValue(home);
      expect(await call(client, 'get_timeline')).toContain('has several projects and none is named');
      execFileSync('git', ['-C', home, 'remote', 'add', 'origin', 'git@github.com:acme/web.git']);
      expect(await call(client, 'get_timeline')).toContain('has no analysis of "web" yet');
    });
  });

  it('reads and decides, and does not administer: that takes a key made for it', async () => {
    const offered = () => connected(async (client) => (await client.listTools()).tools.map((t) => t.name));
    const administers = ['get_audit_events', 'list_webhooks', 'manage_webhook', 'register_webhook'];
    const its = await offered();
    expect(its).toContain('decide_opportunities');
    expect(its.filter((name) => administers.includes(name))).toEqual([]);
    vi.stubEnv('RECURRSIVE_API_KEY', 'rk_its_own');
    expect((await offered()).filter((name) => administers.includes(name)).sort()).toEqual(administers);
    vi.stubEnv('RECURRSIVE_API_KEY', undefined);
  });

  it('says when the sign-in is over, and when what is kept of it cannot be read', async () => {
    await endAgentsOf(person);
    await connected(async (client) => {
      expect(await call(client, 'list_projects')).toContain('The sign-in kept on this computer is over: the person runs `recurrsive login` in a terminal again.');
      writeFileSync(userConfigPath(), '{ "token": "sec');
      expect(await call(client, 'list_projects')).toMatch(/cannot be read .*Correct it, or delete it and sign in again/);
    });
  });
});
