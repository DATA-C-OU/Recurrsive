/**
 * LLM module — adapter factory and re-exports.
 *
 * @module
 */

import type { LLMAdapter } from './adapter.js';
import type { Converser } from './conversation.js';
import { OpenAIAdapter } from './openai-adapter.js';
import { AnthropicAdapter, DEFAULT_ANTHROPIC_MODEL } from './anthropic-adapter.js';

export type { LLMAdapter, LLMMessage, LLMOptions, LLMResponse, TokenUsage } from './adapter.js';
export type { Converser, Exchange, ExchangeOptions, ModelTool, ModelTurn, ToolAnswer, ToolCall, Turn } from './conversation.js';
export { OpenAIAdapter } from './openai-adapter.js';
export type { OpenAIAdapterConfig } from './openai-adapter.js';
export { AnthropicAdapter, DEFAULT_ANTHROPIC_MODEL } from './anthropic-adapter.js';
export { TokenBudgetAdapter, TokenBudgetSpentError, withTokenBudget } from './budget.js';
export type { TokenBudget } from './budget.js';

/** The model used for a provider when RECURRSIVE_LLM_MODEL names none. */
export function defaultLLMModel(provider: string): string {
  return provider === 'anthropic' ? DEFAULT_ANTHROPIC_MODEL : 'gpt-4.1-mini';
}
export type { AnthropicAdapterConfig } from './anthropic-adapter.js';

/** What an adapter needs: the provider, the model, the key and, optionally, a base URL. */
export interface LLMConfig {
  /** `anthropic`, or an OpenAI-compatible provider (`openai`, `azure`, `ollama`, `vllm`, `litellm`, `openrouter`, `google`). */
  llm_provider: string;
  llm_model: string;
  llm_api_key?: string;
  llm_base_url?: string;
  /** Sampling temperature for OpenAI-compatible providers; current Claude models take none, so it is not sent to Anthropic. */
  temperature?: number;
}

/**
 * Create an adapter, for one question or a conversation, from an {@link LLMConfig}.
 *
 * Routes Anthropic models to the native Anthropic Messages API adapter.
 * All other providers are routed through the OpenAI-compatible adapter
 * since most local/remote LLM servers expose the same
 * `/v1/chat/completions` endpoint.
 *
 * @param config - Provider, model, key and base URL.
 * @returns A configured LLM adapter instance.
 */
export function createLLMAdapter(config: LLMConfig): LLMAdapter & Converser {
  // Anthropic uses a different API format — route to native adapter
  if (config.llm_provider === 'anthropic') {
    return new AnthropicAdapter({
      apiKey: config.llm_api_key ?? '',
      model: config.llm_model,
      ...(config.llm_base_url ? { baseUrl: config.llm_base_url } : {}),
    });
  }

  // All other providers use OpenAI-compatible endpoints
  const baseUrlMap: Record<string, string> = {
    openai: 'https://api.openai.com/v1',
    azure: config.llm_base_url ?? 'https://api.openai.com/v1',
    ollama: 'http://localhost:11434/v1',
    vllm: 'http://localhost:8000/v1',
    litellm: 'http://localhost:4000/v1',
    openrouter: 'https://openrouter.ai/api/v1',
    google: config.llm_base_url ?? 'https://generativelanguage.googleapis.com/v1beta/openai',
  };

  const baseUrl =
    config.llm_base_url ??
    baseUrlMap[config.llm_provider] ??
    'https://api.openai.com/v1';

  return new OpenAIAdapter({
    apiKey: config.llm_api_key ?? '',
    model: config.llm_model,
    provider: config.llm_provider,
    baseUrl,
    ...(config.temperature !== undefined ? { defaultTemperature: config.temperature } : {}),
  });
}
