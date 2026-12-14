/**
 * What the CLI says of a gate verdict: the same lines after `analyze --gate`
 * and from `recurrsive gate`.
 */

import type { GateHit, GateVerdict } from '@recurrsive/core';
import { gateThresholdText } from '@recurrsive/presentation';

/** How many opportunities a failed gate lists before it counts the rest. */
const HITS_SHOWN = 10;

/**
 * One hit: its severity, the ID a decision is recorded with, its title, and
 * what judged it when that was not the project's threshold (which the
 * verdict's sentence and the rules' sentence already name).
 */
export function gateHitLine(hit: GateHit): string {
  const judged = hit.stated_by === 'project' ? '' : `  (at ${gateThresholdText(hit)})`;
  return `${hit.severity.padEnd(8)} ${hit.id.slice(0, 8)}  ${hit.title}${judged}`;
}

/**
 * What a failed gate says before the process exits with code 2: each reason,
 * the opportunities that fail it, and what clears it.
 */
export function gateFailureLines(verdict: GateVerdict): string[] {
  const lines = verdict.reasons.map((r) => `Gate: ${r}`);
  for (const hit of verdict.failing.slice(0, HITS_SHOWN)) lines.push(`  ${gateHitLine(hit)}`);
  if (verdict.failing.length > HITS_SHOWN) lines.push(`  and ${verdict.failing.length - HITS_SHOWN} more: recurrsive gate`);
  if (verdict.failing.length > 0) {
    lines.push('A tracked change after which the rule no longer reports the issue, or a recorded decision, clears it: recurrsive opportunities --reject <id> --reason "<why>".');
  }
  return lines;
}
