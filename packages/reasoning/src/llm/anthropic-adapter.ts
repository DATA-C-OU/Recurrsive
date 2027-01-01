/**
 * @module reasoning/llm/anthropic-adapter
 *
 * Claude through the official Anthropic SDK.
 *
 * - Default model `claude-opus-5-5`, with an explicit effort (its default is
 *   `medium`); no sampling parameters (current models reject them).
 * - JSON answers use structured outputs (`output_config.format`), so they
 *   follow the schema instead of being asked to.
 * - A declined request is re-run on a fallback model server-side
 *   (`fallbacks: 'default'`) where the model supports it; a request the whole
 *   chain declines, or one cut off by `max_tokens`, is an error, never a
 *   partial answer.
 * - A conversation with tools is one stream a turn. Within an answer each turn
 *   goes back whole, its thinking with it, and what was already sent is read
 *   from the provider's cache.
 * - Retries and timeouts are the SDK's; failures become ReasoningErrors with a
 *   code a caller can act on.
 *
 * @packageDocumentation
 */

import Anthropic from '@anthropic-ai/sdk';
import { ReasoningError } from '#core';
import type { LLMAdapter, LLMMessage, LLMOptions, LLMResponse, TokenUsage } from './adapter.js';
import type { Converser, Exchange, ExchangeOptions, ModelTurn, Turn } from './conversation.js';

/** The model used when none is configured. */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

export type Effort = NonNullable<LLMOptions['effort']>;

export interface AnthropicAdapterConfig {
  /** API key (the callers' LLM_API_KEY). */
  apiKey: string;
  /** Model ID (default `claude-opus-5-5`). */
  model?: string;
  /** API base URL (default: the SDK's). */
  baseUrl?: string;
  /** How requests go out (default: this process's `fetch`). */
  fetch?: typeof fetch;
  /** Effort when a call names none (default `medium`). */
  defaultEffort?: Effort;
  /** Output cap when a call names none; thinking counts toward it (default 16000). */
  defaultMaxTokens?: number;
  /** Request timeout in ms (default 120000). */
  defaultTimeoutMs?: number;
  /** Retries for rate limits, overload and network errors (default 2). */
  maxRetries?: number;
}

/** Models that take server-side refusal fallbacks (`fallbacks: 'default'`). */
function supportsFallbacks(model: string): boolean {
  return /^claude-(?:(?:opus|fable|mythos)-5(?:-\d)?|sonnet-5-[5-9])$/.test(model);
}

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

type Block = Anthropic.Beta.Messages.BetaContentBlock;

/**
 * A turn's blocks as they may be sent back. When a request was declined part
 * way and another model went on, what came before the hand-over is kept but
 * for the calls and the thinking of the model that stopped.
 */
function sentBack(content: readonly Block[]): Block[] {
  const handedOver = content.map((b) => b.type).lastIndexOf('fallback');
  return content.filter((b, at) => at >= handedOver || !['tool_use', 'thinking', 'redacted_thinking'].includes(b.type));
}

/**
 * What a call is counted as: a token written to the cache costs a quarter
 * more than one read plainly, and one read from it a tenth or less.
 */
function counted({ input_tokens, output_tokens, cache_creation_input_tokens: written, cache_read_input_tokens: reread }: Anthropic.Beta.Messages.BetaUsage): TokenUsage {
  const prompt = Math.ceil(input_tokens + (written ?? 0) * 1.25 + (reread ?? 0) * 0.1);
  return { prompt_tokens: prompt, completion_tokens: output_tokens, total_tokens: prompt + output_tokens };
}

/** A turn as the Messages API takes it: its own blocks while it has them, or the words it said. */
function messageOf(turn: Turn): Anthropic.Beta.Messages.BetaMessageParam {
  if (turn.by === 'person') return { role: 'user', content: turn.text };
  if (turn.by === 'tools') return { role: 'user', content: turn.answers.map((a) => ({ type: 'tool_result', tool_use_id: a.id, content: a.text, ...(a.failed ? { is_error: true } : {}) })) };
  return { role: 'assistant', content: isBlocks(turn.own) ? turn.own : turn.text };
}
const isBlocks = (own: unknown): own is Block[] => Array.isArray(own);

export class AnthropicAdapter implements LLMAdapter, Converser {
  private readonly client: Anthropic;
  private readonly model: string;
  private readonly defaultEffort: Effort;
  private readonly defaultMaxTokens: number;
  private readonly defaultTimeoutMs: number;

  constructor(config: AnthropicAdapterConfig) {
    this.model = config.model || DEFAULT_ANTHROPIC_MODEL;
    this.defaultEffort = config.defaultEffort ?? 'medium';
    this.defaultMaxTokens = config.defaultMaxTokens ?? 16_000;
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 120_000;
    this.client = new Anthropic({
      apiKey: config.apiKey,
      ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
      ...(config.fetch ? { fetch: config.fetch } : {}),
      maxRetries: config.maxRetries ?? 2,
      timeout: this.defaultTimeoutMs,
    });
  }

  async chat(messages: LLMMessage[], options?: LLMOptions): Promise<LLMResponse> {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const turns = messages
      .filter((m): m is LLMMessage & { role: 'user' | 'assistant' } => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));

    const fallbacks = supportsFallbacks(this.model);
    let response: Anthropic.Beta.Messages.BetaMessage;
    try {
      response = await this.client.beta.messages.create(
        {
          model: this.model,
          max_tokens: options?.max_tokens ?? this.defaultMaxTokens,
          ...(system ? { system } : {}),
          messages: turns,
          output_config: {
            effort: options?.effort ?? this.defaultEffort,
            ...(options?.json_schema ? { format: { type: 'json_schema' as const, schema: options.json_schema } } : {}),
          },
          ...(fallbacks ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
        },
        { timeout: options?.timeout_ms ?? this.defaultTimeoutMs },
      );
    } catch (err) {
      throw toReasoningError(err);
    }

    refuseDeclined(response);
    if (response.stop_reason === 'max_tokens') {
      throw new ReasoningError(`The answer was cut off at ${options?.max_tokens ?? this.defaultMaxTokens} tokens`, 'LLM_TRUNCATED');
    }

    const content = response.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('');
    const { input_tokens, output_tokens } = response.usage;
    return {
      content,
      usage: { prompt_tokens: input_tokens, completion_tokens: output_tokens, total_tokens: input_tokens + output_tokens },
      model: response.model, // the model that served it (a fallback, when one ran)
      finish_reason: response.stop_reason ?? 'unknown',
    };
  }

  async converse({ system, turns, tools }: Exchange, options: ExchangeOptions = {}): Promise<ModelTurn> {
    let response: Anthropic.Beta.Messages.BetaMessage;
    try {
      const stream = this.client.beta.messages.stream(
        {
          model: this.model,
          max_tokens: options.max_tokens ?? this.defaultMaxTokens,
          system,
          messages: turns.map(messageOf),
          tools: tools.map(({ name, description, input }) => ({ name, description, input_schema: { ...input, type: 'object' as const } })),
          output_config: { effort: options.effort ?? this.defaultEffort },
          cache_control: { type: 'ephemeral' },
          ...(supportsFallbacks(this.model) ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
        },
        { timeout: options.timeout_ms ?? this.defaultTimeoutMs, ...(options.signal ? { signal: options.signal } : {}) },
      );
      if (options.onText) stream.on('text', options.onText);
      response = await stream.finalMessage();
    } catch (err) {
      throw toReasoningError(err);
    }
    refuseDeclined(response);
    const own = sentBack(response.content);
    return {
      text: own.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''),
      calls: own.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : [])),
      usage: counted(response.usage),
      model: response.model,
      cut: response.stop_reason === 'max_tokens',
      own,
    };
  }

  async chatJSON<T>(messages: LLMMessage[], schema: object, options?: LLMOptions): Promise<T> {
    const response = await this.chat(messages, { ...options, json_schema: { ...schema } });
    try {
      return JSON.parse(response.content) as T;
    } catch (err) {
      throw new ReasoningError('Claude returned text that is not JSON', 'LLM_JSON_PARSE_ERROR', err);
    }
  }

  getModel(): string {
    return this.model;
  }

  getProvider(): string {
    return 'anthropic';
  }
}

/** A request the whole chain of models declined has no answer. */
function refuseDeclined({ stop_reason, stop_details }: Anthropic.Beta.Messages.BetaMessage): void {
  if (stop_reason !== 'refusal') return;
  throw new ReasoningError(`Claude declined the request${stop_details?.category ? ` (${stop_details.category})` : ''}`, 'LLM_REFUSED');
}

/** The SDK's typed errors, as ReasoningErrors with a code a caller can act on. */
function toReasoningError(err: unknown): ReasoningError {
  if (err instanceof ReasoningError) return err;
  if (err instanceof Anthropic.APIUserAbortError) return new ReasoningError('The answer was stopped', 'LLM_STOPPED', err);
  if (err instanceof Anthropic.AuthenticationError) return new ReasoningError('The Anthropic API key was refused', 'LLM_AUTH_ERROR', err);
  if (err instanceof Anthropic.PermissionDeniedError) return new ReasoningError(`Anthropic refused access: ${err.message}`, 'LLM_AUTH_ERROR', err);
  if (err instanceof Anthropic.RateLimitError) return new ReasoningError('Anthropic rate limit reached', 'LLM_RATE_LIMITED', err);
  if (err instanceof Anthropic.BadRequestError) return new ReasoningError(`Anthropic rejected the request: ${err.message}`, 'LLM_BAD_REQUEST', err);
  if (err instanceof Anthropic.NotFoundError) return new ReasoningError(`Unknown Anthropic model or endpoint: ${err.message}`, 'LLM_BAD_REQUEST', err);
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new ReasoningError('The Anthropic request timed out', 'LLM_TIMEOUT', err);
  if (err instanceof Anthropic.APIConnectionError) return new ReasoningError(`Could not reach the Anthropic API: ${err.message}`, 'LLM_NETWORK_ERROR', err);
  if (err instanceof Anthropic.APIError) return new ReasoningError(`Anthropic API error ${err.status ?? ''}: ${err.message}`.trim(), 'LLM_API_ERROR', err);
  return new ReasoningError(err instanceof Error ? err.message : String(err), 'LLM_ERROR', err);
}
