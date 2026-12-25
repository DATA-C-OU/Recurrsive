/**
 * Tests for the CLI's HTTP client (src/config.ts) against a loopback fake API:
 * envelope unwrapping, error reporting, credential precedence and the
 * user config file.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile, stat, mkdir } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  apiGet,
  apiGetEnvelope,
  apiPost,
  apiDelete,
  ApiError,
  ApiConnectionError,
  REQUEST_TIMEOUT_MS,
  describeApiError,
  resolveAuth,
  resolveServerUrl,
  keepLogin,
  writeUserConfig,
  readUserConfig,
  userConfigPath,
  DEFAULT_SERVER_URL,
} from '../config.js';
import { startFakeApi, unusedPort, type FakeApi } from './helpers/fake-api.js';

const ENV_KEYS = ['RECURRSIVE_PROJECT', 'RECURRSIVE_API_URL', 'RECURRSIVE_API_KEY', 'RECURRSIVE_API_TOKEN', 'RECURRSIVE_CONFIG_DIR'];
let saved: Record<string, string | undefined>;
let api: FakeApi;
let home: string;

beforeAll(async () => {
  api = await startFakeApi();
});
afterAll(async () => {
  await api.close();
});

beforeEach(async () => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  home = await mkdtemp(join(tmpdir(), 'recurrsive-home-'));
  process.env['RECURRSIVE_CONFIG_DIR'] = join(home, '.recurrsive');
  process.env['RECURRSIVE_API_URL'] = api.url;
  api.requests.length = 0;
  api.routes.clear();
});

afterEach(async () => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  await rm(home, { recursive: true, force: true });
});

describe('response envelope', () => {
  it('returns the unwrapped data of a { data } envelope', async () => {
    api.on('GET /api/v1/projects', { body: { data: [{ id: 'p1' }], total: 1 } });
    await expect(apiGet('/api/v1/projects')).resolves.toEqual([{ id: 'p1' }]);
  });

  it('exposes the envelope metadata separately', async () => {
    api.on('GET /api/v1/audit', { body: { data: [{ id: 'e1' }], total: 22, limit: 1, offset: 0 } });
    await expect(apiGetEnvelope('/api/v1/audit')).resolves.toEqual({ data: [{ id: 'e1' }], meta: { total: 22, limit: 1, offset: 0 } });
  });

  it('passes through un-enveloped bodies (e.g. POST /analyze)', async () => {
    api.on('POST /api/v1/analyze', { status: 202, body: { status: 'started', project: { id: 'p1' } } });
    await expect(apiPost('/api/v1/analyze', { gitUrl: 'https://example.com/a.git' })).resolves.toMatchObject({ status: 'started' });
    expect(api.requests[0]!.body).toEqual({ gitUrl: 'https://example.com/a.git' });
    expect(api.requests[0]!.headers['content-type']).toBe('application/json');
  });

  it('returns undefined for 204 No Content', async () => {
    api.on('DELETE /api/v1/secrets/s1', { status: 204 });
    await expect(apiDelete('/api/v1/secrets/s1')).resolves.toBeUndefined();
  });
});

describe('errors', () => {
  it('throws ApiError with the HTTP status and the server message', async () => {
    api.on('GET /api/v1/secrets', { status: 403, body: { error: 'Forbidden', message: 'This action requires the admin role' } });
    const err = await apiGet('/api/v1/secrets').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(403);
    expect((err as ApiError).serverMessage).toBe('This action requires the admin role');
    expect(describeApiError(err)).toBe('Permission denied (HTTP 403): This action requires the admin role.');
  });

  it('keeps what a server that does not answer JSON said (a proxy\'s page), and the status text as the error', async () => {
    api.on('GET /api/v1/projects', { status: 502, body: 'upstream connect error', contentType: 'text/html' });
    const err = await apiGet('/api/v1/projects').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(502);
    expect((err as ApiError).serverMessage).toBe('upstream connect error');
    expect((err as ApiError).serverError).toBe('Bad Gateway');
  });

  it('reads the code a refusal carries, and ignores fields that are not text', async () => {
    api.on('GET /api/v1/projects', { status: 400, body: { error: 'Bad Request', message: 42, code: 'PROJECT_REQUIRED' } });
    const err = await apiGet('/api/v1/projects').catch((e: unknown) => e);
    expect((err as ApiError).serverCode).toBe('PROJECT_REQUIRED');
    expect((err as ApiError).serverMessage).toBe('');
    expect((err as ApiError).serverError).toBe('Bad Request');
  });

  it('explains 401 with how to authenticate', async () => {
    api.on('GET /api/v1/projects', { status: 401, body: { error: 'Unauthorized', message: 'Valid authentication required' } });
    const msg = describeApiError(await apiGet('/api/v1/projects').catch((e: unknown) => e));
    expect(msg).toContain('HTTP 401');
    expect(msg).toContain('Valid authentication required');
    expect(msg).toContain('recurrsive login');
    expect(msg).toContain('RECURRSIVE_API_KEY');
  });

  it('says how to name the project when the server has several', async () => {
    api.on('GET /api/v1/findings', { status: 400, body: { error: 'Bad Request', message: 'This server has 2 projects (api, web): name the one to read with ?project=<slug>.', code: 'PROJECT_REQUIRED' } });
    const err = await apiGet('/api/v1/findings').catch((e: unknown) => e);
    expect((err as ApiError).serverCode).toBe('PROJECT_REQUIRED');
    expect(describeApiError(err)).toBe('This server has 2 projects (api, web): name the one to read with ?project=<slug>. Name it with --project <slug> or RECURRSIVE_PROJECT (`recurrsive projects list` lists them).');
  });

  it('reports 404 for endpoints that do not exist', async () => {
    const msg = describeApiError(await apiGet('/api/v1/plugins/installed').catch((e: unknown) => e));
    expect(msg).toBe('Not found (HTTP 404): The requested endpoint does not exist.');
  });

  it('throws ApiConnectionError naming the server when nothing listens', async () => {
    process.env['RECURRSIVE_API_URL'] = `http://127.0.0.1:${await unusedPort()}`;
    const err = await apiGet('/api/v1/projects').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiConnectionError);
    expect(describeApiError(err)).toContain(process.env['RECURRSIVE_API_URL']);
  });

  it('gives up on a server that takes the request and never answers, and says how long it waited', async () => {
    api.on('GET /api/v1/projects', { stall: 'at once' });
    const started = Date.now();
    const err = await apiGet('/api/v1/projects', { timeoutMs: 200 }).catch((e: unknown) => e);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(err).toBeInstanceOf(ApiConnectionError);
    expect(describeApiError(err)).toBe(`Could not reach the Recurrsive server at ${api.url}: no complete answer within 0.2 seconds. It is reachable but slow, or busy; try again.`);
  });

  it('gives up on a server that sends its headers and then stalls: the wait covers the whole answer', async () => {
    api.on('GET /api/v1/projects', { stall: 'after headers' });
    const err = await apiGet('/api/v1/projects', { timeoutMs: 200 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiConnectionError);
    expect(describeApiError(err)).toContain('no complete answer within 0.2 seconds');
  });

  it('waits thirty seconds unless told otherwise, as the MCP client does', () => {
    expect(REQUEST_TIMEOUT_MS).toBe(30_000);
  });
});

describe('credentials', () => {
  it('sends RECURRSIVE_API_KEY as X-API-Key (and no bearer token)', async () => {
    process.env['RECURRSIVE_API_KEY'] = 'rk_test';
    writeUserConfig({ server: api.url, token: 'saved-token' });
    api.on('GET /api/v1/auth/me', { body: { data: { id: 'u' } } });
    await apiGet('/api/v1/auth/me');
    expect(api.requests[0]!.headers['x-api-key']).toBe('rk_test');
    expect(api.requests[0]!.headers['authorization']).toBeUndefined();
  });

  it('sends RECURRSIVE_API_TOKEN as a bearer token', async () => {
    process.env['RECURRSIVE_API_TOKEN'] = 'env-token';
    api.on('GET /api/v1/auth/me', { body: { data: { id: 'u' } } });
    await apiGet('/api/v1/auth/me');
    expect(api.requests[0]!.headers['authorization']).toBe('Bearer env-token');
  });

  it('sends the saved login token to the server that issued it', async () => {
    writeUserConfig({ server: `${api.url}/`, token: 'saved-token' });
    api.on('GET /api/v1/auth/me', { body: { data: { id: 'u' } } });
    await apiGet('/api/v1/auth/me');
    expect(api.requests[0]!.headers['authorization']).toBe('Bearer saved-token');
  });

  it('never sends the saved token to a different server', () => {
    writeUserConfig({ server: 'https://recurrsive.internal', token: 'saved-token' });
    expect(resolveAuth(api.url)).toEqual({ headers: {}, source: 'none' });
  });

  it('can skip credentials (login)', async () => {
    process.env['RECURRSIVE_API_KEY'] = 'rk_test';
    api.on('POST /api/v1/auth/login', { body: { data: { token: 't' } } });
    await apiPost('/api/v1/auth/login', { username: 'a', password: 'b' }, { auth: false });
    expect(api.requests[0]!.headers['x-api-key']).toBeUndefined();
  });
});

describe('server URL and config file', () => {
  it('resolves --server, then RECURRSIVE_API_URL, then the saved server, then the default', () => {
    writeUserConfig({ server: 'http://saved:1/' });
    expect(resolveServerUrl('http://flag:2/')).toBe('http://flag:2');
    expect(resolveServerUrl()).toBe(api.url);
    delete process.env['RECURRSIVE_API_URL'];
    expect(resolveServerUrl()).toBe('http://saved:1');
    writeUserConfig({});
    expect(resolveServerUrl()).toBe(DEFAULT_SERVER_URL);
  });

  it('is never taken for empty when it cannot be read: what is saved next would erase it', () => {
    writeUserConfig({ token: 'secret' });
    writeFileSync(userConfigPath(), '{ "token": "sec');
    expect(() => readUserConfig()).toThrow(/cannot be read .*Correct it, or delete it and sign in again/);
    expect(() => keepLogin({ server: api.url, token: 'new' })).toThrow(/cannot be read/);
    expect(readFileSync(userConfigPath(), 'utf8')).toBe('{ "token": "sec');
  });

  it('writes the config with mode 0600, also when the file already existed', async () => {
    await mkdir(join(home, '.recurrsive'), { recursive: true });
    await writeFile(userConfigPath(), '{}', { mode: 0o644 });
    writeUserConfig({ token: 'secret' });
    expect((await stat(userConfigPath())).mode & 0o777).toBe(0o600);
    expect(readUserConfig()).toEqual({ token: 'secret' });
  });
});

describe('project selection', () => {
  it('sends RECURRSIVE_PROJECT (set by --project) as ?project= on API calls', async () => {
    api.on('GET /api/v1/opportunities', { status: 200, body: { data: [], total: 0 } });
    process.env['RECURRSIVE_PROJECT'] = 'web app';
    await apiGet('/api/v1/opportunities?limit=5');
    expect(api.requests.at(-1)?.query).toBe('limit=5&project=web%20app');
    delete process.env['RECURRSIVE_PROJECT'];
    await apiGet('/api/v1/opportunities');
    expect(api.requests.at(-1)?.query).toBe('');
  });
});
