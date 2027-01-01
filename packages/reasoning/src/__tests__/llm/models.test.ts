/**
 * Whose model is asked, and with what: the list a provider gives proves the
 * key and names the models that answer in words; what it refuses is said for
 * whoever typed it. Each provider is a real server on this machine that
 * answers as its documentation says.
 */

import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRODUCT } from '#core';
import { choiceHere, choiceInEnvironment, forgetChoice, keepChoice, modelOf, modelsOf, PROVIDERS, usualOf, type NoModelsError } from '../../llm/index.js';

interface Said { path: string; headers: IncomingMessage['headers']; body: Record<string, unknown> | null }
let server: Server;
let address: string;
let asked: Said[];
let answer: (said: Said) => { status?: number; body: unknown };

beforeEach(async () => {
  asked = [];
  server = createServer((req, res) => {
    let text = '';
    req.on('data', (d) => { text += d; });
    req.on('end', () => {
      const said = { path: req.url ?? '', headers: req.headers, body: text ? JSON.parse(text) as Record<string, unknown> : null };
      asked.push(said);
      const { status = 200, body } = answer(said);
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    });
  });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise((done) => { server.close(done); });
});

const refusal = (asking: Promise<unknown>): Promise<NoModelsError> => asking.then(() => { throw new Error('it was answered'); }, (err: NoModelsError) => err);

describe('the models a key opens', () => {
  it('of Anthropic, by the names people know, with the usual one among them', async () => {
    answer = () => ({ body: { data: [{ type: 'model', id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', created_at: '2026-10-01T00:00:00Z' }, { type: 'model', id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', created_at: '2026-10-01T00:00:00Z' }], has_more: false, first_id: 'a', last_id: 'b' } });
    const listed = await modelsOf({ provider: 'anthropic', key: 'a-key-of-theirs', baseUrl: address });
    expect(listed).toEqual([{ id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' }, { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' }]);
    expect(usualOf('anthropic', listed)).toBe('claude-opus-5-5');
    expect(asked[0]!.headers['authorization']).toBe('Bearer a-key-of-theirs');
  });

  it('of whoever speaks OpenAI\'s protocol, without those that answer nothing in words', async () => {
    answer = () => ({ body: { data: ['text-embedding-3-large', 'whisper-1', 'gpt-4o-mini-tts', 'dall-e-3', 'gpt-5.5', 'models/gemini-3-pro', 'omni-moderation-latest'].map((id) => ({ id })) } });
    expect((await modelsOf({ provider: 'compatible', key: 'a-key-of-theirs', baseUrl: `${address}/v1/` })).map((m) => m.id)).toEqual(['gemini-3-pro', 'gpt-5.5']);
    expect(asked[0]).toMatchObject({ path: '/v1/models', headers: { authorization: 'Bearer a-key-of-theirs' } });
  });

  it('of a maker of many, only those that answer at once and can look things up, and none taken for the person but the one measured', async () => {
    const all = [{ id: 'aion/aion-3', name: 'Aion 3', supported_parameters: ['tools'] }, { id: 'anthropic/claude-opus-5.5', name: 'Claude Opus 5.5', supported_parameters: ['tools', 'max_tokens'] }, { id: 'anthropic/claude-opus-5.5:batch', name: 'Claude Opus 5.5 (batch)', supported_parameters: ['tools'] }, { id: 'old/model', name: 'Old', supported_parameters: ['max_tokens'] }];
    answer = ({ path }) => ({ body: path === '/key' ? { data: {} } : { data: all } });
    const listed = await modelsOf({ provider: 'openrouter', key: 'a-key-of-theirs', baseUrl: address });
    expect(listed.map((m) => m.id)).toEqual(['aion/aion-3', 'anthropic/claude-opus-5.5']);
    expect(usualOf('openrouter', listed)).toBe('anthropic/claude-opus-5.5');
    expect(usualOf('google', listed)).toBeNull();
    expect(usualOf('ollama', listed.slice(0, 1))).toBe('aion/aion-3');
  });

  it('are none for a key that is not taken, and it says whose', async () => {
    answer = () => ({ status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
    expect(await refusal(modelsOf({ provider: 'anthropic', key: 'wrong-key', baseUrl: address }))).toMatchObject({ reason: 'key', message: 'Anthropic does not take this key. Copy it again, whole.' });
    expect(await refusal(modelsOf({ provider: 'openai', key: 'wrong-key', baseUrl: address }))).toMatchObject({ reason: 'key' });
  });

  it('are asked for only once OpenRouter took the key, which lists its models to anyone', async () => {
    answer = ({ path }) => (path === '/key' ? { status: 401, body: {} } : { body: { data: [{ id: 'any/model' }] } });
    expect(await refusal(modelsOf({ provider: 'openrouter', key: 'wrong-key', baseUrl: address }))).toMatchObject({ reason: 'key' });
    expect(asked.map((a) => a.path)).toEqual(['/key']);
  });

  it('say what to do where nothing answers, where what answers is no such API, and where there is none yet', async () => {
    expect((await refusal(modelsOf({ provider: 'ollama', baseUrl: 'http://127.0.0.1:9/v1' }))).message).toBe('Nothing answers at http://127.0.0.1:9/v1. Start Ollama on this computer, then try again.');
    answer = () => ({ body: { hello: 'there' } });
    expect((await refusal(modelsOf({ provider: 'compatible', baseUrl: address }))).message).toContain('does not answer with a list of models');
    answer = () => ({ body: { data: [] } });
    expect((await refusal(modelsOf({ provider: 'ollama', baseUrl: address }))).message).toContain('ollama pull');
    expect((await refusal(modelsOf({ provider: 'compatible' }))).reason).toBe('address');
  });
});

describe('a model that does not take one of our settings', () => {
  it('is asked again at once without it, and not sent it a second time', async () => {
    answer = ({ body }) => {
      const no = (param: string, code: string) => ({ status: 400, body: { error: { message: `Unsupported: '${param}'`, type: 'invalid_request_error', param, code } } });
      if ('max_tokens' in body!) return no('max_tokens', 'unsupported_parameter');
      if ('temperature' in body!) return no('temperature', 'unsupported_value');
      return { body: { id: 'x', object: 'chat.completion', created: 0, model: 'gpt-5.5', choices: [{ index: 0, message: { role: 'assistant', content: 'yes' }, finish_reason: 'stop' }] } };
    };
    const { adapter } = modelOf({ provider: 'openai', model: 'gpt-5.5', key: 'a-key-of-theirs', baseUrl: address });
    expect((await adapter.chat([{ role: 'user', content: 'There?' }], { max_tokens: 50 })).content).toBe('yes');
    expect(asked).toHaveLength(3);
    expect(asked[2]!.body).toMatchObject({ model: 'gpt-5.5', max_completion_tokens: 50 });
    await adapter.chat([{ role: 'user', content: 'Still?' }]);
    expect(asked).toHaveLength(4);
  });
});

describe('the model of a computer', () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'model-'));
    vi.stubEnv(PRODUCT.setting('CONFIG_DIR'), home);
    for (const name of ['LLM_API_KEY', 'LLM_PROVIDER', 'LLM_MODEL', 'LLM_BASE_URL']) vi.stubEnv(PRODUCT.setting(name), undefined);
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  it('is the one its person chose, kept for them alone, until the environment names another', async () => {
    expect(await choiceHere()).toBeNull();
    await keepChoice({ provider: 'openai', model: 'gpt-5.5', key: 'theirs-alone' });
    if (process.platform !== 'win32') expect(statSync(join(home, 'model.json')).mode & 0o077).toBe(0);
    expect(await choiceHere()).toEqual({ from: 'saved', choice: { provider: 'openai', model: 'gpt-5.5', key: 'theirs-alone' } });
    vi.stubEnv(PRODUCT.setting('LLM_API_KEY'), 'of-this-command');
    expect(await choiceHere()).toMatchObject({ from: 'environment', choice: { provider: 'anthropic', key: 'of-this-command' } });
    vi.stubEnv(PRODUCT.setting('LLM_API_KEY'), undefined);
    await forgetChoice();
    expect(await choiceHere()).toBeNull();
  });

  it('may be named in the environment without a key where it runs on the computer itself', () => {
    expect(choiceInEnvironment({ [PRODUCT.setting('LLM_PROVIDER')]: 'ollama', [PRODUCT.setting('LLM_MODEL')]: 'qwen3-coder' })).toMatchObject({ provider: 'ollama', model: 'qwen3-coder' });
    expect(choiceInEnvironment({ [PRODUCT.setting('LLM_PROVIDER')]: 'openai' })).toBeNull();
  });
});

it('every provider that is offered says where its key is from, or needs none', () => {
  for (const p of PROVIDERS.filter((one) => !one.isUnlisted && one.id !== 'compatible')) expect(Boolean(p.keysAt) !== Boolean(p.isLocal), p.id).toBe(true);
});
