/**
 * Runtime evidence from production: a project's metrics endpoint (the
 * Prometheus text format, which most servers expose at `/metrics`), read at
 * analysis time and turned into what the analysis can use.
 *
 * - **Signals**: the series read, the alerts that fire, the measured AI spend.
 * - **Impact**: an {@link ImpactEstimator} quantifies an opportunity only when
 *   a measured series bounds it, with the formula, the series and the read
 *   stated; everything else stays `not_quantified`.
 *
 * Reading is the caller's: the server goes through its outbound guard, the CLI
 * through plain `fetch`. Same text in, same signals and estimates out.
 */

import { plural, inTextOrder } from '@recurrsive/core';
import type { Finding, ImpactQuantification } from '@recurrsive/core';
import type { ImpactEstimator } from '@recurrsive/opportunities';

export interface MetricSeries {
  name: string;
  labels: Record<string, string>;
  value: number;
}

export interface ParsedMetrics {
  series: MetricSeries[];
  /** Lines that were neither comments nor series. */
  unparsed: number;
  /** Series beyond `maxSeries`, not kept. */
  dropped: number;
}

const NAME = /^[a-zA-Z_:][a-zA-Z0-9_:]*/;
const LABEL_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*/;

function parseValue(raw: string): number | null {
  if (raw === 'NaN') return Number.NaN;
  if (raw === '+Inf' || raw === 'Inf') return Number.POSITIVE_INFINITY;
  if (raw === '-Inf') return Number.NEGATIVE_INFINITY;
  // Digits, then a point with what follows it: written as two runs of digits with a point that may be absent, a long run could be split anywhere
  if (!/^[+-]?(\d+(?:\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(raw)) return null;
  return Number(raw);
}

/** A place in a line being read; each reader below moves it past what it read. */
interface Cursor { line: string; at: number }

/** Move past any run of `chars`. */
function skip(c: Cursor, chars: string): void {
  while (c.at < c.line.length && chars.includes(c.line[c.at]!)) c.at++;
}

/** The quoted value at the cursor (`"a\"b"`, with `\n` a newline), or null when it does not open or never closes. */
function quotedValue(c: Cursor): string | null {
  if (c.line[c.at] !== '"') return null;
  c.at++;
  let value = '';
  for (;;) {
    const ch = c.line[c.at];
    if (ch === undefined) return null;
    if (ch === '"') {
      c.at++;
      return value;
    }
    if (ch === '\\') {
      const next = c.line[c.at + 1];
      value += next === 'n' ? '\n' : next ?? '';
      c.at += 2;
    } else {
      value += ch;
      c.at++;
    }
  }
}

/** One `name="value"` pair at the cursor, or null when it is not one. */
function labelPair(c: Cursor): [string, string] | null {
  const label = LABEL_NAME.exec(c.line.slice(c.at))?.[0];
  if (!label) return null;
  c.at += label.length;
  skip(c, ' ');
  if (c.line[c.at] !== '=') return null;
  c.at++;
  skip(c, ' ');
  const value = quotedValue(c);
  return value === null ? null : [label, value];
}

/** The label set at the cursor (`{a="b",c="d"}`): empty when there is none, null when it is malformed. */
function labelSet(c: Cursor): Record<string, string> | null {
  const labels: Record<string, string> = {};
  if (c.line[c.at] !== '{') return labels;
  c.at++;
  for (;;) {
    skip(c, ' ,');
    if (c.line[c.at] === '}') {
      c.at++;
      return labels;
    }
    const pair = labelPair(c);
    if (!pair) return null;
    labels[pair[0]] = pair[1];
  }
}

/** One series line (`name{a="b"} 1.5 [timestamp]`), or null when it is not one. */
function parseLine(line: string): MetricSeries | null {
  const name = NAME.exec(line)?.[0];
  if (!name) return null;
  const cursor: Cursor = { line, at: name.length };
  const labels = labelSet(cursor);
  if (!labels) return null;
  const rest = line.slice(cursor.at).trim().split(/\s+/);
  if (rest.length < 1 || rest.length > 2 || !rest[0]) return null;
  const value = parseValue(rest[0]);
  return value === null ? null : { name, labels, value };
}

/** Parse the Prometheus text exposition format (0.0.4; OpenMetrics text reads the same for gauges and counters). */
export function parsePrometheusText(text: string, maxSeries = 50_000): ParsedMetrics {
  const series: MetricSeries[] = [];
  let unparsed = 0;
  let dropped = 0;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parsed = parseLine(line);
    if (!parsed) { unparsed++; continue; }
    if (series.length >= maxSeries) { dropped++; continue; }
    series.push(parsed);
  }
  return { series, unparsed, dropped };
}

/** A series as one readable key: `name{a="b",c="d"}` (labels sorted). */
export function seriesKey(s: Pick<MetricSeries, 'name' | 'labels'>): string {
  const labels = Object.keys(s.labels).sort().map((k) => `${k}="${s.labels[k]!.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`);
  return labels.length > 0 ? `${s.name}{${labels.join(',')}}` : s.name;
}

export interface ProductionAlert {
  name: string;
  firing: boolean;
  /** The series it was read from. */
  series: string;
}

/**
 * What a read of a project's production metrics found. `source` names the
 * endpoint without credentials or query; `series` keeps at most
 * {@link MAX_KEPT_SERIES} of what was read, sorted by key.
 */
export interface ProductionSignals {
  source: string;
  read_at: string;
  ok: boolean;
  /** Why the read failed (ok = false), in words a person can act on. */
  error?: string;
  http_status?: number;
  duration_ms: number;
  series_count: number;
  unparsed_lines: number;
  alerts: ProductionAlert[];
  /** AI spend measured by the service itself over the last 24 hours. */
  ai_spend?: { usd: number; window: '24h'; series: string[] };
  series: Array<{ key: string; value: number }>;
  series_truncated: boolean;
}

export const MAX_KEPT_SERIES = 1_000;

/**
 * Alerts: Prometheus' own `ALERTS{alertname, alertstate}` series (firing when
 * `alertstate="firing"`), and gauges named `*_alert` with the alert's name in
 * a label (`alertname`, `alert`, `name`, or the only label) that are 1 when
 * the alert fires.
 */
function alertsOf(series: MetricSeries[]): ProductionAlert[] {
  const out = new Map<string, ProductionAlert>();
  for (const s of series) {
    let name: string | undefined;
    let firing: boolean;
    if (s.name === 'ALERTS') {
      name = s.labels['alertname'];
      firing = s.labels['alertstate'] === 'firing' && s.value > 0;
    } else if (/_alert$/.test(s.name)) {
      const values = Object.values(s.labels);
      name = s.labels['alertname'] ?? s.labels['alert'] ?? s.labels['name'] ?? (values.length === 1 ? values[0] : undefined);
      firing = s.value > 0;
    } else continue;
    if (!name) continue;
    const previous = out.get(name);
    // The same alert in several series (e.g. pending and firing): firing wins
    if (!previous || (firing && !previous.firing)) out.set(name, { name, firing, series: seriesKey(s) });
  }
  return [...out.values()].sort((a, b) => Number(b.firing) - Number(a.firing) || inTextOrder(a.name, b.name));
}

/**
 * The AI spend over the last 24 hours, from a gauge the service computes
 * itself, named like `<prefix>_ai_cost_usd_24h` (`ai`, `llm`, `genai` or
 * `gen_ai`; `usd` or `dollars`; `24h` or `1d`). Several series of one metric
 * are summed, unless one is labeled `all` or `total`; when several metrics
 * match, the first by name is used.
 */
const AI_SPEND = /(^|_)(ai|llm|genai|gen_ai)(_[a-z0-9]+)*_cost_(usd|dollars)_(24h|1d)$/;

function aiSpendOf(series: MetricSeries[]): ProductionSignals['ai_spend'] {
  const names = [...new Set(series.filter((s) => AI_SPEND.test(s.name)).map((s) => s.name))].sort();
  const name = names[0];
  if (!name) return undefined;
  const of = series.filter((s) => s.name === name && Number.isFinite(s.value) && s.value >= 0);
  if (of.length === 0) return undefined;
  const total = of.find((s) => Object.values(s.labels).some((v) => v === 'all' || v === 'total'));
  const used = total ? [total] : of;
  const usd = used.reduce((sum, s) => sum + s.value, 0);
  return { usd: Math.round(usd * 100) / 100, window: '24h', series: used.map(seriesKey) };
}

/** Where metrics were read from, for people: scheme, host and path, never credentials or the query. */
export function describeSource(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return 'an invalid URL';
  }
}

/** Signals from a successful read. */
export function summarizeMetrics(parsed: ParsedMetrics, read: { url: string; readAt: string; durationMs: number; httpStatus: number }): ProductionSignals {
  const keyed = parsed.series.map((s) => ({ key: seriesKey(s), value: s.value })).sort((a, b) => inTextOrder(a.key, b.key));
  const aiSpend = aiSpendOf(parsed.series);
  return {
    source: describeSource(read.url),
    read_at: read.readAt,
    ok: true,
    http_status: read.httpStatus,
    duration_ms: read.durationMs,
    series_count: parsed.series.length + parsed.dropped,
    unparsed_lines: parsed.unparsed,
    alerts: alertsOf(parsed.series),
    ...(aiSpend ? { ai_spend: aiSpend } : {}),
    series: keyed.slice(0, MAX_KEPT_SERIES),
    series_truncated: keyed.length > MAX_KEPT_SERIES || parsed.dropped > 0,
  };
}

export interface ReadMetricsOptions {
  /** Sent as `Authorization: Bearer <token>`. */
  token?: string | null;
  /** The fetch to use (the server passes its outbound guard). */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  maxBytes?: number;
  now?: () => Date;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;

function failed(url: string, readAt: string, durationMs: number, error: string, httpStatus?: number): ProductionSignals {
  return {
    source: describeSource(url), read_at: readAt, ok: false, error, ...(httpStatus ? { http_status: httpStatus } : {}),
    duration_ms: durationMs, series_count: 0, unparsed_lines: 0, alerts: [], series: [], series_truncated: false,
  };
}

async function readCapped(res: Response, maxBytes: number): Promise<string | null> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/**
 * Read a metrics endpoint. Never throws: a failed read is a result that says
 * why (unreachable, refused, not the text format, too large, too slow).
 */
export async function readProductionMetrics(url: string, options: ReadMetricsOptions = {}): Promise<ProductionSignals> {
  const now = options.now ?? (() => new Date());
  const readAt = now().toISOString();
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const doFetch = options.fetch ?? ((u: string, init: RequestInit) => fetch(u, init));
  const headers: Record<string, string> = { accept: 'text/plain;version=0.0.4;q=1, application/openmetrics-text;q=0.5, */*;q=0.1' };
  if (options.token) headers['authorization'] = `Bearer ${options.token}`;
  try {
    const res = await doFetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    if (res.status >= 300 && res.status < 400) {
      return failed(url, readAt, elapsed(), `The endpoint redirects (HTTP ${res.status}${res.headers.get('location') ? ` to ${describeSource(new URL(res.headers.get('location')!, url).toString())}` : ''}); give the final URL.`, res.status);
    }
    if (res.status === 401 || res.status === 403) {
      return failed(url, readAt, elapsed(), `The endpoint refused the request (HTTP ${res.status}): ${options.token ? 'check the token' : 'it needs a token'}.`, res.status);
    }
    if (!res.ok) return failed(url, readAt, elapsed(), `The endpoint answered HTTP ${res.status}.`, res.status);
    const type = res.headers.get('content-type') ?? '';
    if (/html|json/i.test(type)) {
      return failed(url, readAt, elapsed(), `The endpoint answered ${type.split(';')[0]}, not the Prometheus text format; give the URL of the metrics themselves (often /metrics).`, res.status);
    }
    const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    const text = await readCapped(res, maxBytes);
    if (text === null) return failed(url, readAt, elapsed(), `The metrics are larger than ${Math.round(maxBytes / 1024 / 1024)} MB; expose a smaller set.`, res.status);
    const parsed = parsePrometheusText(text);
    if (parsed.series.length === 0) {
      return failed(url, readAt, elapsed(), parsed.unparsed > 0 ? 'The endpoint answered, but not in the Prometheus text format.' : 'The endpoint answered with no metrics.', res.status);
    }
    return summarizeMetrics(parsed, { url, readAt, durationMs: elapsed(), httpStatus: res.status });
  } catch (err) {
    const e = err as { name?: string; message?: string; cause?: { code?: string; message?: string } };
    if (e.name === 'TimeoutError' || e.name === 'AbortError') return failed(url, readAt, elapsed(), `The endpoint did not answer within ${Math.round(timeoutMs / 1000)} s.`);
    const reason = e.cause?.code ?? e.cause?.message ?? e.message ?? String(err);
    return failed(url, readAt, elapsed(), `The endpoint could not be reached (${reason}).`);
  }
}

/**
 * Impact estimators backed by a read. Each quantifies only what a measured
 * series bounds, and says how; a failed read yields none.
 */
export function productionEstimators(signals: ProductionSignals | null | undefined): ImpactEstimator[] {
  if (!signals?.ok) return [];
  const estimators: ImpactEstimator[] = [];
  const spend = signals.ai_spend;
  if (spend) {
    // Calls without an output cap: their cost per call has no ceiling. The
    // measured spend bounds the money they are part of; the share is not measured.
    estimators.push((ruleId: string, findings: Finding[]): ImpactQuantification | undefined => {
      if (ruleId !== 'ai.llm-call-without-output-cap') return undefined;
      const calls = findings.reduce((n, f) => n + f.locations.length, 0);
      return {
        status: 'quantified',
        metric: 'AI spend these calls are part of',
        unit: 'USD',
        low: 0,
        high: spend.usd,
        period: 'day',
        formula: `0 ≤ spend through the ${plural(calls, 'uncapped call site')} ≤ measured AI spend over 24 h (${spend.series.join(' + ')} = ${spend.usd} USD)`,
        assumptions: [
          `Measured by the service and read from ${signals.source} at ${signals.read_at}.`,
          'The measured spend covers every model call of the deployment the metrics come from.',
          'The share that goes through these calls is not measured: per-call usage (Langfuse, Helicone or OpenTelemetry GenAI metrics) would narrow the range.',
        ],
        evidence_ids: spend.series.map((s) => `production:${s}`),
      };
    });
  }
  return estimators;
}
