/**
 * @module Coverage notice
 *
 * Says what an analysis checked, wherever a number computed from its
 * findings is shown. Nothing when every rule ran, or when the analysis
 * predates the record (nothing is known to add), except what the analysis
 * asked outside the repository (the lookup of known vulnerabilities), which
 * is said whenever it asked. It distinguishes analyzer
 * failures, missing rule evidence, and analyzers or rules left out on purpose.
 */

import type { Coverage } from '@/lib/api';

export function CoverageNotice({ coverage }: { coverage: Coverage | undefined }) {
  if (!coverage) return null;
  if (coverage.complete !== false) {
    // every rule ran, or what ran was not recorded: nothing to add, except what the analysis asked outside the repository
    return coverage.asked.length > 0 ? <p role="status" className="text-xs text-text-secondary">{coverage.asked.join(' ')}</p> : null;
  }
  if (coverage.failed.length > 0) {
    return (
      <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
        <p className="font-medium">This analysis is incomplete: {coverage.failed.length === 1 ? 'an analyzer' : `${coverage.failed.length} analyzers`} failed.</p>
        <ul className="mt-1 list-disc pl-5">
          {coverage.failed.map((f) => (
            <li key={f.id}>
              <code>{f.id}</code>: {f.error}
            </li>
          ))}
        </ul>
        <p className="mt-1">
          What {coverage.failed.length === 1 ? 'it' : 'they'} would have found is unknown, so the numbers here leave {coverage.failed.length === 1 ? 'it' : 'them'} out. {coverage.summary}
        </p>
      </div>
    );
  }
  if (coverage.evidence_skipped.length > 0) {
    return (
      <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
        <p className="font-medium">Some rules could not run because required evidence was unavailable.</p>
        <ul className="mt-1 list-disc pl-5">
          {coverage.evidence_skipped.map((skip) => (
            <li key={`${skip.rule_id}:${skip.need_id}`}>
              <code>{skip.rule_id}</code>: {skip.reason}
            </li>
          ))}
        </ul>
        <p className="mt-1">The absence of findings from these rules does not show that their issues were fixed. {coverage.summary}</p>
      </div>
    );
  }
  return (
    <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
      The numbers here are from the rules that ran. {coverage.summary}
    </p>
  );
}

/** A dimension's score as shown: the number, or that it was not measured. */
export function dimensionScoreText(score: number | null): string {
  return score === null ? 'Not measured' : String(score);
}
