/**
 * `login` / `logout` / `whoami` against a loopback fake API that
 * returns the real server's shapes ({ data: { token, user } }, 204 logout…).
 */

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readUserConfig, writeUserConfig, userConfigPath } from '#client';
import { startFakeApi, unusedPort, type FakeApi } from '../helpers/fake-api.js';
import { runCli } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const ENV_KEYS = [PRODUCT.setting('API_URL'), PRODUCT.setting('API_KEY'), PRODUCT.setting('API_TOKEN'), PRODUCT.setting('CONFIG_DIR')];
let saved: Record<string, string | undefined>;
let api: FakeApi;
let home: string;

function withStdin(text: string): void {
  vi.spyOn(process, 'stdin', 'get').mockReturnValue(Readable.from([text]) as unknown as typeof process.stdin);
}

beforeAll(async () => {
  api = await startFakeApi();
});
afterAll(async () => {
  await api.close();
});

beforeEach(async () => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  home = await mkdtemp(join(tmpdir(), 'home-'));
  process.env[PRODUCT.setting('CONFIG_DIR')] = join(home, PRODUCT.folder);
  api.requests.length = 0;
  api.routes.clear();
  api.on('POST /api/v1/auth/login', (req) => {
    const { username, password } = req.body as { username: string; password: string };
    return username === 'admin' && password === 'admin'
      ? { body: { data: { token: 'tok-123', user: { id: 'user-admin', username: 'admin', role: 'admin', displayName: 'Admin User' } } } }
      : { status: 401, body: { error: 'Unauthorized', message: 'Invalid username or password' } };
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  await rm(home, { recursive: true, force: true });
});

describe('login', () => {
  it('on a server that has no dashboard, takes a password and says that it works an hour', async () => {
    api.on('GET /.well-known/oauth-authorization-server', { status: 404, body: { error: 'Not Found', message: 'Nobody can be asked here' } });
    api.on('GET /api/v1/auth/me', { body: { data: { id: 'user-admin', username: 'admin', role: 'admin' } } });
    withStdin('admin\n');
    const { output, exitCode } = await runCli(home, 'login', api.url, '-u', 'admin', '--password-stdin');

    expect(exitCode).toBe(0);
    expect(output).toContain('Signed in as admin (admin)');
    expect(output).toContain('for an hour');
    expect(api.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/auth/login', body: { username: 'admin', password: 'admin' } });
    expect(api.requests[0]!.headers['authorization']).toBeUndefined();
    expect(readUserConfig()).toEqual({ server: api.url, token: 'tok-123', username: 'admin' });
    expect((await stat(userConfigPath())).mode & 0o777).toBe(0o600);
  });

  it('reports the server message on bad credentials and saves nothing', async () => {
    withStdin('wrong\n');
    const { output, exitCode } = await runCli(home, 'login', api.url, '-u', 'admin', '--password-stdin');

    expect(exitCode).toBe(1);
    expect(output).toMatch(/Not signed in: .*Invalid username or password/);
    expect(readUserConfig().token).toBeUndefined();
  });

  it('reports an unreachable server', async () => {
    const server = `http://127.0.0.1:${await unusedPort()}`;
    const { output, exitCode } = await runCli(home, 'login', server);
    expect(exitCode).toBe(1);
    expect(output).toContain(`Could not reach the ${PRODUCT.name} server at ${server}`);
  });

  it('is not sent elsewhere by a server that answers for another address', async () => {
    api.on('GET /.well-known/oauth-authorization-server', { body: { issuer: 'https://other.example.test' } });
    const { output, exitCode } = await runCli(home, 'login', api.url);
    expect(exitCode).toBe(1);
    expect(output).toContain(`${PRODUCT.command} login https://other.example.test`);
  });
});

describe('whoami', () => {
  it('shows the user from GET /api/v1/auth/me using the saved token', async () => {
    writeUserConfig({ server: api.url, token: 'tok-123' });
    api.on('GET /api/v1/auth/me', { body: { data: { id: 'user-admin', username: 'admin', role: 'admin', authMethod: 'jwt' } } });

    const { output, exitCode } = await runCli(home, 'whoami');

    expect(exitCode).toBe(0);
    expect(api.requests[0]!.headers['authorization']).toBe('Bearer tok-123');
    expect(output).toContain('Signed in as admin');
    expect(output).toContain('Role:        admin');
  });

  it('uses API_KEY and API_URL when set', async () => {
    process.env[PRODUCT.setting('API_URL')] = api.url;
    process.env[PRODUCT.setting('API_KEY')] = 'rk_abc';
    api.on('GET /api/v1/auth/me', { body: { data: { id: 'user-admin', username: 'admin', role: 'admin', authMethod: 'api-key' } } });

    const { output } = await runCli(home, 'whoami', '--json');

    expect(api.requests[0]!.headers['x-api-key']).toBe('rk_abc');
    expect(JSON.parse(output)).toMatchObject({ username: 'admin', credentials: PRODUCT.setting('API_KEY'), server: api.url });
  });

  it('says the token is invalid when the server answers 401', async () => {
    writeUserConfig({ server: api.url, token: 'expired' });
    api.on('GET /api/v1/auth/me', { status: 401, body: { error: 'Unauthorized', message: 'Session has been revoked' } });

    const { output, exitCode } = await runCli(home, 'whoami');

    expect(exitCode).toBe(1);
    expect(output).toContain('Not authenticated (HTTP 401): Session has been revoked');
  });
});

describe('logout', () => {
  it('revokes the session with POST /api/v1/auth/logout before deleting the token', async () => {
    writeUserConfig({ server: api.url, token: 'tok-123', username: 'admin' });
    let tokenOnDiskDuringRevoke: unknown;
    api.on('POST /api/v1/auth/logout', () => {
      tokenOnDiskDuringRevoke = readUserConfig().token;
      return { status: 204 };
    });

    const { output, exitCode } = await runCli(home, 'logout');

    expect(exitCode).toBe(0);
    expect(api.requests[0]).toMatchObject({ method: 'POST', path: '/api/v1/auth/logout' });
    expect(api.requests[0]!.headers['authorization']).toBe('Bearer tok-123');
    expect(tokenOnDiskDuringRevoke).toBe('tok-123');
    expect(readUserConfig()).toEqual({ server: api.url, username: 'admin' });
    expect(output).toContain(`Signed out of ${api.url}.`);
  });

  it('keeps the token when the server cannot be reached, unless --force', async () => {
    const server = `http://127.0.0.1:${await unusedPort()}`;
    writeUserConfig({ server, token: 'tok-123' });

    const kept = await runCli(home, 'logout');
    expect(kept.exitCode).toBe(1);
    expect(readUserConfig().token).toBe('tok-123');

    const forced = await runCli(home, 'logout', '--force');
    expect(forced.exitCode).toBe(0);
    expect(readUserConfig().token).toBeUndefined();
  });

  it('deletes the token when the server says the session is already invalid', async () => {
    writeUserConfig({ server: api.url, token: 'stale' });
    api.on('POST /api/v1/auth/logout', { status: 401, body: { error: 'Unauthorized', message: 'Session has been revoked' } });

    const { exitCode } = await runCli(home, 'logout');

    expect(exitCode).toBe(0);
    expect(readUserConfig().token).toBeUndefined();
  });

  it('does nothing when not logged in', async () => {
    const { output } = await runCli(home, 'logout');
    expect(output).toContain('Not signed in');
    expect(api.requests).toHaveLength(0);
  });
});
