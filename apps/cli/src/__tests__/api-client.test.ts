/**
 * What a refusal means to somebody at a terminal (src/config.ts), over a
 * loopback fake API. How a server is asked is tested in `client`.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apiGet, ApiError, ApiConnectionError, describeApiError } from '../config.js';
import { startFakeApi, unusedPort, type FakeApi } from './helpers/fake-api.js';
import { PRODUCT } from '#core';

let api: FakeApi;
let home: string;

beforeAll(async () => {
  api = await startFakeApi();
});
afterAll(async () => {
  await api.close();
});

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'home-'));
  for (const name of [PRODUCT.setting('PROJECT'), PRODUCT.setting('API_KEY'), PRODUCT.setting('API_TOKEN')]) vi.stubEnv(name, undefined);
  vi.stubEnv(PRODUCT.setting('CONFIG_DIR'), join(home, PRODUCT.folder));
  vi.stubEnv(PRODUCT.setting('API_URL'), api.url);
  api.requests.length = 0;
  api.routes.clear();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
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

  it('explains 401 with how to authenticate', async () => {
    api.on('GET /api/v1/projects', { status: 401, body: { error: 'Unauthorized', message: 'Valid authentication required' } });
    const msg = describeApiError(await apiGet('/api/v1/projects').catch((e: unknown) => e));
    expect(msg).toContain('HTTP 401');
    expect(msg).toContain('Valid authentication required');
    expect(msg).toContain(`${PRODUCT.command} login`);
    expect(msg).toContain(PRODUCT.setting('API_KEY'));
  });

  it('says how to name the project when the server has several', async () => {
    api.on('GET /api/v1/findings', { status: 400, body: { error: 'Bad Request', message: 'This server has 2 projects (api, web): name the one to read with ?project=<slug>.', code: 'PROJECT_REQUIRED' } });
    const err = await apiGet('/api/v1/findings').catch((e: unknown) => e);
    expect((err as ApiError).serverCode).toBe('PROJECT_REQUIRED');
    expect(describeApiError(err)).toBe(`This server has 2 projects (api, web): name the one to read with ?project=<slug>. Name it with --project <slug> or ${PRODUCT.setting('PROJECT')} (\`${PRODUCT.command} projects list\` lists them).`);
  });

  it('reports 404 for endpoints that do not exist', async () => {
    const msg = describeApiError(await apiGet('/api/v1/plugins/installed').catch((e: unknown) => e));
    expect(msg).toBe('Not found (HTTP 404): The requested endpoint does not exist.');
  });

  it('throws ApiConnectionError naming the server when nothing listens', async () => {
    const nobody = `http://127.0.0.1:${await unusedPort()}`;
    vi.stubEnv(PRODUCT.setting('API_URL'), nobody);
    const err = await apiGet('/api/v1/projects').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiConnectionError);
    expect(describeApiError(err)).toContain(nobody);
  });

  it('gives up on a server that takes the request and never answers, and says how long it waited', async () => {
    api.on('GET /api/v1/projects', { stall: 'at once' });
    const started = Date.now();
    const err = await apiGet('/api/v1/projects', { timeoutMs: 200 }).catch((e: unknown) => e);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(err).toBeInstanceOf(ApiConnectionError);
    expect(describeApiError(err)).toBe(`Could not reach the ${PRODUCT.name} server at ${api.url}: no complete answer within 0.2 seconds. It is reachable but slow, or busy; try again.`);
  });

  it('gives up on a server that sends its headers and then stalls: the wait covers the whole answer', async () => {
    api.on('GET /api/v1/projects', { stall: 'after headers' });
    const err = await apiGet('/api/v1/projects', { timeoutMs: 200 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiConnectionError);
    expect(describeApiError(err)).toContain('no complete answer within 0.2 seconds');
  });

});
