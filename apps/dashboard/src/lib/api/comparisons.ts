/**
 * Analysis run history and run-to-run comparison.
 */

import { apiFetch } from './client';
export interface AnalysisRunCategory {
  name: string;
  count: number;
}

export interface AnalysisRun {
  id: string;
  label: string;
  date: string;
  health_score: number;
  findings: number;
  resolved: number;
  categories: AnalysisRunCategory[];
}

export interface ComparisonData {
  runA: AnalysisRun;
  runB: AnalysisRun;
  health_delta: number;
  findings_delta: number;
  resolution_rate_a: number;
  resolution_rate_b: number;
  resolution_rate_delta: number;
  new_findings: number;
  findings_resolved: number;
}

// ─── API ─────────────────────────────────────────────────────────────────────

interface ServerAnalysisHistoryEntry {
  id: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  findingCount: number;
  opportunityCount: number;
  includeReasoning: boolean;
  status: 'success' | 'error';
  error: string | null;
}

/**
 * Get all analysis runs for comparison selection.
 *
 * Transforms the server's `AnalysisHistoryEntry` shape into the dashboard's
 * `AnalysisRun` shape expected by the comparisons page.
 */
export async function getAnalysisRuns(): Promise<AnalysisRun[]> {
  try {
    const res = await apiFetch<{ data: ServerAnalysisHistoryEntry[]; total: number }>(
      "/api/v1/analysis/history",
      { unwrap: false },
    );
    const entries = res.data ?? [];
    return entries.map((entry) => {
      const date = new Date(entry.startedAt);
      const label = `Run ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
      // Approximate health score: fewer findings = higher score (cap 0–100)
      const health_score = Math.max(0, Math.round(100 - entry.findingCount * 1.5));
      return {
        id: entry.id,
        label,
        date: entry.startedAt,
        health_score,
        findings: entry.findingCount,
        resolved: 0, // Server doesn't track resolved count per run
        categories: [] as AnalysisRunCategory[],
      };
    });
  } catch {
    return [];
  }
}

/**
 * Get comparison data between two analysis runs.
 */
export async function getComparisonData(
  runAId: string,
  runBId: string,
): Promise<ComparisonData | null> {
  try {
    return await apiFetch<ComparisonData>(
      `/api/v1/analysis/compare?run_a=${encodeURIComponent(runAId)}&run_b=${encodeURIComponent(runBId)}`,
    );
  } catch {
    return null;
  }
}
