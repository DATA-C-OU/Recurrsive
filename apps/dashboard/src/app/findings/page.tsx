"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Page, Stat } from "@/components/page";
import { DataView, EmptyState } from "@/components/data-state";
import CategoryBadge, { SeverityBadge } from "@/components/category-badge";
import { useApi } from "@/hooks/useApi";
import { getFindings, getFindingsSummary } from "@/lib/api";
import { formatPercent, humanize } from "@/lib/format";

const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
const PAGE_SIZE = 50;

export default function FindingsPage() {
  const [severity, setSeverity] = useState("");
  const [category, setCategory] = useState("");
  const [offset, setOffset] = useState(0);
  const summary = useApi(() => getFindingsSummary(), []);
  const findings = useApi(
    () => getFindings({ severity: severity || undefined, category: category || undefined, limit: PAGE_SIZE, offset }),
    [severity, category, offset],
  );
  const categories = Object.keys(summary.data?.by_category ?? {}).sort();

  return (
    <Page title="Findings" subtitle="What the analysis rules detected in the latest run">
      <DataView state={summary} loadingLabel="Loading summary…">
        {(s) => (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
            <Stat label="Total" value={s.total} />
            {SEVERITIES.map((sev) => (
              <Stat key={sev} label={humanize(sev)} value={s.by_severity[sev] ?? 0} />
            ))}
          </div>
        )}
      </DataView>

      <div className="glass-card flex flex-wrap items-end gap-3 p-4">
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Severity</span>
          <select
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              setOffset(0);
            }}
            className="rounded-lg border border-white/10 bg-base px-2 py-1.5 text-sm text-text-primary"
          >
            <option value="">All</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Category</span>
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setOffset(0);
            }}
            className="rounded-lg border border-white/10 bg-base px-2 py-1.5 text-sm text-text-primary"
          >
            <option value="">All</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {humanize(c)}
              </option>
            ))}
          </select>
        </label>
        {findings.loading && findings.data && <span className="text-xs text-text-secondary">Updating…</span>}
      </div>

      <DataView
        state={findings}
        loadingLabel="Loading findings…"
        isEmpty={(p) => p.data.length === 0}
        empty={<EmptyState title="No findings" description={severity || category ? "No findings match these filters." : "The latest analysis reported no findings."} />}
      >
        {(page) => (
          <div className="space-y-3">
            <ul className="space-y-2" aria-label="Findings">
              {page.data.map((f) => (
                <li key={f.id}>
                  <Link
                    href={`/findings/${encodeURIComponent(f.id)}`}
                    className="group flex items-center gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:bg-white/[0.06]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-text-primary group-hover:underline">{f.title}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                        <SeverityBadge severity={f.severity} />
                        <CategoryBadge category={f.category} />
                        {f.metadata?.rule_id && <code>{f.metadata.rule_id}</code>}
                        <span>
                          {typeof f.metadata?.occurrences === "number" ? f.metadata.occurrences : f.locations.length} occurrence(s)
                        </span>
                        <span>confidence {formatPercent(f.confidence)}</span>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
            <nav className="flex items-center justify-between text-sm text-text-secondary" aria-label="Pagination">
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
                  Previous
                </button>
                <button
                  type="button"
                  disabled={offset + page.data.length >= page.total}
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                  className="rounded-lg border border-white/10 px-3 py-1.5 disabled:opacity-50"
                >
                  Next
                </button>
              </span>
            </nav>
          </div>
        )}
      </DataView>
    </Page>
  );
}
