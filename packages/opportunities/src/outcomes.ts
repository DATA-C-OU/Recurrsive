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
 * - an outcome compares two analyses made by the same rule. Where the rule
 *   changed in between (what it says it detects is not what it said), the
 *   two counts are not a before and an after of the code: a validated
 *   opportunity that fires is reopened as found by the changed rule, never
 *   as a regression; one that was being worked on and no longer fires is
 *   not credited as a fix; and no progress is recorded;
 * - opportunities that disappear without having been worked on are reported
 *   as resolved (e.g. fixed outside the tracked flow) and kept for history;
 * - an opportunity whose rule did not run (turned off, its analyzer not
 *   selected or failed) was not checked: it is carried over unchanged, never
 *   counted as fixed or gone;
 * - locations taken out by suppressions written in the repository are not a
 *   fix: they are counted apart from the locations that were fixed. Fixes
 *   next to a suppression are still fixes (progress, or a validation that
 *   says how many were fixed and how many suppressed); an opportunity whose
 *   every remaining location was suppressed is closed as `suppressed`.
 */

import { plural } from '@recurrsive/core';
import type { Impact, Opportunity, OpportunityStatus, RuleFeedback } from '@recurrsive/core';

/**
 * - validated: a tracked change (accepted → implemented) made the rule stop firing
 * - progress: fewer occurrences than before a tracked change
 * - regressed: a validated opportunity fires again
 * - resolved_untracked: stopped firing without a tracked change, or under a rule that changed in between (archived as no longer detected; not counted as a fix)
 * - suppressed: every location that left was suppressed in the repository (closed; not counted as a fix)
 * - new: first seen (or detected again after being no longer detected)
 */
export type OutcomeKind = 'validated' | 'progress' | 'regressed' | 'resolved_untracked' | 'suppressed' | 'new';

/** What the analysis checked, so an absence is read correctly. */
export interface ReconcileScope {
  /** Rules that ran; an opportunity of any other rule was not checked and is carried over unchanged. Omitted: every rule ran. */
  rulesRun?: ReadonlySet<string>;
  /** What each rule detects, as it states it now: said for the rules that found nothing this time, whose opportunities do not carry it. Omitted: not known, and every rule is taken as unchanged. */
  ruleBasis?: Readonly<Record<string, string>>;
  /** Locations each rule had suppressed in the repository, in the previous run and in this one. */
  suppressed?: { before?: Readonly<Record<string, number>>; after: Readonly<Record<string, number>> };
}

export interface Outcome {
  opportunityId: string;
  ruleId: string;
  kind: OutcomeKind;
  before: number;
  after: number;
  /** Of the locations that left the count, how many left by a suppression written in the repository, not by a fix. Absent when none did. */
  suppressed?: number;
  at: string;
}

/**
 * An outcome's counts in words, the same on every surface: "11 → 0
 * occurrences (10 fixed, 1 suppressed in the repository)". The part in
 * brackets is said only when a suppression took locations out, so a count
 * that fell is never read as that many fixes. What left without a tracked
 * change is "no longer detected", never "fixed".
 */
export function outcomeCounts(outcome: Pick<Outcome, 'kind' | 'before' | 'after' | 'suppressed'>): string {
  const counts = `${outcome.before} → ${plural(outcome.after, 'occurrence')}`;
  const hidden = outcome.suppressed ?? 0;
  if (hidden === 0) return counts;
  const rest = Math.max(0, outcome.before - outcome.after - hidden);
  return `${counts} (${rest} ${outcome.kind === 'resolved_untracked' ? 'no longer detected' : 'fixed'}, ${hidden} suppressed in the repository)`;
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

/** Merge the previous run's decisions into the current run and verify outcomes. */
export function reconcileOpportunities(previous: readonly Opportunity[], current: readonly Opportunity[], now: string, scope: ReconcileScope = {}): ReconcileResult {
  const prev = new Map(previous.map((o) => [o.id, o]));
  const suppressedNow = (rule: string) => scope.suppressed?.after[rule] ?? 0;
  /** Locations suppressed since the previous run: they left the count without a fix. */
  const newlySuppressed = (rule: string) => Math.max(0, suppressedNow(rule) - (scope.suppressed?.before?.[rule] ?? 0));
  /** Of `left` locations that are no longer counted, how many a suppression took out (never more than left). */
  const suppressedOf = (rule: string, left: number) => Math.min(Math.max(0, left), newlySuppressed(rule));
  /**
   * Whether the rule changed between the two analyses: what it stated it
   * detects when the opportunity was last built is known, what it states now
   * is known, and they differ. Unknown on either side is taken as unchanged.
   */
  const ruleChanged = (old: Opportunity, cur?: Opportunity): boolean => {
    const now = cur?.rule_basis ?? scope.ruleBasis?.[ruleOf(old)];
    return old.rule_basis !== undefined && now !== undefined && old.rule_basis !== now;
  };
  /** The outcome's `suppressed`, when there is something to say. */
  const hiddenPart = (hidden: number): { suppressed?: number } => (hidden > 0 ? { suppressed: hidden } : {});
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
    } else if (old.status === 'validated' && ruleChanged(old, cur)) {
      // It fires under a rule that is not the one it was validated with: what the rule sees now, not a fix undone
      out.push({
        ...carried,
        status: 'proposed',
        decision_reason: `Found on ${now.slice(0, 10)} by a rule that has changed since this was validated: ${plural(after, 'occurrence')}. Not a regression: the two analyses did not check the same thing.`,
      });
      outcomes.push({ opportunityId: cur.id, ruleId: ruleOf(cur), kind: 'new', before: 0, after, at: now });
    } else if (old.status === 'validated') {
      // It was fixed and is back: a regression.
      out.push({
        ...carried,
        status: 'proposed',
        decision_reason: `Regressed on ${now.slice(0, 10)}: ${plural(after, 'occurrence')} after being validated.`,
        actual_impact: impact(`Regressed: rule fires again (${after}).`, 0, after),
      });
      outcomes.push({ opportunityId: cur.id, ruleId: ruleOf(cur), kind: 'regressed', before: 0, after, at: now });
    } else if (WORKED_ON.has(old.status) && !ruleChanged(old, cur) && after + suppressedOf(ruleOf(cur), before - after) < before) {
      // Fewer than before, and by more than the suppressions account for: some were fixed
      const hidden = hiddenPart(suppressedOf(ruleOf(cur), before - after));
      out.push({ ...carried, actual_impact: impact(`Progress: ${outcomeCounts({ kind: 'progress', before, after, ...hidden })}.`, before, after) });
      outcomes.push({ opportunityId: cur.id, ruleId: ruleOf(cur), kind: 'progress', before, after, ...hidden, at: now });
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
    // What left the count by a suppression is not a fix; what left beside it is
    const hidden = suppressedOf(ruleOf(old), before);
    if (hidden > 0 && hidden === before) {
      // Every location that was there is suppressed in the repository: closed on purpose, not fixed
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
    // Under a rule that changed, a count that fell to 0 does not show that anyone fixed anything
    const changed = ruleChanged(old);
    const tracked = WORKED_ON.has(old.status) && !changed;
    const counts = outcomeCounts({ kind: tracked ? 'validated' : 'resolved_untracked', before, after: 0, ...hiddenPart(hidden) });
    if (tracked) {
      out.push({
        ...old,
        status: 'validated',
        resolution: 'verified',
        validated_at: now,
        updated_at: now,
        actual_impact: impact(`Verified by re-analysis: ${counts}.`, before, 0),
      });
      outcomes.push({ opportunityId: old.id, ruleId: ruleOf(old), kind: 'validated', before, after: 0, ...hiddenPart(hidden), at: now });
    } else {
      out.push({
        ...old,
        status: 'archived',
        resolution: 'no_longer_detected',
        updated_at: now,
        decision_reason: changed
          ? `No longer detected on ${now.slice(0, 10)} (${counts}): the rule has changed since the analysis before, so this does not show a fix. Not counted as a fix.`
          : `No longer detected on ${now.slice(0, 10)} (${counts}) without a tracked change: fixed outside Recurrsive, or the rules changed. Not counted as a fix.`,
      });
      outcomes.push({ opportunityId: old.id, ruleId: ruleOf(old), kind: 'resolved_untracked', before, after: 0, ...hiddenPart(hidden), at: now });
    }
  }

  return { opportunities: out, outcomes };
}

/**
 * What this project's decisions say about each rule: confirmed (accepted or
 * further) and rejected as a false positive. Only rules with at least one
 * such decision are returned; the analyzers calibrate those rules' confidence
 * with them and say so in the detection basis.
 */
export function ruleFeedback(opportunities: readonly Opportunity[]): Record<string, RuleFeedback> {
  const out: Record<string, RuleFeedback> = {};
  for (const o of opportunities) {
    const rule = ruleOf(o);
    const fb = (out[rule] ??= { confirmed: 0, falsePositive: 0 });
    // A rejection says whether the finding was wrong here (false_positive) or real but not worth doing
    if (o.status === 'rejected' && o.false_positive === true) fb.falsePositive++;
    else if (o.status === 'accepted' || o.status === 'in_progress' || o.status === 'implemented' || o.status === 'validated') fb.confirmed++;
  }
  // A rule nobody has decided on has nothing to calibrate with: it keeps its stated precision and basis
  return Object.fromEntries(Object.entries(out).filter(([, fb]) => fb.confirmed + fb.falsePositive > 0));
}
