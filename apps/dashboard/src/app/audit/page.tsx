"use client";

/**
 * @module Audit trail
 *
 * Who did what, and when: by default the requests that changed something,
 * each said as a sentence with how it ended, filtered by person. The reads
 * are one choice away; the request itself is kept under each sentence.
 */

import { useState } from "react";
import { Page, inputClass } from "@/components/page";
import { DataView, EmptyState } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { getAuditLog, getUsers } from "@/lib/api";
import { auditOutcome, auditSentence } from "@/lib/audit";
import { formatDateTime } from "@/lib/format";
import { useProjects } from "@/lib/projects-context";

const PAGE_SIZE = 50;
const SHOW = [
  { value: "changes", label: "Changes" },
  { value: "reads", label: "Pages and data opened" },
  { value: "", label: "Everything" },
] as const;

export default function AuditPage() {
  const [kind, setKind] = useState<string>("changes");
  const [userId, setUserId] = useState("");
  const [offset, setOffset] = useState(0);
  const users = useApi(() => getUsers(), []);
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
      <div className="glass-card flex flex-wrap items-end gap-3 p-4">
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Show</span>
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setOffset(0);
            }}
            className={inputClass}
          >
            {SHOW.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Person</span>
          <select
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              setOffset(0);
            }}
            className={inputClass}
          >
            <option value="">Everyone</option>
            {(users.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName || u.username}
              </option>
            ))}
          </select>
        </label>
        {log.loading && log.data && <span className="text-xs text-text-secondary">Updating…</span>}
      </div>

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
          <div className="glass-card p-0">
            <ol className="divide-y divide-white/5" aria-label="Audit events, newest first">
              {page.data.map((e) => {
                const outcome = auditOutcome(e.statusCode);
                return (
                  <li key={e.id} className="grid gap-1 px-4 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
                    <time dateTime={e.timestamp} className="text-xs tabular-nums text-text-secondary">
                      {formatDateTime(e.timestamp)}
                    </time>
                    <div className="min-w-0">
                      <p className="text-sm text-text-primary">
                        <span className="font-medium">{e.username ?? "Someone not signed in"}</span> {auditSentence(e, names)}
                        {outcome && <span className={e.statusCode >= 500 ? "text-red-200" : "text-amber-200"}>: {outcome}</span>}
                      </p>
                      <p className="mt-0.5 text-[11px] text-text-secondary wrap-anywhere">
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
            <nav className="flex items-center justify-between border-t border-white/10 px-4 py-3 text-sm text-text-secondary" aria-label="Pagination">
              <span>
                {offset + 1}–{offset + page.data.length} of {page.total}
              </span>
              <span className="flex gap-2">
                <button
                  type="button"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                  className="rounded-lg border border-white/10 px-3 py-1.5 disabled:opacity-50"
                >
                  Newer
                </button>
                <button
                  type="button"
                  disabled={offset + page.data.length >= page.total}
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                  className="rounded-lg border border-white/10 px-3 py-1.5 disabled:opacity-50"
                >
                  Older
                </button>
              </span>
            </nav>
          </div>
        )}
      </DataView>
    </Page>
  );
}
