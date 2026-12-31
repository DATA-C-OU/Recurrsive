/**
 * An opportunity's cases: each finding its rule made in the analysis, with
 * what is wrong there, the places, their code and what else it rests on. An
 * opportunity's numbers are of all of them; a person fixes them one by one,
 * so this is what every surface shows first.
 */

import { addUnder, counted, listed, plural, placesWithCode, whyNoCode, type CodeSource, type Evidence, type Finding, type FixStep, type Opportunity, type PlaceWithCode, type Severity } from '#core';
import { findingsOfRule, statementOf, stepsIn } from './builder.js';
import { ruleOf } from './outcomes.js';
import { SEVERITY_WEIGHT } from './ranking.js';

/** How much is given of one opportunity: its cases, and places with their code across them. A page's worth unless said otherwise; the count is always of all. */
export interface CasesSize {
  cases?: number;
  withCode?: number;
}

/** One finding of an opportunity's rule, as a person reads it. */
export interface OpportunityCase {
  finding_id: string;
  /** What is wrong there, in one statement. */
  statement: string;
  severity: Severity;
  locations: PlaceWithCode[];
  /** What it rests on besides the places: the commits a rule counted, a measurement. */
  evidence: Evidence[];
  /** Among what the code added to the opportunity: it has a place in a file that holds more of it than it did. */
  added?: true;
}

/** One change that settles several findings of an opportunity, or that one command makes. */
export interface OpportunityStep {
  /** What to do, in a sentence or two. */
  says: string;
  /** The command that does it, and the directory of the project to run it in ('' for its own); null when it is done by hand. */
  run: { command: string; dir: string } | null;
  /** What it changes, by name: the packages. */
  about: string[];
  /** How many of the opportunity's findings it is for. */
  finding_count: number;
  /** As severe as the most severe of them. */
  severity: Severity;
}

export interface OpportunityCases {
  /** What to do first, where one change is for several findings or a command makes it: the one that takes the most away first, by the severity of its findings summed. */
  steps: OpportunityStep[];
  /** The most severe first; none when the latest analysis found nothing of this rule (a fix, a rule that did not run). */
  cases: OpportunityCase[];
  /** How many there are in all. */
  case_count: number;
  /** Why some places have no code, when some have none. */
  code_note: string | null;
}

/** A finding as a person reads it: what is wrong, its places with the code of the first `withCode`, and what else it rests on. */
export function caseOf(f: Finding, source: CodeSource, withCode?: number): OpportunityCase {
  return { finding_id: f.id, statement: statementOf(f), severity: f.severity, locations: placesWithCode(f.locations, source, withCode), evidence: f.evidence.filter((e) => e.type !== 'code') };
}

/**
 * A word a shell takes as it stands, and that is no option. What a command
 * is made of comes from the repository (a package's name, a version), and a
 * person or an agent runs it as it is shown: one with anything else in it is
 * never written.
 */
const PLAIN_WORD = /^@?\w[\w.+/@-]*$/;

/** The changes findings ask for, each once: those that are for several of them, and those a command makes. */
export function stepsOf(findings: readonly Finding[]): OpportunityStep[] {
  const parts = new Map<string, Array<FixStep & { severity: Severity }>>();
  for (const f of findings) {
    for (const step of stepsIn(f)) if ((step.run?.with ?? []).every((word) => PLAIN_WORD.test(word))) addUnder(parts, step.key, { ...step, severity: f.severity });
  }
  /** What its findings weigh in the ranking, summed. */
  const weightOf = (its: ReadonlyArray<{ severity: Severity }>): number => its.reduce((sum, { severity }) => sum + (SEVERITY_WEIGHT[severity] ?? 0), 0);
  return [...parts.values()].filter((its) => its[0]!.run !== undefined || its.length > 1).sort((a, b) => weightOf(b) - weightOf(a) || b.length - a.length).map((its): OpportunityStep => {
    const { says, run } = its[0]!;
    // A name once: two versions of one package are two findings and one word
    const words = [...new Set(its.flatMap((s) => s.run?.with ?? []))].flatMap((word) => (run?.option ? [run.option, word] : [word]));
    return {
      says,
      run: run ? { command: `${[run.command, ...words].join(' ')}${run.then ? ` && ${run.then}` : ''}`, dir: run.dir } : null,
      about: [...new Set(its.flatMap((s) => s.about))],
      finding_count: its.length,
      severity: its.reduce((most, s) => (weightOf([s]) > weightOf([most]) ? s : most)).severity,
    };
  });
}

/** Names a step that is done by hand spells out; the rest are counted. A command names them itself. */
const NAMES_SHOWN = 5;

/** What a step is for, in words: "For 3 of the 70 findings, up to critical: `a`, `b` and `c`." Nothing where the opportunity is one finding. */
export function stepIsFor({ about, finding_count: its, run, severity }: OpportunityStep, of: number): string {
  if (of < 2) return '';
  const more = about.length - NAMES_SHOWN;
  const names = run ? '' : `: ${listed([...about.slice(0, NAMES_SHOWN).map((n) => `\`${n}\``), ...(more > 0 ? [`${counted(more)} more`] : [])])}`;
  return `For ${its === of ? `${of === 2 ? 'both' : `all ${counted(of)}`} findings` : `${counted(its)} of the ${plural(of, 'finding')}`}, up to ${severity}${names}.`;
}

/**
 * An opportunity's cases in the analysis that made these findings. What the
 * code added to it comes first, among those as severe: it is what a gate
 * fails on and what its author can still undo, and it would otherwise stand
 * behind everything that was there.
 */
export function casesOf(opportunity: Pick<Opportunity, 'tags' | 'reasoning' | 'added_in'>, findings: readonly Finding[], source: CodeSource, { cases: most = 100, withCode = 100 }: CasesSize = {}): OpportunityCases {
  const addedIn = new Set(opportunity.added_in ?? []);
  const isAdded = (f: Finding): boolean => f.locations.some((l) => addedIn.has(l.file));
  const found = findingsOfRule(findings, ruleOf(opportunity));
  const group = addedIn.size > 0 ? [...found.filter(isAdded), ...found.filter((f) => !isAdded(f))] : found;
  let room = withCode;
  const cases = group.slice(0, most).map((f): OpportunityCase => {
    const one = caseOf(f, source, room);
    room = Math.max(0, room - one.locations.length);
    return isAdded(f) ? { ...one, added: true } : one;
  });
  return { steps: stepsOf(group), cases, case_count: group.length, code_note: whyNoCode(cases.flatMap((c) => c.locations), source.kept, withCode) };
}
