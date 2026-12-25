/**
 * A conversation with tools as `/v1/chat/completions` writes it: the turns
 * sent, and the answer put together from the pieces it is streamed in.
 *
 * @module
 */

import { ReasoningError } from '@recurrsive/core';
import type { Exchange, ModelTurn, ToolCall, Turn } from './conversation.js';

/** Part of a tool call: its name and id come first, its arguments a piece at a time. */
interface CallPiece {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}

interface Said {
  content?: string | null;
  tool_calls?: CallPiece[];
}

/** A piece of a streamed answer, or the whole of one that is not: the same fields under `delta` or `message`. */
interface Piece {
  model?: string;
  choices?: Array<{ delta?: Said; message?: Said; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { message?: string };
}

/** A turn as the endpoint takes it; what the tools answered is a message each. */
function messagesOf(turn: Turn): object[] {
  if (turn.by === 'person') return [{ role: 'user', content: turn.text }];
  if (turn.by === 'tools') return turn.answers.map((a) => ({ role: 'tool', tool_call_id: a.id, content: a.text }));
  return [{
    role: 'assistant',
    content: turn.text,
    ...(turn.calls.length > 0 ? { tool_calls: turn.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) } : {}),
  }];
}

/** What is asked for the next turn of a conversation. */
export const turnRequest = ({ system, turns, tools }: Exchange): Record<string, unknown> => ({
  messages: [{ role: 'system', content: system }, ...turns.flatMap(messagesOf)],
  ...(tools.length > 0 ? { tools: tools.map(({ name, description, input }) => ({ type: 'function', function: { name, description, parameters: input } })) } : {}),
  stream: true,
  stream_options: { include_usage: true },
});

/** The pieces of an answer: the events of a stream, or the one body of a server that does not stream. */
async function* piecesOf(response: Response): AsyncGenerator<Piece> {
  if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body) {
    yield (await response.json()) as Piece;
    return;
  }
  let rest = '';
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      const data = line.startsWith('data:') ? line.slice(5).trim() : '';
      if (data && data !== '[DONE]') yield JSON.parse(data) as Piece;
    }
  }
}

/** The arguments of a call, null when what the model wrote is no JSON. */
function argumentsOf(written: string): unknown {
  try {
    return JSON.parse(written || '{}');
  } catch {
    return null;
  }
}

/** The model's turn, put together from its pieces. */
export async function readTurn(response: Response, asked: string, onText: ((piece: string) => void) | undefined): Promise<ModelTurn> {
  let text = '';
  let model = asked;
  let finished = '';
  const usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
  const calls: Array<{ id: string; name: string; written: string }> = [];

  const add = ({ content, tool_calls }: Said): void => {
    if (content) {
      text += content;
      onText?.(content);
    }
    for (const [at, piece] of (tool_calls ?? []).entries()) {
      const call = (calls[piece.index ?? at] ??= { id: '', name: '', written: '' });
      if (piece.id) call.id = piece.id;
      if (piece.function?.name) call.name = piece.function.name;
      call.written += piece.function?.arguments ?? '';
    }
  };

  for await (const piece of piecesOf(response)) {
    if (piece.error) throw new ReasoningError(`LLM API error: ${piece.error.message ?? 'the answer broke off'}`, 'LLM_SERVER_ERROR');
    if (piece.model) model = piece.model;
    const [choice] = piece.choices ?? [];
    const said = choice?.delta ?? choice?.message;
    if (said) add(said);
    if (choice?.finish_reason) finished = choice.finish_reason;
    if (piece.usage) {
      usage.prompt_tokens = piece.usage.prompt_tokens ?? 0;
      usage.completion_tokens = piece.usage.completion_tokens ?? 0;
      usage.total_tokens = usage.prompt_tokens + usage.completion_tokens;
    }
  }
  // Some servers give a call no id: its place is one
  const made: ToolCall[] = calls.filter((c) => c?.name).map((c, at) => ({ id: c.id || `call_${at}`, name: c.name, input: argumentsOf(c.written) }));
  return { text, calls: made, usage, model, cut: finished === 'length' };
}
