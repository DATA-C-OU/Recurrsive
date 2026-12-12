/**
 * The order findings are listed in, on every surface that lists them (the API,
 * the MCP tools, the dashboard through the API): the most severe first, then
 * by rule and by the first file each names, so the same analysis lists them
 * the same way every time. A new array; the list given is left as it was.
 */

import { SEVERITY_WEIGHTS } from '../constants/index.js';
import type { Finding } from '../types/findings.js';

function ruleOf(f: Finding): string {
  const rule = f.metadata?.['rule_id'];
  return typeof rule === 'string' ? rule : f.analyzer_id;
}

export function inListingOrder(findings: readonly Finding[]): Finding[] {
  const weight = (f: Finding): number => SEVERITY_WEIGHTS[f.severity] ?? 0;
  return [...findings].sort(
    (a, b) =>
      weight(b) - weight(a) ||
      ruleOf(a).localeCompare(ruleOf(b)) ||
      (a.locations[0]?.file ?? '').localeCompare(b.locations[0]?.file ?? '') ||
      a.id.localeCompare(b.id),
  );
}
