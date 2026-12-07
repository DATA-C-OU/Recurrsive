/**
 * @module @recurrsive/reasoning
 *
 * LLM access for Recurrsive, limited to reading what the rules found.
 * Findings, ranking, scores, effort and impact come from the deterministic
 * pipeline (`@recurrsive/engine`); models write validated, evidence-grounded
 * readings on top: per opportunity (is each checked finding real here, what
 * its priority and effort mean here, a fix plan) and per analysis (the brief:
 * where to start, likely noise, what drives the health index).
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
export { briefProject, briefInput, briefInputHash, briefStillStands } from './brief.js';
export type { BriefSource, BriefOptions, BriefResult } from './brief.js';
