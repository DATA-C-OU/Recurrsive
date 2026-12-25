"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQueryHref, useQueryState } from "@/lib/query-state";
import { useStacked } from "@/lib/media";
import { useProjectHref } from "@/lib/projects-context";
import clsx from "clsx";
import { Search } from "lucide-react";
import { Page } from "@/components/page";
import { DataView, EmptyState } from "@/components/data-state";
import OpportunityDetail, { impactLabel } from "@/components/opportunity-detail";
import CategoryBadge, { SeverityBadge } from "@/components/category-badge";
import { OpportunityStatusBadge } from "@/components/opportunity-status-badge";
import { useLiveApi } from "@/hooks/useApi";
import {
  CLOSED_STATUSES, STATUS_MOVES, decideOpportunities, getOpportunities, getOpportunity, type Opportunity, type OpportunityStatus, type OpportunityWithCases,
} from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { buttonClass } from "@/components/button-class";
import { keyShown, moveKey, RejectForm, sayDecided } from "@/components/decide";
import { useAuth } from "@/lib/auth-context";
import { dataChanged } from "@/lib/data-changed";
import { hasRole } from "@/lib/navigation";
import { useActions } from "@/hooks/useActions";
import { Callout } from '@/components/callout';
import { formatHours, humanize, plural, formatCount } from "@/lib/format";

const PAGE_SIZE = 200;
const SEVERITY_ORDER = ["critical", "high", "medium", "low", "info"];

function OpportunityBrowser({ items, total }: { items: Opportunity[]; total: number }) {
  const searchParams = useSearchParams();
  // What a decision made here answered, until the list is read again with it
  const [decided, setDecided] = useState<Record<string, Opportunity>>({});
  // What is shown is in the address: a link to this page opens it as it was, and Back returns to the one before
  const queryHref = useQueryHref();
  const router = useRouter();
  const href = useProjectHref();
  // On a narrow screen the detail would open below the whole list, out of sight: an opportunity opens on its own page
  const stacked = useStacked();
  // The one decided on stays open, even when it was only shown as the first of the list
  const [pinned, setPinned] = useState<string | null>(null);
  const selectedId = searchParams.get("selected") ?? pinned;
  const [search, setSearch] = useQueryState("search");
  const [category, setCategory] = useQueryState("category");
  const [severity, setSeverity] = useQueryState("severity");
  // Open by default: validated, rejected and archived ones need no work, but stay one choice away
  const [status, setStatus] = useQueryState("status", "open");

  const all = useMemo(() => items.map((o) => {
    const here = decided[o.id];
    return here && here.updated_at >= o.updated_at ? here : o;
  }), [items, decided]);
  const told = (changed: readonly Opportunity[]) => setDecided((prev) => ({ ...prev, ...Object.fromEntries(changed.map((o) => [o.id, o])) }));
  const categories = useMemo(() => [...new Set(all.map((o) => o.category))].sort(), [all]);
  const statuses = useMemo(() => [...new Set(all.map((o) => o.status))].sort(), [all]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter(
      (o) =>
        (!category || o.category === category) &&
        (!severity || o.severity === severity) &&
        matchesStatus(o, status) &&
        (!q || o.title.toLowerCase().includes(q) || o.problem.toLowerCase().includes(q) || [...o.tags, ...(o.known_as ?? []).map((k) => k.name)].some((name) => name.toLowerCase().includes(q))),
    );
  }, [all, search, category, severity, status]);

  // A decision can move the selected opportunity out of the filter (rejected while "Open" is shown):
  // it stays on screen, with a note, rather than the page jumping to another one
  const selected = filtered.find((o) => o.id === selectedId) ?? (selectedId ? all.find((o) => o.id === selectedId) : undefined) ?? filtered[0];
  const leftFilter = selected !== undefined && !filtered.some((o) => o.id === selected.id);

  const { user } = useAuth();
  const canDecide = hasRole(user?.role, "analyst");
  const { checked, toggle, checkAll, clear } = useChecked(filtered);

  // Where the one that is open stands in the list; decided on, it may have left it: the one now in its place is next
  const at = filtered.findIndex((o) => o.id === selected?.id);
  const stood = useRef(0);
  useEffect(() => {
    if (at >= 0) stood.current = at;
  }, [at]);
  const list = useRef<HTMLUListElement>(null);
  const go = (step: 1 | -1) => {
    const to = filtered[Math.min(Math.max(at >= 0 ? at + step : step === 1 ? stood.current : stood.current - 1, 0), filtered.length - 1)];
    if (!to) return;
    router.replace(queryHref({ selected: to.id }), { scroll: false });
    list.current?.querySelector(`[data-id="${CSS.escape(to.id)}"]`)?.scrollIntoView({ block: "nearest" });
  };
  useActions("page", "The list", stacked || !selected ? [] : [
    { key: "j", says: "Next opportunity", repeats: true, run: () => go(1) },
    { key: "k", says: "Previous opportunity", repeats: true, run: () => go(-1) },
    { key: "o", says: "Open it on its own page", run: () => router.push(href(`/opportunities/${encodeURIComponent(selected.id)}`)) },
    ...(canDecide ? [{ key: "x", says: "Select it, to decide on several at once", run: () => toggle(selected.id) }] : []),
  ]);

  return (
    <div className="grid gap-6 @5xl/page:grid-cols-[400px_1fr]">
      <div className="space-y-3">
        <div className="card space-y-3 p-4">
          <label className="field-frame flex items-center gap-2 rounded-lg border border-field bg-input px-3 py-2 focus-within:ring-1 focus-within:ring-brand">
            <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            <span className="sr-only">Search opportunities</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search opportunities…"
              className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted"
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
        </div>

        <div className="card overflow-clip">
          <ListHead
            count={`${formatCount(filtered.length)} of ${plural(total, "opportunity", "opportunities")}${total > items.length ? ` (first ${items.length} loaded)` : ""}`}
            shown={filtered}
            checked={canDecide ? checked : null}
            onAll={checkAll}
            onClear={clear}
            onChanged={told}
          />
          {filtered.length > 0 && <ul ref={list} className="divide-y divide-line" aria-label="Opportunities">
            {filtered.map((o) => {
              const active = selected?.id === o.id && !stacked;
              return (
                <li key={o.id} data-id={o.id} className={clsx("flex scroll-my-24 items-stretch border-l-2", active ? "border-l-brand bg-brand/6" : "border-l-transparent hover:bg-raised")}>
                  {canDecide && (
                    <label className="flex shrink-0 cursor-pointer items-start pl-3 pt-3">
                      <input type="checkbox" checked={checked.has(o.id)} onChange={(e) => toggle(o.id, e.nativeEvent instanceof MouseEvent && e.nativeEvent.shiftKey)} className="h-4 w-4" />
                      <span className="sr-only">Select {o.title}</span>
                    </label>
                  )}
                  <Link
                    href={stacked ? href(`/opportunities/${encodeURIComponent(o.id)}`) : queryHref({ selected: o.id })}
                    scroll={stacked}
                    aria-current={active ? "true" : undefined}
                    className="block min-w-0 flex-1 py-2.5 pl-3 pr-4"
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="line-clamp-2 text-sm font-medium text-ink">{o.title}</span>
                      {o.ranking.rank !== null && <span className="shrink-0 text-xs leading-5 tabular-nums text-muted"><span className="sr-only">Rank </span><span aria-hidden="true">#</span>{o.ranking.rank}</span>}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      <SeverityBadge severity={o.severity} />
                      <CategoryBadge category={o.category} />
                      {o.effort.estimated_hours !== undefined && <span className="tabular-nums">{formatHours(o.effort.estimated_hours)}</span>}
                      {o.status !== "proposed" && <OpportunityStatusBadge status={o.status} />}
                      {o.expected_impact.quantification?.status === "quantified" && <span className="basis-full">{impactLabel(o)}</span>}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>}
        </div>
        {filtered.length === 0 && (
          status === "open" && !search && !category && !severity && all.length > 0 ? (
            <EmptyState
              title="Nothing open"
              description="Every opportunity is validated, rejected or archived. Choose Closed or All in Status to see them."
            />
          ) : (
            <EmptyState title="No opportunities match these filters" description="Clear the search, or choose All in a filter." />
          )
        )}
      </div>

      {/* Beside the list and in sight wherever the list is scrolled to; another one starts at its top. Where there is no
          room beside it there is none: hidden, its keys would decide on an opportunity nobody sees */}
      {!stacked && (
      <div key={selected?.id} className="card min-w-0 p-5 @5xl/page:sticky @5xl/page:top-20 @5xl/page:max-h-[calc(100dvh-6.5rem)] @5xl/page:self-start @5xl/page:overflow-y-auto @5xl/page:[--stick:0rem]">
        {selected ? (
          <>
            {leftFilter && (
              <Callout tone="info" role="status" className="mb-4">
                Now {humanize(selected.status).toLowerCase()}: no longer in this list. Choose another status above to find it again.
              </Callout>
            )}
            <OpenOpportunity
              opportunity={selected}
              onChanged={(updated) => {
                told([updated]);
                setPinned(updated.id);
                router.replace(queryHref({ selected: updated.id }), { scroll: false });
              }}
            />
          </>
        ) : (
          <p className="text-sm text-muted">Select an opportunity to see its details.</p>
        )}
      </div>
      )}
    </div>
  );
}

/** The opportunities ticked in the list, those of them it still shows; with Shift, all from the last one ticked. */
function useChecked(shown: readonly Opportunity[]) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const last = useRef<string | null>(null);
  const checked = useMemo(() => new Set(shown.filter((o) => ticked.has(o.id)).map((o) => o.id)), [shown, ticked]);
  function toggle(id: string, through = false) {
    const from = through ? shown.findIndex((o) => o.id === last.current) : -1;
    const to = shown.findIndex((o) => o.id === id);
    const ids = from >= 0 ? shown.slice(Math.min(from, to), Math.max(from, to) + 1).map((o) => o.id) : [id];
    const on = !checked.has(id);
    last.current = id;
    setTicked((prev) => {
      const next = new Set(prev);
      for (const i of ids) {
        if (on) next.add(i);
        else next.delete(i);
      }
      return next;
    });
  }
  return { checked, toggle, checkAll: () => setTicked(new Set(shown.map((o) => o.id))), clear: () => setTicked(new Set()) };
}

/** What can be decided on several at once: the moves that start where any of them stands. */
const TOGETHER: readonly OpportunityStatus[] = ["accepted", "rejected", "archived", "proposed"];

/**
 * Stands at the head of the list, in sight wherever it is scrolled to: how
 * many it shows, or how many of them are ticked with what can be decided on
 * them. It keeps its place, so that ticking one moves nothing.
 */
function ListHead({ count, shown, checked, onAll, onClear, onChanged }: {
  count: string;
  shown: readonly Opportunity[];
  /** Null for somebody who may not decide: nothing is ticked. */
  checked: ReadonlySet<string> | null;
  onAll: () => void;
  onClear: () => void;
  onChanged: (changed: Opportunity[]) => void;
}) {
  const chosen = checked ? shown.filter((o) => checked.has(o.id)) : [];
  const every = chosen.length === shown.length;
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = chosen.length > 0 && !every;
  }, [chosen.length, every]);
  return (
    <div className={clsx("sticky top-14 z-10 bg-surface", shown.length > 0 && "border-b border-line")}>
      <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-l-2 border-transparent py-2 pl-3 pr-4">
        {checked && shown.length > 0 && (
          <label className="flex shrink-0 cursor-pointer items-center">
            <input ref={box} type="checkbox" checked={every} onChange={every ? onClear : onAll} className="h-4 w-4" />
            <span className="sr-only">Select all</span>
          </label>
        )}
        <span className="shrink-0 text-xs tabular-nums text-muted" aria-live="polite">{chosen.length > 0 ? `${chosen.length} selected` : count}</span>
        {chosen.length > 0 && <DecideOnSeveral chosen={chosen} onClear={onClear} onChanged={onChanged} />}
      </div>
    </div>
  );
}

/** One decision on the opportunities ticked: those that cannot be moved there stay as they are, and it says so. */
function DecideOnSeveral({ chosen, onClear, onChanged }: { chosen: readonly Opportunity[]; onClear: () => void; onChanged: (changed: Opportunity[]) => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names: Partial<Record<OpportunityStatus, string>> = { accepted: "Accept", rejected: "Reject…", archived: "Archive", proposed: "Reopen" };
  const canMove = (to: OpportunityStatus) => chosen.filter((o) => STATUS_MOVES[o.status].includes(to) && (to !== "proposed" || CLOSED_STATUSES.has(o.status)) && (to !== "accepted" || o.status === "proposed"));
  const offered = TOGETHER.map((to) => ({ to, on: canMove(to) })).filter(({ on }) => on.length > 0);

  async function decide(to: OpportunityStatus, on: readonly Opportunity[], why?: { falsePositive: boolean; reason: string }) {
    setSaving(true);
    setError(null);
    try {
      const { changed, refused } = await decideOpportunities(on.map((o) => o.id), to, why?.reason.trim() || undefined, why?.falsePositive);
      onChanged(changed);
      onClear();
      dataChanged();
      sayDecided(to, changed, refused.length + chosen.length - on.length, onChanged);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }
  const press = (to: OpportunityStatus, on: readonly Opportunity[]) => (to === "rejected" ? setRejecting((v) => !v) : void decide(to, on));
  useActions("selected", `${chosen.length} selected`, saving ? [] : [
    ...offered.flatMap(({ to, on }) => {
      const key = moveKey(on[0]!.status, to);
      return key ? [{ key, says: `${names[to]} ${plural(on.length, "opportunity", "opportunities")}`.replace("… ", " "), run: () => press(to, on) }] : [];
    }),
  ]);

  return (
    <>
      <div role="group" aria-label="Decide on the selected opportunities" className="flex flex-wrap items-center gap-2">
        {offered.map(({ to, on }) => (
          <button key={to} type="button" disabled={saving} aria-expanded={to === "rejected" ? rejecting : undefined} onClick={() => press(to, on)} {...keyShown(moveKey(on[0]!.status, to))} className={buttonClass(to === "accepted" ? "primary" : to === "rejected" ? "danger" : "secondary", "sm")}>
            {names[to]}{on.length < chosen.length ? ` ${on.length}` : ""}
          </button>
        ))}
      </div>
      {rejecting && (
        <div className="basis-full pb-1">
          <RejectForm saving={saving} onCancel={() => setRejecting(false)} onReject={(falsePositive, reason) => void decide("rejected", canMove("rejected"), { falsePositive, reason })} />
        </div>
      )}
      {error && <p role="alert" className="basis-full text-sm text-danger">{error}</p>}
    </>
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
    <label className="text-xs text-muted">
      <span className="mb-1 block">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-line bg-canvas px-2 py-1.5 text-xs text-ink"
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
      subtitle="Everything the rules found worth doing, the most risk removed per hour of work first"
    >
      <DataView
        state={opportunities}
        loadingLabel="Loading opportunities…"
        isEmpty={(p) => p.data.length === 0}
        empty={
          <EmptyState
            title="No opportunities"
            description="The latest analysis produced no opportunities."
          />
        }
      >
        {(page) => <OpportunityBrowser items={page.data} total={page.total} />}
      </DataView>
    </Page>
  );
}
