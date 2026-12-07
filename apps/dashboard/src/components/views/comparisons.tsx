"use client";

import { plural } from '@/lib/format';
import { useState } from "react";
import { Page, Section, Stat } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { compareWithBaseline, getAnalysisHistory, type AnalysisRun } from "@/lib/api";
import { formatDateTime, formatDuration } from "@/lib/format";

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

/**
 * `runs` is newest first (as the API lists them); the compare endpoint
 * indexes runs chronologically, so the run at list position i is
 * chronological index (runs.length - 1 - i).
 */
function Comparison({ runs }: { runs: AnalysisRun[] }) {
  const [baselinePos, setBaselinePos] = useState(1);
  const chronologicalIndex = runs.length - 1 - baselinePos;
  const result = useApi(() => compareWithBaseline(chronologicalIndex), [chronologicalIndex], { enabled: runs.length >= 2 });

  if (runs.length < 2) {
    return (
      <EmptyState
        title="Only one analysis so far"
        description="Comparisons need at least two completed analyses of the current project."
      />
    );
  }

  return (
    <Section
      title="Latest run compared with a baseline"
      description="The server compares finding and opportunity counts. The run history covers every project analysed on this server, so pick a baseline of the same project."
      actions={
        <label className="text-xs text-text-secondary">
          <span className="mr-2">Baseline</span>
          <select
            value={baselinePos}
            onChange={(e) => setBaselinePos(Number(e.target.value))}
            className="rounded-lg border border-white/10 bg-base px-2 py-1.5 text-sm text-text-primary"
          >
            {runs.slice(1).map((r, i) => (
              <option key={r.id} value={i + 1}>
                {formatDateTime(r.startedAt)} ({plural(r.findingCount, 'finding')})
              </option>
            ))}
          </select>
        </label>
      }
    >
      <DataView state={result} loadingLabel="Comparing…">
        {(c) => (
          <div className="space-y-4">
            <p className="text-sm text-text-primary">{c.comparison.summary}</p>
            {c.baseline && c.current && (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <Stat label="Findings (baseline → latest)" value={`${c.baseline.finding_count} → ${c.current.finding_count}`} />
                <Stat label="Change in findings" value={signed(c.current.finding_count - c.baseline.finding_count)} />
                <Stat
                  label="Opportunities (baseline → latest)"
                  value={`${c.baseline.opportunity_count} → ${c.current.opportunity_count}`}
                />
                <Stat label="Change in opportunities" value={signed(c.current.opportunity_count - c.baseline.opportunity_count)} />
              </div>
            )}
          </div>
        )}
      </DataView>
    </Section>
  );
}

export default function ComparisonsPage() {
  const runs = useApi(() => getAnalysisHistory(), []);

  return (
    <Page title="Comparisons" subtitle="How the latest analysis differs from earlier runs">
      <DataView
        state={runs}
        loadingLabel="Loading analysis runs…"
        isEmpty={isEmptyList}
        empty={<EmptyState title="No analyses yet" description="Run an analysis from the Projects page." />}
      >
        {(list) => (
          <>
            <Comparison runs={list} />
            <Section title="Analysis runs" description="Newest first">
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Comparison table">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-white/10 text-xs text-text-secondary">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">Started</th>
                      <th scope="col" className="px-3 py-2 font-medium">Status</th>
                      <th scope="col" className="px-3 py-2 font-medium">Duration</th>
                      <th scope="col" className="px-3 py-2 font-medium">Findings</th>
                      <th scope="col" className="px-3 py-2 font-medium">Opportunities</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {list.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 text-text-primary">{formatDateTime(r.startedAt)}</td>
                        <td className="px-3 py-2 text-text-secondary">{r.status === "error" ? `error: ${r.error ?? "unknown"}` : r.status}</td>
                        <td className="px-3 py-2 tabular-nums text-text-secondary">{formatDuration(r.durationMs)}</td>
                        <td className="px-3 py-2 tabular-nums text-text-primary">{r.findingCount}</td>
                        <td className="px-3 py-2 tabular-nums text-text-primary">{r.opportunityCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          </>
        )}
      </DataView>
    </Page>
  );
}
