/**
 * An opportunity's cases: each finding its rule made in the analysis, with
 * what is wrong there, the places, their code and what else it rests on. An
 * opportunity's numbers are of all of them; a person fixes them one by one,
 * so this is what every surface shows first.
 */

import { placesWithCode, whyNoCode, type CodeSource, type Evidence, type Finding, type Opportunity, type PlaceWithCode, type Severity } from '@recurrsive/core';
import { findingsOfRule, statementOf } from './builder.js';
import { ruleOf } from './outcomes.js';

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
}

export interface OpportunityCases {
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

/** An opportunity's cases in the analysis that made these findings. */
export function casesOf(opportunity: Pick<Opportunity, 'tags' | 'reasoning'>, findings: readonly Finding[], source: CodeSource, { cases: most = 100, withCode = 100 }: CasesSize = {}): OpportunityCases {
  const group = findingsOfRule(findings, ruleOf(opportunity));
  let room = withCode;
  const cases = group.slice(0, most).map((f): OpportunityCase => {
    const one = caseOf(f, source, room);
    room = Math.max(0, room - one.locations.length);
    return one;
  });
  return { cases, case_count: group.length, code_note: whyNoCode(cases.flatMap((c) => c.locations), source.kept, withCode) };
}
