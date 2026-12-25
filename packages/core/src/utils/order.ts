/**
 * The order findings are listed in, on every surface that lists them (the API,
 * the MCP tools, the dashboard through the API): the most severe first, then
 * by rule and by the first file each names, so the same analysis lists them
 * the same way every time. A new array; the list given is left as it was.
 */

import { SEVERITY_WEIGHTS } from '../constants/index.js';
import type { Finding } from '../types/findings.js';

const english = new Intl.Collator('en');

/**
 * The order text is listed in, the same on every machine. A string's own
 * `localeCompare`, given no language, asks the one the process runs in (a
 * Czech one sorts "ch" after "h"), so the same analysis listed its files,
 * routes and findings in another order there. Every list an analysis makes
 * is ordered with this.
 */
export function inTextOrder(a: string, b: string): number {
  return english.compare(a, b);
}

/** The rule a finding is of: its rule's ID, or its analyzer's where a finding names no rule. */
export function ruleOfFinding(f: Finding): string {
  const rule = f.metadata?.['rule_id'];
  return typeof rule === 'string' ? rule : f.analyzer_id;
}

export function inListingOrder(findings: readonly Finding[]): Finding[] {
  const weight = (f: Finding): number => SEVERITY_WEIGHTS[f.severity] ?? 0;
  return [...findings].sort(
    (a, b) =>
      weight(b) - weight(a) ||
      inTextOrder(ruleOfFinding(a), ruleOfFinding(b)) ||
      inTextOrder(a.locations[0]?.file ?? '', b.locations[0]?.file ?? '') ||
      inTextOrder(a.id, b.id),
  );
}
