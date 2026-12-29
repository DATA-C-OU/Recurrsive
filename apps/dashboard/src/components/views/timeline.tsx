"use client";

import Link from "next/link";
import { FilterBar } from "@/components/filter-bar";
import { Page, Section } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import HealthChart from "@/components/health-chart";
import { Paged, Pager } from "@/components/pager";
import { useLiveApi } from "@/hooks/useApi";
import { getTimelineEvents, getTimelineMonths, getTimelineTrends, type TimelineEvent, type TimelineEventType, type TimelineMonth, type TrendSeries } from "@/lib/api";
import { formatCount, formatDateTime, formatMonth, formatSpan, humanize, plural } from "@/lib/format";
import { useProjectHref } from "@/lib/projects-context";
import { useListOffset, useQueryState } from "@/lib/query-state";
import { PRODUCT } from '@/lib/product';

/** What each kind of event means, in the words the rest of the dashboard uses, and what several of them are called; first what a person looks for. */
const EVENT_STYLE: Record<TimelineEventType, { label: string; many: string; dot: string }> = {
  fix_verified: { label: "Fix verified", many: "Fixes verified", dot: "bg-success" },
  regression: { label: "Regression", many: "Came back", dot: "bg-severity-high" },
  progress: { label: "Progress", many: "Progress", dot: "bg-brand-secondary" },
  grew: { label: "More occurrences", many: "Grew", dot: "bg-severity-medium" },
  no_longer_detected: { label: "No longer detected (not counted as a fix)", many: "No longer detected", dot: "bg-disabled" },
  recounted: { label: "Counted differently (not a change to the code)", many: "Counted differently", dot: "bg-disabled" },
  analysis: { label: "Analysis", many: "Analyses", dot: "bg-info" },
  analysis_failed: { label: "Analysis failed", many: "Failed analyses", dot: "bg-danger" },
};
const EVENT_TYPES = Object.keys(EVENT_STYLE) as TimelineEventType[];

const MONTHS_SHOWN = 12;
const EVENTS_SHOWN = 50;

/** What makes a month not like for like with the others, in words; empty for one that is. */
function monthNotes(m: TimelineMonth): string[] {
  return [
    m.engine_changed && `${PRODUCT.name} itself changed this month: part of the difference may be its rules, not the code`,
    m.complete === false && "Not every rule ran in its last analysis",
    !m.same_scale && "Health on the earlier scale, before the code's size was counted",
  ].filter((note): note is string => note !== false);
}

/** Each month of the project, newest first: where it ended, and what was verified in it. */
function Months({ months }: { months: readonly TimelineMonth[] }) {
  return (
    <div className="card overflow-x-auto p-0" tabIndex={0} role="region" aria-label="Months table (scrolls sideways on small screens)">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">One row per month, newest first</caption>
        <thead className="border-b border-line text-xs text-muted">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">Month</th>
            <th scope="col" className="px-4 py-3 font-medium">Health at its end</th>
            <th scope="col" className="px-4 py-3 font-medium">Open at its end</th>
            <th scope="col" className="px-4 py-3 font-medium">Fixes verified</th>
            <th scope="col" className="px-4 py-3 font-medium">Came back</th>
            <th scope="col" className="px-4 py-3 font-medium">Grew</th>
            <th scope="col" className="px-4 py-3 font-medium">Time to a verified fix</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {months.map((m) => (
            <tr key={m.month}>
              <th scope="row" className="min-w-44 px-4 py-3 text-left font-normal text-ink">
                {formatMonth(m.month)}
                {monthNotes(m).map((note) => <span key={note} className="block text-xs text-muted">{note}</span>)}
              </th>
              <td className="px-4 py-3 tabular-nums text-ink">{m.overall_health ?? <span className="text-muted">No analysis</span>}</td>
              <td className="px-4 py-3 tabular-nums text-ink">{m.opportunity_count ?? <span className="text-muted">No analysis</span>}</td>
              <td className="px-4 py-3 tabular-nums text-ink">{formatCount(m.changes.validated)}</td>
              <td className="px-4 py-3 tabular-nums text-ink">{formatCount(m.changes.regressed)}</td>
              <td className="px-4 py-3 tabular-nums text-ink">{formatCount(m.changes.grown ?? 0)}</td>
              <td className="whitespace-nowrap px-4 py-3 tabular-nums text-ink">
                {m.days_to_fix === null ? <span className="text-muted">None measured</span> : m.days_to_fix < 1 ? "Under a day" : plural(Math.round(m.days_to_fix), "day")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const OVERALL = "overall_health";
const pointsOf = (s: TrendSeries) => s.data_points.map((p) => ({ timestamp: p.timestamp, score: p.value, complete: p.complete, same_scale: p.same_scale }));

/**
 * The scores over time: the health index as a chart, each dimension that moved as a small one on the same
 * scale, and the dimensions that did not move as a sentence. A line that stays where it is says one number,
 * and ten of them say it ten times.
 */
function Scores({ series }: { series: readonly TrendSeries[] }) {
  const overall = series.find((s) => s.dimension === OVERALL);
  const dimensions = series.filter((s) => s.dimension !== OVERALL);
  const moved = dimensions.filter((s) => s.data_points.some((p) => p.value !== s.data_points[0]!.value));
  const steady = dimensions.filter((s) => s.data_points.length > 0 && !moved.includes(s));
  const unmeasured = dimensions.filter((s) => s.data_points.length === 0);
  return (
    <div className="space-y-4">
      {overall && <HealthChart title="Health" data={pointsOf(overall)} />}
      {moved.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 @5xl/page:grid-cols-3" data-testid="moved-dimensions">
          {moved.map((s) => <HealthChart key={s.dimension} compact title={humanize(s.dimension)} data={pointsOf(s)} />)}
        </div>
      )}
      {steady.length > 0 && (
        <p className="text-sm text-muted" data-testid="steady-dimensions">
          {moved.length > 0 ? "Unchanged across these analyses: " : "No dimension's score changed across these analyses: "}
          {steady.map((s, i) => (
            <span key={s.dimension}>
              {i > 0 && ", "}
              <span className="text-ink">{humanize(s.dimension)}</span> <span className="tabular-nums">{s.data_points.at(-1)!.value}</span>
            </span>
          ))}
          .
        </p>
      )}
      {unmeasured.length > 0 && (
        <p className="text-sm text-muted">Not measured in these analyses (none of its rules ran): {unmeasured.map((s) => humanize(s.dimension)).join(", ")}.</p>
      )}
    </div>
  );
}

/** What happened; where it is about an opportunity that is still known, the way to it. */
function EventTitle({ event: e }: { event: TimelineEvent }) {
  const href = useProjectHref();
  const { opportunity_id: id, rule_id: rule } = e.metadata ?? {};
  // One that is no longer known goes by its rule's id
  const known = typeof id === "string" && !(typeof rule === "string" && e.title.endsWith(rule));
  return known ? <Link href={href(`/opportunities/${encodeURIComponent(id)}`)} className="hover:underline">{e.title}</Link> : e.title;
}

export default function TimelinePage() {
  const months = useLiveApi(() => getTimelineMonths(), []);
  const [type, setType] = useQueryState("event");
  const { offset, setOffset, anew } = useListOffset();
  const events = useLiveApi(() => getTimelineEvents({ type: type || undefined, limit: EVENTS_SHOWN, offset }), [type, offset]);
  const counts = events.data?.by_type;
  const kinds = EVENT_TYPES.filter((t) => (counts?.[t] ?? 0) > 0 || t === type);
  const trends = useLiveApi(() => getTimelineTrends(), []);

  return (
    <Page title="Timeline" subtitle="This project over time: the scores its analyses recorded and the outcomes they verified">
      <Section
        title="Month by month"
        description="Where each month's last analysis left the project, and what was verified in it. Grew counts the times an open opportunity had more occurrences than at the analysis before. The time to a verified fix is the median, from an opportunity's first report to the analysis that found it gone."
      >
        <DataView
          state={months}
          loadingLabel="Loading months…"
          isEmpty={isEmptyList}
          empty={<EmptyState title="No month recorded yet" description="The first completed analysis starts the record." />}
        >
          {(list) => (
            <Paged items={list} size={MONTHS_SHOWN} label="Months" back="Newer" on="Older" className="mt-3">
              {(page) => <Months months={page} />}
            </Paged>
          )}
        </DataView>
      </Section>

      <Section title="Scores across analyses" description="Health and each dimension, as recorded when each analysis completed. Recent analyses are all kept; of older ones, the last of each week.">
      <DataView
        state={trends}
        loadingLabel="Loading trends…"
        // One analysis is a point, not a trend: said once, not under every chart
        isEmpty={(series) => series.every((s) => s.data_points.length < 2)}
        empty={<EmptyState title="A trend appears after the second analysis" description="Each completed analysis records the health index and a score for each dimension; the latest are under Health." />}
      >
        {(series) => <Scores series={series} />}
      </DataView>
      </Section>

      <Section title="Events" description="Newest first. A fix is verified when a tracked opportunity's findings are gone on re-analysis.">
        {/* What happened between dozens of analyses is asked for by its kind */}
        {counts && kinds.length > 1 && (
          <div className="mb-5">
            <FilterBar by={{ name: "Kind of event", value: type, onChange: anew(setType), total: EVENT_TYPES.reduce((n, t) => n + (counts[t] ?? 0), 0), choices: kinds.map((t) => ({ value: t, label: EVENT_STYLE[t].many, count: counts[t] ?? 0 })) }} />
          </div>
        )}
        <DataView
          state={events}
          loadingLabel="Loading events…"
          isEmpty={(page) => page.total === 0}
          empty={<EmptyState title="No events recorded" description="Analyses, fixes verified and regressions appear here as they happen." />}
        >
          {(page) => (
            <>
              <ol className="relative space-y-4 border-l border-line pl-6">
                {page.data.map((e) => {
                  const style = EVENT_STYLE[e.type] ?? { label: humanize(e.type), dot: "bg-info" };
                  return (
                    <li key={e.id} className="relative">
                      <span className={`absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full ${style.dot}`} aria-hidden="true" />
                      <p className="text-sm font-medium text-ink"><EventTitle event={e} /></p>
                      <p className="text-sm text-muted">{e.description}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {/* A run of analyses that found the same: from its first to its last */}
                        {style.label} · {typeof e.metadata?.since === "string" ? formatSpan(e.metadata.since, e.timestamp) : formatDateTime(e.timestamp)}
                      </p>
                    </li>
                  );
                })}
              </ol>
              {page.total > EVENTS_SHOWN && (
                <Pager offset={offset} total={page.total} size={EVENTS_SHOWN} loading={events.loading} onChange={setOffset} label="Events" back="Newer" on="Older" className="mt-4" />
              )}
            </>
          )}
        </DataView>
      </Section>
    </Page>
  );
}
