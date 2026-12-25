/**
 * @module Failed runs
 *
 * A failed analysis changes nothing on the server: findings, opportunities
 * and health stay those of the last successful one. Pages that describe "the
 * latest analysis" therefore describe the latest successful run, and say when
 * a newer run failed and why, instead of showing the failed run's zeros.
 */

import type { AnalysisRun } from '@/lib/api';
import { Callout } from '@/components/callout';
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
    <Callout tone="warning" role="alert" data-testid="failed-run" title={`The latest analysis, started ${formatDateTime(failed.startedAt)}, failed.`}>
      {failed.error && <p className="mt-0.5">{failed.error}</p>}
      <p className="mt-0.5 text-muted">
        {lastSuccess
          ? `Showing the last successful analysis, completed ${formatDateTime(lastSuccess.completedAt)}.`
          : 'No analysis of this project has succeeded yet.'}
      </p>
    </Callout>
  );
}
