"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Page, Section, Stat } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { getAnalysisHistory, getFindingsSummary, getTopCategories } from "@/lib/api";
import { engineTime, formatCount, formatDate, formatDuration, humanize } from "@/lib/format";

function Bars({ entries }: { entries: Array<{ name: string; count: number }> }) {
  const max = entries.reduce((most, e) => Math.max(most, e.count), 1);
  return (
    <ul className="space-y-2.5">
      {entries.map((e) => (
        <li key={e.name} className="flex items-center gap-3 text-sm">
          <span className="w-40 shrink-0 truncate text-muted">{humanize(e.name)}</span>
          <span className="h-5 flex-1 overflow-hidden rounded bg-fill" aria-hidden="true">
            <span className="block h-full rounded bg-brand" style={{ width: `${(e.count / max) * 100}%` }} />
          </span>
          <span className="w-10 text-right tabular-nums text-ink">{formatCount(e.count)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Runs the chart has room for: over years, month by month is on the timeline. */
const BARS = 50;

export default function AnalyticsPage() {
  const runs = useLiveApi(() => getAnalysisHistory(), []);
  const categories = useLiveApi(() => getTopCategories(), []);
  const summary = useLiveApi(() => getFindingsSummary(), []);

  return (
    <Page title="Analytics" subtitle="Analysis runs and how the latest findings break down">
      <DataView state={runs} loadingLabel="Loading analysis runs…" isEmpty={isEmptyList} empty={<EmptyState title="No analyses yet" description="Each analysis of this project is listed here once it has run. Start one from the project's overview." />}>
        {(list) => {
          const ok = list.filter((r) => r.status === "success");
          // Successful runs only: a failed run found nothing, it did not find zero
          const chronological = ok.slice(0, BARS).reverse().map((r) => ({
            date: formatDate(r.completedAt),
            Findings: r.findingCount,
            "Open opportunities": r.opportunityCount,
          }));
          // Without the model's explanations, which a run may or may not ask for: one average over both kinds is the speed of neither
          const times = ok.flatMap((r) => engineTime(r) ?? []);
          const average = times.length ? times.reduce((s, t) => s + t, 0) / times.length : null;
          return (
            <>
              <div className="grid grid-cols-2 gap-4 @3xl/page:grid-cols-4">
                <Stat label="Runs on record" value={list.length} />
                <Stat label="Successful" value={ok.length} />
                <Stat label="Failed" value={list.length - ok.length} />
                <Stat label="Average time, explanations aside" value={formatDuration(average)} />
              </div>
              <Section title="Findings and open opportunities per run" description={`${ok.length > BARS ? `The newest ${BARS} successful` : "Successful"} analyses of this project, oldest to newest`}>
                <div className="h-[260px]" role="img" aria-label={`Bar chart of findings and open opportunities for ${chronological.length} successful analysis runs`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chronological} accessibilityLayer={false} barGap={2} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                      <CartesianGrid stroke="var(--rc-border-subtle)" vertical={false} />
                      <XAxis dataKey="date" tick={{ fill: "var(--rc-text-tertiary)", fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fill: "var(--rc-text-tertiary)", fontSize: 12 }} axisLine={false} tickLine={false} />
                      <Tooltip cursor={{ fill: "var(--rc-fill)" }} contentStyle={{ background: "var(--rc-bg-overlay)", border: "1px solid var(--rc-border)", borderRadius: 10, color: "var(--rc-text-primary)" }} />
                      {/* The mark carries the series; its name is text, in the color of text */}
                      <Legend wrapperStyle={{ fontSize: 12 }} formatter={(name: string) => <span className="text-muted">{name}</span>} />
                      <Bar dataKey="Findings" fill="var(--rc-chart-2)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                      <Bar dataKey="Open opportunities" fill="var(--rc-chart-1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Section>
            </>
          );
        }}
      </DataView>

      <div className="grid gap-6 @3xl/page:grid-cols-2">
        <Section title="Findings by category" description="Latest analysis">
          <DataView state={categories} loadingLabel="Loading categories…" isEmpty={isEmptyList} empty={<p className="text-sm text-muted">No findings.</p>}>
            {(list) => <Bars entries={list} />}
          </DataView>
        </Section>
        <Section title="Findings by analyzer" description="Latest analysis">
          <DataView state={summary} loadingLabel="Loading analyzers…">
            {(s) =>
              Object.keys(s.by_analyzer).length === 0 ? (
                <p className="text-sm text-muted">No findings.</p>
              ) : (
                <Bars
                  entries={Object.entries(s.by_analyzer)
                    .map(([name, count]) => ({ name, count }))
                    .sort((a, b) => b.count - a.count)}
                />
              )
            }
          </DataView>
        </Section>
      </div>
    </Page>
  );
}
