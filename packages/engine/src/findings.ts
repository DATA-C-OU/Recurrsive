/**
 * A listing of findings, narrowed. The one way every surface that lists
 * findings (the API and the dashboard through it, MCP, the CLI) asks "which":
 * how severe, of what category or health dimension, by which analyzer or
 * rule, and where. A question one surface can ask, every surface can, and the
 * answer comes in the one order findings are listed in.
 *
 * "Where" is a text a place's path contains, as the search of the graph
 * takes one: `src/billing` is a directory, `invoice.ts` a file wherever it
 * lies. Letter case is not held against the asker, and a path written the
 * Windows way or from `./` is read as the repository writes it.
 */

import { inListingOrder, ruleOfFinding, type Finding, type SourceLocation } from '@recurrsive/core';
import { CATEGORY_DIMENSION } from './health.js';

/**
 * What a listing of findings can be narrowed by, by name: how severe, the
 * category, a health dimension (the findings in the categories it scores),
 * the analyzer, a rule (the findings its opportunity is made of), and a text
 * the path of one of a finding's places contains. Every surface that lists
 * findings takes each of them, which its tests hold it to by this list.
 */
export const FINDINGS_FILTERS = ['severity', 'category', 'dimension', 'analyzer', 'rule', 'path'] as const;

/** A filter over a listing of findings. Each is left out to ask nothing of it. */
export type FindingsFilter = { [name in (typeof FINDINGS_FILTERS)[number]]?: string | undefined };

/** A path as asked, in the spelling the repository's paths have; nothing when nothing was asked. */
function asked(path: string | undefined): string {
  return (path ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}

/** The places of a finding that lie where was asked: every one when nothing was. */
export function placesIn(finding: Pick<Finding, 'locations'>, path: string | undefined): SourceLocation[] {
  const text = asked(path);
  return text === '' ? finding.locations : finding.locations.filter((l) => l.file.toLowerCase().includes(text));
}

/** The findings a filter leaves, in the order every surface lists them. */
export function findingsWhere(findings: readonly Finding[], filter: FindingsFilter): Finding[] {
  const { severity, category, dimension, analyzer, rule } = filter;
  const somewhere = asked(filter.path) !== '';
  return inListingOrder(findings.filter((f) =>
    (!severity || f.severity === severity)
    && (!category || f.category === category)
    && (!dimension || CATEGORY_DIMENSION[f.category] === dimension)
    && (!analyzer || f.analyzer_id === analyzer)
    && (!rule || ruleOfFinding(f) === rule)
    && (!somewhere || placesIn(f, filter.path).length > 0)));
}

/** A rule that found something: what it is called, and how many findings and places it has. */
export interface RuleFound {
  rule: string;
  title: string;
  findings: number;
  places: number;
}

/** The rules that found something, the one with the most findings first, so a listing can be asked for one of them by name. */
export function rulesFound(findings: readonly Finding[]): RuleFound[] {
  const found = new Map<string, RuleFound>();
  for (const f of inListingOrder(findings)) {
    const rule = ruleOfFinding(f);
    const entry = found.get(rule) ?? { rule, title: f.title, findings: 0, places: 0 };
    entry.findings += 1;
    entry.places += f.locations.length;
    found.set(rule, entry);
  }
  return [...found.values()].sort((a, b) => b.findings - a.findings || (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0));
}
