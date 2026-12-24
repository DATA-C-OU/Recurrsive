"use client";

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  type TooltipContentProps,
} from "recharts";
import { formatDate, formatDateTime, formatTime, plural } from "@/lib/format";

/** The earliest and the latest of the times, however many there are. */
function span(times: readonly number[]): { min: number; max: number } {
  return times.reduce((s, t) => ({ min: Math.min(s.min, t), max: Math.max(s.max, t) }), { min: Infinity, max: -Infinity });
}

/** Whether every one of the times falls on one day of the reader's calendar: a time of day then says when, and across days only a date does. */
function oneDay(times: readonly number[]): boolean {
  if (times.length === 0) return false;
  const { min, max } = span(times);
  const [a, b] = [new Date(min), new Date(max)];
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Axis label: the time of day when every analysis is of one day, written as every other time on the page; the date otherwise. */
function tickFormatter(data: HealthPoint[]): (value: string) => string {
  const times = data.map((p) => new Date(p.timestamp).getTime()).filter((t) => !Number.isNaN(t));
  return oneDay(times) ? (v) => formatTime(v) : (v) => formatDate(v);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Across days, one tick where a day begins, at most `most` of them, so no
 * date is written twice and no time of day is read as of the wrong day (two
 * analyses 46 hours apart read "13:48" then "11:49"). Within one day,
 * undefined: the ticks are then times of day (`timeTicks`).
 */
export function dayTicks(times: readonly number[], most = 6): number[] | undefined {
  if (times.length === 0 || oneDay(times)) return undefined;
  const { min, max } = span(times);
  const first = new Date(min);
  first.setHours(24, 0, 0, 0); // the first midnight after the first analysis
  const days = Math.floor((max - first.getTime()) / DAY_MS) + 1;
  const step = Math.max(1, Math.ceil(days / most));
  const ticks: number[] = [];
  for (const day = new Date(first); day.getTime() <= max; day.setDate(day.getDate() + step)) ticks.push(day.getTime());
  return ticks;
}

/**
 * Within one day, where the axis writes the time of day: one tick at the first analysis of each time written,
 * at most `most` of them (the first and the last among them), so no time is written twice. Across days,
 * undefined: the days are the ticks.
 */
export function timeTicks(times: readonly number[], most = 6): number[] | undefined {
  if (!oneDay(times)) return undefined;
  const written = new Set<string>();
  const first = [...times].sort((a, b) => a - b).filter((t) => {
    const label = formatTime(t);
    return written.has(label) ? false : (written.add(label), true);
  });
  if (first.length <= most) return first;
  // Evenly through them, the first and the last kept
  return Array.from({ length: most }, (_, i) => first[Math.round((i * (first.length - 1)) / (most - 1))]!);
}

export interface HealthPoint {
  timestamp: string;
  score: number;
  /** Every rule ran in that analysis (false: the score is from the rules that ran; null or absent: not recorded). */
  complete?: boolean | null;
  /** On the latest analysis's scale (false: scored before the size of the code was counted; absent: not reported). */
  same_scale?: boolean | undefined;
}

interface HealthChartProps {
  data: HealthPoint[];
  title?: string;
  /**
   * One of several charts side by side on one scale: lower, with its first and latest score as the caption.
   * What the charts have in common (how many analyses, which of them were partial) is then said once, by the page.
   */
  compact?: boolean;
}

function ChartTooltip({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload as HealthPoint | undefined;
  return (
    <div className="rounded-lg border border-edge bg-overlay px-3 py-2 shadow-lg">
      <p className="text-xs text-muted">{formatDateTime(point?.timestamp)}</p>
      <p className="text-sm font-semibold tabular-nums text-ink">Health {payload[0]?.value}</p>
      {point?.complete === false && <p className="text-xs text-warning">From the rules that ran: not every rule ran in this analysis.</p>}
      {point?.same_scale === false && <p className="text-xs text-warning">{EARLIER_SCALE}</p>}
    </div>
  );
}

/** What is said of a point scored on an earlier scale than the latest. */
const EARLIER_SCALE = 'Scored before the size of the code was counted: not on the same scale as the latest analysis.';

/** Points that are not like for like with the latest (fewer rules ran, or an earlier scale): the caption says how many. */
function partialNote(data: HealthPoint[]): string {
  const partial = data.filter((p) => p.complete === false).length;
  const earlier = data.filter((p) => p.same_scale === false).length;
  let note = '';
  if (partial > 0) {
    note += partial < data.length ? ` ${partial} of them from an analysis in which not every rule ran.` : data.length === 1 ? ' Not every rule ran in it.' : ' Not every rule ran in these analyses.';
  }
  if (earlier > 0) {
    note += ` ${earlier} of them scored before the size of the code was counted, so not on the latest analysis's scale.`;
  }
  return note;
}

/**
 * The score furthest from where the line began, when it ends where it began: the two numbers it joins would
 * then say that nothing happened ("100 → 100") above a line that dipped. Null when it ends elsewhere or never moved.
 */
function furthest(data: HealthPoint[]): number | null {
  const first = data[0]?.score;
  if (first === undefined || data[data.length - 1]?.score !== first) return null;
  const far = data.reduce((f, p) => (Math.abs(p.score - first) > Math.abs(f - first) ? p.score : f), first);
  return far === first ? null : far;
}

/** Health score recorded at each completed analysis. */
export default function HealthChart({ data, title = "Health score per analysis", compact = false }: HealthChartProps) {
  const latest = data[data.length - 1];
  const turned = furthest(data);
  const timed = data.map((p) => ({ ...p, t: new Date(p.timestamp).getTime() })).filter((p) => !Number.isNaN(p.t));
  // One day is said once, not as a range from itself to itself
  const sameDay = formatDate(data[0]?.timestamp) === formatDate(latest?.timestamp);
  const summary =
    data.length === 0
      ? "No analyses recorded yet."
      : data.length === 1
        ? `1 analysis, on ${formatDate(latest?.timestamp)}; score ${latest?.score}.${partialNote(data)}`
        : `${plural(data.length, 'analysis', 'analyses')} ${sameDay ? `on ${formatDate(latest?.timestamp)}` : `from ${formatDate(data[0]?.timestamp)} to ${formatDate(latest?.timestamp)}`}; latest score ${latest?.score}.${partialNote(data)}`;

  return (
    <figure className={compact ? "card p-4" : "card p-5"}>
      {compact ? (
        <figcaption className="mb-2 flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          {/* Where it began and where it is: the two numbers the line joins */}
          <p className="text-sm tabular-nums text-ink">
            {data.length > 1 && (
              <>
                <span className="sr-only">{`from ${data[0]?.score} ${turned === null ? '' : `by way of ${turned} `}to `}</span>
                <span aria-hidden="true" className="text-muted">{`${data[0]?.score} → ${turned === null ? '' : `${turned} → `}`}</span>
              </>
            )}
            {latest?.score}
          </p>
        </figcaption>
      ) : (
        <figcaption className="mb-4">
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          <p className="mt-0.5 text-xs text-muted">{summary}</p>
        </figcaption>
      )}
      {data.length < 2 ? (
        <p className="py-8 text-center text-sm text-muted">
          {data.length === 1 ? "A trend appears after the second analysis." : "No analyses recorded yet."}
        </p>
      ) : (
        // The caption says what the chart shows, so the chart is hidden from assistive technology: nothing in it may take focus
        <div className={compact ? "h-[112px]" : "h-[240px]"} aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={timed} accessibilityLayer={false} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              <CartesianGrid stroke="var(--rc-border-subtle)" vertical={false} />
              {/* Analyses sit at their time: five on one afternoon are close together, not five days apart */}
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                ticks={dayTicks(timed.map((p) => p.t)) ?? timeTicks(timed.map((p) => p.t))}
                tickFormatter={(t: number) => tickFormatter(data)(new Date(t).toISOString())}
                tick={{ fill: "var(--rc-text-tertiary)", fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis domain={[0, 100]} {...(compact ? { ticks: [0, 50, 100] } : {})} tick={{ fill: "var(--rc-text-tertiary)", fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip content={ChartTooltip} cursor={{ stroke: "var(--rc-border-strong)" }} />
              {/* Drawn when it is shown: a line that arrives by animation reads as no data until it has, and again at every refresh */}
              <Area type="monotone" dataKey="score" name="Health" stroke="var(--rc-brand)" strokeWidth={2} fill="var(--rc-brand-soft)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}
