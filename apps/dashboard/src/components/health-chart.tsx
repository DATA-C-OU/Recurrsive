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
import { formatDate, formatDateTime, plural } from "@/lib/format";

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

/** Axis label: the date, or the time of day when every point falls within two days. */
function tickFormatter(data: HealthPoint[]): (value: string) => string {
  const times = data.map((p) => new Date(p.timestamp).getTime()).filter((t) => !Number.isNaN(t));
  const short = times.length > 0 && Math.max(...times) - Math.min(...times) < TWO_DAYS_MS;
  return short
    ? (v) => new Date(v).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : (v) => formatDate(v);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Over two days or more, one tick at the start of a day, at most `most` of
 * them, so no date is written twice; under two days, undefined (the chart's
 * own ticks, labeled by the time of day).
 */
export function dayTicks(times: readonly number[], most = 6): number[] | undefined {
  if (times.length === 0) return undefined;
  const min = Math.min(...times);
  const max = Math.max(...times);
  if (max - min < TWO_DAYS_MS) return undefined;
  const first = new Date(min);
  first.setHours(24, 0, 0, 0); // the first midnight after the first analysis
  const days = Math.floor((max - first.getTime()) / DAY_MS) + 1;
  const step = Math.max(1, Math.ceil(days / most));
  const ticks: number[] = [];
  for (const day = new Date(first); day.getTime() <= max; day.setDate(day.getDate() + step)) ticks.push(day.getTime());
  return ticks;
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
}

function ChartTooltip({ active, payload }: TooltipContentProps) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload as HealthPoint | undefined;
  return (
    <div className="rounded-xl border border-white/10 bg-surface px-3 py-2 shadow-2xl">
      <p className="text-xs text-text-secondary">{formatDateTime(point?.timestamp)}</p>
      <p className="text-sm font-semibold tabular-nums text-text-primary">Health {payload[0]?.value}</p>
      {point?.complete === false && <p className="text-xs text-amber-200">From the rules that ran: not every rule ran in this analysis.</p>}
      {point?.same_scale === false && <p className="text-xs text-amber-200">{EARLIER_SCALE}</p>}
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

/** Health score recorded at each completed analysis. */
export default function HealthChart({ data, title = "Health score per analysis" }: HealthChartProps) {
  const latest = data[data.length - 1];
  const timed = data.map((p) => ({ ...p, t: new Date(p.timestamp).getTime() })).filter((p) => !Number.isNaN(p.t));
  const summary =
    data.length === 0
      ? "No analyses recorded yet."
      : data.length === 1
        ? `1 analysis, on ${formatDate(latest?.timestamp)}; score ${latest?.score}.${partialNote(data)}`
        : `${plural(data.length, 'analysis', 'analyses')} from ${formatDate(data[0]?.timestamp)} to ${formatDate(latest?.timestamp)}; latest score ${latest?.score}.${partialNote(data)}`;

  return (
    <figure className="glass-card p-5">
      <figcaption className="mb-4">
        <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
        <p className="mt-0.5 text-xs text-text-secondary">{summary}</p>
      </figcaption>
      {data.length < 2 ? (
        <p className="py-8 text-center text-sm text-text-secondary">
          {data.length === 1 ? "A trend appears after the second analysis." : "No analyses recorded yet."}
        </p>
      ) : (
        // The caption says what the chart shows, so the chart is hidden from assistive technology: nothing in it may take focus
        <div className="h-[240px]" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={timed} accessibilityLayer={false} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="health-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#3b82f6" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
              {/* Analyses sit at their time: five on one afternoon are close together, not five days apart */}
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                ticks={dayTicks(timed.map((p) => p.t))}
                tickFormatter={(t: number) => tickFormatter(data)(new Date(t).toISOString())}
                tick={{ fill: "#a3b1c6", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis domain={[0, 100]} tick={{ fill: "#a3b1c6", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip content={ChartTooltip} />
              <Area type="monotone" dataKey="score" name="Health" stroke="#3b82f6" strokeWidth={2} fill="url(#health-fill)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}
