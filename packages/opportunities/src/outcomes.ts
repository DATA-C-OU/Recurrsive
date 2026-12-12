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
 *   selected or failed, or required evidence unavailable) was not checked:
 *   it is carried over unchanged, never counted as fixed or gone; the same
 *   for a rule that ran on evidence that shows only what is there (a git
 *   history shorter than its window), when it did not find it;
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
  /**
   * Rules that ran on evidence that shows what is there but not what is not (a git history shorter than
   * its window): what they found counts, but their silence was not a check, so an opportunity of theirs
   * that they did not find is carried over unchanged, never closed as no longer detected.
   */
  partial?: ReadonlySet<string>;
  /**
   * Files each rule ran over but could not judge this time: an opportunity of a rule whose locations left
   * such a file was not fixed there, so it is carried over unchanged, never closed or counted as progress.
   */
  notAssessed?: ReadonlyMap<string, ReadonlySet<string>>;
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

/** The rule that found an opportunity (each rule's findings make one opportunity). */
export function ruleOf(o: Opportunity): string {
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

/** What became of one opportunity: how it is kept now, and what goes to the outcomes when something happened to it. */
interface Step {
  opportunity: Opportunity;
  outcome?: Outcome;
}

/** Closed by an analysis, not by a person: it had stopped firing, or every location of it was suppressed. */
const closedByAnalysis = (o: Opportunity): boolean => o.status === 'archived' && (o.resolution === 'no_longer_detected' || o.resolution === 'suppressed');

/** The current opportunity with the previous one's measured impact, when it has one. */
const withImpactOf = (old: Opportunity, carried: Opportunity): Opportunity => ({ ...carried, ...(old.actual_impact ? { actual_impact: old.actual_impact } : {}) });

/** One comparison of two analyses: what the second one checked, and each case an opportunity can be in. */
class Reconciliation {
  private readonly day: string;

  constructor(private readonly now: string, private readonly scope: ReconcileScope) {
    this.day = now.slice(0, 10);
  }

  /** Of `left` locations that are no longer counted, how many a suppression written since the previous run took out (never more than left). */
  private suppressedOf(rule: string, left: number): number {
    const written = (this.scope.suppressed?.after[rule] ?? 0) - (this.scope.suppressed?.before?.[rule] ?? 0);
    return Math.min(Math.max(0, left), Math.max(0, written));
  }

  /**
   * Whether the rule changed between the two analyses: what it stated it
   * detects when the opportunity was last built is known, what it states now
   * is known, and they differ. Unknown on either side is taken as unchanged.
   */
  private ruleChanged(old: Opportunity, cur?: Opportunity): boolean {
    const now = cur?.rule_basis ?? this.scope.ruleBasis?.[ruleOf(old)];
    return old.rule_basis !== undefined && now !== undefined && old.rule_basis !== now;
  }

  private outcome(o: Opportunity, kind: OutcomeKind, before: number, after: number, hidden = 0): Outcome {
    return { opportunityId: o.id, ruleId: ruleOf(o), kind, before, after, ...(hidden > 0 ? { suppressed: hidden } : {}), at: this.now };
  }

  /** An opportunity the previous run did not have. */
  firstSeen(cur: Opportunity): Step {
    return { opportunity: cur, outcome: this.outcome(cur, 'new', 0, occurrences(cur)) };
  }

  /** One the previous run had and that fires now: its decision carries over, and its status says what the two counts show. */
  stillFiring(old: Opportunity, cur: Opportunity): Step {
    const carried: Opportunity = {
      ...cur,
      status: old.status,
      created_at: old.created_at,
      ...(old.decision_reason ? { decision_reason: old.decision_reason } : {}),
      ...(old.status === 'rejected' && old.false_positive !== undefined ? { false_positive: old.false_positive } : {}),
      ...(old.implemented_at ? { implemented_at: old.implemented_at } : {}),
      ...(old.explanation && !cur.explanation ? { explanation: old.explanation } : {}),
    };
    if (closedByAnalysis(old)) return this.detectedAgain(carried);
    // A person's decision stands while the rule still fires
    if (old.status === 'archived' || old.status === 'rejected') return { opportunity: withImpactOf(old, carried) };
    if (old.status === 'validated') return this.ruleChanged(old, cur) ? this.foundByChangedRule(carried) : this.regressed(carried);
    return this.progress(old, carried, this.ruleChanged(old, cur)) ?? { opportunity: withImpactOf(old, carried) };
  }

  /** It had stopped firing (or been suppressed) without a person's decision and fires again: open it again. */
  private detectedAgain(carried: Opportunity): Step {
    const { resolution: _gone, ...rest } = carried;
    return { opportunity: { ...rest, status: 'proposed', decision_reason: `Detected again on ${this.day}.` }, outcome: this.outcome(carried, 'new', 0, occurrences(carried)) };
  }

  /** It fires under a rule that is not the one it was validated with: what the rule sees now, not a fix undone. */
  private foundByChangedRule(carried: Opportunity): Step {
    const after = occurrences(carried);
    return {
      opportunity: {
        ...carried,
        status: 'proposed',
        decision_reason: `Found on ${this.day} by a rule that has changed since this was validated: ${plural(after, 'occurrence')}. Not a regression: the two analyses did not check the same thing.`,
      },
      outcome: this.outcome(carried, 'new', 0, after),
    };
  }

  /** It was fixed and is back. */
  private regressed(carried: Opportunity): Step {
    const after = occurrences(carried);
    return {
      opportunity: {
        ...carried,
        status: 'proposed',
        decision_reason: `Regressed on ${this.day}: ${plural(after, 'occurrence')} after being validated.`,
        actual_impact: impact(`Regressed: rule fires again (${after}).`, 0, after),
      },
      outcome: this.outcome(carried, 'regressed', 0, after),
    };
  }

  /** Being worked on, and fewer than before by more than the suppressions account for: some were fixed. Nothing when not, or when the rule changed. */
  private progress(old: Opportunity, carried: Opportunity, ruleChanged: boolean): Step | undefined {
    const before = occurrences(old);
    const after = occurrences(carried);
    const hidden = this.suppressedOf(ruleOf(carried), before - after);
    if (ruleChanged || !WORKED_ON.has(old.status) || after + hidden >= before || this.leftUnjudged(old)) return undefined;
    const outcome = this.outcome(carried, 'progress', before, after, hidden);
    return { opportunity: { ...carried, actual_impact: impact(`Progress: ${outcomeCounts(outcome)}.`, before, after) }, outcome };
  }

  /** Whether one of its locations is in a file its rule could not judge this time: what left there was not fixed. */
  private leftUnjudged(old: Opportunity): boolean {
    const unjudged = this.scope.notAssessed?.get(ruleOf(old));
    return unjudged !== undefined && old.locations.some((l) => unjudged.has(l.file));
  }

  /** One the previous run had and that does not fire now. */
  noLongerFiring(old: Opportunity): Step {
    if (old.status === 'validated' || old.status === 'archived' || old.status === 'rejected') return { opportunity: old };
    // Its rule did not run this time, or ran on less than it reads: its absence was not checked, nothing changes
    if (this.scope.rulesRun && !this.scope.rulesRun.has(ruleOf(old))) return { opportunity: old };
    if (this.scope.partial?.has(ruleOf(old))) return { opportunity: old };
    if (this.leftUnjudged(old)) return { opportunity: old };
    const before = occurrences(old);
    // What left the count by a suppression is not a fix; what left beside it is
    const hidden = this.suppressedOf(ruleOf(old), before);
    if (hidden > 0 && hidden === before) return this.suppressedAway(old, before);
    // Under a rule that changed, a count that fell to 0 does not show that anyone fixed anything
    const changed = this.ruleChanged(old);
    return WORKED_ON.has(old.status) && !changed ? this.verified(old, before, hidden) : this.gone(old, before, hidden, changed);
  }

  /** Every location that was there is suppressed in the repository: closed on purpose, not fixed. */
  private suppressedAway(old: Opportunity, before: number): Step {
    return {
      opportunity: {
        ...old,
        status: 'archived',
        resolution: 'suppressed',
        updated_at: this.now,
        decision_reason: `Suppressed in the repository on ${this.day} (recurrsive-ignore): every location was accepted on purpose. Not counted as a fix.`,
      },
      outcome: this.outcome(old, 'suppressed', before, 0),
    };
  }

  /** A tracked change made the rule stop firing. */
  private verified(old: Opportunity, before: number, hidden: number): Step {
    const outcome = this.outcome(old, 'validated', before, 0, hidden);
    return {
      opportunity: { ...old, status: 'validated', resolution: 'verified', validated_at: this.now, updated_at: this.now, actual_impact: impact(`Verified by re-analysis: ${outcomeCounts(outcome)}.`, before, 0) },
      outcome,
    };
  }

  /** It stopped firing and that shows no fix: nobody was working on it, or its rule changed. */
  private gone(old: Opportunity, before: number, hidden: number, ruleChanged: boolean): Step {
    const outcome = this.outcome(old, 'resolved_untracked', before, 0, hidden);
    const counts = outcomeCounts(outcome);
    return {
      opportunity: {
        ...old,
        status: 'archived',
        resolution: 'no_longer_detected',
        updated_at: this.now,
        decision_reason: ruleChanged
          ? `No longer detected on ${this.day} (${counts}): the rule has changed since the analysis before, so this does not show a fix. Not counted as a fix.`
          : `No longer detected on ${this.day} (${counts}) without a tracked change: fixed outside Recurrsive, or the rules changed. Not counted as a fix.`,
      },
      outcome,
    };
  }
}

/** Merge the previous run's decisions into the current run and verify outcomes. */
export function reconcileOpportunities(previous: readonly Opportunity[], current: readonly Opportunity[], now: string, scope: ReconcileScope = {}): ReconcileResult {
  const reconciliation = new Reconciliation(now, scope);
  const prev = new Map(previous.map((o) => [o.id, o]));
  const steps: Step[] = [];
  for (const cur of current) {
    const old = prev.get(cur.id);
    prev.delete(cur.id);
    steps.push(old ? reconciliation.stillFiring(old, cur) : reconciliation.firstSeen(cur));
  }
  // What is left of the previous run no longer fires
  for (const old of prev.values()) steps.push(reconciliation.noLongerFiring(old));
  return { opportunities: steps.map((s) => s.opportunity), outcomes: steps.flatMap((s) => (s.outcome ? [s.outcome] : [])) };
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
