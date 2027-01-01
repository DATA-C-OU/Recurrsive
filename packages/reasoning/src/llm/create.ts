/** An adapter for whichever model is configured: Anthropic's own protocol, or OpenAI's at whatever address speaks it. */

import type { LLMAdapter } from './adapter.js';
import type { Converser } from './conversation.js';
import { AnthropicAdapter } from './anthropic-adapter.js';
import { OpenAIAdapter } from './openai-adapter.js';
import { providerOf } from './providers.js';

/** What an adapter needs: the provider, the model, the key and, optionally, a base URL. */
export interface LLMConfig {
  /** `anthropic`, or an OpenAI-compatible provider (`openai`, `azure`, `ollama`, `vllm`, `litellm`, `openrouter`, `google`). */
  llm_provider: string;
  llm_model: string;
  llm_api_key?: string;
  llm_base_url?: string;
  /** How requests go out (default: this process's `fetch`). */
  fetch?: typeof fetch;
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
      ...(config.fetch ? { fetch: config.fetch } : {}),
    });
  }

  // All others are asked at an OpenAI-compatible endpoint: their own, or the one given
  const baseUrl = config.llm_base_url ?? providerOf(config.llm_provider).baseUrl ?? 'https://api.openai.com/v1';

  return new OpenAIAdapter({
    apiKey: config.llm_api_key ?? '',
    model: config.llm_model,
    provider: config.llm_provider,
    baseUrl,
    ...(config.fetch ? { fetch: config.fetch } : {}),
    ...(config.temperature !== undefined ? { defaultTemperature: config.temperature } : {}),
  });
}
