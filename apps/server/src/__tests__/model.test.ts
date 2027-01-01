/**
 * The language model a server asks, chosen by an admin in the dashboard: the
 * provider proves the key before it is kept, no answer and no log holds it,
 * and what whoever runs the server set stands before it. The provider is a
 * real server on this machine.
 */

import { createServer as createHttp, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { PRODUCT } from '#core';
import { createServer } from '../index.js';
import { serverModel } from '../model.js';
import { store } from '../store.js';
import { signIn } from './helpers/sign-in.js';

const KEY = 'a-key-that-works';
const { headers: admin } = await signIn('admin', 'model-admin');
const { headers: analyst } = await signIn('analyst', 'model-analyst');
let app: FastifyInstance;
let provider: Server;
let base = '';

const ask = (method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, payload?: object, headers = admin) => app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
const mine = (more = {}) => ({ provider: 'compatible', base_url: base, key: KEY, ...more });

beforeAll(async () => {
  provider = createHttp((req, res) => {
    const taken = req.headers.authorization === `Bearer ${KEY}`;
    res.writeHead(taken ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify(taken ? { data: [{ id: 'small' }, { id: 'large' }] } : { error: { message: 'no' } }));
  });
  await new Promise<void>((done) => { provider.listen(0, '127.0.0.1', done); });
  base = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`;
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});
beforeEach(() => {
  for (const name of ['LLM_API_KEY', 'LLM_PROVIDER', 'LLM_MODEL', 'LLM_BASE_URL']) vi.stubEnv(PRODUCT.setting(name), undefined);
  // Whoever runs this server said that the provider's address, which is no public one, may be asked
  vi.stubEnv('OUTBOUND_ALLOWED_HOSTS', '127.0.0.1');
  vi.stubEnv('OUTBOUND_ALLOW_HTTP', '1');
});
afterEach(async () => {
  await ask('DELETE', '/api/v1/model');
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await app.close();
  await new Promise((done) => { provider.close(done); });
});

describe('choosing a model', () => {
  it('lists what the key opens, keeps the one chosen, and asks it from then on', async () => {
    expect((await ask('GET', '/api/v1/ask')).json().data).toMatchObject({ answers: false, not: 'NO_MODEL', model: null });
    expect((await ask('POST', '/api/v1/model/offers', mine())).json().data).toEqual({ models: [{ id: 'large', name: 'large' }, { id: 'small', name: 'small' }], usual: null });
    expect(await serverModel()).toBeNull();

    const chosen = await ask('PUT', '/api/v1/model', mine({ model: 'small' }));
    expect(chosen.statusCode, chosen.body).toBe(200);
    expect(chosen.json().data).toMatchObject({ name: 'small', from: 'saved', saved_by: 'model-admin', has_key: true });
    expect((await serverModel())?.model).toBe('small');
    expect((await ask('GET', '/api/v1/ask')).json().data).toMatchObject({ answers: true, not: null, model: { name: 'small' } });
    expect((await ask('GET', '/api/v1/config')).json().data.reasoning).toMatchObject({ configured: true, provider: 'compatible' });
  });

  it('changes the model without the key again, and asks for it where it would go elsewhere', async () => {
    await ask('PUT', '/api/v1/model', mine({ model: 'small' }));
    expect((await ask('PUT', '/api/v1/model', { provider: 'compatible', base_url: base, model: 'large' })).json().data.name).toBe('large');
    // The key saved for one address is never sent to another
    const elsewhere = await ask('POST', '/api/v1/model/offers', { provider: 'compatible', base_url: `${base}/other` });
    expect(elsewhere.statusCode).toBe(422);
  });

  it('keeps the key encrypted, and says it in no answer', async () => {
    await ask('PUT', '/api/v1/model', mine({ model: 'small' }));
    expect(JSON.stringify(await store.get('model', 'chosen'))).not.toContain(KEY);
    for (const url of ['/api/v1/model', '/api/v1/config', '/api/v1/ask', '/api/v1/audit?limit=50']) expect((await ask('GET', url)).body, url).not.toContain(KEY);
  });

  it('refuses a key that is not taken, a model there is not, and keeps nothing of either', async () => {
    const wrong = await ask('PUT', '/api/v1/model', mine({ key: 'another-key', model: 'small' }));
    expect([wrong.statusCode, wrong.json().code]).toEqual([422, 'MODEL_KEY']);
    const unknown = await ask('PUT', '/api/v1/model', mine({ model: 'gone' }));
    expect([unknown.statusCode, unknown.json().code]).toEqual([422, 'MODEL_UNKNOWN']);
    expect((await ask('GET', '/api/v1/model')).json().data.in_use).toBeNull();
  });

  it('is an admin\'s: nobody else reads or changes it', async () => {
    expect((await ask('GET', '/api/v1/model', undefined, analyst)).statusCode).toBe(403);
    expect((await ask('POST', '/api/v1/model/offers', mine(), analyst)).statusCode).toBe(403);
    expect((await ask('PUT', '/api/v1/model', mine({ model: 'small' }), analyst)).statusCode).toBe(403);
  });
});

describe('what an admin may not do from a page', () => {
  it('have the server ask an address of its own network', async () => {
    vi.stubEnv('OUTBOUND_ALLOWED_HOSTS', undefined);
    const asked = await ask('POST', '/api/v1/model/offers', mine());
    expect([asked.statusCode, asked.json().code]).toEqual([422, 'MODEL_ADDRESS']);
    expect((await ask('GET', '/api/v1/model')).json().data.providers.map((p: { id: string }) => p.id)).not.toContain('ollama');
  });

  it('change what whoever runs the server set', async () => {
    vi.stubEnv(PRODUCT.setting('LLM_API_KEY'), 'the-operators');
    expect((await ask('GET', '/api/v1/model')).json().data.in_use).toMatchObject({ from: 'environment', provider: { id: 'anthropic' } });
    for (const answer of [await ask('PUT', '/api/v1/model', mine({ model: 'small' })), await ask('DELETE', '/api/v1/model')]) expect([answer.statusCode, answer.json().code]).toEqual([409, 'SET_BY_ENVIRONMENT']);
  });
});

it('on a person\'s own computer it is the one their terminal asks, and may run there', async () => {
  const home = mkdtempSync(join(tmpdir(), 'model-home-'));
  vi.stubEnv(PRODUCT.setting('CONFIG_DIR'), home);
  vi.stubEnv(PRODUCT.setting('PERSONAL'), '1');
  vi.stubEnv('OUTBOUND_ALLOWED_HOSTS', undefined);
  const { choiceHere } = await import('#reasoning');
  expect((await ask('GET', '/api/v1/model')).json().data.providers.map((p: { id: string }) => p.id)).toContain('ollama');
  expect((await ask('PUT', '/api/v1/model', mine({ model: 'large' }))).statusCode).toBe(200);
  expect(await choiceHere()).toEqual({ from: 'saved', choice: { provider: 'compatible', baseUrl: base, key: KEY, model: 'large' } });
  expect(await store.get('model', 'chosen')).toBeNull();
  await ask('DELETE', '/api/v1/model');
  rmSync(home, { recursive: true, force: true });
});
