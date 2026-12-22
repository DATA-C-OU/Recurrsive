"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Stat } from "@/components/page";
import { DataView, EmptyState } from "@/components/data-state";
import CategoryBadge, { SeverityBadge } from "@/components/category-badge";
import { useLiveApi } from "@/hooks/useApi";
import { getFindings, getFindingsSummary, getSuppressions, type Finding } from "@/lib/api";
import { formatPercent, humanize, plural } from "@/lib/format";
import { useOpportunityByRule } from "@/hooks/useOpportunityByRule";
import { useQueryState } from "@/lib/query-state";
import { useProjectHref } from '@/lib/projects-context';

const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
const PAGE_SIZE = 50;

export default function FindingsPage() {
  const href = useProjectHref();
  // The filters are in the address: a count elsewhere links to them, and Back returns to them
  const [severity, setSeverity] = useQueryState("severity");
  const [category, setCategory] = useQueryState("category");
  // A health dimension's score links here: the findings in the categories it scores
  const [dimension, setDimension] = useQueryState("dimension");
  const [offset, setOffset] = useState(0);
  const summary = useLiveApi(() => getFindingsSummary(), []);
  const findings = useLiveApi(
    () => getFindings({ severity: severity || undefined, category: category || undefined, dimension: dimension || undefined, limit: PAGE_SIZE, offset }),
    [severity, category, dimension, offset],
  );
  const categories = Object.keys(summary.data?.by_category ?? {}).sort();
  const opportunityOf = useOpportunityByRule();

  return (
    <Page
      title="Findings"
      subtitle="What each rule detected in the latest analysis, the most severe first. A finding is decided on through the opportunity it belongs to."
    >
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
        {dimension && (
          <p className="flex items-center gap-2 text-sm text-text-secondary">
            <span>
              Scored in the <span className="font-medium text-text-primary">{humanize(dimension)}</span> health dimension
            </span>
            <button
              type="button"
              onClick={() => {
                setDimension("");
                setOffset(0);
              }}
              className={buttonClass("secondary", "sm")}
            >
              Show every dimension
            </button>
          </p>
        )}
        {findings.loading && findings.data && <span className="text-xs text-text-secondary">Updating…</span>}
      </div>

      <DataView
        state={findings}
        loadingLabel="Loading findings…"
        isEmpty={(p) => p.data.length === 0}
        empty={<EmptyState title="No findings" description={severity || category || dimension ? "No findings match these filters." : "The latest analysis reported no findings."} />}
      >
        {(page) => (
          <div className="space-y-3">
            <ul className="space-y-2" aria-label="Findings">
              {page.data.map((f) => {
                const opportunity = f.metadata?.rule_id ? opportunityOf?.get(f.metadata.rule_id) : undefined;
                const where = firstPlace(f);
                return (
                  <li
                    key={f.id}
                    className="group relative flex items-center gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:bg-white/[0.06]"
                  >
                    <div className="min-w-0 flex-1">
                      <Link
                        href={href(`/findings/${encodeURIComponent(f.id)}`)}
                        className="block truncate text-sm font-medium text-text-primary after:absolute after:inset-0 after:rounded-xl group-hover:underline"
                      >
                        {f.title}
                      </Link>
                      {where && (
                        <p className="mt-1 truncate font-mono text-xs text-text-secondary" title={where.full}>
                          {where.label}
                        </p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                        <SeverityBadge severity={f.severity} />
                        <CategoryBadge category={f.category} />
                        {f.metadata?.rule_id && <code>{f.metadata.rule_id}</code>}
                        <span>{plural(occurrencesOf(f), "occurrence")}</span>
                        <span>confidence {formatPercent(f.confidence)}</span>
                        {opportunity && (
                          <Link
                            href={href(`/opportunities/${encodeURIComponent(opportunity.id)}`)}
                            className="relative z-10 text-link"
                          >
                            Opportunity: {opportunity.title}
                          </Link>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                  </li>
                );
              })}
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
      <SuppressedSection />
    </Page>
  );
}

function occurrencesOf(f: Finding): number {
  return typeof f.metadata?.occurrences === "number" ? f.metadata.occurrences : f.locations.length;
}

/** The first place a finding names, and how many more there are. */
function firstPlace(f: Finding): { label: string; full: string } | undefined {
  const first = f.locations[0];
  if (!first) return undefined;
  const at = first.start_line !== undefined ? `${first.file}:${first.start_line}` : first.file;
  const more = occurrencesOf(f) - 1;
  return { label: more > 0 ? `${at} and ${plural(more, "more place")}` : at, full: at };
}

/** What the repository suppresses (recurrsive-ignore comments, .recurrsiveignore), with each reason, so it is reviewed like code. */
function SuppressedSection() {
  const state = useLiveApi(() => getSuppressions(), []);
  const s = state.data;
  if (!s || (s.applied.length === 0 && s.unused.length === 0 && s.invalid.length === 0)) return null;
  return (
    <section aria-labelledby="suppressed-title" className="glass-card mt-6 p-5">
      <h2 id="suppressed-title" className="text-sm font-semibold text-text-primary">Suppressed in the repository</h2>
      <p className="mt-1 text-xs text-text-secondary">
        Locations the team accepted on purpose with a <code>recurrsive-ignore &lt;rule-id&gt; -- &lt;reason&gt;</code> comment or a line of{" "}
        <code>.recurrsiveignore</code>. They are not counted, and never as fixes.
      </p>
      {s.invalid.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-amber-200" aria-label="Suppressions not applied">
          {s.invalid.map((i) => (
            <li key={`${i.at}-${i.problem}`}>
              Not applied at <code className="wrap-anywhere">{i.at}</code>: {i.problem}
            </li>
          ))}
        </ul>
      )}
      {s.applied.length > 0 && (
        <ul className="mt-3 divide-y divide-white/5 text-sm">
          {s.applied.map((a) => (
            <li key={`${a.rule_id}-${a.file}-${a.line ?? ""}`} className="py-2">
              <span className="font-mono text-xs text-text-primary wrap-anywhere">{a.file}{a.line ? `:${a.line}` : ""}</span>{" "}
              <span className="text-xs text-text-secondary">· {a.rule_id} · by <code className="wrap-anywhere">{a.by}</code></span>
              <span className="block text-text-secondary">{a.reason}</span>
            </li>
          ))}
        </ul>
      )}
      {s.unused.length > 0 && (
        <p className="mt-3 text-xs text-text-secondary">
          {s.unused.length === 1 ? "One suppression matches" : `${s.unused.length} suppressions match`} nothing any more and can be removed:{" "}
          {s.unused.map((u) => u.at).join(", ")}.
        </p>
      )}
    </section>
  );
}
