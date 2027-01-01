/**
 * A model provider on this machine that says what a test tells it to, as an
 * OpenAI-compatible endpoint does, streamed or whole, as it is asked: the one thing replaced, everything
 * from the adapter to the store is the product's own.
 */

import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PRODUCT } from '#core';

/** What it was asked: the messages and the tools' names. */
export interface Asked {
  stream?: boolean;
  messages: Array<{ role: string; content: string }>;
  tools: Array<{ function: { name: string; parameters: Record<string, unknown> } }>;
}

/** What it says: words, calls, or nothing until the request is ended. */
export type Says = { text?: string; calls?: Array<{ name: string; args: unknown }>; status?: number } | 'nothing yet';

const VARIABLES = [PRODUCT.setting('LLM_PROVIDER'), PRODUCT.setting('LLM_API_KEY'), PRODUCT.setting('LLM_MODEL'), PRODUCT.setting('LLM_BASE_URL')];

function stream(res: ServerResponse, { text = '', calls = [] }: Exclude<Says, 'nothing yet'>): void {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const piece = (delta: object, finish: string | null = null): string => `data: ${JSON.stringify({ model: 'scripted', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  for (const word of text.match(/\S+\s*/g) ?? []) res.write(piece({ content: word }));
  if (calls.length > 0) res.write(piece({ tool_calls: calls.map(({ name, args }, index) => ({ index, id: `call_${index}`, function: { name, arguments: JSON.stringify(args) } })) }));
  res.write(piece({}, calls.length > 0 ? 'tool_calls' : 'stop'));
  res.end(`data: ${JSON.stringify({ model: 'scripted', choices: [], usage: { prompt_tokens: 900, completion_tokens: 100 } })}\n\ndata: [DONE]\n\n`);
}

function whole(res: ServerResponse, { text = '' }: Exclude<Says, 'nothing yet'>): void {
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ model: 'scripted', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 900, completion_tokens: 100, total_tokens: 1000 } }));
}

/** Starts it and points the server's variables at it; or nothing at it, for an admin to choose it at its address. */
export async function scriptedModel({ isChosenHere = true } = {}): Promise<{ address: string; asked: Asked[]; says: (...turns: Array<Says | ((asked: Asked) => Says)>) => void; close: () => Promise<void> }> {
  const asked: Asked[] = [];
  let turns: Array<Says | ((asked: Asked) => Says)> = [];
  const server = createServer((req, res) => {
    if (req.url?.endsWith('/models')) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[{"id":"scripted"}]}');
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      const its = JSON.parse(raw) as Asked;
      asked.push(its);
      const next = turns.shift() ?? { text: 'I have nothing to say.' };
      const said = typeof next === 'function' ? next(its) : next;
      if (said === 'nothing yet') res.writeHead(200, { 'content-type': 'text/event-stream' }).write(': …\n\n');
      else if (said.status) res.writeHead(said.status, { 'content-type': 'application/json' }).end('{"error":{"message":"refused by the script"}}');
      else (its.stream ? stream : whole)(res, said);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const before = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]));
  const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const v of VARIABLES) delete process.env[v];
  if (isChosenHere) Object.assign(process.env, { [PRODUCT.setting('LLM_PROVIDER')]: 'openai', [PRODUCT.setting('LLM_API_KEY')]: 'test-key', [PRODUCT.setting('LLM_MODEL')]: 'scripted', [PRODUCT.setting('LLM_BASE_URL')]: address });
  return {
    address,
    asked,
    says: (...next) => {
      turns = [...next];
      asked.length = 0;
    },
    close: async () => {
      for (const v of VARIABLES) if (before[v] === undefined) delete process.env[v]; else process.env[v] = before[v];
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
