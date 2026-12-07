/**
 * @module @recurrsive/opportunities/ranking
 *
 * Composite scoring and dependency-based grouping for opportunities.
 *
 * @packageDocumentation
 */

import type { Opportunity, Severity } from '@recurrsive/core';

/** Relative weight of a severity level (a critical issue ≈ 10 low ones). */
export const SEVERITY_WEIGHT: Record<Severity, number> = {
  critical: 40,
  high: 10,
  medium: 3,
  low: 1,
  info: 0.3,
};

/**
 * Priority of an opportunity — the single ranking formula used everywhere:
 *
 *   priority = severity_weight × confidence × (1 + log2(occurrences)) / √max(1, effort_hours)
 *   score    = 1 − e^(−priority / 10)        (display value in [0, 1))
 *
 * Severity weights grow roughly 3–4× per level so a critical issue outranks
 * any number of cheap high ones; breadth grows logarithmically (64
 * occurrences matter more than 1, but not 64×); effort discounts by its
 * square root, floored at one hour so trivial fixes cannot dominate.
 * Closed opportunities (validated, rejected, archived) have priority 0: they
 * need no more work, so they rank below every open one.
 */
export function priority(opp: Opportunity): number {
  if (opp.status === 'validated' || opp.status === 'rejected' || opp.status === 'archived') return 0;
  const occurrences = Math.max(1, opp.locations.length);
  const hours = Math.max(1, opp.effort.estimated_hours ?? (opp.effort.estimated_days ?? 1) * 8);
  return (SEVERITY_WEIGHT[opp.severity] * opp.confidence * (1 + Math.log2(occurrences))) / Math.sqrt(hours);
}

/** Display score in [0, 1) derived from {@link priority}. */
export function computeScore(opp: Opportunity): number {
  return Math.round((1 - Math.exp(-priority(opp) / 10)) * 1000) / 1000;
}

/**
 * Rank an array of opportunities by their composite score (descending).
 *
 * @param opportunities - Array of opportunities to rank
 * @returns A new array sorted by composite score (highest first)
 */
export function rankOpportunities(opportunities: readonly Opportunity[]): Opportunity[] {
  return [...opportunities].sort((a, b) => priority(b) - priority(a) || a.id.localeCompare(b.id));
}

/** A group of interdependent opportunities. */
export interface DependencyGroup {
  /** Canonical root opportunity ID (first discovered root). */
  rootId: string;
  /** All opportunity IDs in this dependency cluster. */
  memberIds: string[];
  /** The opportunities themselves. */
  members: Opportunity[];
}

/**
 * Group opportunities by their dependency chains.
 *
 * Uses Union-Find to cluster opportunities that are connected through
 * `effort.dependencies` references. Standalone opportunities (with no
 * dependencies) are each placed in their own group.
 *
 * @param opportunities - Array of opportunities to group
 * @returns Array of dependency groups
 */
export function groupByDependency(opportunities: readonly Opportunity[]): DependencyGroup[] {
  const idSet = new Set(opportunities.map((o) => o.id));
  const parent = new Map<string, string>();
  const rank = new Map<string, number>();

  // Initialise Union-Find
  for (const id of idSet) {
    parent.set(id, id);
    rank.set(id, 0);
  }

  function find(x: string): string {
    let root = x;
    while (parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    // Path compression
    let current = x;
    while (current !== root) {
      const next = parent.get(current)!;
      parent.set(current, root);
      current = next;
    }
    return root;
  }

  function union(a: string, b: string): void {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA === rootB) return;

    const rankA = rank.get(rootA) ?? 0;
    const rankB = rank.get(rootB) ?? 0;

    if (rankA < rankB) {
      parent.set(rootA, rootB);
    } else if (rankA > rankB) {
      parent.set(rootB, rootA);
    } else {
      parent.set(rootB, rootA);
      rank.set(rootA, rankA + 1);
    }
  }

  // Union all connected opportunities
  for (const opp of opportunities) {
    for (const depId of opp.effort.dependencies) {
      if (idSet.has(depId)) {
        union(opp.id, depId);
      }
    }
    for (const relId of opp.related) {
      if (idSet.has(relId)) {
        union(opp.id, relId);
      }
    }
  }

  // Collect groups
  const groups = new Map<string, Opportunity[]>();
  for (const opp of opportunities) {
    const root = find(opp.id);
    const group = groups.get(root);
    if (group) {
      group.push(opp);
    } else {
      groups.set(root, [opp]);
    }
  }

  const result: DependencyGroup[] = [];
  for (const [rootId, members] of groups) {
    result.push({
      rootId,
      memberIds: members.map((m) => m.id),
      members,
    });
  }

  return result;
}
