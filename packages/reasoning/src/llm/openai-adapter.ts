/**
 * OpenAI-compatible LLM adapter using native `fetch`.
 *
 * Works with any endpoint that implements the `/v1/chat/completions`
 * API contract: OpenAI, Azure OpenAI, LiteLLM, OpenRouter, Ollama,
 * vLLM, and others.
 *
 * Features:
 * - Custom base URL support
 * - Retry with exponential backoff (3 attempts)
 * - Timeout handling via AbortController
 * - Token usage parsing
 * - JSON mode for structured output
 * - Conversations with tools, streamed (`openai-turns.ts`)
 * - Error classification (rate-limit, auth, network)
 *
 * @module
 */

import { ReasoningError } from '#core';
import type { LLMAdapter, LLMMessage, LLMOptions, LLMResponse, TokenUsage } from './adapter.js';
import type { Converser, Exchange, ExchangeOptions, ModelTurn } from './conversation.js';
import { readTurn, turnRequest } from './openai-turns.js';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Configuration for the OpenAI-compatible adapter. */
export interface OpenAIAdapterConfig {
  /** API key for authentication. Empty string disables the Authorization header. */
  apiKey: string;
  /** Model identifier (e.g. 'gpt-4.1-mini', 'llama3', 'mistral'). */
  model: string;
  /** Provider label for observability (e.g. 'openai', 'ollama'). */
  provider: string;
  /** Base URL for the API (default: 'https://api.openai.com/v1'). */
  baseUrl?: string;
  /** Default sampling temperature (0–2). */
  defaultTemperature?: number;
  /** Default max tokens per response. */
  defaultMaxTokens?: number;
  /** Default request timeout in milliseconds (default: 60 000). */
  defaultTimeoutMs?: number;
  /** Maximum retry attempts on transient errors (default: 3). */
  maxRetries?: number;
  /** How requests go out (default: this process's `fetch`). */
  fetch?: typeof fetch;
}

// ---------------------------------------------------------------------------
// Internal types matching the OpenAI API response shape
// ---------------------------------------------------------------------------

interface OpenAIChatChoice {
  index: number;
  message: { role: string; content: string | null };
  finish_reason: string | null;
}

interface OpenAIChatResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: OpenAIChatChoice[];
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

interface OpenAIErrorResponse {
  error?: {
    message: string;
    type: string;
    code: string | null;
    param?: string | null;
  };
}

/** A setting of ours that the model does not take. */
class RefusedSetting extends ReasoningError {
  constructor(readonly setting: string, message: string) {
    super(message, 'LLM_BAD_REQUEST');
  }
}

/** Whether a request was ended from here: stopped, or out of time. */
const wasEnded = (err: unknown): boolean => err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');

// ---------------------------------------------------------------------------
// Adapter implementation
// ---------------------------------------------------------------------------

/**
 * LLM adapter for any OpenAI-compatible `/v1/chat/completions` endpoint.
 *
 * @example
 * ```ts
 * const adapter = new OpenAIAdapter({
 *   apiKey: process.env[PRODUCT.setting('LLM_API_KEY')] ?? '',
 *   model: 'gpt-4.1-mini',
 *   provider: 'openai',
 * });
 *
 * const response = await adapter.chat([
 *   { role: 'user', content: 'Hello!' },
 * ]);
 * ```
 */
export class OpenAIAdapter implements LLMAdapter, Converser {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly provider: string;
  private readonly baseUrl: string;
  private readonly defaultTemperature: number;
  private readonly defaultMaxTokens: number;
  private readonly defaultTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetch: typeof fetch;
  /** What the model said it does not take, and what it takes instead: learned from its first refusal, and not sent again. */
  private readonly instead = new Map<string, string | null>();

  /**
   * @param config - Adapter configuration.
   */
  constructor(config: OpenAIAdapterConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model;
    this.provider = config.provider;
    this.baseUrl = (config.baseUrl ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
    this.defaultTemperature = config.defaultTemperature ?? 0.3;
    this.defaultMaxTokens = config.defaultMaxTokens ?? 4096;
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 60_000;
    this.maxRetries = config.maxRetries ?? 3;
    this.fetch = config.fetch ?? fetch;
  }

  // ── Public API ───────────────────────────────────────────────────────────

  /** @inheritdoc */
  async chat(messages: LLMMessage[], options?: LLMOptions): Promise<LLMResponse> {
    const body = this.buildRequestBody(messages, options);
    const timeout = options?.timeout_ms ?? this.defaultTimeoutMs;
    return this.parseResponse(await this.withRetries(() => this.doFetch(body, timeout)));
  }

  /** @inheritdoc */
  async converse(exchange: Exchange, options: ExchangeOptions = {}): Promise<ModelTurn> {
    const body = { model: this.model, temperature: this.defaultTemperature, max_tokens: options.max_tokens ?? this.defaultMaxTokens, ...turnRequest(exchange) };
    // The whole answer has this long, not its first word alone
    const signal = AbortSignal.any([AbortSignal.timeout(options.timeout_ms ?? this.defaultTimeoutMs), ...(options.signal ? [options.signal] : [])]);
    try {
      const response = await this.withRetries(() => this.post(body, signal));
      return await readTurn(response, this.model, options.onText);
    } catch (err) {
      if (options.signal?.aborted) throw new ReasoningError('The answer was stopped', 'LLM_STOPPED', err);
      if (signal.aborted) throw new ReasoningError('The LLM request timed out', 'LLM_TIMEOUT', err);
      throw err;
    }
  }

  /** @inheritdoc */
  async chatJSON<T>(messages: LLMMessage[], schema: object, options?: LLMOptions): Promise<T> {
    // Append a system instruction asking for JSON conforming to the schema
    const augmentedMessages: LLMMessage[] = [
      ...messages,
      {
        role: 'system',
        content:
          `You MUST respond with valid JSON that conforms to this JSON Schema:\n` +
          `${JSON.stringify(schema, null, 2)}\n\n` +
          `Do NOT include any text outside the JSON object. ` +
          `Do NOT wrap the JSON in markdown code fences.`,
      },
    ];

    const mergedOptions: LLMOptions = {
      ...options,
      response_format: 'json',
    };

    const response = await this.chat(augmentedMessages, mergedOptions);

    try {
      const parsed = JSON.parse(response.content) as T;
      return parsed;
    } catch (err) {
      throw new ReasoningError(
        `Failed to parse JSON from LLM response: ${err instanceof Error ? err.message : String(err)}`,
        'LLM_JSON_PARSE_ERROR',
        err,
      );
    }
  }

  /** @inheritdoc */
  getModel(): string {
    return this.model;
  }

  /** @inheritdoc */
  getProvider(): string {
    return this.provider;
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  /**
   * Build the request body for the chat completions endpoint.
   *
   * @param messages - Chat messages.
   * @param options - Generation options.
   * @returns Serializable request body object.
   */
  private buildRequestBody(
    messages: LLMMessage[],
    options?: LLMOptions,
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: options?.temperature ?? this.defaultTemperature,
      max_tokens: options?.max_tokens ?? this.defaultMaxTokens,
    };

    if (options?.response_format === 'json') {
      body['response_format'] = { type: 'json_object' };
    }

    return body;
  }

  /**
   * Execute the HTTP request with exponential-backoff retry logic.
   *
   * Retries on:
   * - HTTP 429 (rate limit)
   * - HTTP 500/502/503/504 (server errors)
   * - Network errors (fetch throws)
   *
   * Does NOT retry on:
   * - HTTP 400 (bad request)
   * - HTTP 401/403 (auth errors)
   * - Timeout (AbortError)
   *
   * @param attempt - One request.
   * @returns What the first that succeeds answers.
   * @throws {ReasoningError} After all retries are exhausted or on non-retryable errors.
   */
  private async withRetries<T>(attempt: () => Promise<T>): Promise<T> {
    let lastError: Error | undefined;

    for (let made = 0; made < this.maxRetries; made++) {
      try {
        return await attempt();
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));

        // Don't retry non-transient errors
        if (this.isNonRetryable(lastError)) {
          throw lastError;
        }

        // Exponential backoff: 1s, 2s, 4s …
        if (made < this.maxRetries - 1) {
          const delayMs = Math.pow(2, made) * 1000;
          await this.sleep(delayMs);
        }
      }
    }

    throw new ReasoningError(
      `LLM request failed after ${this.maxRetries} attempts: ${lastError?.message ?? 'unknown error'}`,
      'LLM_MAX_RETRIES_EXCEEDED',
      lastError,
    );
  }

  /**
   * Perform a single fetch request to the chat completions endpoint.
   *
   * @param body - Request body.
   * @param timeoutMs - Timeout in milliseconds.
   * @returns Parsed JSON response.
   */
  private async doFetch(
    body: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<OpenAIChatResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return (await (await this.post(body, controller.signal)).json()) as OpenAIChatResponse;
    } catch (err) {
      if (wasEnded(err)) throw new ReasoningError(`LLM request timed out after ${timeoutMs}ms`, 'LLM_TIMEOUT', err);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The body without what this model said it does not take. */
  private taken(body: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(body).flatMap(([name, value]) => {
      const other = this.instead.get(name);
      return other === undefined ? [[name, value]] : other === null ? [] : [[other, value]];
    }));
  }

  /**
   * Sends a request; an answer that is not a success is an error that says why. A model that refuses one of our
   * settings (the newer ones of OpenAI take no temperature, and call the cap of an answer something else) is asked
   * again without it, at once.
   */
  private async post(body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
    for (;;) {
      try {
        return await this.postOnce(this.taken(body), signal);
      } catch (err) {
        const refused = err instanceof RefusedSetting && err.setting in body && !this.instead.has(err.setting) ? err : null;
        if (!refused) throw err;
        this.instead.set(refused.setting, refused.setting === 'max_tokens' ? 'max_completion_tokens' : null);
      }
    }
  }

  private async postOnce(body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
    const url = `${this.baseUrl}/chat/completions`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`;
    }

    let response: Response;
    try {
      response = await this.fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if (wasEnded(err)) throw err;
      throw new ReasoningError(
        `Network error connecting to LLM at ${url}: ${err instanceof Error ? err.message : String(err)}`,
        'LLM_NETWORK_ERROR',
        err,
      );
    }

    // Handle error responses
    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      let errorMessage = `LLM API returned HTTP ${response.status}`;
      let setting: string | null = null;

      try {
        const parsed = JSON.parse(errorBody) as OpenAIErrorResponse;
        if (parsed.error?.message) {
          errorMessage = `LLM API error: ${parsed.error.message}`;
        }
        if (response.status === 400 && /^unsupported_(?:parameter|value)$/.test(parsed.error?.code ?? '')) setting = parsed.error?.param ?? null;
      } catch { // fallback to raw
        if (errorBody) {
          errorMessage = `LLM API error (HTTP ${response.status}): ${errorBody.slice(0, 500)}`;
        }
      }

      if (setting) throw new RefusedSetting(setting, errorMessage);
      const code = this.classifyHttpError(response.status);
      const error = new ReasoningError(errorMessage, code);

      // Mark retryable errors so the retry loop can distinguish
      if (code === 'LLM_RATE_LIMIT' || code === 'LLM_SERVER_ERROR') {
        (error as unknown as Record<string, boolean>)['retryable'] = true;
      }

      throw error;
    }

    return response;
  }

  /**
   * Parse the raw OpenAI-format response into our standard LLMResponse.
   *
   * @param raw - Raw API response.
   * @returns Normalized LLMResponse.
   * @throws {ReasoningError} If the response has no choices.
   */
  private parseResponse(raw: OpenAIChatResponse): LLMResponse {
    const firstChoice = raw.choices[0];
    if (!firstChoice) {
      throw new ReasoningError(
        'LLM response contained no choices',
        'LLM_EMPTY_RESPONSE',
      );
    }

    const usage: TokenUsage = raw.usage
      ? {
          prompt_tokens: raw.usage.prompt_tokens,
          completion_tokens: raw.usage.completion_tokens,
          total_tokens: raw.usage.total_tokens,
        }
      : { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

    return {
      content: firstChoice.message.content ?? '',
      usage,
      model: raw.model,
      finish_reason: firstChoice.finish_reason ?? 'unknown',
    };
  }

  /**
   * Classify an HTTP status code into a machine-readable error code.
   *
   * @param status - HTTP status code.
   * @returns Error code string.
   */
  private classifyHttpError(status: number): string {
    if (status === 401 || status === 403) return 'LLM_AUTH_ERROR';
    if (status === 429) return 'LLM_RATE_LIMIT';
    if (status === 400) return 'LLM_BAD_REQUEST';
    if (status >= 500) return 'LLM_SERVER_ERROR';
    return 'LLM_HTTP_ERROR';
  }

  /**
   * Check whether an error is non-retryable.
   *
   * @param err - The error to check.
   * @returns True if the error should NOT be retried.
   */
  private isNonRetryable(err: Error): boolean {
    if (err instanceof ReasoningError) {
      const nonRetryableCodes = ['LLM_AUTH_ERROR', 'LLM_BAD_REQUEST', 'LLM_TIMEOUT'];
      return nonRetryableCodes.includes(err.code);
    }
    // A request that was ended is not sent again
    return wasEnded(err);
  }

  /**
   * Sleep for the specified duration.
   *
   * @param ms - Milliseconds to sleep.
   */
  private async sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
