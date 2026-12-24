/**
 * Outcome verification: close the loop between a decision and the code.
 *
 * Opportunity IDs are stable (one per rule and project), so a new analysis
 * can be compared with the previous one:
 *
 * - decisions (status, reason, timestamps) carry over to the new run;
 * - an opportunity marked `implemented` (or accepted/in progress) whose rule
 *   no longer fires is `validated`, with the before/after occurrence counts
 *   recorded as its actual impact; so is one nobody had accepted, when the
 *   code of every file it was found in changed (or the file is gone): the
 *   person who fixes the first thing the analysis showed, and analyzes
 *   again, has fixed it;
 * - one that still fires keeps its status and records the progress made;
 * - a `validated` opportunity that fires again is reopened as a regression;
 * - an outcome compares two analyses made by the same rule. Where the rule
 *   changed in between (what it says it detects is not what it said), the
 *   two counts are not a before and an after of the code: a validated
 *   opportunity that fires is reopened as found by the changed rule, never
 *   as a regression; one that was being worked on and no longer fires is
 *   not credited as a fix; and no progress is recorded;
 * - opportunities that disappear without having been worked on and with no
 *   change to the code they were found in (a change elsewhere, time passing
 *   for a rule that counts commits in a window) are reported as no longer
 *   detected and kept for history, never as fixed;
 * - an opportunity whose rule did not run (turned off, its analyzer not
 *   selected or failed, or required evidence unavailable) was not checked:
 *   it is carried over unchanged, never counted as fixed or gone; the same
 *   for a rule that ran on evidence that shows only what is there (a git
 *   history shorter than its window), when it did not find it;
 * - an opportunity whose rule this version of Recurrsive does not have was
 *   not checked either, and never will be: it is closed saying so, with the
 *   rule that looks for the same thing now when one took its place. Left
 *   open it would stay so for ever, counted by the gate and fixed by
 *   nothing;
 * - locations taken out by suppressions written in the repository are not a
 *   fix: they are counted apart from the locations that were fixed. Fixes
 *   next to a suppression are still fixes (progress, or a validation that
 *   says how many were fixed and how many suppressed); an opportunity whose
 *   every remaining location was suppressed is closed as `suppressed`.
 */

import { plural } from '@recurrsive/core';
import type { Impact, Opportunity, OpportunityStatus, RuleFeedback } from '@recurrsive/core';
import { rankOpportunities } from './ranking.js';

/**
 * - validated: the rule stopped firing after a tracked change (accepted → implemented), or after the code it was found in changed
 * - progress: fewer occurrences than before a tracked change
 * - regressed: a validated opportunity fires again
 * - resolved_untracked: stopped firing with neither a tracked change nor a change to the code it was found in, under a rule that changed in between, or because its rule is gone (archived as no longer detected; not counted as a fix)
 * - suppressed: every location that left was suppressed in the repository (closed; not counted as a fix)
 * - new: first seen (or detected again after being no longer detected)
 */
export type OutcomeKind = 'validated' | 'progress' | 'regressed' | 'resolved_untracked' | 'suppressed' | 'new';

/** What the analysis checked, so an absence is read correctly. */
export interface ReconcileScope {
  /** Rules that ran; an opportunity of any other rule was not checked and is carried over unchanged. Omitted: every rule ran. */
  rulesRun?: ReadonlySet<string>;
  /** Every rule this version has, whether or not it ran. Omitted: not known, and a rule that did not run is taken as one that may run again. */
  rules?: ReadonlySet<string>;
  /** For a rule this version does not have, the title of the one that took its place. */
  replacedBy?: ReadonlyMap<string, string>;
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
  /**
   * This analysis's files by path: the hash of each one's content, and whether it is still the project's own
   * to judge (not written by a tool or copied in). Compared with what an opportunity records of the files it
   * was found in (`found_in`), it says whether the code at its place changed. Omitted: not known, and no
   * code is taken to have changed.
   */
  files?: ReadonlyMap<string, { hash: string; ours: boolean }>;
  /**
   * Whether the analysis before was made by the same version of the engine. When it was not, what a rule no
   * longer reports may be what the engine no longer reads the same way: nothing nobody had accepted is
   * credited as a fix. Omitted: taken as the same.
   */
  sameEngine?: boolean;
  /**
   * Rules whose findings leave with time: they count commits in a window of the git history, which moves.
   * Their silence shows no change to the code, whatever changed in the files meanwhile.
   */
  leaveWithTime?: ReadonlySet<string>;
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
  /** Of a verified fix: when the opportunity was first reported. */
  since?: string;
  at: string;
}

/**
 * An outcome's counts in words, the same on every surface: "11 → 0
 * occurrences (10 fixed, 1 suppressed in the repository)". The part in
 * brackets is said only when a suppression took locations out, so a count
 * that fell is never read as that many fixes. What left with neither a
 * tracked change nor a change to its code is "no longer detected", never
 * "fixed".
 */
export function outcomeCounts(outcome: Pick<Outcome, 'kind' | 'before' | 'after' | 'suppressed'>): string {
  const counts = `${outcome.before} → ${plural(outcome.after, 'occurrence')}`;
  const hidden = outcome.suppressed ?? 0;
  if (hidden === 0) return counts;
  const rest = Math.max(0, outcome.before - outcome.after - hidden);
  return `${counts} (${rest} ${outcome.kind === 'resolved_untracked' ? 'no longer detected' : 'fixed'}, ${hidden} suppressed in the repository)`;
}

/**
 * What changed since the analysis before, in one line, as every surface that compares two analyses says it:
 * "1 validated (fixed, confirmed by this run), 2 new". "no change" when nothing did.
 */
export function describeOutcomes(outcomes: ReadonlyArray<Pick<Outcome, 'kind'>>): string {
  const count = (kind: OutcomeKind): number => outcomes.filter((o) => o.kind === kind).length;
  const parts = ([
    ['validated', 'validated (fixed, confirmed by this run)'],
    ['progress', 'with fewer occurrences'],
    ['regressed', 'regressed'],
    ['resolved_untracked', 'no longer detected (not counted as a fix)'],
    ['suppressed', 'suppressed in the repository'],
    ['new', 'new'],
  ] as const).filter(([kind]) => count(kind) > 0).map(([kind, label]) => `${count(kind)} ${label}`);
  return parts.length > 0 ? parts.join(', ') : 'no change';
}

export interface ReconcileResult {
  opportunities: Opportunity[];
  outcomes: Outcome[];
}

const WORKED_ON: ReadonlySet<OpportunityStatus> = new Set(['accepted', 'in_progress', 'implemented']);

/** The rule that found an opportunity (each rule's findings make one opportunity). */
export function ruleOf(o: Pick<Opportunity, 'tags' | 'reasoning'>): string {
  return o.tags?.[0] ?? o.reasoning.proposer.replace(/^rule:/, '');
}

/** The files a fix changed, named: all of them when few, the first and how many more when many. */
function filesNamed(files: readonly string[]): string {
  return files.length <= 3 ? files.join(', ') : `${files.slice(0, 2).join(', ')} and ${plural(files.length - 2, 'more file')}`;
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
    return { opportunityId: o.id, ruleId: ruleOf(o), kind, before, after, ...(hidden > 0 ? { suppressed: hidden } : {}), ...(kind === 'validated' ? { since: o.created_at } : {}), at: this.now };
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
      ...(old.came_back_at && old.status === 'proposed' ? { came_back_at: old.came_back_at } : {}),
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
        came_back_at: this.now,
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

  /**
   * Whether the code of every file an opportunity was found in is no longer what it was: changed, written where
   * it was missing, or the file gone. Then the files, to name them. Nothing when it does not record its files,
   * when this analysis does not say what its files hold, when another version of the engine made the analysis
   * before, when its rule's findings leave with time, or when one of its files is as it was.
   * A file a tool now writes, or that is now copied in, was not fixed: no rule reports there any more.
   */
  private codeChanged(old: Opportunity): string[] | undefined {
    const now = this.scope.files;
    if (!now || !old.found_in || this.scope.sameEngine === false || this.scope.leaveWithTime?.has(ruleOf(old))) return undefined;
    const files = Object.keys(old.found_in).sort();
    const changed = (file: string): boolean => {
      const before = old.found_in![file];
      const current = now.get(file);
      // gone, when it was there (one a rule located where it was missing has not changed by still missing)
      if (current === undefined) return before !== '';
      return current.ours && current.hash !== before;
    };
    return files.length > 0 && files.every(changed) ? files : undefined;
  }

  /** Whether one of its locations is in a file its rule could not judge this time: what left there was not fixed. */
  private leftUnjudged(old: Opportunity): boolean {
    const unjudged = this.scope.notAssessed?.get(ruleOf(old));
    return unjudged !== undefined && old.locations.some((l) => unjudged.has(l.file));
  }

  /** One the previous run had and that does not fire now. */
  noLongerFiring(old: Opportunity): Step {
    if (old.status === 'validated' || old.status === 'archived' || old.status === 'rejected') return { opportunity: old };
    if (this.scope.rules && !this.scope.rules.has(ruleOf(old))) return this.ruleGone(old);
    // Its rule did not run this time, or ran on less than it reads: its absence was not checked, nothing changes
    if (this.scope.rulesRun && !this.scope.rulesRun.has(ruleOf(old))) return { opportunity: old };
    if (this.scope.partial?.has(ruleOf(old))) return { opportunity: old };
    if (this.leftUnjudged(old)) return { opportunity: old };
    const before = occurrences(old);
    // What left the count by a suppression is not a fix; what left beside it is
    const hidden = this.suppressedOf(ruleOf(old), before);
    if (hidden > 0 && hidden === before) return this.suppressedAway(old, before);
    // Under a rule that changed, a count that fell to 0 does not show that anyone fixed anything
    if (this.ruleChanged(old)) return this.gone(old, before, hidden, 'the rule has changed since the analysis before, so this does not show a fix');
    if (WORKED_ON.has(old.status)) return this.verified(old, before, hidden);
    // Nobody had accepted it: it is a fix when the code it was found in changed, and only gone when it did not
    const files = this.codeChanged(old);
    return files ? this.verified(old, before, hidden, files) : this.gone(old, before, hidden);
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

  /**
   * The rule stopped firing after a tracked change, or (with `changedFiles`) after the code it was found in
   * changed before anyone had accepted it: then the opportunity says so, since no decision of a person does.
   */
  private verified(old: Opportunity, before: number, hidden: number, changedFiles?: readonly string[]): Step {
    const outcome = this.outcome(old, 'validated', before, 0, hidden);
    const counts = outcomeCounts(outcome);
    return {
      opportunity: {
        ...old, status: 'validated', resolution: 'verified', validated_at: this.now, updated_at: this.now,
        ...(changedFiles ? { decision_reason: `Fixed on ${this.day} (${counts}) before it was accepted: the rule no longer reports it, and ${filesNamed(changedFiles)} changed since it did.` } : {}),
        actual_impact: impact(`Verified by re-analysis: ${counts}.`, before, 0),
      },
      outcome,
    };
  }

  /**
   * It stopped firing and that shows no fix: nobody was working on it and the code it was found in did not
   * change, or `because` of something else than the code.
   */
  private gone(old: Opportunity, before: number, hidden: number, because?: string): Step {
    const outcome = this.outcome(old, 'resolved_untracked', before, 0, hidden);
    return this.archived(old, outcome, `No longer detected on ${this.day} (${outcomeCounts(outcome)})${because ? `: ${because}` : this.whyGone(old)}. Not counted as a fix.`);
  }

  /** Why one nobody was working on is no longer detected, as far as this analysis can say. */
  private whyGone(old: Opportunity): string {
    if (!old.found_in || !this.scope.files) return ' without a tracked change: fixed outside Recurrsive, or the rules changed';
    if (this.scope.sameEngine === false) return ': another version of Recurrsive made the analysis before, so this does not show a fix';
    return ' with no change to all of the code it was found in: resolved by a change elsewhere, or with time';
  }

  /** The rule that found it is not one of this version's: no analysis will look for it again, so it is closed, and says what does look now. */
  private ruleGone(old: Opportunity): Step {
    const now = this.scope.replacedBy?.get(ruleOf(old));
    return this.archived(old, this.outcome(old, 'resolved_untracked', occurrences(old), 0),
      `Closed on ${this.day}: this version of Recurrsive no longer has the rule that found it (${ruleOf(old)}), so no analysis checks it. ${now ? `"${now}" looks for this now. ` : ''}Not counted as a fix.`);
  }

  private archived(old: Opportunity, outcome: Outcome, decision_reason: string): Step {
    return { opportunity: { ...old, status: 'archived', resolution: 'no_longer_detected', updated_at: this.now, decision_reason }, outcome };
  }
}

/** Merge the previous run's decisions into the current run and verify outcomes. */
export function reconcileOpportunities(previous: readonly Opportunity[], current: readonly Opportunity[], now: string, scope: ReconcileScope = {}): ReconcileResult {
  const reconciliation = new Reconciliation(now, scope);
  // A decision is undone before an analysis judges it, not after
  const prev = new Map(previous.map(({ before_decision: _undone, ...o }): [string, Opportunity] => [o.id, o]));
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

/** One opportunity as it was and as it is: whether someone decided on it in between. */
const sameDecision = (a: Opportunity | undefined, b: Opportunity): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** An analysis judged against the decisions it began from, and all it needs to be judged again. */
export interface Judgment extends ReconcileResult {
  /** The opportunities it was judged against. */
  readonly against: readonly Opportunity[];
  /** The same judgment against other decisions. */
  readonly judge: (previous: readonly Opportunity[]) => ReconcileResult;
}

/** Judge a run against the decisions as they are now, keeping what judging it again needs. */
export function judgeRun(previous: readonly Opportunity[], current: readonly Opportunity[], now: string, scope: ReconcileScope = {}): Judgment {
  const judge = (before: readonly Opportunity[]): ReconcileResult => {
    const { opportunities, outcomes } = reconcileOpportunities(before, current, now, scope);
    return { opportunities: rankOpportunities(opportunities), outcomes };
  };
  return { ...judge(previous), against: previous, judge };
}

/**
 * What a run leaves, by the decisions as they are when it ends. An analysis
 * takes a while (a model's reading, minutes), and whoever decides meanwhile
 * decides on what the run began from: what they decided is judged with the
 * run, and never written over by it. Everything nobody touched stays as the
 * run and its reading made it.
 *
 * @param judgment - The run judged when its reading began.
 * @param read - Its opportunities with what the reading said of them.
 * @param latest - The opportunities of the analysis before, as they are now.
 */
export function settleRun(judgment: Judgment, read: readonly Opportunity[], latest: readonly Opportunity[]): ReconcileResult {
  const began = new Map(judgment.against.map((o) => [o.id, o]));
  const decided = new Set(latest.filter((o) => !sameDecision(began.get(o.id), o)).map((o) => o.id));
  if (decided.size === 0) return { opportunities: [...read], outcomes: judgment.outcomes };
  const again = judgment.judge(latest);
  const said = new Map(read.map((o) => [o.id, o]));
  const opportunities = again.opportunities.map((o): Opportunity => {
    const reading = said.get(o.id);
    if (!reading) return o;
    return decided.has(o.id) ? { ...o, ...(reading.explanation ? { explanation: reading.explanation } : {}) } : reading;
  });
  return { opportunities: rankOpportunities(opportunities), outcomes: again.outcomes };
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
