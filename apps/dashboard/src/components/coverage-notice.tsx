/**
 * @module Coverage notice
 *
 * Says what an analysis checked, wherever a number computed from its
 * findings is shown. Nothing when every rule ran, or when the analysis
 * predates the record (nothing is known to add). An alert when an analyzer
 * failed (what it would have found is unknown); a note when rules were left
 * out on purpose.
 */

import type { Coverage } from '@/lib/api';

export function CoverageNotice({ coverage }: { coverage: Coverage | undefined }) {
  if (!coverage || coverage.complete !== false) return null;
  if (coverage.conclusive === false) {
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
