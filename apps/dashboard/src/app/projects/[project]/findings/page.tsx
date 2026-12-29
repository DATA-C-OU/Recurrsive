"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { bySeverity, FilterBar } from "@/components/filter-bar";
import { Inline } from "@/components/inline";
import { Page } from "@/components/page";
import { Pager } from "@/components/pager";
import { placeName, PlaceText } from "@/components/code-block";
import { DataView, EmptyState } from "@/components/data-state";
import CategoryBadge, { SeverityBadge } from "@/components/category-badge";
import { useLiveApi } from "@/hooks/useApi";
import { getFindings, getFindingsSummary, getSuppressions, type Finding } from "@/lib/api";
import { formatPercent, humanize, plural, statementOf } from "@/lib/format";
import { useOpportunityByRule } from "@/hooks/useOpportunityByRule";
import { useListOffset, useQueryState } from "@/lib/query-state";
import { useProjectHref } from '@/lib/projects-context';
import { PRODUCT } from '@/lib/product';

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
  const { offset, setOffset, anew } = useListOffset();
  // One filter asks the list and its counts: what stands above the list is the list's
  const asked = { severity: severity || undefined, category: category || undefined, dimension: dimension || undefined, rule: rule || undefined, path: path || undefined };
  const summary = useLiveApi(() => getFindingsSummary(asked), [severity, category, dimension, rule, path]);
  const findings = useLiveApi(() => getFindings({ ...asked, limit: PAGE_SIZE, offset }), [severity, category, dimension, rule, path, offset]);
  // Each choice offers what choosing it would give, the rest of the filter kept; the one in force is offered even at none
  const counts = summary.data;
  const categories = [...new Set([...Object.keys(counts?.by_category ?? {}), ...(category ? [category] : [])])].sort();
  const rules = counts?.by_rule ?? [];
  const opportunityOf = useOpportunityByRule();

  return (
    <Page
      title="Findings"
      subtitle="What each rule detected in the latest analysis, the most severe first. A finding is decided on through the opportunity it belongs to."
    >
      <FilterBar
        search={{ name: "Search by path", value: path, onChange: anew(setPath), wait: 300 }}
        by={bySeverity(severity, anew(setSeverity), counts?.by_severity)}
        more={[
          { name: "Category", value: category, onChange: anew(setCategory), choices: categories.map((c) => ({ value: c, label: humanize(c), count: counts?.by_category[c] ?? 0 })) },
          { name: "Rule", value: rule, onChange: anew(setRule), choices: rules.map((r) => ({ value: r.rule, label: r.title, count: r.findings })) },
        ]}
        also={dimension ? [{ says: `Health dimension: ${humanize(dimension)}`, onClear: () => anew(setDimension)("") }] : []}
      >
        {findings.loading && findings.data && <span className="text-xs text-muted" role="status">Updating…</span>}
      </FilterBar>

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
                  <li key={group.key} className="card overflow-hidden" data-testid="findings-of-rule">
                    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-5 pb-2.5 pt-3">
                      <div className="min-w-0">
                        <h2 className="text-sm font-semibold text-ink">{group.title}</h2>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                          <SeverityBadge severity={group.severity} />
                          <CategoryBadge category={group.category} />
                          <span>{confidenceOf(group.findings)}</span>
                          <code className="wrap-anywhere">{group.rule}</code>
                        </div>
                      </div>
                      {opportunity && (
                        <Link href={href(`/opportunities/${encodeURIComponent(opportunity.id)}`)} className="shrink-0 text-sm text-link">
                          Its opportunity<span className="sr-only">: {opportunity.title}</span>
                        </Link>
                      )}
                    </div>
                    <ul className="divide-y divide-line border-t border-line" aria-label={group.title}>
                      {group.findings.map((f) => {
                        const where = firstPlace(f, path);
                        return (
                          <li key={f.id} className="group relative flex items-center gap-3 px-5 py-2.5 hover:bg-raised">
                            {/* What is wrong, then where: a line of a manifest alone names neither the package nor what is wrong with it */}
                            <div className="min-w-0 flex-1">
                              <Link href={href(`/findings/${encodeURIComponent(f.id)}`)} className="line-clamp-2 break-words text-sm text-ink after:absolute after:inset-0 group-hover:underline">
                                <Inline text={statementOf(f.description) || f.title} />
                              </Link>
                              {where && <p className="mt-0.5 font-mono text-xs text-muted wrap-anywhere"><PlaceText name={where.name} />{where.note && <span className="font-sans"> {where.note}</span>}</p>}
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-faint" aria-hidden="true" />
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

/** How sure the rule is of these: one figure where it is as sure of each, else from which to which. */
function confidenceOf(findings: readonly Finding[]): string {
  const all = findings.map((f) => f.confidence).sort((a, b) => a - b);
  const [least, most] = [formatPercent(all[0]), formatPercent(all.at(-1))];
  return `${least === most ? most : `${least} to ${most}`} confidence`;
}

/**
 * The places of a finding that lie where a listing was asked for: every one
 * when nothing was asked. As the server reads `path` (`placesIn` in
 * engine): the text a place's path contains, letter case aside.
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

/** What the repository suppresses (ignore comments, the ignore file), with each reason, so it is reviewed like code. */
function SuppressedSection() {
  const state = useLiveApi(() => getSuppressions(), []);
  const s = state.data;
  if (!s || (s.applied.length === 0 && s.unused.length === 0 && s.invalid.length === 0)) return null;
  return (
    <section aria-labelledby="suppressed-title" className="card mt-6 p-5">
      <h2 id="suppressed-title" className="text-sm font-semibold text-ink">Suppressed in the repository</h2>
      <p className="mt-1 text-xs text-muted">
        Locations the team accepted on purpose with a <code>{PRODUCT.ignoreMarker} &lt;rule-id&gt; -- &lt;reason&gt;</code> comment or a line of{" "}
        <code>{PRODUCT.ignoreFile}</code>. They are not counted, and never as fixes.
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
