/**
 * @module reasoning
 *
 * LLM access for the product, limited to reading what the rules found.
 * Findings, ranking, scores, effort and impact come from the deterministic
 * pipeline (`engine`); models write validated, evidence-grounded
 * readings on top: per opportunity (is each checked finding real here, what
 * its priority and effort mean here, a fix plan), per verdict (a debate in
 * rounds that each add evidence from the repository, judged by a rule) and
 * per analysis (the brief: where to start, likely noise, what drives the
 * health index).
 *
 * @packageDocumentation
 */

export {
  askedName, choiceHere, choiceInEnvironment, choiceKept, createLLMAdapter, defaultLLMModel, forgetChoice, keepChoice, modelHere, modelOf, modelsOf, NoModelsError, providerOf, PROVIDERS, usualOf,
  OpenAIAdapter, AnthropicAdapter, DEFAULT_ANTHROPIC_MODEL, TokenBudgetAdapter, TokenBudgetSpentError, withTokenBudget,
} from './llm/index.js';
export type {
  Converser,
  Fetch,
  ListedModel,
  Model,
  ModelChoice,
  Provider,
  Exchange,
  ExchangeOptions,
  LLMAdapter,
  LLMConfig,
  LLMMessage,
  LLMOptions,
  LLMResponse,
  TokenUsage,
  OpenAIAdapterConfig,
  AnthropicAdapterConfig,
  ModelTool,
  ModelTurn,
  TokenBudget,
  ToolAnswer,
  ToolCall,
  Turn,
} from './llm/index.js';

export {
  explainOpportunities,
  explainEntity,
  explanationInput,
  explanationHash,
  explanationInputHash,
  withoutStaleExplanations,
  ExplanationSchema,
  EntityExplanationSchema,
  ungroundedFigures,
} from './explain.js';
export type { ExplainOptions, ExplainResult, EntityExplanation } from './explain.js';
export { codeContext, importedNames, ShownLines } from './context.js';
export type { CodeContext, Evidence, LookupOrigin } from './context.js';
export { debateVerdicts, debatable, withoutStaleDebates, citationProblem, DEFAULT_DEBATE_ROUNDS, DEFAULT_MAX_DEBATED } from './debate.js';
export type { DebateOptions, DebateResult } from './debate.js';
export { answer, MOST_STEPS } from './converse.js';
export type { Answer, AnswerEvent, AnsweringTool, AnswerOptions, Unfinished } from './converse.js';
export { reasonOverAnalysis } from './step.js';
export type { ReasoningInput, ReasoningOptions, ReasoningResult } from './step.js';
export { briefProject, briefInput, briefInputHash, briefStillStands } from './brief.js';
export type { BriefSource, BriefOptions, BriefResult } from './brief.js';
export { NotThere, whyNoFix, whyNoFixOf, writeFix, writeFixAt } from './fix.js';
export type { FixInput, FixOptions, FixStage, FixToMake, Project, Rules, WrittenFix } from './fix.js';
export { lookInto } from './look.js';
export type { Looked, LooksFor } from './look.js';
