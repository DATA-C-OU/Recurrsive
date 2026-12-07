"use client";

import { useState } from "react";
import { Page } from "@/components/page";
import { DataView, EmptyState } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { getAuditLog, type AuditAction } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

const ACTIONS: AuditAction[] = ["read", "write", "delete", "auth", "admin"];
const PAGE_SIZE = 50;

function statusClass(code: number): string {
  if (code >= 500) return "text-red-200";
  if (code >= 400) return "text-amber-200";
  return "text-green-200";
}

export default function AuditPage() {
  const [action, setAction] = useState("");
  const [offset, setOffset] = useState(0);
  const log = useApi(() => getAuditLog({ action: action || undefined, limit: PAGE_SIZE, offset }), [action, offset]);

  return (
    <Page title="Audit trail" subtitle="API requests recorded by the server">
      <div className="glass-card flex flex-wrap items-end gap-3 p-4">
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Action</span>
          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setOffset(0);
            }}
            className="rounded-lg border border-white/10 bg-base px-2 py-1.5 text-sm text-text-primary"
          >
            <option value="">All</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        {log.loading && log.data && <span className="text-xs text-text-secondary">Updating…</span>}
      </div>

      <DataView state={log} loadingLabel="Loading audit events…" isEmpty={(p) => p.data.length === 0} empty={<EmptyState title="No audit events" />}>
        {(page) => (
          <div className="glass-card overflow-x-auto p-0" tabIndex={0} role="region" aria-label="Audit log table">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Audit events, newest first</caption>
              <thead className="border-b border-white/10 text-xs text-text-secondary">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Time</th>
                  <th scope="col" className="px-4 py-3 font-medium">User</th>
                  <th scope="col" className="px-4 py-3 font-medium">Action</th>
                  <th scope="col" className="px-4 py-3 font-medium">Request</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 font-medium">Duration</th>
                  <th scope="col" className="px-4 py-3 font-medium">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {page.data.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 text-text-secondary">{formatDateTime(e.timestamp)}</td>
                    <td className="px-4 py-2.5 text-text-primary">{e.username ?? e.userId ?? "anonymous"}</td>
                    <td className="px-4 py-2.5 text-text-secondary">{e.action}</td>
                    <td className="max-w-[420px] truncate px-4 py-2.5">
                      <code className="text-text-primary">
                        {e.method} {e.url}
                      </code>
                    </td>
                    <td className={`px-4 py-2.5 tabular-nums ${statusClass(e.statusCode)}`}>{e.statusCode}</td>
                    <td className="px-4 py-2.5 tabular-nums text-text-secondary">{e.duration_ms} ms</td>
                    <td className="px-4 py-2.5 text-text-secondary">{e.ip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
