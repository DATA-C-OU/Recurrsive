"use client";

import { Page } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { Paged } from "@/components/pager";
import { useLiveApi } from "@/hooks/useApi";
import { getTimelineSnapshots } from "@/lib/api";
import { formatCount, formatDateTime, formatDuration, humanize } from "@/lib/format";

export default function SnapshotsPage() {
  const snapshots = useLiveApi(() => getTimelineSnapshots(), []);

  return (
    <Page
      title="Snapshots"
      subtitle="What each completed analysis recorded, newest first. Recent ones are all kept; of older ones, the last of each week"
    >
      <DataView
        state={snapshots}
        loadingLabel="Loading snapshots…"
        isEmpty={isEmptyList}
        empty={<EmptyState title="No snapshots yet" description="A snapshot is recorded each time an analysis completes." />}
      >
        {(list) => (
          <Paged items={list} size={50} label="Snapshots" back="Newer" on="Older" className="mt-3">
            {(page) => (
              <div className="card overflow-x-auto p-0" tabIndex={0} role="region" aria-label="Snapshots table (scrolls sideways on small screens)">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">One row per completed analysis, newest first</caption>
                  <thead className="border-b border-line text-xs text-muted">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-medium">Analyzed</th>
                      <th scope="col" className="px-4 py-3 font-medium">Health</th>
                      <th scope="col" className="px-4 py-3 font-medium">Findings</th>
                      <th scope="col" className="px-4 py-3 font-medium">Open opportunities</th>
                      <th scope="col" className="px-4 py-3 font-medium">Took</th>
                      <th scope="col" className="px-4 py-3 font-medium">Outcomes observed</th>
                      <th scope="col" className="px-4 py-3 font-medium">Findings by dimension</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {page.map((s) => {
                      const c = s.changes;
                      const outcomes = [
                        c.validated > 0 && `${c.validated} fix${c.validated === 1 ? "" : "es"} verified`,
                        c.progress > 0 && `${c.progress} with fewer occurrences`,
                        (c.grown ?? 0) > 0 && `${c.grown} with more occurrences`,
                        c.regressed > 0 && `${c.regressed} regressed`,
                        c.no_longer_detected > 0 && `${c.no_longer_detected} no longer detected`,
                        (c.recounted ?? 0) > 0 && `${c.recounted} counted differently`,
                      ].filter(Boolean);
                      const dims = s.maturity_scores.filter((m) => m.findings > 0);
                      return (
                        <tr key={s.id}>
                          <td className="whitespace-nowrap px-4 py-3 text-ink">
                            {formatDateTime(s.timestamp)}
                            {/* A run that did not check everything says so: its numbers are from the rules that ran */}
                            {s.coverage?.complete === false && s.coverage.rules && (
                              <span className={`block text-xs ${s.coverage.failed.length > 0 ? "text-danger" : "text-muted"}`} title={s.coverage.summary}>
                                {s.coverage.failed.length > 0
                                  ? "incomplete: an analyzer failed"
                                  : s.coverage.evidence_skipped.length > 0
                                    ? "incomplete: required evidence unavailable"
                                    : `${formatCount(s.coverage.rules.run)} of ${formatCount(s.coverage.rules.total)} rules`}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-ink">
                            {s.overall_health}
                            {/* Not comparable with the latest: scored before the size of the code was counted */}
                            {s.same_scale === false && <span className="block text-xs text-muted">earlier scale, before the code&apos;s size was counted</span>}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-ink">{formatCount(s.finding_count)}</td>
                          <td className="px-4 py-3 tabular-nums text-ink">{formatCount(s.opportunity_count)}</td>
                          <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted">
                            {formatDuration(s.duration_ms)}
                            {/* What a run's time went on, where it asked the model and recorded how long that took */}
                            {s.model_ms !== undefined && <span className="block text-xs">{formatDuration(s.model_ms)} of it the model&apos;s explanations</span>}
                          </td>
                          <td className="px-4 py-3 text-muted">{outcomes.length > 0 ? outcomes.join(", ") : "None"}</td>
                          <td className="px-4 py-3 text-muted">
                            {dims.length === 0 ? "None" : dims.map((m) => `${humanize(m.dimension)} ${m.findings}`).join(", ")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Paged>
        )}
      </DataView>
    </Page>
  );
}
