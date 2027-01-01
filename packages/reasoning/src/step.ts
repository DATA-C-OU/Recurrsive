/**
 * The reasoning step of an analysis, one for every surface: explanations of
 * the open opportunities, then the debate on their verdicts, then the brief
 * of the whole analysis, recorded as one run record. What was written for
 * code or evidence that changed is dropped on every run, whether the model
 * is asked or not; what still stands is kept and never asked for again.
 */

import type { DebateOutcome, Opportunity, ProjectBrief, ProjectFacts } from '#core';
import { isClosed } from '#opportunities';
import type { LLMAdapter } from './llm/adapter.js';
import type { Converser } from './llm/conversation.js';
import { createLLMAdapter, defaultLLMModel } from './llm/index.js';
import { TokenBudgetAdapter } from './llm/budget.js';
import { excerptedFiles, explainOpportunities, withoutStaleExplanations } from './explain.js';
import { debateVerdicts, withoutStaleDebates, type DebateResult } from './debate.js';
import { codeContext, lookupFilesOf } from './context.js';
import { Checkout, sourceExcerpt } from '#engine';
import { briefProject, briefStillStands, type BriefSource } from './brief.js';
import { PRODUCT } from '#core';

/** What the reasoning step of a run did. */
export interface ReasoningRecord {
  /** Whether the run asked for the model's readings (the request, or the analysis default). */
  requested: boolean;
  /** Open opportunities the step covered (every one: decided opportunities are not asked about again). */
  considered: number;
  /** Explanations written by the model in this run. */
  explained: number;
  /** Explanations kept from an earlier run: the same input, so the model was not asked again. */
  reused: number;
  failed: number;
  /** Explanations dropped because what they described changed. */
  stale_dropped: number;
  /** The model that answered. */
  model?: string;
  /** Why the step did not run, or the first failure. */
  error?: string;
  /** Each opportunity left without an explanation by a failure, and why (the next run tries again). */
  failures?: Array<{ opportunity_id: string; error: string }>;
  /**
   * How long the step took in this run, in milliseconds, when the model was
   * asked: part of the run's duration, and most of it on a first run.
   */
  duration_ms?: number;
  /** Tokens the model was sent and wrote in this run, every part together (none when everything was reused). */
  usage?: { input_tokens: number; output_tokens: number };
  /**
   * The debate on verdicts: how many the model debated in this run, how many
   * debates were kept from an earlier one (the code they read unchanged) or
   * dropped (it changed), and how the debated verdicts of the open
   * opportunities stand, whichever run debated them.
   */
  debate?: {
    debated: number;
    reused: number;
    upheld: number;
    changed: number;
    disputed: number;
    unresolved: number;
    stale_dropped: number;
    /** The first failure, when a debate could not finish (the next run holds it again). */
    error?: string;
  };
  /** What happened to the analysis brief (requested runs only); `none` when no opportunity was open. */
  brief?: { status: 'written' | 'reused' | 'failed' | 'none'; error?: string };
}

/** The model configured in the environment (LLM_*), or null without a key. */
export function llmFromEnvironment(env: NodeJS.ProcessEnv = process.env): { adapter: LLMAdapter & Converser; model: string } | null {
  const apiKey = env[PRODUCT.setting('LLM_API_KEY')];
  if (!apiKey) return null;
  const provider = env[PRODUCT.setting('LLM_PROVIDER')] ?? 'anthropic';
  const model = env[PRODUCT.setting('LLM_MODEL')] || defaultLLMModel(provider);
  const adapter = createLLMAdapter({
    llm_provider: provider,
    llm_model: model,
    llm_api_key: apiKey,
    ...(env[PRODUCT.setting('LLM_BASE_URL')] ? { llm_base_url: env[PRODUCT.setting('LLM_BASE_URL')] } : {}),
    temperature: 0.2, // OpenAI-compatible providers only; Claude takes no sampling parameters
  });
  return { adapter, model };
}

export interface ReasoningInput {
  /** The analyzed checkout: excerpts and debate evidence are read from it. */
  root: string;
  facts: Pick<ProjectFacts, 'files' | 'symbols' | 'imports' | 'packages'>;
  /** The ranked opportunities, with the explanations an earlier run left on them. */
  opportunities: Opportunity[];
  /** Everything the brief reads besides the opportunities. */
  brief: Omit<BriefSource, 'opportunities'>;
  /** The previous analysis's brief: kept while it still describes this one. */
  previousBrief?: ProjectBrief;
}

export interface ReasoningOptions {
  /** Whether this run asks the model; without, only what still stands is kept. */
  requested: boolean;
  /**
   * The model; null when none is configured (a requested run records why
   * nothing was written). An adapter with a spending limit
   * (`withTokenBudget`) stops the step where its budget runs out: no model
   * call is made past it, and the record says why.
   */
  llm: { adapter: LLMAdapter; model: string } | null;
  onProgress?: (stage: 'explaining' | 'debating' | 'briefing', done: number, total: number) => void;
  log?: { info(message: string): void; warn(message: string): void };
}

export interface ReasoningResult {
  opportunities: Opportunity[];
  brief?: ProjectBrief;
  record: ReasoningRecord;
}

/** What every run does before the model is asked, and whether it is asked at all. */
interface Prepared {
  excerpt: (file: string, line: number, endLine?: number) => ReturnType<typeof sourceExcerpt>;
  context: ReturnType<typeof codeContext>;
  /** The opportunities with stale explanations and debates dropped. */
  debates: Awaited<ReturnType<typeof withoutStaleDebates>>;
  base: ReasoningRecord;
  /** The spending limit the adapter carries, if any. */
  budget: TokenBudgetAdapter | null;
}

type Explained = Awaited<ReturnType<typeof explainOpportunities>>;
type Briefed = Awaited<ReturnType<typeof briefProject>>;

const open = (o: Opportunity): boolean => !isClosed(o);

/**
 * Every file the step reads of the checkout, loaded before it runs: the code
 * each opportunity's explanation shows, and, when a debate is held or
 * checked, every file a debate's lookups can search ({@link lookupFilesOf}).
 */
export function filesTheStepReads(input: Pick<ReasoningInput, 'opportunities' | 'facts'>, debates: boolean): string[] {
  return [...input.opportunities.flatMap(excerptedFiles), ...(debates ? lookupFilesOf(input.facts) : [])];
}

/** Explain, debate, brief: the model's part of an analysis, with what stands kept and what changed dropped. */
export async function reasonOverAnalysis(input: ReasoningInput, options: ReasoningOptions): Promise<ReasoningResult> {
  const started = performance.now();
  // What the step reads of the checkout is read first, without holding the thread: the code the opportunities
  // point at, and the code files a debate's lookups search when a debate is held or checked
  const checkout = new Checkout(input.root);
  const debates = (options.requested && options.llm !== null) || input.opportunities.some((o) => o.explanation?.findings.some((f) => f.debate));
  await checkout.load(filesTheStepReads(input, debates));
  const excerpt = (file: string, line: number, endLine?: number) => sourceExcerpt(checkout, file, line, endLine);
  const explanations = withoutStaleExplanations(input.opportunities, excerpt);
  const context = codeContext(checkout, input.facts);
  const prep: Prepared = {
    excerpt,
    context,
    debates: await withoutStaleDebates(explanations.opportunities, context, explanations.shown),
    base: { requested: options.requested, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: explanations.dropped },
    budget: options.llm?.adapter instanceof TokenBudgetAdapter ? options.llm.adapter : null,
  };
  // A spending limit already reached: the model is not asked at all
  const unavailable = !options.llm ? `${PRODUCT.setting('LLM_API_KEY')} is not set` : prep.budget?.spent ? prep.budget.reason : null;
  if (!options.requested || !options.llm || unavailable) return notAsked(input, options, prep, unavailable);

  const { adapter, model } = options.llm;
  const explained = await explainOpportunities(prep.debates.opportunities, adapter, {
    select: open, model, excerpt, onProgress: (done, total) => options.onProgress?.('explaining', done, total),
  });
  for (const f of explained.failed) options.log?.warn(`Explanation failed for ${f.opportunityId}: ${f.error}`);
  const debated = await debateUnlessSpent(explained, adapter, model, prep, options);
  options.onProgress?.('briefing', 0, 1);
  const briefed = await briefProject({ ...input.brief, opportunities: debated.opportunities }, adapter, {
    model, ...(input.previousBrief ? { previous: input.previousBrief } : {}),
  });
  return { opportunities: debated.opportunities, ...withBrief(briefed.brief ?? undefined), record: { ...ranRecord(prep, explained, debated, briefed, options), duration_ms: Math.round(performance.now() - started) } };
}

/** How the debate stands across the opportunities, with what this run did to it. */
function debateRecordOf(prep: Prepared, opportunities: readonly Opportunity[], r?: { debated: number; reused: number; error?: string }) {
  return { debated: 0, reused: 0, ...r, ...standing(opportunities), stale_dropped: prep.debates.dropped };
}

/** The model was not asked (not requested, no key, or the spending limit reached): what still stands is kept, and the record says why. */
function notAsked(input: ReasoningInput, options: ReasoningOptions, prep: Prepared, unavailable: string | null): ReasoningResult {
  const { opportunities, dropped } = prep.debates;
  const record: ReasoningRecord = {
    ...prep.base,
    ...(options.requested && unavailable ? { error: unavailable } : {}),
    ...(dropped > 0 || debatesIn(opportunities) > 0 ? { debate: debateRecordOf(prep, opportunities) } : {}),
  };
  if (options.requested) options.log?.warn(options.llm ? `The model was not asked: ${unavailable}` : `The model was asked for but ${PRODUCT.setting('LLM_API_KEY')} is not set`);
  const previous = input.previousBrief;
  const kept = previous && briefStillStands(previous, { ...input.brief, opportunities }) ? previous : undefined;
  return { opportunities, ...withBrief(kept), record };
}

/** The debate, unless the budget is spent: then it is not held, since each of its calls would be refused. */
async function debateUnlessSpent(explained: Explained, adapter: LLMAdapter, model: string, prep: Prepared, options: ReasoningOptions): Promise<DebateResult & { skipped: boolean }> {
  const { budget } = prep;
  if (budget !== null && (budget.spent || budget.refused > 0)) {
    return {
      opportunities: explained.opportunities, debated: 0, reused: 0, outcomes: { upheld: 0, changed: 0, disputed: 0, unresolved: 0 },
      nothing_to_add: 0, failed: [], usage: { prompt_tokens: 0, completion_tokens: 0 }, skipped: true,
    };
  }
  const debated = await debateVerdicts(explained.opportunities, adapter, {
    context: prep.context, select: open, model, onProgress: (done, total) => options.onProgress?.('debating', done, total),
  });
  for (const f of debated.failed) options.log?.warn(`Debate unresolved for ${f.opportunityId}: ${f.error}`);
  return { ...debated, skipped: false };
}

/** The record of a run that asked the model, logged as one line. */
function ranRecord(prep: Prepared, explained: Explained, debated: DebateResult & { skipped: boolean }, briefed: Briefed, options: ReasoningOptions): ReasoningRecord {
  const briefStatus = briefed.brief ? (briefed.reused ? 'reused' : 'written') : briefed.error === 'no open opportunity to brief' ? 'none' : 'failed';
  if (briefStatus === 'failed') options.log?.warn(`Brief failed: ${briefed.error}`);
  // The budget stopped the step: the record says so before any other failure, which it caused
  const { budget } = prep;
  const stoppedBy = budget !== null && (debated.skipped || budget.refused > 0) ? budget.reason : null;
  if (stoppedBy) options.log?.warn(`Reasoning stopped: ${stoppedBy}`);
  const input_tokens = explained.usage.prompt_tokens + debated.usage.prompt_tokens + briefed.usage.prompt_tokens;
  const output_tokens = explained.usage.completion_tokens + debated.usage.completion_tokens + briefed.usage.completion_tokens;
  const answeredBy = debated.model ?? explained.model;
  const debateError = debated.skipped && budget ? budget.reason : debated.failed[0]?.error;
  options.log?.info(
    `Reasoning: ${explained.explained} explained, ${explained.reused} reused, ${explained.failed.length} failed, ${prep.base.stale_dropped} stale dropped; `
    + `debate: ${debated.debated} debated (${debated.outcomes.upheld} upheld, ${debated.outcomes.changed} changed, ${debated.outcomes.disputed} disputed, ${debated.outcomes.unresolved} unresolved), ${debated.reused} kept; `
    + `brief ${briefStatus} (${input_tokens} input and ${output_tokens} output tokens)`,
  );
  return {
    ...prep.base,
    considered: prep.debates.opportunities.filter(open).length,
    explained: explained.explained,
    reused: explained.reused,
    failed: explained.failed.length,
    ...(answeredBy ? { model: answeredBy } : {}),
    ...(stoppedBy ? { error: stoppedBy } : explained.failed[0] ? { error: explained.failed[0].error } : {}),
    ...(explained.failed.length > 0 ? { failures: explained.failed.map((f) => ({ opportunity_id: f.opportunityId, error: f.error })) } : {}),
    ...(input_tokens + output_tokens > 0 ? { usage: { input_tokens, output_tokens } } : {}),
    debate: debateRecordOf(prep, debated.opportunities, {
      debated: debated.debated, reused: debated.reused, ...(debateError ? { error: debateError } : {}),
    }),
    brief: { status: briefStatus, ...(briefStatus === 'failed' && briefed.error ? { error: briefed.error } : {}) },
  };
}

/** How the debated verdicts of the open opportunities stand. */
function standing(opportunities: readonly Opportunity[]): Record<DebateOutcome, number> {
  const counts: Record<DebateOutcome, number> = { upheld: 0, changed: 0, disputed: 0, unresolved: 0 };
  for (const o of opportunities) {
    if (isClosed(o)) continue;
    for (const f of o.explanation?.findings ?? []) if (f.debate) counts[f.debate.outcome]++;
  }
  return counts;
}

/** Debated verdicts on the open opportunities. */
function debatesIn(opportunities: readonly Opportunity[]): number {
  const s = standing(opportunities);
  return s.upheld + s.changed + s.disputed + s.unresolved;
}

function withBrief(brief: ProjectBrief | undefined): { brief?: ProjectBrief } {
  return brief ? { brief } : {};
}
