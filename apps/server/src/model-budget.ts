/**
 * @module @recurrsive/server/model-budget
 *
 * The server's daily spending limit on the model: RECURRSIVE_LLM_DAILY_TOKENS
 * tokens (read and written together; default 3,000,000; 0 for no limit) per
 * UTC day, across every project. What a day has used is what the analysis
 * history already records (`explanations.usage` of each run completed that
 * day), so the count survives restarts and needs no store of its own. The
 * reasoning step is given an adapter that refuses every call once the day's
 * budget is used up (`withTokenBudget`): the analysis still completes, and
 * its record says why the model was not asked.
 */

import { withTokenBudget, type LLMAdapter, type TokenBudget } from '@recurrsive/reasoning';
import { store } from './store.js';
import { limit } from './config/limits.js';

interface RecordedRun {
  id: string;
  completedAt?: string;
  explanations?: { usage?: { input_tokens: number; output_tokens: number } };
}

/** Midnight UTC that starts the day of `now`. */
function startOfUtcDay(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

/**
 * Tokens the model read and wrote in runs completed on the UTC day of `now`,
 * every project together. A run is counted once, however many copies of a
 * history hold it.
 */
export async function modelTokensUsedToday(now = new Date()): Promise<number> {
  const from = startOfUtcDay(now);
  const to = from + 86_400_000;
  const seen = new Set<string>();
  let used = 0;
  for (const [, history] of await store.entries<RecordedRun[]>('analysis_history')) {
    if (!Array.isArray(history)) continue;
    for (const run of history) {
      const at = run.completedAt ? Date.parse(run.completedAt) : NaN;
      const usage = run.explanations?.usage;
      if (!usage || !(at >= from && at < to) || seen.has(run.id)) continue;
      seen.add(run.id);
      used += usage.input_tokens + usage.output_tokens;
    }
  }
  return used;
}

/** Why the model is not asked once the day's budget is used up. */
export function budgetSpentReason(tokens: number): string {
  return `the daily model budget of ${tokens.toLocaleString('en-US')} token${tokens === 1 ? '' : 's'} is spent; it renews at 00:00 UTC`;
}

/** What the model may still use today, or null when the server sets no limit (RECURRSIVE_LLM_DAILY_TOKENS=0). */
export async function dailyModelBudget(now = new Date()): Promise<TokenBudget | null> {
  const daily = limit('llmDailyTokens');
  if (daily === 0) return null;
  return { tokens: Math.max(0, daily - (await modelTokensUsedToday(now))), reason: budgetSpentReason(daily) };
}

/** The adapter the reasoning step is given: the configured one, behind today's budget when there is one. */
export async function budgetedAdapter(adapter: LLMAdapter, now = new Date()): Promise<LLMAdapter> {
  const budget = await dailyModelBudget(now);
  return budget ? withTokenBudget(adapter, budget) : adapter;
}
