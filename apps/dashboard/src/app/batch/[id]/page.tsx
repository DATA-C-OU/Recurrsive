"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Page } from "@/components/page";
import { DataView } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { useRouteParam } from '@/hooks/useRouteParam';
import { getBatchRun } from "@/lib/api";
import { formatCount, formatDateTime, formatDuration } from "@/lib/format";

export default function BatchRunPage() {
  const id = useRouteParam('id');
  const run = useLiveApi(() => getBatchRun(id), [id]);
  const active = run.data?.status === "pending" || run.data?.status === "running";
  const { reload } = run;

  // Follow a running batch.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(reload, 2000);
    return () => clearTimeout(t);
  }, [active, run.data, reload]);

  return (
    <Page
      title={`Batch ${id}`}
      actions={
        <Link href="/batch" className="inline-flex items-center gap-1.5 text-sm text-link">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All batch runs
        </Link>
      }
    >
      <DataView state={run} loadingLabel="Loading batch run…">
        {(b) => (
          <>
            <p className="text-sm text-muted" role="status">
              Status <span className="font-medium text-ink">{b.status}</span> · started {formatDateTime(b.created_at)}
              {b.completed_at && ` · finished ${formatDateTime(b.completed_at)}`}
            </p>
            <div className="card overflow-x-auto p-0" tabIndex={0} role="region" aria-label="Batch projects table">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-xs text-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">Project</th>
                    <th scope="col" className="px-4 py-3 font-medium">Status</th>
                    <th scope="col" className="px-4 py-3 font-medium">Duration</th>
                    <th scope="col" className="px-4 py-3 font-medium">Findings</th>
                    <th scope="col" className="px-4 py-3 font-medium">Opportunities</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {b.projects.map((p) => (
                    <tr key={p.target}>
                      <td className="px-4 py-3">
                        {p.project ? (
                          <Link href={`/projects/${encodeURIComponent(p.project.slug)}`} className="font-medium text-link">
                            {p.project.name}
                          </Link>
                        ) : (
                          <code className="wrap-anywhere text-ink">{p.target}</code>
                        )}
                        {p.error && <p className="mt-1 text-xs text-danger">{p.error}</p>}
                      </td>
                      <td className="px-4 py-3 text-muted">{p.status}</td>
                      <td className="px-4 py-3 tabular-nums text-muted">
                        {p.started_at && p.completed_at
                          ? formatDuration(new Date(p.completed_at).getTime() - new Date(p.started_at).getTime())
                          : "—"}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-ink">{formatCount(p.findings_count)}</td>
                      <td className="px-4 py-3 tabular-nums text-ink">{formatCount(p.opportunities_count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </DataView>
    </Page>
  );
}
