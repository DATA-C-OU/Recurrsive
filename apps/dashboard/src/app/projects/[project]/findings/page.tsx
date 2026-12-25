"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Stat } from "@/components/page";
import { Pager } from "@/components/pager";
import { placeName, PlaceText } from "@/components/code-block";
import { DataView, EmptyState } from "@/components/data-state";
import CategoryBadge, { SeverityBadge } from "@/components/category-badge";
import { useLiveApi } from "@/hooks/useApi";
import { getFindings, getFindingsSummary, getSuppressions, type Finding } from "@/lib/api";
import { formatCount, formatPercent, humanize, plural } from "@/lib/format";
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
  // An opportunity links here with its rule, a file of the system map with its path
  const [rule, setRule] = useQueryState("rule");
  const [path, setPath] = useQueryState("path");
  const [typed, setTyped] = useState(path);
  const [offset, setOffset] = useState(0);
  // One filter asks the list and its counts: what stands above the list is the list's
  const asked = { severity: severity || undefined, category: category || undefined, dimension: dimension || undefined, rule: rule || undefined, path: path || undefined };
  const summary = useLiveApi(() => getFindingsSummary(asked), [severity, category, dimension, rule, path]);
  const findings = useLiveApi(() => getFindings({ ...asked, limit: PAGE_SIZE, offset }), [severity, category, dimension, rule, path, offset]);
  // Each choice offers what choosing it would give, the rest of the filter kept; the one in force is offered even at none
  const counts = summary.data;
  const categories = [...new Set([...Object.keys(counts?.by_category ?? {}), ...(category ? [category] : [])])].sort();
  const rules = counts?.by_rule ?? [];
  const narrowed = Object.values(asked).some(Boolean);
  const opportunityOf = useOpportunityByRule();

  return (
    <Page
      title="Findings"
      subtitle="What each rule detected in the latest analysis, the most severe first. A finding is decided on through the opportunity it belongs to."
    >
      <DataView state={summary} loadingLabel="Loading summary…">
        {(s) => (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 @5xl/page:grid-cols-6">
            <Stat label={narrowed ? "Listed" : "Total"} value={s.total} />
            {SEVERITIES.map((sev) => (
              <Stat key={sev} label={humanize(sev)} value={s.by_severity[sev] ?? 0} />
            ))}
          </div>
        )}
      </DataView>

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="text-xs text-muted">
          <span className="mb-1 block">Severity</span>
          <select
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              setOffset(0);
            }}
            className="rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm text-ink"
          >
            <option value="">All</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}{counts ? ` (${formatCount(counts.by_severity[s] ?? 0)})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">Category</span>
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setOffset(0);
            }}
            className="rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm text-ink"
          >
            <option value="">All</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {humanize(c)} ({formatCount(counts?.by_category[c] ?? 0)})
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 text-xs text-muted">
          <span className="mb-1 block">Rule</span>
          <select
            value={rule}
            onChange={(e) => {
              setRule(e.target.value);
              setOffset(0);
            }}
            className="max-w-full rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm text-ink sm:max-w-xs"
          >
            <option value="">All</option>
            {/* A rule the address names is offered even when the summary does not list it, so the filter in force is always the one shown */}
            {rule && !rules.some((r) => r.rule === rule) && <option value={rule}>{rule}</option>}
            {rules.map((r) => (
              <option key={r.rule} value={r.rule}>
                {r.title} ({formatCount(r.findings)})
              </option>
            ))}
          </select>
        </label>
        <form
          className="min-w-[200px] flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            setPath(typed.trim());
            setOffset(0);
          }}
        >
          <label className="text-xs text-muted">
            <span className="mb-1 block">Path contains (press Enter)</span>
            <input
              type="search"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="src/billing or invoice.ts"
              className="w-full rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm text-ink"
            />
          </label>
        </form>
        {dimension && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <span>
              Scored in the <span className="font-medium text-ink">{humanize(dimension)}</span> health dimension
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
        {findings.loading && findings.data && <span className="text-xs text-muted">Updating…</span>}
      </div>

      <DataView
        state={findings}
        loadingLabel="Loading findings…"
        isEmpty={(p) => p.data.length === 0}
        empty={<EmptyState title="No findings" description={severity || category || dimension || rule || path ? "No findings match these filters." : "The latest analysis reported no findings."} />}
      >
        {(page) => (
          <div className="space-y-3">
            {/* A rule's findings stand under its name once: what is the same down a page is said once */}
            <ul className="space-y-3" aria-label="Findings">
              {underTheirRule(page.data).map((group) => {
                const opportunity = opportunityOf?.get(group.rule);
                return (
                  <li key={group.key} className="overflow-hidden rounded-xl border border-line bg-fill" data-testid="findings-of-rule">
                    <div className="px-4 pb-2.5 pt-3">
                      <h2 className="text-sm font-medium text-ink">{group.title}</h2>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                        <SeverityBadge severity={group.severity} />
                        <CategoryBadge category={group.category} />
                        <code>{group.rule}</code>
                        {opportunity && (
                          <Link href={href(`/opportunities/${encodeURIComponent(opportunity.id)}`)} className="text-link">
                            Opportunity: {opportunity.title}
                          </Link>
                        )}
                      </div>
                    </div>
                    <ul className="divide-y divide-line border-t border-line" aria-label={`${group.title}: where`}>
                      {group.findings.map((f) => {
                        const where = firstPlace(f, path);
                        return (
                          <li key={f.id} className="group relative flex items-center gap-3 px-4 py-2.5 hover:bg-raised">
                            {/* On a narrow screen the counts stand under the place, and the arrow stays at the row's end */}
                            <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                              <Link
                                href={href(`/findings/${encodeURIComponent(f.id)}`)}
                                className="block min-w-0 flex-1 font-mono text-xs text-ink wrap-anywhere after:absolute after:inset-0 group-hover:underline"
                              >
                                {where ? <><PlaceText name={where.name} />{where.note && <>{" "}<span className="font-sans text-muted">{where.note}</span></>}</> : f.title}
                              </Link>
                              <p className="mt-0.5 flex shrink-0 flex-wrap gap-x-4 text-xs text-muted sm:mt-0">
                                <span>{plural(occurrencesOf(f), "occurrence")}</span>
                                <span>confidence {formatPercent(f.confidence)}</span>
                              </p>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              })}
            </ul>
            <Pager offset={offset} total={page.total} size={PAGE_SIZE} loading={findings.loading} onChange={setOffset} />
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

/**
 * The places of a finding that lie where a listing was asked for: every one
 * when nothing was asked. As the server reads `path` (`placesIn` in
 * @recurrsive/engine): the text a place's path contains, letter case aside.
 */
function placesAsked<P extends { file: string }>(finding: { locations: P[] }, path: string | undefined): P[] {
  const text = (path ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  return text === '' ? finding.locations : finding.locations.filter((l) => l.file.toLowerCase().includes(text));
}

/**
 * The first place a finding names, and how many more there are. Asked where,
 * the first of its places there, how many more it has there, and how many elsewhere.
 */
function firstPlace(f: Finding, path: string): { name: string; note: string } | undefined {
  const there = placesAsked(f, path);
  const first = there[0];
  if (!first) return undefined;
  const name = placeName(first);
  if (!path) {
    const more = occurrencesOf(f) - 1;
    return { name, note: more > 0 ? `and ${plural(more, "more place")}` : "" };
  }
  const elsewhere = f.locations.length - there.length;
  const said = [there.length > 1 ? `and ${plural(there.length - 1, "more place")} there` : "", elsewhere > 0 ? `(${plural(elsewhere, "place")} elsewhere)` : ""];
  return { name, note: said.filter(Boolean).join(" ") };
}

interface FindingsOfRule {
  key: string;
  rule: string;
  title: string;
  severity: Finding["severity"];
  category: Finding["category"];
  findings: Finding[];
}

/**
 * The findings of a page under their rules, in the order they came: findings
 * that follow one another and are of one rule, as severe as one another,
 * stand under its name together (the listing's order puts them side by side).
 */
function underTheirRule(findings: readonly Finding[]): FindingsOfRule[] {
  const groups: FindingsOfRule[] = [];
  for (const f of findings) {
    const rule = f.metadata?.rule_id ?? f.analyzer_id;
    const last = groups.at(-1);
    if (last && last.rule === rule && last.severity === f.severity && last.title === f.title) last.findings.push(f);
    else groups.push({ key: f.id, rule, title: f.title, severity: f.severity, category: f.category, findings: [f] });
  }
  return groups;
}

/** What the repository suppresses (recurrsive-ignore comments, .recurrsiveignore), with each reason, so it is reviewed like code. */
function SuppressedSection() {
  const state = useLiveApi(() => getSuppressions(), []);
  const s = state.data;
  if (!s || (s.applied.length === 0 && s.unused.length === 0 && s.invalid.length === 0)) return null;
  return (
    <section aria-labelledby="suppressed-title" className="card mt-6 p-5">
      <h2 id="suppressed-title" className="text-sm font-semibold text-ink">Suppressed in the repository</h2>
      <p className="mt-1 text-xs text-muted">
        Locations the team accepted on purpose with a <code>recurrsive-ignore &lt;rule-id&gt; -- &lt;reason&gt;</code> comment or a line of{" "}
        <code>.recurrsiveignore</code>. They are not counted, and never as fixes.
      </p>
      {s.invalid.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-warning" aria-label="Suppressions not applied">
          {s.invalid.map((i) => (
            <li key={`${i.at}-${i.problem}`}>
              Not applied at <code className="wrap-anywhere"><PlaceText name={i.at} /></code>: {i.problem}
            </li>
          ))}
        </ul>
      )}
      {s.applied.length > 0 && (
        <ul className="mt-3 divide-y divide-line text-sm">
          {s.applied.map((a) => (
            <li key={`${a.rule_id}-${a.file}-${a.line ?? ""}`} className="py-2">
              <span className="font-mono text-xs text-ink wrap-anywhere"><PlaceText name={`${a.file}${a.line ? `:${a.line}` : ""}`} /></span>{" "}
              <span className="text-xs text-muted">· {a.rule_id} · by <code className="wrap-anywhere">{a.by}</code></span>
              <span className="block text-muted">{a.reason}</span>
            </li>
          ))}
        </ul>
      )}
      {s.unused.length > 0 && (
        <p className="mt-3 text-xs text-muted">
          {s.unused.length === 1 ? "One suppression matches" : `${s.unused.length} suppressions match`} nothing any more and can be removed:{" "}
          {s.unused.map((u) => u.at).join(", ")}.
        </p>
      )}
    </section>
  );
}
