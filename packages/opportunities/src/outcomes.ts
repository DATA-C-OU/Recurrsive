/**
 * Outcome verification: close the loop between a decision and the code.
 *
 * Opportunity IDs are stable (one per rule and project), so a new analysis
 * can be compared with the previous one:
 *
 * - decisions (status, reason, timestamps) carry over to the new run;
 * - an opportunity marked `implemented` (or accepted/in progress) whose rule
 *   no longer fires is `validated`, with the before/after occurrence counts
 *   recorded as its actual impact;
 * - one that still fires keeps its status and records the progress made;
 * - a `validated` opportunity that fires again is reopened as a regression;
 * - opportunities that disappear without having been worked on are reported
 *   as resolved (e.g. fixed outside the tracked flow) and kept for history;
 * - an opportunity whose rule did not run (turned off, its analyzer not
 *   selected or failed) was not checked: it is carried over unchanged, never
 *   counted as fixed or gone;
 * - locations taken out by suppressions written in the repository are not a
 *   fix: they count neither as progress nor as a validation, and an
 *   opportunity whose every location is suppressed is closed as `suppressed`.
 */

import type { Impact, Opportunity, OpportunityStatus, RuleFeedback } from '@recurrsive/core';

/**
 * - validated: a tracked change (accepted → implemented) made the rule stop firing
 * - progress: fewer occurrences than before a tracked change
 * - regressed: a validated opportunity fires again
 * - resolved_untracked: stopped firing without a tracked change (archived as no longer detected; not counted as a fix)
 * - suppressed: every location is suppressed in the repository (closed; not counted as a fix)
 * - new: first seen (or detected again after being no longer detected)
 */
export type OutcomeKind = 'validated' | 'progress' | 'regressed' | 'resolved_untracked' | 'suppressed' | 'new';

/** What the analysis checked, so an absence is read correctly. */
export interface ReconcileScope {
  /** Rules that ran; an opportunity of any other rule was not checked and is carried over unchanged. Omitted: every rule ran. */
  rulesRun?: ReadonlySet<string>;
  /** Locations each rule had suppressed in the repository, in the previous run and in this one. */
  suppressed?: { before?: Readonly<Record<string, number>>; after: Readonly<Record<string, number>> };
}

export interface Outcome {
  opportunityId: string;
  ruleId: string;
  kind: OutcomeKind;
  before: number;
  after: number;
  at: string;
}

export interface ReconcileResult {
  opportunities: Opportunity[];
  outcomes: Outcome[];
}

const WORKED_ON: ReadonlySet<OpportunityStatus> = new Set(['accepted', 'in_progress', 'implemented']);

function ruleOf(o: Opportunity): string {
  return o.tags?.[0] ?? o.reasoning.proposer.replace(/^rule:/, '');
}

function occurrences(o: Opportunity): number {
  return o.locations.length;
}

function impact(summary: string, before: number, after: number): Impact {
  return {
    summary,
    metrics: [{ name: 'occurrences', current_value: after, expected_value: 0, change_percent: before > 0 ? Math.round(((after - before) / before) * 100) : 0, direction: after < before ? 'decrease' : after > before ? 'increase' : 'unchanged' }],
    affected_services: [],
  };
}

/**
 * Records closed before `resolution` existed: an untracked disappearance was
 * stored as "validated" with this reason. It was never a verified fix.
 */
function normalizeLegacy(o: Opportunity): Opportunity {
  if (o.status === 'validated' && !o.resolution && o.decision_reason?.startsWith('Resolved without being tracked')) {
    const { actual_impact: _claim, validated_at: _at, ...rest } = o;
    return { ...rest, status: 'archived', resolution: 'no_longer_detected', decision_reason: 'No longer detected without a tracked change (recorded before fixes and disappearances were told apart). Not counted as a fix.' };
  }
  return o;
}

/** Merge the previous run's decisions into the current run and verify outcomes. */
export function reconcileOpportunities(previous: readonly Opportunity[], current: readonly Opportunity[], now: string, scope: ReconcileScope = {}): ReconcileResult {
  const prev = new Map(previous.map((o) => [o.id, normalizeLegacy(o)]));
  const suppressedNow = (rule: string) => scope.suppressed?.after[rule] ?? 0;
  /** Locations suppressed since the previous run: they left the count without a fix. */
  const newlySuppressed = (rule: string) => Math.max(0, suppressedNow(rule) - (scope.suppressed?.before?.[rule] ?? 0));
  const outcomes: Outcome[] = [];
  const out: Opportunity[] = [];

  for (const cur of current) {
    const old = prev.get(cur.id);
    prev.delete(cur.id);
    const after = occurrences(cur);
    if (!old) {
      out.push(cur);
      outcomes.push({ opportunityId: cur.id, ruleId: ruleOf(cur), kind: 'new', before: 0, after, at: now });
      continue;
    }
    const before = occurrences(old);
    const carried: Opportunity = {
      ...cur,
      status: old.status,
      created_at: old.created_at,
      ...(old.decision_reason ? { decision_reason: old.decision_reason } : {}),
      ...(old.status === 'rejected' && old.false_positive !== undefined ? { false_positive: old.false_positive } : {}),
      ...(old.implemented_at ? { implemented_at: old.implemented_at } : {}),
      ...(old.explanation && !cur.explanation ? { explanation: old.explanation } : {}),
    };
    if (old.status === 'archived' && (old.resolution === 'no_longer_detected' || old.resolution === 'suppressed')) {
      // It had stopped firing (or been suppressed) without a person's decision and fires again: open it again.
      const { resolution: _gone, ...rest } = carried;
      out.push({ ...rest, status: 'proposed', decision_reason: `Detected again on ${now.slice(0, 10)}.` });
      outcomes.push({ opportunityId: cur.id, ruleId: ruleOf(cur), kind: 'new', before: 0, after, at: now });
    } else if (old.status === 'archived' || old.status === 'rejected') {
      // A person's decision stands while the rule still fires.
      out.push({ ...carried, ...(old.actual_impact ? { actual_impact: old.actual_impact } : {}) });
    } else if (old.status === 'validated') {
      // It was fixed and is back: a regression.
      out.push({
        ...carried,
        status: 'proposed',
        decision_reason: `Regressed on ${now.slice(0, 10)}: ${after} occurrence(s) after being validated.`,
        actual_impact: impact(`Regressed: rule fires again (${after}).`, 0, after),
      });
      outcomes.push({ opportunityId: cur.id, ruleId: ruleOf(cur), kind: 'regressed', before: 0, after, at: now });
    } else if (WORKED_ON.has(old.status) && after + newlySuppressed(ruleOf(cur)) < before) {
      out.push({ ...carried, actual_impact: impact(`Progress: ${before} → ${after} occurrence(s).`, before, after) });
      outcomes.push({ opportunityId: cur.id, ruleId: ruleOf(cur), kind: 'progress', before, after, at: now });
    } else {
      out.push({ ...carried, ...(old.actual_impact ? { actual_impact: old.actual_impact } : {}) });
    }
  }

  // Opportunities that no longer fire.
  for (const old of prev.values()) {
    const before = occurrences(old);
    if (old.status === 'validated' || old.status === 'archived' || old.status === 'rejected') {
      out.push(old);
      continue;
    }
    // Its rule did not run this time: nothing was checked, nothing changes
    if (scope.rulesRun && !scope.rulesRun.has(ruleOf(old))) {
      out.push(old);
      continue;
    }
    // Every location is suppressed in the repository: closed on purpose, not fixed
    if (suppressedNow(ruleOf(old)) > 0) {
      out.push({
        ...old,
        status: 'archived',
        resolution: 'suppressed',
        updated_at: now,
        decision_reason: `Suppressed in the repository on ${now.slice(0, 10)} (recurrsive-ignore): every location was accepted on purpose. Not counted as a fix.`,
      });
      outcomes.push({ opportunityId: old.id, ruleId: ruleOf(old), kind: 'suppressed', before, after: 0, at: now });
      continue;
    }
    if (WORKED_ON.has(old.status)) {
      out.push({
        ...old,
        status: 'validated',
        resolution: 'verified',
        validated_at: now,
        updated_at: now,
        actual_impact: impact(`Verified by re-analysis: ${before} → 0 occurrence(s).`, before, 0),
      });
      outcomes.push({ opportunityId: old.id, ruleId: ruleOf(old), kind: 'validated', before, after: 0, at: now });
    } else {
      out.push({
        ...old,
        status: 'archived',
        resolution: 'no_longer_detected',
        updated_at: now,
        decision_reason: `No longer detected on ${now.slice(0, 10)} (${before} → 0) without a tracked change: fixed outside Recurrsive, or the rules changed. Not counted as a fix.`,
      });
      outcomes.push({ opportunityId: old.id, ruleId: ruleOf(old), kind: 'resolved_untracked', before, after: 0, at: now });
    }
  }

  return { opportunities: out, outcomes };
}

export function ruleFeedback(opportunities: readonly Opportunity[]): Record<string, RuleFeedback> {
  const out: Record<string, RuleFeedback> = {};
  for (const o of opportunities) {
    const rule = ruleOf(o);
    const fb = (out[rule] ??= { confirmed: 0, falsePositive: 0 });
    // An explicit answer wins; rejections recorded before it was asked fall back to their reason's words
    if (o.status === 'rejected' && (o.false_positive ?? /false[ _-]?positive/i.test(o.decision_reason ?? ''))) fb.falsePositive++;
    else if (o.status === 'accepted' || o.status === 'in_progress' || o.status === 'implemented' || o.status === 'validated') fb.confirmed++;
  }
  return out;
}
