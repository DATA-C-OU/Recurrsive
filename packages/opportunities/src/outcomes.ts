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
 * - one that still fires keeps its status, and a count that moved is always
 *   accounted for: fewer occurrences are progress when it was being worked
 *   on, or when the code of every file that has fewer changed (a part fixed
 *   before anyone accepted it is a part fixed); more occurrences under the
 *   same rule and engine are said as more; and a count that moved with no
 *   change of the code to show for it (the rule or the engine changed, the
 *   places were suppressed, their file was not judged this time, or they
 *   left code nobody touched) is said as counted differently, with why;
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
 * - a person's decision stands while the rule still fires, for what it was
 *   a decision about: one set aside as real but not worth doing, or
 *   archived, is theirs whatever is added to it, and its count is not
 *   followed; one rejected as a false positive was judged by the places it
 *   had, so with more of them (same rule, same engine) it is open again;
 * - an opportunity whose rule did not run (turned off, its analyzer not
 *   selected or failed, or required evidence unavailable) was not checked:
 *   it is carried over unchanged, never counted as fixed or gone; the same
 *   for a rule that ran on evidence that shows only what is there (a git
 *   history shorter than its window), when it did not find it;
 * - an opportunity whose rule this version of the product does not have was
 *   not checked either, and never will be: it is closed saying so, with the
 *   rule that looks for the same thing now when one took its place. Left
 *   open it would stay so for ever, counted by the gate and fixed by
 *   nothing;
 * - every opportunity keeps how many of its places were there before the
 *   code added to it (`baseline`, see `baseline.ts`): all of them at a first
 *   analysis; and what a later analysis finds more of is added by the code
 *   only when the same rule, by the same engine, looked both times and found
 *   fewer. A rule that reads the history never shows that (its count moves
 *   with time), and one that reads what is outside the repository (the
 *   advisories on a package) shows it in the files that changed;
 * - locations taken out by suppressions written in the repository are not a
 *   fix: they are counted apart from the locations that were fixed. Fixes
 *   next to a suppression are still fixes (progress, or a validation that
 *   says how many were fixed and how many suppressed); an opportunity whose
 *   every remaining location was suppressed is closed as `suppressed`.
 */

import { PRODUCT, addUnder, plural, counted, placesAtOrAbove } from '#core';
import type { Impact, Opportunity, OpportunityStatus, RuleFeedback } from '#core';
import { NOTHING_ADDED, addedInAfter, baselineAfter, placesOf } from './baseline.js';
import { rankOpportunities } from './ranking.js';

/**
 * - validated: the rule stopped firing after a tracked change (accepted → implemented), or after the code it was found in changed
 * - progress: fewer occurrences than before, after a tracked change or a change to the code of every file that has fewer
 * - grown: more occurrences than before, found by the same rule and the same engine
 * - recounted: the count moved and that shows no change to the code; `cause` says why
 * - regressed: a validated opportunity fires again
 * - resolved_untracked: stopped firing with neither a tracked change nor a change to the code it was found in, under a rule that changed in between, or because its rule is gone (archived as no longer detected; not counted as a fix)
 * - suppressed: every location that left was suppressed in the repository (closed; not counted as a fix)
 * - new: first seen (or detected again after being no longer detected)
 */
export type OutcomeKind = 'validated' | 'progress' | 'grown' | 'recounted' | 'regressed' | 'resolved_untracked' | 'suppressed' | 'new';

/**
 * Why a count moved without showing a change to the code:
 * - rule_changed: the rule states something else than it did when the analysis before was made
 * - engine_changed: another version of the product made the analysis before
 * - suppressed: every occurrence that left was suppressed in the repository
 * - not_judged: its rule could not judge, this time, a file it was found in
 * - code_unchanged: the occurrences left code that is as it was (a change elsewhere, or time for a rule that reads the history)
 */
export type RecountCause = 'rule_changed' | 'engine_changed' | 'suppressed' | 'not_judged' | 'code_unchanged';

/** Each cause in words, as it follows the counts. */
const CAUSE_SAYS: Readonly<Record<RecountCause, string>> = {
  rule_changed: 'the rule that finds it has changed since the analysis before',
  engine_changed: `another version of ${PRODUCT.name} made the analysis before`,
  suppressed: 'what left was suppressed in the repository',
  not_judged: 'its rule could not judge every file it was found in this time',
  code_unchanged: 'the code it left is as it was (a change elsewhere, or time passing)',
};

/** Each kind as the line of what changed counts it, in the order it says them. */
const KIND_SAYS: Readonly<Record<OutcomeKind, string>> = {
  validated: 'validated (fixed, confirmed by this run)',
  progress: 'with fewer occurrences',
  grown: 'with more occurrences',
  regressed: 'regressed',
  resolved_untracked: 'no longer detected (not counted as a fix)',
  suppressed: 'suppressed in the repository',
  recounted: 'counted differently (not a change to the code)',
  new: 'new',
};
const OUTCOME_KINDS = Object.keys(KIND_SAYS).filter((kind): kind is OutcomeKind => kind in KIND_SAYS);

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
  /**
   * Rules that ran in the analysis before, on all they read: what such a rule finds now and did not find
   * then, the code added. Omitted: there was no analysis before, or what it ran was not kept, and nothing
   * is taken to have been added.
   */
  ranBefore?: ReadonlySet<string>;
  /**
   * Rules that read what is outside the repository (the advisories published on a package): what they find
   * can grow with no change to the code, so the code added only what is in a file that changed.
   */
  readOutside?: ReadonlySet<string>;
}

export interface Outcome {
  opportunityId: string;
  ruleId: string;
  kind: OutcomeKind;
  before: number;
  after: number;
  /** Of the locations that left the count, how many left by a suppression written in the repository, not by a fix. Absent when none did. */
  suppressed?: number;
  /** Of a count that shows no change to the code: why it moved. */
  cause?: RecountCause;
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
 * "fixed". A count that shows no change to the code says why it moved:
 * "7 → 4 occurrences: the rule that finds it has changed since the analysis
 * before".
 */
export function outcomeCounts(outcome: Pick<Outcome, 'kind' | 'before' | 'after' | 'suppressed' | 'cause'>): string {
  const counts = `${outcome.before} → ${plural(outcome.after, 'occurrence')}`;
  const why = outcome.cause ? `: ${CAUSE_SAYS[outcome.cause]}` : '';
  const hidden = outcome.suppressed ?? 0;
  // What a suppression alone took out is said by its cause
  if (hidden === 0 || outcome.cause === 'suppressed') return counts + why;
  const rest = Math.max(0, outcome.before - outcome.after - hidden);
  const credited = outcome.kind === 'validated' || outcome.kind === 'progress';
  return `${counts} (${rest} ${credited ? 'fixed' : 'no longer detected'}, ${hidden} suppressed in the repository)${why}`;
}

/**
 * What changed since the analysis before, in one line, as every surface that compares two analyses says it:
 * "1 validated (fixed, confirmed by this run), 2 new". "no change" when nothing did: no opportunity came or
 * left, and none that a person has not closed is counted otherwise than before.
 */
export function describeOutcomes(outcomes: ReadonlyArray<Pick<Outcome, 'kind'>>): string {
  const count = (kind: OutcomeKind): number => outcomes.filter((o) => o.kind === kind).length;
  const parts = OUTCOME_KINDS.filter((kind) => count(kind) > 0).map((kind) => `${count(kind)} ${KIND_SAYS[kind]}`);
  return parts.length > 0 ? parts.join(', ') : 'no change';
}

/**
 * What became of each opportunity over several analyses, out of what each of
 * them saw: one outcome for an opportunity, from the count before the first
 * to the count after the last. What was fixed and came back is a regression;
 * one whose count is what it was is left out, whatever happened in between;
 * and a count is credited as a change of the code only where every step that
 * moved it that way was one.
 *
 * @param outcomes - Those of the analyses after the earlier one, in the order they were seen.
 */
export function outcomesTogether(outcomes: readonly Outcome[]): Outcome[] {
  const byOpportunity = new Map<string, Outcome[]>();
  for (const o of outcomes) addUnder(byOpportunity, o.opportunityId, o);
  return [...byOpportunity.values()].flatMap((steps): Outcome[] => {
    const [first, last] = [steps[0]!, steps.at(-1)!];
    if (steps.length === 1) return [first];
    const { before } = first;
    const { after } = last;
    // Gone at the end: as the last analysis that saw it says, of all there was
    const hidden = steps.reduce((n, o) => n + (o.suppressed ?? 0), 0);
    const whole = (kind: OutcomeKind, cause?: RecountCause): Outcome[] => [{
      opportunityId: last.opportunityId, ruleId: last.ruleId, kind, before, after, at: last.at,
      ...(hidden > 0 && after < before ? { suppressed: Math.min(hidden, before - after) } : {}), ...(cause ? { cause } : {}), ...(kind === 'validated' && last.since ? { since: last.since } : {}),
    }];
    if (before === after) return [];
    if (after === 0) return whole(last.kind);
    if (steps.some((o) => o.kind === 'regressed')) return whole('regressed');
    const recounted = steps.filter((o) => o.kind === 'recounted' && Math.sign(o.after - o.before) === Math.sign(after - before)).at(-1);
    return recounted ? whole('recounted', recounted.cause) : whole(after < before ? 'progress' : 'grown');
  });
}

/** Outcomes named one by one before the rest is counted. */
const OUTCOMES_NAMED = 10;

/**
 * Each outcome in a line, in the order the summary counts them: what happened, to which opportunity, and its
 * counts. "with more occurrences: Credentials committed to the repository (2 in 2 files): 1 → 2 occurrences".
 * The first ten are named and the rest counted, so an analysis that moved every count still says it briefly.
 */
export function outcomeLines(outcomes: readonly Outcome[], titleOf: (opportunityId: string) => string | undefined): string[] {
  const inOrder = OUTCOME_KINDS.flatMap((kind) => outcomes.filter((o) => o.kind === kind));
  const lines = inOrder.slice(0, OUTCOMES_NAMED).map((o) => `${KIND_SAYS[o.kind]}: ${titleOf(o.opportunityId) ?? o.ruleId}: ${outcomeCounts(o)}`);
  return inOrder.length > OUTCOMES_NAMED ? [...lines, `and ${counted(inOrder.length - OUTCOMES_NAMED)} more`] : lines;
}

/** Whether a value read from outside (an event, a stored row) names a kind of outcome, or a cause of a recount. */
export const isOutcomeKind = (value: unknown): value is OutcomeKind => typeof value === 'string' && Object.hasOwn(KIND_SAYS, value);
export const isRecountCause = (value: unknown): value is RecountCause => typeof value === 'string' && Object.hasOwn(CAUSE_SAYS, value);

export interface ReconcileResult {
  opportunities: Opportunity[];
  outcomes: Outcome[];
}

const WORKED_ON: ReadonlySet<OpportunityStatus> = new Set(['accepted', 'in_progress', 'implemented']);

/** The rule that found an opportunity (each rule's findings make one opportunity). */
export function ruleOf(o: Pick<Opportunity, 'tags' | 'reasoning'>): string {
  return o.tags?.[0] ?? o.reasoning.proposer.replace(/^rule:/, '');
}

/** Files named in a sentence: all of them when few, the first two and how many more when many. */
export function filesNamed(files: readonly string[]): string {
  return files.length <= 3 ? files.join(', ') : `${files.slice(0, 2).join(', ')} and ${plural(files.length - 2, 'more file')}`;
}

function occurrences(o: Opportunity): number {
  return o.locations.length;
}

/** The files an opportunity has fewer places in than it had: where what left the count was. */
function filesWithFewer(old: Opportunity, cur: Opportunity): string[] {
  const perFile = (o: Opportunity): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const l of o.locations) counts.set(l.file, (counts.get(l.file) ?? 0) + 1);
    return counts;
  };
  const now = perFile(cur);
  return [...perFile(old)].filter(([file, before]) => (now.get(file) ?? 0) < before).map(([file]) => file).sort();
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

  private outcome(o: Opportunity, kind: OutcomeKind, before: number, after: number, hidden = 0, cause?: RecountCause): Outcome {
    return {
      opportunityId: o.id, ruleId: ruleOf(o), kind, before, after,
      ...(hidden > 0 ? { suppressed: hidden } : {}), ...(cause ? { cause } : {}), ...(kind === 'validated' ? { since: o.created_at } : {}), at: this.now,
    };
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
      ...(old.readings && !cur.explanation ? { readings: old.readings } : {}),
      ...(old.came_back_at && old.status === 'proposed' ? { came_back_at: old.came_back_at } : {}),
    };
    if (closedByAnalysis(old)) return this.detectedAgain(carried);
    // A person's decision stands while the rule still fires, for what it was a decision about
    if (old.status === 'archived' || old.status === 'rejected') return this.outgrown(old, carried) ?? { opportunity: withImpactOf(old, carried) };
    if (old.status === 'validated') return this.ruleChanged(old, cur) ? this.foundByChangedRule(carried) : this.regressed(carried);
    return this.countMoved(old, carried) ?? { opportunity: withImpactOf(old, carried) };
  }

  /**
   * Rejected as a false positive, and found now in more places than it had: the judgment was of the places it
   * had, so it is open again and says so. Nothing when it has no more than it had, when it was set aside as real
   * but not worth doing or archived (a decision about all of it, whatever is added to it), or when the two counts
   * are not a before and an after of the code (the rule changed, or another engine made the analysis before).
   */
  private outgrown(old: Opportunity, carried: Opportunity): Step | undefined {
    const before = occurrences(old);
    const after = occurrences(carried);
    if (old.status !== 'rejected' || old.false_positive !== true || after <= before) return undefined;
    if (this.ruleChanged(old, carried) || this.scope.sameEngine === false) return undefined;
    const { false_positive: _judged, ...rest } = carried;
    const outcome = this.outcome(carried, 'grown', before, after);
    return {
      opportunity: {
        ...rest,
        status: 'proposed',
        came_back_at: this.now,
        decision_reason: `Open again on ${this.day}: found in ${plural(after - before, 'more place')} than when it was rejected as a false positive (${outcomeCounts(outcome)}). That judgment was of the places it had. A place accepted on purpose is written in the repository (${PRODUCT.ignoreMarker}) and stays accepted.`,
        actual_impact: impact(`Grew on ${this.day}: ${outcomeCounts(outcome)}.`, before, after),
      },
      outcome,
    };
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

  /**
   * It fires as before and is counted otherwise: every such count is accounted for, as progress, as more, or
   * as a count that shows no change to the code, with why. Nothing when the count is what it was.
   */
  private countMoved(old: Opportunity, carried: Opportunity): Step | undefined {
    const before = occurrences(old);
    const after = occurrences(carried);
    if (after === before) return undefined;
    const tracked = WORKED_ON.has(old.status);
    // Two counts are a before and an after of the code under one rule and, for what nobody tracked or what grew, one engine
    if (this.ruleChanged(old, carried)) return this.recounted(old, carried, 'rule_changed');
    if (this.scope.sameEngine === false && (!tracked || after > before)) return this.recounted(old, carried, 'engine_changed');
    if (after > before) return this.grown(carried, before, after);
    if (this.leftUnjudged(old)) return this.recounted(old, carried, 'not_judged');
    // What left the count by a suppression is not a fix; what left beside it may be
    const hidden = this.suppressedOf(ruleOf(carried), before - after);
    if (after + hidden >= before) return this.recounted(old, carried, 'suppressed', hidden);
    // Nobody had accepted it: a part of it is fixed when the code of every file that has fewer changed
    if (!tracked && !this.codeChanged(old, filesWithFewer(old, carried))) return this.recounted(old, carried, 'code_unchanged', hidden);
    const outcome = this.outcome(carried, 'progress', before, after, hidden);
    return { opportunity: { ...carried, actual_impact: impact(`Progress on ${this.day}: ${outcomeCounts(outcome)}.`, before, after) }, outcome };
  }

  /** More of it than before, by the same rule and engine: the opportunity says so until its count moves again. */
  private grown(carried: Opportunity, before: number, after: number): Step {
    const outcome = this.outcome(carried, 'grown', before, after);
    return { opportunity: { ...carried, actual_impact: impact(`Grew on ${this.day}: ${outcomeCounts(outcome)}.`, before, after) }, outcome };
  }

  /** Its count moved and that shows no change to the code: said with why, and nothing else about it changes. */
  private recounted(old: Opportunity, carried: Opportunity, cause: RecountCause, hidden = 0): Step {
    return { opportunity: withImpactOf(old, carried), outcome: this.outcome(carried, 'recounted', occurrences(old), occurrences(carried), hidden, cause) };
  }

  /**
   * Whether the code of every file an opportunity was found in (or of `those` of them) is no longer what it
   * was: changed, written where it was missing, or the file gone. Then the files, to name them. Nothing when it
   * does not record its files, when this analysis does not say what its files hold, when another version of the
   * engine made the analysis before, when its rule's findings leave with time, or when one of the files is as it
   * was. A file a tool now writes, or that is now copied in, was not fixed: no rule reports there any more.
   */
  private codeChanged(old: Opportunity, those?: readonly string[]): string[] | undefined {
    const now = this.scope.files;
    if (!now || !old.found_in || this.scope.sameEngine === false || this.scope.leaveWithTime?.has(ruleOf(old))) return undefined;
    const files = those ?? Object.keys(old.found_in).sort();
    const changed = (file: string): boolean => {
      const before = old.found_in![file];
      // Not one of the files it records: nothing says what it held
      if (before === undefined) return false;
      const current = now.get(file);
      // gone, when it was there (one a rule located where it was missing has not changed by still missing)
      if (current === undefined) return before !== '';
      return current.ours && current.hash !== before;
    };
    return files.length > 0 && files.every(changed) ? [...files] : undefined;
  }

  /** Whether one of its locations is in a file its rule could not judge this time: what left there was not fixed. */
  private leftUnjudged(old: Opportunity): boolean {
    const unjudged = this.scope.notAssessed?.get(ruleOf(old));
    return unjudged !== undefined && old.locations.some((l) => unjudged.has(l.file));
  }

  /**
   * How many more places than before, at each severity or above, a change to the code accounts for. Two
   * analyses show what the code did only when the same rule, by the same engine, looked both times: then all
   * it finds more of was added, but for a rule that reads the history (time adds to it) and for one that
   * reads what is outside the repository, of which the files that changed hold what the code added.
   */
  private addedByCode(old: Opportunity | undefined, before: Opportunity | undefined, cur: Opportunity): readonly number[] {
    const rule = ruleOf(cur);
    if (this.scope.sameEngine === false || !this.scope.ranBefore?.has(rule) || this.scope.leaveWithTime?.has(rule)) return NOTHING_ADDED;
    // What the rule stated when it last found this is known of one an analysis closed, too
    if (old && this.ruleChanged(old, cur)) return NOTHING_ADDED;
    const more = (now: readonly number[], had: readonly number[]): number[] => now.map((n, at) => Math.max(0, n - (had[at] ?? 0)));
    if (!this.scope.readOutside?.has(rule)) return more(placesOf(cur), before ? placesOf(before) : NOTHING_ADDED);
    const inFile = (o: Opportunity, file: string): number[] => placesAtOrAbove(o.locations.filter((l) => l.file === file).map((l) => l.severity ?? o.severity));
    const changed = [...new Set(cur.locations.map((l) => l.file))].filter((file) => {
      const [was, is] = [before?.found_in?.[file], this.scope.files?.get(file)];
      return was !== undefined && is !== undefined && is.hash !== was;
    });
    return changed.reduce<number[]>((sum, file) => more(inFile(cur, file), inFile(before!, file)).map((n, at) => n + sum[at]!), [...NOTHING_ADDED]);
  }

  /**
   * The opportunity an analysis found, with what was there: `old` is what the analysis before left of it, and
   * counts as its past while it was open or closed by a person. One an analysis had closed (fixed, or gone)
   * had no place left: what is found of it now is judged as found for the first time.
   */
  withBaseline(step: Step, old: Opportunity | undefined, cur: Opportunity): Step {
    const before = old && old.status !== 'validated' && !closedByAnalysis(old) ? old : undefined;
    const byCode = this.addedByCode(old, before, cur);
    const baseline = baselineAfter(before, cur, byCode);
    const addedIn = addedInAfter(before, { ...cur, baseline }, byCode.some((n) => n > 0));
    return { ...step, opportunity: { ...step.opportunity, baseline, ...(addedIn ? { added_in: addedIn } : {}) } };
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
        decision_reason: `Suppressed in the repository on ${this.day} (${PRODUCT.ignoreMarker}): every location was accepted on purpose. Not counted as a fix.`,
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
    if (!old.found_in || !this.scope.files) return ` without a tracked change: fixed outside ${PRODUCT.name}, or the rules changed`;
    if (this.scope.sameEngine === false) return `: another version of ${PRODUCT.name} made the analysis before, so this does not show a fix`;
    return ' with no change to all of the code it was found in: resolved by a change elsewhere, or with time';
  }

  /** The rule that found it is not one of this version's: no analysis will look for it again, so it is closed, and says what does look now. */
  private ruleGone(old: Opportunity): Step {
    const now = this.scope.replacedBy?.get(ruleOf(old));
    return this.archived(old, this.outcome(old, 'resolved_untracked', occurrences(old), 0),
      `Closed on ${this.day}: this version of ${PRODUCT.name} no longer has the rule that found it (${ruleOf(old)}), so no analysis checks it. ${now ? `"${now}" looks for this now. ` : ''}Not counted as a fix.`);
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
    steps.push(reconciliation.withBaseline(old ? reconciliation.stillFiring(old, cur) : reconciliation.firstSeen(cur), old, cur));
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
    if (!decided.has(o.id)) return reading;
    // The decision as it is, and what the model wrote as the run left it: what the run dropped is not brought back with the decision
    const { explanation: _explanation, readings: _readings, ...now } = o;
    return { ...now, ...(reading.explanation ? { explanation: reading.explanation } : {}), ...(reading.readings ? { readings: reading.readings } : {}) };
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
