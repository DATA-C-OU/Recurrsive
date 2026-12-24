"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQueryHref, useQueryState } from "@/lib/query-state";
import { STACKED, useMediaQuery } from "@/lib/media";
import { useProjectHref } from "@/lib/projects-context";
import clsx from "clsx";
import { Search } from "lucide-react";
import { Page } from "@/components/page";
import { DataView, EmptyState } from "@/components/data-state";
import OpportunityDetail, { impactLabel } from "@/components/opportunity-detail";
import CategoryBadge, { SeverityBadge } from "@/components/category-badge";
import { useLiveApi } from "@/hooks/useApi";
import { CLOSED_STATUSES, getOpportunities, getOpportunity, type Opportunity, type OpportunityWithCases } from "@/lib/api";
import { formatHours, formatPercent, humanize } from "@/lib/format";

const PAGE_SIZE = 200;
const SEVERITY_ORDER = ["critical", "high", "medium", "low", "info"];

function OpportunityBrowser({ items, total }: { items: Opportunity[]; total: number }) {
  const searchParams = useSearchParams();
  const [overrides, setOverrides] = useState<Record<string, Opportunity>>({});
  // What is shown is in the address: a link to this page opens it as it was, and Back returns to the one before
  const queryHref = useQueryHref();
  const router = useRouter();
  const href = useProjectHref();
  // On a narrow screen the detail would open below the whole list, out of sight: an opportunity opens on its own page
  const stacked = useMediaQuery(STACKED);
  // The one decided on stays open, even when it was only shown as the first of the list
  const [pinned, setPinned] = useState<string | null>(null);
  const selectedId = searchParams.get("selected") ?? pinned;
  const [search, setSearch] = useQueryState("search");
  const [category, setCategory] = useQueryState("category");
  const [severity, setSeverity] = useQueryState("severity");
  // Open by default: validated, rejected and archived ones need no work, but stay one choice away
  const [status, setStatus] = useQueryState("status", "open");

  const all = useMemo(() => items.map((o) => overrides[o.id] ?? o), [items, overrides]);
  const categories = useMemo(() => [...new Set(all.map((o) => o.category))].sort(), [all]);
  const statuses = useMemo(() => [...new Set(all.map((o) => o.status))].sort(), [all]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter(
      (o) =>
        (!category || o.category === category) &&
        (!severity || o.severity === severity) &&
        matchesStatus(o, status) &&
        (!q || o.title.toLowerCase().includes(q) || o.problem.toLowerCase().includes(q) || o.tags.some((t) => t.includes(q))),
    );
  }, [all, search, category, severity, status]);

  // A decision can move the selected opportunity out of the filter (rejected while "Open" is shown):
  // it stays on screen, with a note, rather than the page jumping to another one
  const selected = filtered.find((o) => o.id === selectedId) ?? (selectedId ? all.find((o) => o.id === selectedId) : undefined) ?? filtered[0];
  const leftFilter = selected !== undefined && !filtered.some((o) => o.id === selected.id);

  return (
    <div className="grid gap-6 xl:grid-cols-[400px_1fr]">
      <div className="space-y-3">
        <div className="glass-card space-y-3 p-4">
          <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 focus-within:border-accent-blue/50">
            <Search className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
            <span className="sr-only">Search opportunities</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search opportunities…"
              className="flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
            />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <FilterSelect label="Category" value={category} onChange={setCategory} options={categories} />
            <FilterSelect
              label="Severity"
              value={severity}
              onChange={setSeverity}
              options={SEVERITY_ORDER.filter((s) => all.some((o) => o.severity === s))}
            />
            <FilterSelect label="Status" value={status} onChange={setStatus} options={["open", "closed", ...statuses]} />
          </div>
          <p className="text-xs text-text-secondary" aria-live="polite">
            {filtered.length} of {total} opportunities
            {total > items.length && ` (first ${items.length} loaded)`}
          </p>
        </div>

        {filtered.length === 0 ? (
          status === "open" && !search && !category && !severity && all.length > 0 ? (
            <EmptyState
              title="Nothing open"
              description="Every opportunity is validated, rejected or archived. Choose Closed or All in Status to see them."
            />
          ) : (
            <EmptyState title="No opportunities match these filters" description="Clear the search, or choose All in a filter." />
          )
        ) : (
          <ul className="space-y-2" aria-label="Opportunities">
            {filtered.map((o) => {
              const active = selected?.id === o.id;
              return (
                <li key={o.id}>
                  <Link
                    href={stacked ? href(`/opportunities/${encodeURIComponent(o.id)}`) : queryHref({ selected: o.id })}
                    scroll={stacked}
                    aria-current={active && !stacked ? "true" : undefined}
                    className={clsx(
                      "block w-full rounded-xl border p-3.5 text-left transition-colors",
                      active && !stacked ? "border-accent-blue/50 bg-white/10" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]",
                    )}
                  >
                    <p className="line-clamp-2 text-sm font-medium text-text-primary">{o.title}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <SeverityBadge severity={o.severity} />
                      <CategoryBadge category={o.category} />
                      <span className="text-[11px] text-text-secondary">{humanize(o.status)}</span>
                      {o.ranking.rank !== null && (
                        <span className="text-[11px] tabular-nums text-text-secondary">· rank {o.ranking.rank} of {o.ranking.of}</span>
                      )}
                    </div>
                    <dl className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-text-secondary">
                      <div>
                        <dt className="sr-only">Effort</dt>
                        <dd>Effort {o.effort.estimated_hours !== undefined ? formatHours(o.effort.estimated_hours) : "n/a"}</dd>
                      </div>
                      <div>
                        <dt className="sr-only">Confidence</dt>
                        <dd>Confidence {formatPercent(o.confidence)}</dd>
                      </div>
                      <div className="truncate">
                        <dt className="sr-only">Impact</dt>
                        <dd className="truncate">{impactLabel(o)}</dd>
                      </div>
                    </dl>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className={clsx("glass-card min-w-0 p-5", stacked && "hidden")}>
        {selected ? (
          <>
            {leftFilter && (
              <p role="status" className="mb-4 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-sm text-blue-100">
                Now {humanize(selected.status).toLowerCase()}: no longer in this list. Choose another status above to find it again.
              </p>
            )}
            <OpenOpportunity
              key={selected.id}
              opportunity={selected}
              onChanged={(updated) => {
                setOverrides((prev) => ({ ...prev, [updated.id]: updated }));
                setPinned(updated.id);
                router.replace(queryHref({ selected: updated.id }), { scroll: false });
              }}
            />
          </>
        ) : (
          <p className="text-sm text-text-secondary">Select an opportunity to see its details.</p>
        )}
      </div>
    </div>
  );
}

/** The opportunity picked in the list, with its cases once they are read: the list gives none. */
function OpenOpportunity({ opportunity, onChanged }: { opportunity: Opportunity; onChanged: (o: OpportunityWithCases) => void }) {
  const read = useLiveApi(() => getOpportunity(opportunity.id), [opportunity.id]);
  // The list may hold a decision made here since the cases were read: what is decided is the list's, what was found is the reading's
  return <OpportunityDetail opportunity={read.data ? { ...read.data, ...opportunity, issue: read.data.issue } : opportunity} onChanged={onChanged} />;
}

function matchesStatus(o: Opportunity, status: string): boolean {
  if (!status) return true;
  if (status === "open") return !CLOSED_STATUSES.has(o.status);
  if (status === "closed") return CLOSED_STATUSES.has(o.status);
  return o.status === status;
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
}) {
  return (
    <label className="text-[11px] text-text-secondary">
      <span className="mb-1 block">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-white/10 bg-base px-2 py-1.5 text-xs text-text-primary"
      >
        <option value="">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {humanize(o)}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function OpportunitiesPage() {
  const opportunities = useLiveApi(() => getOpportunities({ limit: PAGE_SIZE }), []);

  return (
    <Page
      title="Opportunities"
      subtitle="Improvements derived from rule findings, with stated impact, effort and confidence"
    >
      <DataView
        state={opportunities}
        loadingLabel="Loading opportunities…"
        isEmpty={(p) => p.data.length === 0}
        empty={
          <EmptyState
            title="No opportunities"
            description="The latest analysis produced no opportunities, or no analysis has run yet."
          />
        }
      >
        {(page) => <OpportunityBrowser items={page.data} total={page.total} />}
      </DataView>
    </Page>
  );
}
