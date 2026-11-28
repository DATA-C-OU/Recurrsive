"use client";

import { Download } from "lucide-react";
import { Page } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { buttonClass } from "@/components/page";
import { useApi } from "@/hooks/useApi";
import { getTimelineSnapshots } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";

export default function SnapshotsPage() {
  const snapshots = useApi(() => getTimelineSnapshots(), []);

  return (
    <Page
      title="Snapshots"
      subtitle="Evolution snapshots recorded after each analysis"
      actions={
        <a href="/api/v1/snapshots/export" download className={buttonClass("secondary", "sm")}>
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          Export current analysis (JSON)
        </a>
      }
    >
      <DataView
        state={snapshots}
        loadingLabel="Loading snapshots…"
        isEmpty={isEmptyList}
        empty={<EmptyState title="No snapshots yet" description="A snapshot is recorded each time an analysis completes." />}
      >
        {(list) => (
          <div className="glass-card overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Evolution snapshots, newest first</caption>
              <thead className="border-b border-white/10 text-xs text-text-secondary">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Recorded</th>
                  <th scope="col" className="px-4 py-3 font-medium">Health</th>
                  <th scope="col" className="px-4 py-3 font-medium">Opportunities</th>
                  <th scope="col" className="px-4 py-3 font-medium">Debt</th>
                  <th scope="col" className="px-4 py-3 font-medium">Risks</th>
                  <th scope="col" className="px-4 py-3 font-medium">Since previous</th>
                  <th scope="col" className="px-4 py-3 font-medium">Maturity scores</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {[...list].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).map((s) => {
                  const c = s.changes_since_last;
                  return (
                    <tr key={s.id}>
                      <td className="whitespace-nowrap px-4 py-3 text-text-primary">{formatDateTime(s.timestamp)}</td>
                      <td className="px-4 py-3 tabular-nums text-text-primary">{s.overall_health}</td>
                      <td className="px-4 py-3 tabular-nums text-text-primary">{s.opportunity_count}</td>
                      <td className="px-4 py-3 tabular-nums text-text-primary">{s.debt_count}</td>
                      <td className="px-4 py-3 tabular-nums text-text-primary">{s.risk_count}</td>
                      <td className="px-4 py-3 text-text-secondary">
                        +{c.new_opportunities} / −{c.resolved_opportunities} opportunities, +{c.new_risks} / −{c.resolved_risks} risks
                      </td>
                      <td className="px-4 py-3 text-text-secondary">
                        {s.maturity_scores.length === 0
                          ? "None recorded"
                          : s.maturity_scores.map((m) => `${humanize(m.dimension)} ${m.score}`).join(", ")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </DataView>
    </Page>
  );
}
