/**
 * @module Failed runs
 *
 * A failed analysis changes nothing on the server: findings, opportunities
 * and health stay those of the last successful one. Pages that describe "the
 * latest analysis" therefore describe the latest successful run, and say when
 * a newer run failed and why, instead of showing the failed run's zeros.
 */

import { AlertTriangle } from 'lucide-react';
import type { AnalysisRun } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

/** The newest successful run, and the failed runs newer than it (history is newest first). */
export function latestRuns(history: readonly AnalysisRun[]): { lastSuccess: AnalysisRun | undefined; failedSince: AnalysisRun[] } {
  const index = history.findIndex((r) => r.status === 'success');
  return {
    lastSuccess: index === -1 ? undefined : history[index],
    failedSince: (index === -1 ? history : history.slice(0, index)).filter((r) => r.status !== 'success'),
  };
}

/** Says that the newest analysis failed, why, and what the page shows instead. */
export function FailedRunBanner({ failed, lastSuccess }: { failed: AnalysisRun; lastSuccess: AnalysisRun | undefined }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.08] px-4 py-3" data-testid="failed-run">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
      <div className="min-w-0 text-sm">
        <p className="font-medium text-amber-100">The latest analysis, started {formatDateTime(failed.startedAt)}, failed.</p>
        {failed.error && <p className="mt-0.5 break-words text-amber-100/90">{failed.error}</p>}
        <p className="mt-0.5 text-text-secondary">
          {lastSuccess
            ? `Showing the last successful analysis, started ${formatDateTime(lastSuccess.startedAt)}.`
            : 'No analysis of this project has succeeded yet.'}
        </p>
      </div>
    </div>
  );
}
