"use client";

/**
 * @module Analyses
 *
 * Every analysis of the project on record, once: how many findings and open
 * opportunities each left, beside its health, what it saw of the one before,
 * and how long it took; the latest held against any earlier one; and, when
 * there are some to draw, how the two counts moved. One that failed stands
 * among them with why.
 */

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Page, Section, Stat } from "@/components/page";
import { DataView, isEmptyList, NoAnalysisState } from "@/components/data-state";
import { Paged } from "@/components/pager";
import { useLiveApi } from "@/hooks/useApi";
import { compareAnalyses, getAnalysisHistory, getTimelineSnapshots, type AnalysisRun, type EvolutionSnapshot, type RunComparison, type RunDiff } from "@/lib/api";
import { engineTime, formatCount, formatDate, formatDateTime, formatDuration, humanize, plural } from "@/lib/format";

/** An analysis on record: what every one has, and what one that completed recorded. */
interface Analysis { run: AnalysisRun; recorded?: EvolutionSnapshot | undefined }
type Completed = Analysis & { recorded: EvolutionSnapshot };
const isCompleted = (a: Analysis): a is Completed => a.recorded !== undefined;

const signed = (n: number): string => (n > 0 ? `+${formatCount(n)}` : formatCount(n));
const moved = (from: number, to: number): string => (from === to ? `${formatCount(to)}, as before` : `${formatCount(from)} → ${formatCount(to)} (${signed(to - from)})`);

function diffReason(diff: RunDiff, comparison: RunComparison): string | null {
  const beforeCommit = comparison.baseline?.commit?.slice(0, 7);
  const afterCommit = comparison.current.commit?.slice(0, 7);
  if (diff.code_changed && diff.engine_changed) return `Code (${beforeCommit} → ${afterCommit}) and analyzer engine both changed.`;
  if (diff.code_changed) return `Code changed (${beforeCommit} → ${afterCommit}) on the same engine.`;
  if (diff.engine_changed) return "Analyzer engine updated on the same commit.";
  if (diff.code_changed === false && diff.engine_changed === false) return "Same commit and same engine.";
  return null;
}

function RunDiffPanel({ comparison }: { comparison: RunComparison | null }) {
  const [tab, setTab] = useState<"resolved" | "introduced" | "changed">("resolved");
  if (!comparison || comparison.is_first_run) return null;
  const diff = comparison.diff;
  if (diff === undefined) return null;
  if (diff === null) {
    return <p className="mt-3 text-xs text-muted">Item-by-item opportunity diff is not recorded for this earlier run.</p>;
  }
  const resolvedLabel = diff.engine_changed && diff.code_changed === false ? "No longer reported" : "Resolved";
  const reason = diffReason(diff, comparison);
  const totalMoved = diff.resolved.length + diff.introduced.length + diff.changed.length;
  const activeTab =
    tab === "resolved" && diff.resolved.length === 0 && diff.introduced.length > 0 ? "introduced"
    : tab === "resolved" && diff.resolved.length === 0 && diff.changed.length > 0 ? "changed"
    : tab;

  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Changes between runs">
          {([
            ["resolved", `${resolvedLabel} (${diff.resolved.length})`],
            ["introduced", `New (${diff.introduced.length})`],
            ["changed", `Changed (${diff.changed.length})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              onClick={() => setTab(key)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${activeTab === key ? "border-ink bg-ink text-canvas" : "border-line bg-canvas text-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {reason && <p className="text-xs text-muted">{reason}</p>}
      </div>
      {totalMoved === 0 ? (
        <p className="mt-3 text-sm text-muted">No opportunities were added, removed, or changed between these two runs.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-canvas">
          {activeTab === "resolved" && (
            diff.resolved.length === 0
              ? <li className="px-3 py-2 text-xs text-muted">None in this category.</li>
              : diff.resolved.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="font-medium text-ink">{item.title}</span>
                  <span className="text-xs text-muted">{humanize(item.category)} · {item.severity} · was {plural(item.occurrences, "place")}</span>
                </li>
              ))
          )}
          {activeTab === "introduced" && (
            diff.introduced.length === 0
              ? <li className="px-3 py-2 text-xs text-muted">None in this category.</li>
              : diff.introduced.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="font-medium text-ink">{item.title}</span>
                  <span className="text-xs text-muted">{humanize(item.category)} · {item.severity} · {plural(item.occurrences, "place")}</span>
                </li>
              ))
          )}
          {activeTab === "changed" && (
            diff.changed.length === 0
              ? <li className="px-3 py-2 text-xs text-muted">None in this category.</li>
              : diff.changed.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="font-medium text-ink">{item.title}</span>
                  <span className="text-xs text-muted">
                    {humanize(item.category)}
                    {item.before.severity !== item.after.severity ? ` · ${item.before.severity} → ${item.after.severity}` : ` · ${item.after.severity}`}
                    {item.before.occurrences !== item.after.occurrences ? ` · ${moved(item.before.occurrences, item.after.occurrences)}` : ""}
                  </span>
                </li>
              ))
          )}
        </ul>
      )}
    </div>
  );
}

/** The latest analysis beside an earlier one: the one before it, until another is chosen. */
function Against({ completed }: { completed: readonly Completed[] }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [latest, ...earlier] = completed;
  const other = earlier.find((a) => a.run.id === chosen) ?? earlier[0];
  const { data: comparison } = useLiveApi(
    () => (other ? compareAnalyses(other.run.id) : Promise.resolve(null)),
    [other?.run.id],
  );
  if (!latest || !other) return null;
  const [now, then] = [latest.recorded, other.recorded];
  // Scored before the size of the code was counted: its numbers say nothing beside the latest one's
  const comparable = then.same_scale !== false;
  const scoreThen = new Map(then.maturity_scores.map((m) => [m.dimension, m.score]));
  const dimensions = now.maturity_scores.flatMap((m) => {
    const before = scoreThen.get(m.dimension);
    return m.score === null || before === null || before === undefined || before === m.score ? [] : [`${humanize(m.dimension)} ${before} → ${m.score}`];
  });
  return (
    <Section
      title="The latest against an earlier one"
      actions={
        <label className="text-xs text-muted">
          <span className="mr-2">Earlier one</span>
          <select value={other.run.id} onChange={(e) => setChosen(e.target.value)} className="rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm text-ink">
            {earlier.map(({ run }) => <option key={run.id} value={run.id}>{formatDateTime(run.completedAt)}</option>)}
          </select>
        </label>
      }
    >
      <div className="grid gap-4 @3xl/page:grid-cols-3">
        <Stat label="Health" value={comparable ? moved(then.overall_health, now.overall_health) : `${now.overall_health}, on another scale then`} />
        <Stat label="Findings" value={moved(then.finding_count, now.finding_count)} />
        <Stat label="Open opportunities" value={moved(then.opportunity_count, now.opportunity_count)} />
      </div>
      {comparable && dimensions.length > 0 && <p className="mt-3 text-sm text-muted">{dimensions.join(" · ")}</p>}
      <RunDiffPanel comparison={comparison ?? null} />
    </Section>
  );
}

/** Analyses the chart has room for: over years, month by month is on the timeline. */
const BARS = 50;

/** Findings and open opportunities, analysis by analysis: one alone is no movement, and the table has its numbers. */
function Counts({ completed }: { completed: readonly Completed[] }) {
  if (completed.length < 2) return null;
  const drawn = completed.slice(0, BARS).reverse().map(({ run, recorded }) => ({ date: formatDate(run.completedAt), Findings: recorded.finding_count, "Open opportunities": recorded.opportunity_count }));
  return (
    <Section title="Findings and open opportunities" description={completed.length > BARS ? `The newest ${plural(BARS, "analysis", "analyses")}, oldest to newest` : "Each analysis, oldest to newest"}>
      <div className="h-[260px]" role="img" aria-label={`Bar chart of findings and open opportunities at ${plural(drawn.length, "analysis", "analyses")}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={drawn} accessibilityLayer={false} barGap={2} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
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
  );
}

/** What an analysis saw of the one before it, in the timeline's words. */
function changesSaid({ changes: c }: EvolutionSnapshot): string {
  const said = [
    c.validated > 0 && `${plural(c.validated, "fix", "fixes")} verified`,
    c.regressed > 0 && `${formatCount(c.regressed)} came back`,
    c.progress > 0 && `${formatCount(c.progress)} with fewer occurrences`,
    (c.grown ?? 0) > 0 && `${formatCount(c.grown ?? 0)} with more occurrences`,
    c.no_longer_detected > 0 && `${formatCount(c.no_longer_detected)} no longer detected`,
    (c.recounted ?? 0) > 0 && `${formatCount(c.recounted ?? 0)} counted differently`,
  ].filter((words) => words !== false);
  return said.length > 0 ? said.join(", ") : "Nothing";
}

/** One that did not check everything says so: its numbers are from the rules that ran. */
function Checked({ coverage }: { coverage: EvolutionSnapshot["coverage"] }) {
  if (coverage.complete !== false || !coverage.rules) return null;
  const failed = coverage.failed.length > 0;
  return (
    <span className={`block text-xs ${failed ? "text-danger" : "text-muted"}`} title={coverage.summary}>
      {failed ? "Incomplete: an analyzer failed" : coverage.evidence_skipped.length > 0 ? "Incomplete: required evidence unavailable" : `${formatCount(coverage.rules.run)} of ${plural(coverage.rules.total, "rule")}`}
    </span>
  );
}

const CELL = "px-4 py-3";

function Row({ run, recorded, isFirst }: Analysis & { isFirst: boolean }) {
  const at = <>{formatDateTime(run.completedAt)}</>;
  if (!recorded) {
    return (
      <tr>
        <td className={`whitespace-nowrap ${CELL} text-ink`}>{at}</td>
        <td colSpan={5} className={`${CELL} text-muted`}><span className="text-danger">Failed</span>{run.error ? `: ${run.error}` : ""}</td>
      </tr>
    );
  }
  return (
    <tr>
      <td className={`whitespace-nowrap ${CELL} text-ink`}>{at}<Checked coverage={recorded.coverage} /></td>
      <td className={`${CELL} tabular-nums text-ink`}>
        {recorded.overall_health}
        {recorded.same_scale === false && <span className="block text-xs text-muted">earlier scale, before the code&apos;s size was counted</span>}
      </td>
      <td className={`${CELL} tabular-nums text-ink`}>{formatCount(recorded.finding_count)}</td>
      <td className={`${CELL} tabular-nums text-ink`}>{formatCount(recorded.opportunity_count)}</td>
      <td className={`${CELL} text-muted`}>{isFirst ? "The first on record" : changesSaid(recorded)}</td>
      <td className={`whitespace-nowrap ${CELL} tabular-nums text-muted`}>
        {formatDuration(recorded.duration_ms)}
        {/* What its time went on, where it asked the model and recorded how long that took */}
        {recorded.model_ms !== undefined && <span className="block text-xs">{formatDuration(recorded.model_ms)} of it the model&apos;s explanations</span>}
      </td>
    </tr>
  );
}

/** How many there are and how long one takes: without the model's explanations, which some ask for and some do not. */
function inAll(all: readonly Analysis[]): string {
  const failed = all.filter((a) => !isCompleted(a)).length;
  const times = all.flatMap(({ run }) => (run.status === "success" ? engineTime(run) ?? [] : []));
  const average = times.length > 0 ? times.reduce((sum, t) => sum + t, 0) / times.length : null;
  return [
    `${plural(all.length, "analysis", "analyses")} on record${failed > 0 ? `, ${formatCount(failed)} of them failed` : ""}, newest first.`,
    average !== null && all.length > 1 && `One takes ${formatDuration(average)} on average, the model's explanations aside.`,
    "Recent ones are all kept; of older ones, the last of each week.",
  ].filter(Boolean).join(" ");
}

export default function AnalysesView() {
  const analyses = useLiveApi(async (): Promise<Analysis[]> => {
    const [runs, recorded] = await Promise.all([getAnalysisHistory(), getTimelineSnapshots()]);
    const byRun = new Map(recorded.map((s) => [s.id, s]));
    return runs.map((run) => ({ run, recorded: byRun.get(run.id) }));
  }, []);

  return (
    <Page title="Analyses">
      <DataView state={analyses} loadingLabel="Loading analyses…" isEmpty={isEmptyList} empty={<NoAnalysisState what="the analyses" />}>
        {(all) => {
          const completed = all.filter(isCompleted);
          return (
            <>
              <Against completed={completed} />
              <Counts completed={completed} />
              <Section title="Every analysis" description={inAll(all)}>
                <Paged items={all} size={50} label="Analyses" back="Newer" on="Older" className="mt-3">
                  {(page) => (
                    <div className="card overflow-x-auto p-0" tabIndex={0} role="region" aria-label="Analyses table (scrolls sideways on small screens)">
                      <table className="w-full text-left text-sm">
                        <caption className="sr-only">One row per analysis, newest first</caption>
                        <thead className="border-b border-line text-xs text-muted">
                          <tr>
                            {["Analyzed", "Health", "Findings", "Open opportunities", "Since the one before", "Took"].map((name) => <th key={name} scope="col" className={`${CELL} font-medium`}>{name}</th>)}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {page.map((a) => <Row key={a.run.id} {...a} isFirst={a === completed.at(-1)} />)}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Paged>
              </Section>
            </>
          );
        }}
      </DataView>
    </Page>
  );
}
