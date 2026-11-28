/**
 * @module @recurrsive/reasoning/llm/anthropic-adapter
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
 * - Retries and timeouts are the SDK's; failures become ReasoningErrors with a
 *   code a caller can act on.
 *
 * @packageDocumentation
 */

import Anthropic from '@anthropic-ai/sdk';
import { ReasoningError } from '@recurrsive/core';
import type { LLMAdapter, LLMMessage, LLMOptions, LLMResponse } from './adapter.js';

/** The model used when none is configured. */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

export type Effort = NonNullable<LLMOptions['effort']>;

export interface AnthropicAdapterConfig {
  /** API key (ANTHROPIC_API_KEY or RECURRSIVE_LLM_API_KEY). */
  apiKey: string;
  /** Model ID (default `claude-opus-5-5`). */
  model?: string;
  /** API base URL (default: the SDK's). */
  baseUrl?: string;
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
  return /^claude-(opus-5(-5)?|sonnet-5-5|fable-5(-\d)?)$/.test(model);
}

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export class AnthropicAdapter implements LLMAdapter {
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

    if (response.stop_reason === 'refusal') {
      const category = response.stop_details?.category;
      throw new ReasoningError(`Claude declined the request${category ? ` (${category})` : ''}`, 'LLM_REFUSED');
    }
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

/** The SDK's typed errors, as ReasoningErrors with a code a caller can act on. */
function toReasoningError(err: unknown): ReasoningError {
  if (err instanceof ReasoningError) return err;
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
