/**
 * The Anthropic adapter through the real SDK against a local HTTP server that
 * answers like the Messages API (only the network is replaced): what is sent,
 * and how answers, refusals, truncation and errors come back.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ReasoningError } from '@recurrsive/core';
import { AnthropicAdapter, DEFAULT_ANTHROPIC_MODEL } from '../../llm/anthropic-adapter.js';

interface Seen { body: Record<string, unknown>; headers: IncomingHttpHeaders; url: string }
let server: Server;
let baseUrl = '';
let seen: Seen[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: {} };

function message(over: Record<string, unknown> = {}) {
  return {
    id: 'msg_1', type: 'message', role: 'assistant', model: DEFAULT_ANTHROPIC_MODEL,
    content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: '{"ok":' }, { type: 'text', text: 'true}' }],
    stop_reason: 'end_turn', stop_sequence: null,
    usage: { input_tokens: 120, output_tokens: 30 },
    ...over,
  };
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      seen.push({ body: JSON.parse(raw || '{}') as Record<string, unknown>, headers: req.headers, url: req.url ?? '' });
      res.writeHead(reply.status, { 'content-type': 'application/json' }).end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

beforeEach(() => {
  seen = [];
  reply = { status: 200, body: message() };
});

const adapter = (model?: string) => new AnthropicAdapter({ apiKey: 'test-key', baseUrl, ...(model ? { model } : {}), maxRetries: 0 });

describe('AnthropicAdapter', () => {
  it('sends the current API shape: default model, effort, structured output, fallbacks, no sampling parameters', async () => {
    const schema = { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' } } };
    const out = await adapter().chatJSON<{ ok: boolean }>([
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Is it ok?' },
    ], schema);
    expect(out).toEqual({ ok: true });

    const { body, headers, url } = seen[0]!;
    expect(url).toBe('/v1/messages');
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      system: 'Be brief.',
      messages: [{ role: 'user', content: 'Is it ok?' }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      fallbacks: 'default',
    });
    expect(body).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('top_p');
    expect(headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(headers['authorization']).toBe('Bearer test-key');
  });

  it('returns the text, usage and the model that served the answer', async () => {
    reply = { status: 200, body: message({ model: 'claude-opus-4-8' }) };
    const res = await adapter().chat([{ role: 'user', content: 'hi' }], { effort: 'low', max_tokens: 2000 });
    expect(res).toEqual({ content: '{"ok":true}', usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 }, model: 'claude-opus-4-8', finish_reason: 'end_turn' });
    expect(seen[0]!.body).toMatchObject({ max_tokens: 2000, output_config: { effort: 'low' } });
  });

  it('does not ask for fallbacks on a model without them', async () => {
    await adapter('claude-haiku-5-5').chat([{ role: 'user', content: 'hi' }]);
    expect(seen[0]!.body).not.toHaveProperty('fallbacks');
    expect(seen[0]!.headers['anthropic-beta'] ?? '').not.toContain('server-side-fallback');
  });

  it('a declined request is an error that names its category, never an empty answer', async () => {
    reply = { status: 200, body: message({ content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber', explanation: null } }) };
    await expect(adapter().chat([{ role: 'user', content: 'x' }])).rejects.toMatchObject({ code: 'LLM_REFUSED', message: expect.stringContaining('cyber') });
  });

  it('an answer cut off by max_tokens is an error, never a partial answer', async () => {
    reply = { status: 200, body: message({ stop_reason: 'max_tokens' }) };
    await expect(adapter().chat([{ role: 'user', content: 'x' }], { max_tokens: 100 })).rejects.toMatchObject({ code: 'LLM_TRUNCATED' });
  });

  it('maps the API errors to codes a caller can act on', async () => {
    const error = (status: number, type: string) => ({ status, body: { type: 'error', error: { type, message: `${type} happened` } } });
    for (const [status, type, code] of [
      [401, 'authentication_error', 'LLM_AUTH_ERROR'],
      [400, 'invalid_request_error', 'LLM_BAD_REQUEST'],
      [429, 'rate_limit_error', 'LLM_RATE_LIMITED'],
      [529, 'overloaded_error', 'LLM_API_ERROR'],
    ] as const) {
      reply = error(status, type);
      const err = await adapter().chat([{ role: 'user', content: 'x' }]).catch((e: unknown) => e);
      expect(err, String(status)).toBeInstanceOf(ReasoningError);
      expect((err as ReasoningError).code, String(status)).toBe(code);
    }
  });

  it('an unreachable API is a network error', async () => {
    const offline = new AnthropicAdapter({ apiKey: 'k', baseUrl: 'http://127.0.0.1:9', maxRetries: 0 });
    await expect(offline.chat([{ role: 'user', content: 'x' }])).rejects.toMatchObject({ code: 'LLM_NETWORK_ERROR' });
  });
});
