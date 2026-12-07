/**
 * @module @recurrsive/reasoning
 *
 * LLM access for Recurrsive, limited to explanation. Opportunities, scores,
 * effort and impact come from the deterministic pipeline (`@recurrsive/engine`);
 * models only write validated, evidence-grounded prose on top.
 *
 * @packageDocumentation
 */

export { createLLMAdapter, defaultLLMModel, OpenAIAdapter, AnthropicAdapter, DEFAULT_ANTHROPIC_MODEL } from './llm/index.js';
export type {
  LLMAdapter,
  LLMConfig,
  LLMMessage,
  LLMOptions,
  LLMResponse,
  TokenUsage,
  OpenAIAdapterConfig,
  AnthropicAdapterConfig,
} from './llm/index.js';

export {
  explainOpportunities,
  explainEntity,
  explanationInput,
  explanationInputHash,
  withoutStaleExplanations,
  ExplanationSchema,
  EntityExplanationSchema,
  ungroundedFigures,
} from './explain.js';
export type { ExplainOptions, ExplainResult, EntityExplanation } from './explain.js';
export { readSourceExcerpt } from './excerpt.js';
