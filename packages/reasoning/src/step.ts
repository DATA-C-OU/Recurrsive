/**
 * The reasoning step of an analysis, one for every surface: explanations of
 * the open opportunities, then the debate on their verdicts, then the brief
 * of the whole analysis, recorded as one run record. What was written for
 * code or evidence that changed is dropped on every run, whether the model
 * is asked or not; what still stands is kept and never asked for again.
 */

import type { DebateOutcome, Opportunity, ProjectBrief, ProjectFacts } from '@recurrsive/core';
import { isClosed } from '@recurrsive/opportunities';
import type { LLMAdapter } from './llm/adapter.js';
import { createLLMAdapter, defaultLLMModel } from './llm/index.js';
import { TokenBudgetAdapter } from './llm/budget.js';
import { explainOpportunities, withoutStaleExplanations } from './explain.js';
import { debateVerdicts, withoutStaleDebates, type DebateResult } from './debate.js';
import { codeContext } from './context.js';
import { readSourceExcerpt } from './excerpt.js';
import { briefProject, briefStillStands, type BriefSource } from './brief.js';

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

/** The model configured in the environment (RECURRSIVE_LLM_*), or null without a key. */
export function llmFromEnvironment(env: NodeJS.ProcessEnv = process.env): { adapter: LLMAdapter; model: string } | null {
  const apiKey = env['RECURRSIVE_LLM_API_KEY'];
  if (!apiKey) return null;
  const provider = env['RECURRSIVE_LLM_PROVIDER'] ?? 'anthropic';
  const model = env['RECURRSIVE_LLM_MODEL'] || defaultLLMModel(provider);
  const adapter = createLLMAdapter({
    llm_provider: provider,
    llm_model: model,
    llm_api_key: apiKey,
    ...(env['RECURRSIVE_LLM_BASE_URL'] ? { llm_base_url: env['RECURRSIVE_LLM_BASE_URL'] } : {}),
    temperature: 0.2, // OpenAI-compatible providers only; Claude takes no sampling parameters
  });
  return { adapter, model };
}

export interface ReasoningInput {
  /** The analysed checkout: excerpts and debate evidence are read from it. */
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

/** Explain, debate, brief: the model's part of an analysis, with what stands kept and what changed dropped. */
export async function reasonOverAnalysis(input: ReasoningInput, options: ReasoningOptions): Promise<ReasoningResult> {
  const { root } = input;
  const excerpt = (file: string, line: number, endLine?: number) => readSourceExcerpt(root, file, line, endLine);
  const context = codeContext(root, input.facts);
  const explanations = withoutStaleExplanations(input.opportunities, excerpt);
  const debates = withoutStaleDebates(explanations.opportunities, context);
  const base: ReasoningRecord = { requested: options.requested, considered: 0, explained: 0, reused: 0, failed: 0, stale_dropped: explanations.dropped };
  const kept = (opportunities: Opportunity[]): ProjectBrief | undefined => {
    const previous = input.previousBrief;
    return previous && briefStillStands(previous, { ...input.brief, opportunities }) ? previous : undefined;
  };
  const debateRecord = (opportunities: readonly Opportunity[], r?: { debated: number; reused: number; error?: string }) => ({
    debated: 0, reused: 0, ...r, ...standing(opportunities), stale_dropped: debates.dropped,
  });

  // A spending limit already reached: the model is not asked at all
  const budget = options.llm?.adapter instanceof TokenBudgetAdapter ? options.llm.adapter : null;
  const unavailable = !options.llm ? 'RECURRSIVE_LLM_API_KEY is not set' : budget?.spent ? budget.reason : null;
  if (!options.requested || !options.llm || unavailable) {
    const record: ReasoningRecord = {
      ...base,
      ...(options.requested && unavailable ? { error: unavailable } : {}),
      ...(debates.dropped > 0 || debatesIn(debates.opportunities) > 0 ? { debate: debateRecord(debates.opportunities) } : {}),
    };
    if (options.requested) options.log?.warn(options.llm ? `The model was not asked: ${unavailable}` : 'The model was asked for but RECURRSIVE_LLM_API_KEY is not set');
    return { opportunities: debates.opportunities, ...withBrief(kept(debates.opportunities)), record };
  }

  const { adapter, model } = options.llm;
  const open = (o: Opportunity) => !isClosed(o);
  const explained = await explainOpportunities(debates.opportunities, adapter, {
    select: open, model, excerpt, onProgress: (done, total) => options.onProgress?.('explaining', done, total),
  });
  for (const f of explained.failed) options.log?.warn(`Explanation failed for ${f.opportunityId}: ${f.error}`);

  // Once the budget is spent the debate is not held: each of its calls would be refused
  const debateSkipped = budget !== null && (budget.spent || budget.refused > 0);
  const debated: DebateResult = debateSkipped
    ? { opportunities: explained.opportunities, debated: 0, reused: 0, outcomes: { upheld: 0, changed: 0, disputed: 0, unresolved: 0 }, nothing_to_add: 0, failed: [], usage: { prompt_tokens: 0, completion_tokens: 0 } }
    : await debateVerdicts(explained.opportunities, adapter, {
      context, select: open, model, onProgress: (done, total) => options.onProgress?.('debating', done, total),
    });
  for (const f of debated.failed) options.log?.warn(`Debate unresolved for ${f.opportunityId}: ${f.error}`);

  options.onProgress?.('briefing', 0, 1);
  const briefed = await briefProject({ ...input.brief, opportunities: debated.opportunities }, adapter, {
    model, ...(input.previousBrief ? { previous: input.previousBrief } : {}),
  });
  const briefStatus = briefed.brief ? (briefed.reused ? 'reused' : 'written') : briefed.error === 'no open opportunity to brief' ? 'none' : 'failed';
  if (briefStatus === 'failed') options.log?.warn(`Brief failed: ${briefed.error}`);

  // The budget stopped the step: the record says so before any other failure, which it caused
  const stoppedBy = budget !== null && (debateSkipped || budget.refused > 0) ? budget.reason : null;
  if (stoppedBy) options.log?.warn(`Reasoning stopped: ${stoppedBy}`);
  const input_tokens = explained.usage.prompt_tokens + debated.usage.prompt_tokens + briefed.usage.prompt_tokens;
  const output_tokens = explained.usage.completion_tokens + debated.usage.completion_tokens + briefed.usage.completion_tokens;
  const answeredBy = debated.model ?? explained.model;
  const record: ReasoningRecord = {
    ...base,
    considered: debates.opportunities.filter(open).length,
    explained: explained.explained,
    reused: explained.reused,
    failed: explained.failed.length,
    ...(answeredBy ? { model: answeredBy } : {}),
    ...(stoppedBy ? { error: stoppedBy } : explained.failed[0] ? { error: explained.failed[0].error } : {}),
    ...(explained.failed.length > 0 ? { failures: explained.failed.map((f) => ({ opportunity_id: f.opportunityId, error: f.error })) } : {}),
    ...(input_tokens + output_tokens > 0 ? { usage: { input_tokens, output_tokens } } : {}),
    debate: debateRecord(debated.opportunities, {
      debated: debated.debated,
      reused: debated.reused,
      ...(debateSkipped ? { error: budget!.reason } : debated.failed[0] ? { error: debated.failed[0].error } : {}),
    }),
    brief: { status: briefStatus, ...(briefStatus === 'failed' && briefed.error ? { error: briefed.error } : {}) },
  };
  options.log?.info(
    `Reasoning: ${explained.explained} explained, ${explained.reused} reused, ${explained.failed.length} failed, ${explanations.dropped} stale dropped; `
    + `debate: ${debated.debated} debated (${debated.outcomes.upheld} upheld, ${debated.outcomes.changed} changed, ${debated.outcomes.disputed} disputed, ${debated.outcomes.unresolved} unresolved), ${debated.reused} kept; `
    + `brief ${briefStatus} (${input_tokens} input and ${output_tokens} output tokens)`,
  );
  return { opportunities: debated.opportunities, ...withBrief(briefed.brief ?? undefined), record };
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
