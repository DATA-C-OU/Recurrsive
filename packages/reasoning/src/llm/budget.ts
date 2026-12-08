/**
 * A spending limit on a model, as an adapter: every call of the reasoning
 * step goes through the adapter it is given, so wrapping that adapter puts
 * the check in front of every model call, whichever part of the step makes
 * it (explanations, the debate, the brief).
 *
 * The budget is in tokens (read and written together, as providers bill and
 * as the analysis history records them). It is checked before each call:
 * once what the calls through this adapter used reaches the tokens left, the
 * next call is refused with {@link TokenBudgetSpentError} and never reaches
 * the provider. Calls already on their way when the budget is reached finish
 * (a provider cannot be told to stop mid-answer), so a run can end a few
 * answers past it, never further.
 *
 * @module
 */

import { ReasoningError } from '@recurrsive/core';
import type { LLMAdapter, LLMMessage, LLMOptions, LLMResponse } from './adapter.js';

/** A call refused because the budget is spent: its message says which budget and when it renews. */
export class TokenBudgetSpentError extends ReasoningError {
  constructor(message: string) {
    super(message, 'LLM_BUDGET_SPENT');
    this.name = 'TokenBudgetSpentError';
  }
}

export interface TokenBudget {
  /** Tokens these calls may use, read and written together. 0 or less: none may be made; Infinity: no limit. */
  tokens: number;
  /** Why a call is refused, as a person reads it: which budget, and when it renews. */
  reason: string;
  /** Told what each call used, as soon as it answers: where the spend is kept, so it outlasts the run. */
  record?: (tokens: number) => Promise<void>;
}

/**
 * What a call used. A provider that reports no usage (some OpenAI-compatible
 * servers) is estimated at four characters a token, read and written: never
 * counted as free.
 */
export function tokensOf(messages: readonly LLMMessage[], response: LLMResponse): number {
  const reported = response.usage.prompt_tokens + response.usage.completion_tokens;
  if (reported > 0) return reported;
  const chars = messages.reduce((n, m) => n + m.content.length, 0) + response.content.length;
  return Math.ceil(chars / 4);
}

/** An adapter that makes a call only while the tokens it was given are not used up. */
export class TokenBudgetAdapter implements LLMAdapter {
  private used = 0;
  private refusals = 0;

  constructor(private readonly inner: LLMAdapter, private readonly budget: TokenBudget) {}

  /** Tokens the calls through this adapter used. */
  get tokensUsed(): number {
    return this.used;
  }

  /** Whether the budget is used up: the next call would be refused. */
  get spent(): boolean {
    return this.used >= this.budget.tokens;
  }

  /** Calls refused so far. */
  get refused(): number {
    return this.refusals;
  }

  /** Why a call is refused once the budget is spent. */
  get reason(): string {
    return this.budget.reason;
  }

  async chat(messages: LLMMessage[], options?: LLMOptions): Promise<LLMResponse> {
    if (this.spent) {
      this.refusals++;
      throw new TokenBudgetSpentError(this.budget.reason);
    }
    const response = await this.inner.chat(messages, options);
    const tokens = tokensOf(messages, response);
    this.used += tokens;
    await this.budget.record?.(tokens);
    return response;
  }

  /** JSON through {@link chat}, so its tokens are counted like any other call's. */
  async chatJSON<T>(messages: LLMMessage[], schema: object, options?: LLMOptions): Promise<T> {
    const response = await this.chat(messages, { ...options, response_format: 'json', json_schema: { ...schema } });
    try {
      return JSON.parse(response.content) as T;
    } catch (err) {
      throw new ReasoningError('The model returned text that is not JSON', 'LLM_JSON_PARSE_ERROR', err);
    }
  }

  getModel(): string {
    return this.inner.getModel();
  }

  getProvider(): string {
    return this.inner.getProvider();
  }
}

/** `adapter`, making calls only while `budget.tokens` are not used up. */
export function withTokenBudget(adapter: LLMAdapter, budget: TokenBudget): TokenBudgetAdapter {
  return new TokenBudgetAdapter(adapter, budget);
}
