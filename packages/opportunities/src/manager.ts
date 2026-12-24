/**
 * @module @recurrsive/opportunities/manager
 *
 * Opportunity lifecycle manager: create, update, filter and persist
 * opportunities. A report of them is `generateReport` in `@recurrsive/presentation`.
 *
 * @packageDocumentation
 */

import { generateId } from '@recurrsive/core';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  Opportunity,
  OpportunityCategory,
  OpportunityStatus,
  Severity,
  Impact,
} from '@recurrsive/core';
import { OpportunitySchema } from '@recurrsive/core';
import { rankOpportunities } from './ranking.js';
import { CLOSED_STATUSES } from './status.js';

// ---------------------------------------------------------------------------
// Filter types
// ---------------------------------------------------------------------------

/** Filter criteria for listing opportunities. */
export interface OpportunityFilters {
  /** Filter by category. */
  category?: OpportunityCategory;
  /** Filter by status, or by group: `open` (still to act on) or `closed` (validated, rejected, archived). */
  status?: OpportunityStatus | 'open' | 'closed';
  /** Filter by severity. */
  severity?: Severity;
  /** Minimum confidence threshold (0–1). */
  minConfidence?: number;
}

// ---------------------------------------------------------------------------
// Manager
// ---------------------------------------------------------------------------

/** No opportunity with this ID. */
export class OpportunityNotFoundError extends Error {
  constructor(readonly id: string) {
    super(`Opportunity not found: ${id}`);
    this.name = 'OpportunityNotFoundError';
  }
}

/** Nothing was decided on it since the latest analysis, or its latest decision was undone already. */
export class NothingToUndoError extends Error {
  constructor(readonly id: string) {
    super('There is no decision to undo: none was made since the latest analysis, or it was undone.');
    this.name = 'NothingToUndoError';
  }
}

export { CLOSED_STATUSES } from './status.js';

/**
 * The moves a person (or an agent acting for one) may make from each status.
 * `validated` is never among them: only a re-analysis in which the rule no
 * longer fires validates an opportunity, so a validation always rests on a
 * measurement. A person who marked something implemented by mistake can move
 * it back to in progress.
 */
export const STATUS_TRANSITIONS: Readonly<Record<OpportunityStatus, readonly OpportunityStatus[]>> = {
  proposed:     ['accepted', 'rejected', 'archived'],
  accepted:     ['in_progress', 'rejected', 'archived', 'proposed'], // proposed = reopen the decision
  in_progress:  ['implemented', 'rejected', 'archived', 'accepted'],
  implemented:  ['in_progress', 'rejected'],
  validated:    [],
  rejected:     ['proposed'],
  archived:     ['proposed'],
};

/** The requested status change is not allowed from the current status. */
export class InvalidTransitionError extends Error {
  constructor(readonly id: string, readonly from: OpportunityStatus, readonly to: OpportunityStatus, readonly allowed: OpportunityStatus[]) {
    super(
      to === 'validated'
        ? `"validated" is set by re-analysis, when the rule no longer fires where it did; mark the change "implemented" and run an analysis.`
        : `Invalid status transition: "${from}" → "${to}". Allowed transitions: ${allowed.length > 0 ? allowed.join(', ') : 'none (terminal state)'}`,
    );
    this.name = 'InvalidTransitionError';
  }
}

/**
 * Manages the full lifecycle of opportunities: creation, status updates,
 * filtering, ranking, persistence and import.
 */
export class OpportunityManager {
  private readonly store = new Map<string, Opportunity>();

  /**
   * Create an OpportunityManager, optionally pre-loading opportunities.
   *
   * @param initial - Optional array of opportunities to seed
   */
  constructor(initial?: readonly Opportunity[]) {
    if (initial) {
      for (const opp of initial) {
        this.store.set(opp.id, opp);
      }
    }
  }

  /**
   * Create a new opportunity with an auto-generated UUID and timestamps.
   *
   * @param data - Opportunity data (without id, created_at, updated_at)
   * @returns The newly created opportunity
   */
  create(data: Omit<Opportunity, 'id' | 'created_at' | 'updated_at'>): Opportunity {
    const now = new Date().toISOString();
    const opp: Opportunity = {
      ...data,
      id: generateId(),
      created_at: now,
      updated_at: now,
    };

    const parsed = OpportunitySchema.parse(opp);
    this.store.set(parsed.id, parsed);
    return parsed;
  }

  /**
   * Update the status of an existing opportunity.
   *
   * @param id - Opportunity UUID
   * @param status - New lifecycle status
   * @param reason - Optional reason for the status change
   * @returns The updated opportunity
   * @throws {Error} If the opportunity is not found
   */
  updateStatus(id: string, status: OpportunityStatus, reason?: string, options: { falsePositive?: boolean } = {}): Opportunity {
    const opp = this.store.get(id);
    if (!opp) {
      throw new OpportunityNotFoundError(id);
    }

    const allowed = STATUS_TRANSITIONS[opp.status];
    if (!allowed.includes(status)) {
      throw new InvalidTransitionError(id, opp.status, status, [...allowed]);
    }
    if (options.falsePositive !== undefined && status !== 'rejected') {
      throw new Error('Only a rejection can say whether the finding is a false positive.');
    }

    const now = new Date().toISOString();
    // A blank reason is no reason. Reopened (proposed), it is undecided again: the reason of the
    // decision it leaves does not follow it; other moves keep the last reason unless given a new one.
    const given = reason?.trim() ? reason : undefined;
    const decisionReason = given ?? (status === 'proposed' ? undefined : opp.decision_reason);
    const { false_positive, decision_reason, came_back_at, before_decision: _replaced, ...rest } = opp;
    const updated: Opportunity = {
      ...rest,
      status,
      updated_at: now,
      before_decision: {
        at: now,
        status: opp.status,
        ...(decision_reason !== undefined ? { decision_reason } : {}),
        ...(false_positive !== undefined ? { false_positive } : {}),
        ...(came_back_at !== undefined ? { came_back_at } : {}),
        ...(opp.implemented_at !== undefined ? { implemented_at: opp.implemented_at } : {}),
      },
      ...(decisionReason ? { decision_reason: decisionReason } : {}),
      implemented_at: status === 'implemented' ? now : opp.implemented_at,
      ...(status === 'rejected' ? { false_positive: options.falsePositive ?? false } : {}),
    };

    this.store.set(id, updated);
    return updated;
  }

  /**
   * Undo the latest decision on an opportunity: it is again as it was before
   * it, its earlier reason and its news of having come back included.
   *
   * @throws {NothingToUndoError} If nothing was decided since the latest analysis.
   */
  undo(id: string): Opportunity {
    const opp = this.store.get(id);
    if (!opp) throw new OpportunityNotFoundError(id);
    if (!opp.before_decision) throw new NothingToUndoError(id);
    const { before_decision, status: _status, decision_reason: _reason, false_positive: _wrong, came_back_at: _back, implemented_at: _done, ...rest } = opp;
    const { at: _at, ...before } = before_decision;
    const undone: Opportunity = { ...rest, ...before, updated_at: new Date().toISOString() };
    this.store.set(id, undone);
    return undone;
  }

  /**
   * List opportunities, optionally filtering by criteria.
   *
   * @param filters - Optional filter criteria
   * @returns Array of matching opportunities, sorted by composite score
   */
  list(filters?: OpportunityFilters): Opportunity[] {
    let results = Array.from(this.store.values());

    if (filters) {
      if (filters.category !== undefined) {
        results = results.filter((o) => o.category === filters.category);
      }
      if (filters.status === 'open') {
        results = results.filter((o) => !CLOSED_STATUSES.has(o.status));
      } else if (filters.status === 'closed') {
        results = results.filter((o) => CLOSED_STATUSES.has(o.status));
      } else if (filters.status !== undefined) {
        results = results.filter((o) => o.status === filters.status);
      }
      if (filters.severity !== undefined) {
        results = results.filter((o) => o.severity === filters.severity);
      }
      if (filters.minConfidence !== undefined) {
        const min = filters.minConfidence;
        results = results.filter((o) => o.confidence >= min);
      }
    }

    return rankOpportunities(results);
  }

  /**
   * Retrieve a single opportunity by ID.
   *
   * @param id - Opportunity UUID
   * @returns The opportunity, or undefined if not found
   */
  get(id: string): Opportunity | undefined {
    return this.store.get(id);
  }

  /**
   * Get the top N opportunities by composite score.
   *
   * @param n - Number of top opportunities to return
   * @returns Array of top-N opportunities sorted by score (descending)
   */
  getTopN(n: number): Opportunity[] {
    return rankOpportunities(Array.from(this.store.values())).slice(0, n);
  }

  /**
   * Record the actual measured impact after implementation.
   *
   * @param id - Opportunity UUID
   * @param impact - The measured post-implementation impact
   * @returns The updated opportunity
   * @throws {Error} If the opportunity is not found
   */
  recordActualImpact(id: string, impact: Impact): Opportunity {
    const opp = this.store.get(id);
    if (!opp) {
      throw new Error(`Opportunity not found: ${id}`);
    }

    const updated: Opportunity = {
      ...opp,
      actual_impact: impact,
      updated_at: new Date().toISOString(),
    };

    this.store.set(id, updated);
    return updated;
  }

  /**
   * Import opportunities from a JSON array. Each record is validated
   * against the Opportunity schema; invalid records are skipped with
   * errors collected.
   *
   * @param data - Array of opportunity-like objects
   * @returns Object with counts of imported and skipped items, plus errors
   */
  import(data: unknown[]): { imported: number; skipped: number; errors: string[] } {
    const errors: string[] = [];
    let imported = 0;
    let skipped = 0;

    for (const item of data) {
      const result = OpportunitySchema.safeParse(item);
      if (result.success) {
        this.store.set(result.data.id, result.data);
        imported++;
      } else {
        skipped++;
        const id = (item as Record<string, unknown>)?.['id'] ?? 'unknown';
        errors.push(`Invalid opportunity (id: ${String(id)}): ${result.error.message}`);
      }
    }

    return { imported, skipped, errors };
  }

  /**
   * Save all opportunities to a JSON file on disk.
   *
   * @param path - Absolute or relative file path
   * @throws {Error} If the write fails
   */
  async save(path: string): Promise<void> {
    const all = Array.from(this.store.values());
    const json = JSON.stringify(all, null, 2);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, json, 'utf-8');
  }

  /**
   * Load opportunities from a JSON file on disk, replacing the current
   * store contents.
   *
   * @param path - Absolute or relative file path
   * @returns Import results (imported / skipped / errors)
   * @throws {Error} If the file cannot be read or parsed
   */
  async load(path: string): Promise<{ imported: number; skipped: number; errors: string[] }> {
    const raw = await readFile(path, 'utf-8');
    const parsed: unknown = JSON.parse(raw);

    if (!Array.isArray(parsed)) {
      throw new Error(`Expected JSON array in ${path}, got ${typeof parsed}`);
    }

    this.store.clear();
    return this.import(parsed);
  }

  /**
   * Get the total count of stored opportunities.
   *
   * @returns Number of opportunities in the manager
   */
  get count(): number {
    return this.store.size;
  }
}
