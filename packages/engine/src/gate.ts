/**
 * The gate: whether an analysis may be said to pass.
 *
 * `analyze --fail-on <severity>` asks it. Two things fail it, and they are
 * said apart: findings at or above the severity, and an analysis that did not
 * finish (an analyzer that failed found nothing because it did not run to
 * the end, so its silence cannot pass anything).
 */

import { SeveritySchema, type Finding, type Severity, plural } from '@recurrsive/core';
import { isConclusive, type AnalysisCoverage } from './coverage.js';

/** Most severe first: the order core's schema gives the words. */
const SEVERITY_ORDER: readonly Severity[] = SeveritySchema.options;

export interface GateVerdict {
  passed: boolean;
  /** Findings at or above the threshold. */
  failing: number;
  /** Why it did not pass, one sentence per reason; empty when it passed. */
  reasons: string[];
}

/** Whether nothing at or above `threshold` was found by an analysis that finished. */
export function severityGate(findings: readonly Pick<Finding, 'severity'>[], coverage: AnalysisCoverage, threshold: Severity): GateVerdict {
  const limit = SEVERITY_ORDER.indexOf(threshold);
  const failing = findings.filter((f) => SEVERITY_ORDER.indexOf(f.severity) <= limit).length;
  const reasons: string[] = [];
  if (failing > 0) reasons.push(`${plural(failing, 'finding')} at or above "${threshold}".`);
  if (!isConclusive(coverage)) {
    reasons.push(`The analysis is incomplete (${coverage.failed.map((f) => `${f.id}: ${f.error}`).join('; ')}), so it cannot be said to pass.`);
  }
  return { passed: reasons.length === 0, failing, reasons };
}
