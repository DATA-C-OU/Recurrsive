/**
 * @module @recurrsive/opportunities/ranking
 *
 * Composite scoring and dependency-based grouping for opportunities.
 *
 * @packageDocumentation
 */

import type { Opportunity, Severity } from '@recurrsive/core';
import { isClosed } from './status.js';
import { inTextOrder } from '@recurrsive/core';

/**
 * Relative weight of a severity level: 3 to 10 times the one below. `info`
 * weighs nothing, as in the health index: it says there is nothing to do yet,
 * so it never ranks above something there is.
 */
export const SEVERITY_WEIGHT: Record<Severity, number> = {
  critical: 40,
  high: 10,
  medium: 3,
  low: 1,
  info: 0,
};

/** Effort in hours as the ranking uses it: the estimate, floored at one hour so a trivial fix cannot dominate. */
function effortHours(opp: Opportunity): number {
  return Math.max(1, opp.effort.estimated_hours ?? (opp.effort.estimated_days ?? 1) * 8);
}

/**
 * The severity an opportunity removes: as built, each finding's
 * {@link SEVERITY_WEIGHT} times the problems it counts as (one per location,
 * or one for a finding whose locations are parts of one problem, such as an
 * import cycle), summed. An opportunity built without it counts its severity
 * once per location.
 */
export function severityTotal(opp: Opportunity): number {
  return opp.severity_total ?? SEVERITY_WEIGHT[opp.severity] * Math.max(1, opp.locations.length);
}

/**
 * Priority of an opportunity: the single ranking formula used everywhere.
 *
 *   priority = Σ severity weight of its problems × confidence ÷ max(1, effort hours)
 *   score    = 1 − e^(−priority / 10)        (display value in [0, 1))
 *
 * How often code changes is not a factor here. It was tried as one (each
 * problem weighted 1 to 2 by its file's commits) and measured: it put missing
 * timeouts above a critical access-control problem, whose cost does not
 * depend on anyone editing the file, and doubled "unused dependencies"
 * because package.json changes often. Change frequency enters the ranking
 * through the findings that are about change (hotspots, files that keep
 * needing fixes), which carry their own severity.
 *
 * What to fix first is what removes the most risk per hour of work: Weighted
 * Shortest Job First (Reinertsen, *The Principles of Product Development
 * Flow*), with severity as the cost of delay and the effort estimate as the
 * job's size. Each finding counts with its own severity and as many problems
 * as it is, and the effort grows with them, so a problem neither gains nor
 * loses rank by being spread: a cheap fix of a serious problem comes first. Severity
 * weights grow 3–4× per level, so a critical location outweighs several high
 * ones. Closed opportunities (validated, rejected, archived) have priority 0:
 * they need no more work, so they rank below every open one.
 */
export function priority(opp: Opportunity): number {
  if (isClosed(opp)) return 0;
  return (severityTotal(opp) * opp.confidence) / effortHours(opp);
}

/** Display score in [0, 1) derived from {@link priority}. */
export function computeScore(opp: Opportunity): number {
  return Math.round((1 - Math.exp(-priority(opp) / 10)) * 1000) / 1000;
}

/** What an opportunity's priority is made of: the inputs of {@link priority} as it used them, and the result. */
export interface PriorityBreakdown {
  /** {@link severityTotal}: the severity weights of the problems it removes, summed. */
  severity_total: number;
  /** Detection confidence, 0–1. */
  confidence: number;
  /** Its locations (at least 1). */
  occurrences: number;
  /** Effort in hours, floored at one hour. */
  effort_hours: number;
  /** {@link priority}, to two decimals (0 when closed). */
  priority: number;
  /** {@link computeScore}, in [0, 1). */
  score: number;
}

/** Where an opportunity ranks and why: its rank among the open ones (none when closed) and its priority's inputs. */
export interface Ranking extends PriorityBreakdown {
  /** 1 for the highest priority open opportunity; null for a closed one. */
  rank: number | null;
  /** How many opportunities are open. */
  of: number;
  /** {@link priorityFormula}: the one sentence every surface shows the priority in. */
  formula: string;
}

/** The inputs and result of {@link priority} for one opportunity. */
export function priorityBreakdown(opp: Opportunity): PriorityBreakdown {
  return {
    severity_total: Math.round(severityTotal(opp) * 10) / 10,
    confidence: opp.confidence,
    occurrences: Math.max(1, opp.locations.length),
    effort_hours: effortHours(opp),
    priority: Math.round(priority(opp) * 100) / 100,
    score: computeScore(opp),
  };
}

/** The severity weights, as the formula's sentence names them. */
export const SEVERITY_WEIGHTS_TEXT = (Object.entries(SEVERITY_WEIGHT) as Array<[Severity, number]>).map(([s, w]) => `${s} ${w}`).join(', ');

/**
 * The formula with an opportunity's own numbers, in one sentence every
 * surface uses: "severity 30 (3 locations) × confidence 90% ÷ 14 hours of
 * effort = 1.93". The severity is what its findings carry, which can be less
 * than one weight per location (a cycle is one problem).
 */
export function priorityFormula(b: PriorityBreakdown): string {
  const hours = `${b.effort_hours} ${b.effort_hours === 1 ? 'hour' : 'hours'}`;
  const locations = `${b.occurrences} ${b.occurrences === 1 ? 'location' : 'locations'}`;
  return `severity ${b.severity_total} (${locations}) × confidence ${Math.round(b.confidence * 100)}% ÷ ${hours} of effort = ${b.priority.toFixed(2)}`;
}

/** Each opportunity's {@link Ranking}, by ID, ranked as {@link rankOpportunities} ranks them. */
export function rankingOf(opportunities: readonly Opportunity[]): Map<string, Ranking> {
  const ranked = rankOpportunities(opportunities);
  const of = ranked.filter((o) => !isClosed(o)).length;
  let rank = 0;
  return new Map(ranked.map((o) => {
    const breakdown = priorityBreakdown(o);
    return [o.id, { ...breakdown, rank: isClosed(o) ? null : ++rank, of, formula: priorityFormula(breakdown) }];
  }));
}

/**
 * Rank an array of opportunities by their composite score (descending).
 *
 * @param opportunities - Array of opportunities to rank
 * @returns A new array sorted by composite score (highest first)
 */
export function rankOpportunities(opportunities: readonly Opportunity[]): Opportunity[] {
  return [...opportunities].sort((a, b) => priority(b) - priority(a) || inTextOrder(a.id, b.id));
}

