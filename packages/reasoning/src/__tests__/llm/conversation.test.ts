/**
 * A conversation with tools through both adapters, against a local HTTP
 * server that streams as each provider does (only the network is replaced):
 * what is sent, how a turn is put together from its pieces, and how one ends
 * that was stopped, cut, declined or refused.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AnthropicAdapter } from '../../llm/anthropic-adapter.js';
import { OpenAIAdapter } from '../../llm/openai-adapter.js';
import type { Converser, Exchange } from '../../llm/conversation.js';

type Json = Record<string, unknown>;
let server: Server;
let url = '';
let sent: Json[] = [];
let reply: (res: ServerResponse) => void = () => undefined;

const events = (list: readonly Json[], named: boolean) => (res: ServerResponse): void => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  // In pieces that break where they like, as a network does
  const whole = list.map((e) => `${named ? `event: ${String(e['type'])}\n` : ''}data: ${JSON.stringify(e)}\n\n`).join('') + (named ? '' : 'data: [DONE]\n\n');
  for (let at = 0; at < whole.length; at += 37) res.write(whole.slice(at, at + 37));
  res.end();
};

/** A turn as the Messages API streams it. */
function messageEvents(blocks: readonly Json[], stop: string, usage: Json = {}, more: Json = {}): Json[] {
  const delta = (b: Json): Json[] => (b['type'] === 'text' ? String(b['text']).match(/.{1,5}/gs)!.map((text) => ({ type: 'text_delta', text }))
    : b['type'] === 'tool_use' ? [{ type: 'input_json_delta', partial_json: JSON.stringify(b['input']) }]
      : b['type'] === 'thinking' ? [{ type: 'signature_delta', signature: b['signature'] }] : []);
  const opened = (b: Json): Json => (b['type'] === 'text' ? { ...b, text: '' } : b['type'] === 'tool_use' ? { ...b, input: {} } : b['type'] === 'thinking' ? { ...b, signature: '' } : b);
  return [
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-served', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1, ...usage } } },
    ...blocks.flatMap((b, index) => [
      { type: 'content_block_start', index, content_block: opened(b) },
      ...delta(b).map((d) => ({ type: 'content_block_delta', index, delta: d })),
      { type: 'content_block_stop', index },
    ]),
    { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null, ...more }, usage: { output_tokens: 20 } },
    { type: 'message_stop' },
  ];
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      sent.push(JSON.parse(raw) as Json);
      reply(res);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => {
  server.closeAllConnections();
  server.close(() => r());
}));
beforeEach(() => {
  sent = [];
});

const claude = (model = 'claude-opus-5-5'): Converser => new AnthropicAdapter({ apiKey: 'k', baseUrl: url, model, maxRetries: 0 });
const openai = (): Converser => new OpenAIAdapter({ apiKey: 'k', baseUrl: url, model: 'any', provider: 'openai', maxRetries: 1 });

const TOOL = { name: 'check_gate', description: 'Reads the gate.', input: { type: 'object', properties: { project: { type: 'string' } }, additionalProperties: false } };
const asked: Exchange = { system: 'Answer.', turns: [{ by: 'person', text: 'Does it pass?' }], tools: [TOOL] };
const listen = async (converser: Converser, exchange = asked) => {
  const pieces: string[] = [];
  return { turn: await converser.converse(exchange, { onText: (p) => pieces.push(p) }), pieces };
};

describe('a conversation with Claude', () => {
  const thinking = { type: 'thinking', thinking: '', signature: 'signed' };
  const call = { type: 'tool_use', id: 'toolu_1', name: 'check_gate', input: { project: 'app' } };

  it('streams a turn with its words and calls, and sends it back whole with what the tools answered', async () => {
    reply = events(messageEvents([thinking, { type: 'text', text: 'Let me look at the gate.' }, call], 'tool_use'), true);
    const { turn, pieces } = await listen(claude());
    expect(turn).toMatchObject({ text: 'Let me look at the gate.', calls: [{ id: 'toolu_1', name: 'check_gate', input: { project: 'app' } }], model: 'claude-served', cut: false, usage: { prompt_tokens: 100, completion_tokens: 20 } });
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.join('')).toBe(turn.text);
    expect(sent[0]).toMatchObject({ system: 'Answer.', stream: true, cache_control: { type: 'ephemeral' }, fallbacks: 'default', tools: [{ name: 'check_gate', description: 'Reads the gate.', input_schema: TOOL.input }] });

    reply = events(messageEvents([{ type: 'text', text: 'It passes.' }], 'end_turn'), true);
    await listen(claude(), { ...asked, turns: [...asked.turns, { by: 'model', ...turn }, { by: 'tools', answers: [{ id: 'toolu_1', text: '{"pass":true}' }] }] });
    expect(sent[1]!['messages']).toEqual([
      { role: 'user', content: 'Does it pass?' },
      { role: 'assistant', content: [expect.objectContaining(thinking), { type: 'text', text: 'Let me look at the gate.' }, expect.objectContaining(call)] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '{"pass":true}' }] },
    ]);
  });

  it('an earlier answer is sent as its words, and a tool that failed is said to have', async () => {
    reply = events(messageEvents([{ type: 'text', text: 'Yes.' }], 'end_turn'), true);
    await listen(claude('claude-haiku-5-5'), { ...asked, turns: [{ by: 'person', text: 'a' }, { by: 'model', text: 'b', calls: [] }, { by: 'tools', answers: [{ id: 'x', text: 'no', failed: true }] }] });
    expect(sent[0]!['messages']).toEqual([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'no', is_error: true }] }]);
    expect(sent[0]).not.toHaveProperty('fallbacks');
  });

  it('counts what was read from the cache at what it costs', async () => {
    reply = events(messageEvents([{ type: 'text', text: 'Yes.' }], 'end_turn', { cache_creation_input_tokens: 400, cache_read_input_tokens: 10_000 }), true);
    expect((await listen(claude())).turn.usage).toEqual({ prompt_tokens: 1600, completion_tokens: 20, total_tokens: 1620 });
  });

  it('when another model went on after a refusal, the calls and the thinking of the first are left out', async () => {
    const over = { type: 'fallback', from: { model: 'a' }, to: { model: 'b' }, trigger: { type: 'refusal' } };
    reply = events(messageEvents([thinking, { type: 'text', text: 'I will ' }, { ...call, id: 'toolu_0' }, over, { type: 'text', text: 'look.' }, call], 'tool_use'), true);
    const { turn } = await listen(claude());
    expect(turn.text).toBe('I will look.');
    expect(turn.calls.map((c) => c.id)).toEqual(['toolu_1']);
    expect((turn.own as Json[]).map((b) => b['type'])).toEqual(['text', 'fallback', 'text', 'tool_use']);
  });

  it('says when it was cut, and is an error when every model declined', async () => {
    reply = events(messageEvents([{ type: 'text', text: 'Half a' }], 'max_tokens'), true);
    expect((await listen(claude())).turn).toMatchObject({ text: 'Half a', cut: true });
    reply = events(messageEvents([], 'refusal', {}, { stop_details: { type: 'refusal', category: 'cyber' } }), true);
    await expect(listen(claude())).rejects.toMatchObject({ code: 'LLM_REFUSED', message: 'Claude declined the request (cyber)' });
  });
});

describe('a conversation through an OpenAI-compatible endpoint', () => {
  const piece = (delta: Json, finish: string | null = null): Json => ({ model: 'served', choices: [{ index: 0, delta, finish_reason: finish }] });

  it('puts a turn together from its pieces: words, and two calls whose arguments come in parts', async () => {
    reply = events([
      piece({ role: 'assistant', content: 'Look' }), piece({ content: 'ing.' }),
      piece({ tool_calls: [{ index: 0, id: 'c0', type: 'function', function: { name: 'check_gate', arguments: '{"proj' } }] }),
      piece({ tool_calls: [{ index: 0, function: { arguments: 'ect":"app"}' } }, { index: 1, id: 'c1', function: { name: 'check_gate', arguments: '{oops' } }] }),
      piece({}, 'tool_calls'), { model: 'served', choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } },
    ], false);
    const { turn, pieces } = await listen(openai());
    expect(pieces).toEqual(['Look', 'ing.']);
    expect(turn).toEqual({ text: 'Looking.', model: 'served', cut: false, usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 }, calls: [{ id: 'c0', name: 'check_gate', input: { project: 'app' } }, { id: 'c1', name: 'check_gate', input: null }] });

    reply = events([piece({ content: 'Yes' }), piece({}, 'length')], false);
    const next = await listen(openai(), { ...asked, turns: [...asked.turns, { by: 'model', ...turn }, { by: 'tools', answers: [{ id: 'c0', text: 'passes' }, { id: 'c1', text: 'not JSON', failed: true }] }] });
    expect(next.turn.cut).toBe(true);
    expect(sent[1]).toMatchObject({ stream: true, tools: [{ type: 'function', function: { name: 'check_gate', parameters: TOOL.input } }] });
    expect(sent[1]!['messages']).toEqual([
      { role: 'system', content: 'Answer.' },
      { role: 'user', content: 'Does it pass?' },
      { role: 'assistant', content: 'Looking.', tool_calls: [{ id: 'c0', type: 'function', function: { name: 'check_gate', arguments: '{"project":"app"}' } }, { id: 'c1', type: 'function', function: { name: 'check_gate', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'c0', content: 'passes' },
      { role: 'tool', tool_call_id: 'c1', content: 'not JSON' },
    ]);
  });

  it('reads the one body of a server that does not stream', async () => {
    reply = (res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ model: 'served', choices: [{ message: { content: 'All of it.', tool_calls: [{ function: { name: 'check_gate', arguments: '' } }] }, finish_reason: 'stop' }] }));
    expect((await listen(openai())).turn).toMatchObject({ text: 'All of it.', calls: [{ id: 'call_0', name: 'check_gate', input: {} }], usage: { total_tokens: 0 } });
  });

  it('an error in the middle of the stream is one, not a short answer', async () => {
    reply = events([piece({ content: 'Ye' }), { error: { message: 'overloaded' } }], false);
    await expect(listen(openai())).rejects.toMatchObject({ message: expect.stringContaining('overloaded') });
  });
});

describe.each([['Claude', claude], ['an OpenAI-compatible endpoint', openai]])('an answer from %s', (_name, converser) => {
  it('that is stopped ends at once, and says that it was', async () => {
    let begun = (): void => undefined;
    const started = new Promise<void>((r) => (begun = r));
    // It begins and never goes on
    reply = (res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': begun\n\n');
      begun();
    };
    const stop = new AbortController();
    const answer = converser().converse(asked, { signal: stop.signal });
    await started;
    stop.abort();
    await expect(answer).rejects.toMatchObject({ code: 'LLM_STOPPED' });
    expect(sent).toHaveLength(1);
  });

  it('with a key that is refused says so, and is not asked again', async () => {
    reply = (res) => res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid key' } }));
    await expect(converser().converse(asked)).rejects.toMatchObject({ code: 'LLM_AUTH_ERROR' });
    expect(sent).toHaveLength(1);
  });
});
