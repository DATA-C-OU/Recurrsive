"use client";

/**
 * @module Audit trail
 *
 * Who did what, and when: by default the requests that changed something,
 * each said as a sentence with how it ended, filtered by person. The reads
 * are one choice away; the request itself is kept under each sentence.
 */

import { FilterBar } from "@/components/filter-bar";
import { Page } from "@/components/page";
import { Pager } from "@/components/pager";
import { DataView, EmptyState } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { getAuditLog, getPeople } from "@/lib/api";
import { auditLine } from "@/lib/audit";
import { formatDateTime } from "@/lib/format";
import { useProjects } from "@/lib/projects-context";
import { useListOffset, useQueryState } from "@/lib/query-state";

const PAGE_SIZE = 50;
const SHOW = [
  { value: "changes", label: "Changes" },
  { value: "reads", label: "Pages and data opened" },
] as const;

export default function AuditPage() {
  const [kind, setKind] = useQueryState("kind", "changes");
  const [userId, setUserId] = useQueryState("person");
  const { offset, setOffset, anew } = useListOffset();
  const users = useApi(() => getPeople(), []);
  const { projects } = useProjects();
  const log = useApi(
    () => getAuditLog({ kind: kind || undefined, userId: userId || undefined, limit: PAGE_SIZE, offset }),
    [kind, userId, offset],
  );
  const names = {
    project: (id: string) => projects?.find((p) => p.id === id || p.slug === id)?.name ?? id,
  };

  return (
    <Page title="Audit trail" subtitle="Who changed what on this server, and when. Every request is recorded; the reads are one choice away.">
      <FilterBar
        by={{ name: "Show", value: kind, onChange: anew(setKind), all: "Everything", choices: SHOW }}
        more={[{ name: "Person", value: userId, onChange: anew(setUserId), all: "Everyone", choices: (users.data ?? []).map((u) => ({ value: u.id, label: u.displayName || u.username })) }]}
      >
        {log.loading && log.data && <span className="text-xs text-muted" role="status">Updating…</span>}
      </FilterBar>

      <DataView
        state={log}
        loadingLabel="Loading the audit trail…"
        isEmpty={(p) => p.data.length === 0}
        empty={
          <EmptyState
            title={kind === "changes" ? "No changes recorded" : "Nothing recorded"}
            description={userId ? "Nothing this person did matches. Choose Everyone, or another kind of request." : "The server records every request from the moment it starts."}
          />
        }
      >
        {(page) => (
          <div className="card p-0">
            <ol className="divide-y divide-line" aria-label="Audit events, newest first">
              {page.data.map((e) => {
                const { who, what, outcome } = auditLine(e, names);
                return (
                  <li key={e.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
                    <time dateTime={e.timestamp} className="text-xs tabular-nums text-muted">
                      {formatDateTime(e.timestamp)}
                    </time>
                    <div className="min-w-0">
                      <p className="text-sm text-ink">
                        <span className="font-medium">{who}</span> {what}
                        {outcome && <span className={e.statusCode >= 500 ? "text-danger" : "text-warning"}>: {outcome}</span>}
                      </p>
                      <p className="mt-0.5 text-xs text-muted wrap-anywhere">
                        <code>
                          {e.method} {e.url}
                        </code>{" "}
                        · {e.statusCode} · {e.duration_ms} ms · {e.ip}
                        {e.role ? ` · as ${e.role}` : ""}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
            <Pager
              offset={offset} total={page.total} size={PAGE_SIZE} loading={log.loading} onChange={setOffset}
              back="Newer" on="Older" className="border-t border-line px-4 py-3"
            />
          </div>
        )}
      </DataView>
    </Page>
  );
}
