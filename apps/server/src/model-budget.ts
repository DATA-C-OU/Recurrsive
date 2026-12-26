/**
 * @module @recurrsive/server/model-budget
 *
 * The server's daily spending limit on the model: RECURRSIVE_LLM_DAILY_TOKENS
 * tokens (read and written together; default 3,000,000; 0 for no limit) per
 * UTC day, across every project. What a day has used is counted as it is
 * used: every model call adds its tokens to the day's count in the store
 * (`model_usage`, one record per UTC day) as soon as it answers, so the count
 * holds whatever happens to the run after (a restart mid-reasoning, history
 * pruned to its last runs, the project deleted). The reasoning step is given
 * an adapter that refuses every call once the day's budget is used up
 * (`withTokenBudget`): the analysis still completes, and its record says why
 * the model was not asked. With no limit, calls are still counted.
 *
 * What people ask for themselves, an answer in words or a fix written, comes
 * from the same day, and from half of it at most: a day of questions leaves the
 * analyses theirs.
 */

import { withTokenBudget, type LLMAdapter, type TokenBudget } from '@recurrsive/reasoning';
import { plural } from '@recurrsive/core';
import { store } from './store.js';
import { limit } from './config/limits.js';

/** Where each UTC day's model use is counted. */
export const MODEL_USAGE = 'model_usage';

interface DayUsage {
  tokens: number;
  /** Of these, those of questions asked in words and of fixes asked for. */
  asked?: number;
}

/** The part of a day's budget that questions and fixes may use. */
const ASKING_SHARE = 0.5;

/** The UTC day of `now`, as the count's key (`2026-12-08`). */
function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Tokens the model read and wrote on the UTC day of `now`, every project together. */
export async function modelTokensUsedToday(now = new Date()): Promise<number> {
  return (await usedToday(now)).tokens;
}

const usedToday = async (now: Date): Promise<Required<DayUsage>> => ({ tokens: 0, asked: 0, ...(await store.get<DayUsage>(MODEL_USAGE, utcDay(now))) });

// One addition at a time: calls answer concurrently, and two read-then-write updates would lose one
let pending: Promise<void> = Promise.resolve();

/** Add a call's tokens to the day's count (the day it answered on). */
export function recordModelTokens(tokens: number, now = new Date(), asked = false): Promise<void> {
  const day = utcDay(now);
  pending = pending.then(async () => {
    const used = await usedToday(now);
    await store.set<DayUsage>(MODEL_USAGE, day, { tokens: used.tokens + tokens, asked: used.asked + (asked ? tokens : 0) });
  });
  return pending;
}

/** Why the model is not asked once the day's budget is used up. */
export function budgetSpentReason(tokens: number): string {
  return `the daily model budget of ${plural(tokens, 'token')} is spent; it renews at 00:00 UTC`;
}

/** What the model may still use today (Infinity when the server sets no limit, RECURRSIVE_LLM_DAILY_TOKENS=0), each call counted. */
export async function dailyModelBudget(now = new Date()): Promise<TokenBudget> {
  const daily = limit('llmDailyTokens');
  const record = (tokens: number): Promise<void> => recordModelTokens(tokens);
  if (daily === 0) return { tokens: Infinity, reason: 'no daily model budget is set', record };
  return { tokens: Math.max(0, daily - (await modelTokensUsedToday(now))), reason: budgetSpentReason(daily), record };
}

/** What a question or a fix may still use today: what is left of the day, and of their share of it. */
export async function askingBudget(now = new Date()): Promise<TokenBudget> {
  const daily = limit('llmDailyTokens');
  const record = (tokens: number): Promise<void> => recordModelTokens(tokens, new Date(), true);
  if (daily === 0) return { tokens: Infinity, reason: 'no daily model budget is set', record };
  const { tokens, asked } = await usedToday(now);
  const [day, share] = [daily - tokens, Math.floor(daily * ASKING_SHARE) - asked];
  return {
    tokens: Math.max(0, Math.min(day, share)),
    reason: day <= share ? budgetSpentReason(daily) : `questions and fixes have used their half of the daily model budget of ${plural(daily, 'token')}; it renews at 00:00 UTC`,
    record,
  };
}

/** The adapter the reasoning step is given: the configured one, behind today's budget, every call counted. */
export async function budgetedAdapter(adapter: LLMAdapter, now = new Date()): Promise<LLMAdapter> {
  return withTokenBudget(adapter, await dailyModelBudget(now));
}
