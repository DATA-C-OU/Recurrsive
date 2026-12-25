/**
 * A conversation in which the model may look things up: what is said turn by
 * turn, the calls it makes to the tools it is given and what they answer.
 * One shape for every provider; an adapter writes it as its provider does.
 *
 * @module
 */

import type { TokenUsage } from './adapter.js';

/** A tool the model may call. */
export interface ModelTool {
  name: string;
  /** What it does, as the model is told. */
  description: string;
  /** Its arguments, as JSON Schema. */
  input: Record<string, unknown>;
}

/** The model asks for a tool. */
export interface ToolCall {
  id: string;
  name: string;
  /** The arguments, as JSON holds them; null when they could not be read. */
  input: unknown;
}

/** What a tool answered. */
export interface ToolAnswer {
  /** The call it answers. */
  id: string;
  text: string;
  /** It could not do what was asked; the text says why. */
  failed?: boolean;
}

/** One turn of a conversation. */
export type Turn =
  | { by: 'person'; text: string }
  /** `own` is the provider's own record of the turn: sent back as it came while the answer it is part of goes on. */
  | { by: 'model'; text: string; calls: readonly ToolCall[]; own?: unknown }
  | { by: 'tools'; answers: readonly ToolAnswer[] };

/** What to say next: the instructions, what was said, and what may be looked up. */
export interface Exchange {
  system: string;
  turns: readonly Turn[];
  tools: readonly ModelTool[];
}

export interface ExchangeOptions {
  /** Told each piece of text as the model writes it. */
  onText?: (piece: string) => void;
  /** Ends the request at once. */
  signal?: AbortSignal;
  /** Tokens the turn may take, thinking included. */
  max_tokens?: number;
  effort?: 'low' | 'medium' | 'high';
  timeout_ms?: number;
}

/** What the model said: words, calls, or both. */
export interface ModelTurn {
  text: string;
  calls: ToolCall[];
  usage: TokenUsage;
  /** The model that answered. */
  model: string;
  /** Whether it ran into `max_tokens`: what it said is not whole, and its calls are not to be made. */
  cut: boolean;
  own?: unknown;
}

/** An adapter that can hold a conversation. */
export interface Converser {
  /** The model's next turn. Rejects with a ReasoningError; with the code `LLM_STOPPED` when `signal` ended it. */
  converse(exchange: Exchange, options?: ExchangeOptions): Promise<ModelTurn>;
}
