"use client";

import { formatCount, plural } from '@/lib/format';
import { useState } from "react";
import { Page, Section, Stat } from "@/components/page";
import { DataView, EmptyState, isEmptyList, NoAnalysisState } from "@/components/data-state";
import { Paged } from "@/components/pager";
import { useLiveApi } from "@/hooks/useApi";
import { compareWithBaseline, getAnalysisHistory, type AnalysisRun } from "@/lib/api";
import { formatDateTime, formatDuration } from "@/lib/format";

function signed(n: number): string {
  return n > 0 ? `+${formatCount(n)}` : formatCount(n);
}

/**
 * `runs` is newest first (as the API lists them). A comparison is between
 * successful runs: a failed run found nothing, so it is neither the latest
 * nor a baseline.
 */
function Comparison({ runs }: { runs: AnalysisRun[] }) {
  const successful = runs.filter((r) => r.status === 'success');
  const baselines = successful.slice(1);
  const [chosen, setChosen] = useState<string | null>(null);
  const baselineId = chosen && baselines.some((r) => r.id === chosen) ? chosen : baselines[0]?.id;
  const result = useLiveApi(() => compareWithBaseline(baselineId), [baselineId, successful[0]?.id], { enabled: baselines.length > 0 });

  if (baselines.length === 0) {
    return (
      <EmptyState
        title={successful.length === 0 ? "No successful analysis yet" : "Only one successful analysis so far"}
        description="A comparison needs two successful analyses of this project."
      />
    );
  }

  return (
    <Section
      title="Latest run compared with a baseline"
      description="How many findings and opportunities each run had. Which opportunity was fixed or came back is under Outcomes."
      actions={
        <label className="text-xs text-muted">
          <span className="mr-2">Baseline</span>
          <select
            value={baselineId}
            onChange={(e) => setChosen(e.target.value)}
            className="rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm text-ink"
          >
            {baselines.map((r) => (
              <option key={r.id} value={r.id}>
                {/* A run is named by when it completed, as Snapshots and the timeline name it */}
                {formatDateTime(r.completedAt)} ({plural(r.findingCount, 'finding')})
              </option>
            ))}
          </select>
        </label>
      }
    >
      <DataView state={result} loadingLabel="Comparing…">
        {(c) =>
          c.comparison && c.baseline ? (
            <div className="space-y-4">
              <p className="text-sm text-ink">
                Run of {formatDateTime(c.current.analyzed_at)} against the run of {formatDateTime(c.baseline.analyzed_at)}.
              </p>
              <div className="grid grid-cols-2 gap-4 @3xl/page:grid-cols-4">
                <Stat label="Findings (baseline → latest)" value={`${formatCount(c.baseline.finding_count)} → ${formatCount(c.current.finding_count)}`} />
                <Stat label="Change in findings" value={signed(c.comparison.finding_delta)} />
                <Stat
                  label="Opportunities (baseline → latest)"
                  value={`${formatCount(c.baseline.opportunity_count)} → ${formatCount(c.current.opportunity_count)}`}
                />
                <Stat label="Change in opportunities" value={signed(c.comparison.opportunity_delta)} />
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">Only one successful analysis so far.</p>
          )
        }
      </DataView>
    </Section>
  );
}

export default function ComparisonsPage() {
  const runs = useLiveApi(() => getAnalysisHistory(), []);

  return (
    <Page title="Comparisons" subtitle="How the latest analysis differs from earlier runs">
      <DataView
        state={runs}
        loadingLabel="Loading analysis runs…"
        isEmpty={isEmptyList}
        empty={<NoAnalysisState what="a comparison" />}
      >
        {(list) => (
          <>
            <Comparison runs={list} />
            <Section title="Analysis runs" description="Newest first. Recent runs are all kept; of older ones, the last that completed in each week.">
              <Paged items={list} size={50} label="Analysis runs" back="Newer" on="Older" className="mt-3">
                {(page) => (
                  <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Comparison table">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-line text-xs text-muted">
                        <tr>
                          <th scope="col" className="px-3 py-2 font-medium">Analyzed</th>
                          <th scope="col" className="px-3 py-2 font-medium">Status</th>
                          <th scope="col" className="px-3 py-2 font-medium">Duration</th>
                          <th scope="col" className="px-3 py-2 font-medium">Findings</th>
                          <th scope="col" className="px-3 py-2 font-medium">Opportunities</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {page.map((r) => (
                          <tr key={r.id}>
                            <td className="px-3 py-2 text-ink">{formatDateTime(r.completedAt)}</td>
                            <td className="px-3 py-2 text-muted">{r.status === "error" ? `error: ${r.error ?? "unknown"}` : r.status}</td>
                            <td className="px-3 py-2 tabular-nums text-muted">
                              {formatDuration(r.durationMs)}
                              {r.explanations?.duration_ms !== undefined ? <span className="block text-xs">{formatDuration(r.explanations.duration_ms)} of it explanations</span> : null}
                            </td>
                            <td className="px-3 py-2 tabular-nums text-ink">{formatCount(r.findingCount)}</td>
                            <td className="px-3 py-2 tabular-nums text-ink">{formatCount(r.opportunityCount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Paged>
            </Section>
          </>
        )}
      </DataView>
    </Page>
  );
}
