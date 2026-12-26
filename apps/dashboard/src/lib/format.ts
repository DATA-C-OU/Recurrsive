/**
 * @module Formatting helpers
 *
 * Shared, locale-stable formatting. Missing values render as an em dash,
 * never as a made-up number. How a count and hours are written is every
 * surface's (`words.ts` of the core).
 */

import { hoursSaid, plural } from '../../../../packages/core/src/words';

export const DASH = '—';

/** `27 Nov 2026, 20:25` (local time), or — for missing/invalid input. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return DASH;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return DASH;
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** `20:25` (local time), the time of day as `formatDateTime` writes it, or —. */
export function formatTime(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return DASH;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return DASH;
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/** `27 Nov 2026`, or —. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return DASH;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return DASH;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * From one moment to another, the day said once when both are of it: `24 Dec 2026, 11:28 to 20:29`, or
 * `21 Dec 2026, 09:00 to 23 Dec 2026, 11:49`. Either missing or unreadable, or both in one minute: the one moment, or —.
 */
export function formatSpan(from: string | null | undefined, to: string | null | undefined): string {
  const [a, b] = [formatDateTime(from), formatDateTime(to)];
  // One missing, or both in the same minute: a moment, said once
  if (a === DASH || b === DASH || a === b) return a === DASH ? b : a;
  return formatDate(from) === formatDate(to) ? `${formatDate(to)}, ${formatTime(from)} to ${formatTime(to)}` : `${a} to ${b}`;
}

/** `2026-11` as `November 2026`, whatever the reader's time zone, or —. */
export function formatMonth(month: string): string {
  const d = new Date(`${month}-01T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return DASH;
  return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** `3m ago` style relative time, or —. */
export function timeAgo(value: string | null | undefined, now = Date.now()): string {
  if (!value) return DASH;
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return DASH;
  const s = Math.round((now - t) / 1000);
  if (s < 0) return formatDateTime(value);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Milliseconds as `850 ms` / `1.2 s` / `3m 4s`. */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return DASH;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(ms / 60_000);
  return `${m}m ${Math.round((ms % 60_000) / 1000)}s`;
}

/**
 * How long the engine took over a run, without the model's explanations: what can be compared between runs.
 * Null for a run that asked for explanations before their time was recorded.
 */
export function engineTime(run: { durationMs: number; explanations?: { requested: boolean; duration_ms?: number } | undefined }): number | null {
  const model = run.explanations;
  if (model?.duration_ms !== undefined) return Math.max(0, run.durationMs - model.duration_ms);
  return model?.requested ? null : run.durationMs;
}

/** Bytes as `5.4 KB` etc. */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return DASH;
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(1)} ${units[i]}`;
}

/** 0–1 ratio as a whole percentage. */
export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return DASH;
  return `${Math.round(ratio * 100)}%`;
}

/**
 * Hours as every surface writes them: `0.6 h`, `13 h`, `2,800 h`. The
 * server gives an estimate at the precision an estimate has, so nothing is
 * rounded here beyond the tenth every figure is given to.
 */
export function formatHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return DASH;
  return hoursSaid(hours);
}

/**
 * A count as every page writes one, with its separators: `1,450`; a dash for
 * what is missing. `fraction` is for a measured value that is not a whole
 * number. No page formats a number itself: a card said "1450" beside a
 * sentence that said "1,450 findings".
 */
export function formatCount(n: number | null | undefined, fraction?: number): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return DASH;
  return n.toLocaleString('en', fraction === undefined ? undefined : { maximumFractionDigits: fraction });
}

/** snake_case / kebab-case → `Sentence case`. */
const ACRONYMS: Record<string, string> = {
  ai: 'AI', api: 'API', llm: 'LLM', ci: 'CI', sql: 'SQL', ux: 'UX', html: 'HTML', sarif: 'SARIF', sso: 'SSO',
  typescript: 'TypeScript', javascript: 'JavaScript', python: 'Python', go: 'Go',
};

export function humanize(value: string): string {
  const words = value.replace(/[_-]+/g, ' ').trim().split(/\s+/).map((w) => ACRONYMS[w.toLowerCase()] ?? w);
  const s = words.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export { plural };

/** Minutes → the largest whole unit that fits ("7 days", "12 hours", "45 minutes"). */
export function formatMinutes(minutes: number): string {
  if (minutes >= 1440 && minutes % 1440 === 0) return plural(minutes / 1440, 'day');
  if (minutes >= 60 && minutes % 60 === 0) return plural(minutes / 60, 'hour');
  return plural(minutes, 'minute');
}

/**
 * A person-readable name for the client of a session ("Chrome 142 on macOS",
 * "Recurrsive CLI", "curl 8.5"). The full user-agent string stays available
 * to show on hover; anything unrecognised is returned as it is.
 */
export function describeClient(userAgent: string | null | undefined): string {
  if (!userAgent) return 'Unknown client';
  const ua = userAgent;
  const version = (re: RegExp) => ua.match(re)?.[1]?.split('.')[0];
  const tool: Array<[RegExp, string]> = [
    [/recurrsive-cli\/([\d.]+)/i, 'Recurrsive CLI'],
    [/recurrsive-mcp\/([\d.]+)/i, 'Recurrsive MCP'],
    [/^curl\/([\d.]+)/i, 'curl'],
    [/^node(?:-fetch)?\b|undici/i, 'Node.js script'],
    [/^python-requests\/([\d.]+)/i, 'Python requests'],
  ];
  for (const [re, name] of tool) {
    if (re.test(ua)) {
      const v = ua.match(re)?.[1];
      return v ? `${name} ${v}` : name;
    }
  }
  const os = /Windows/.test(ua) ? 'Windows'
    : /iPhone|iPad|iOS/.test(ua) ? 'iOS'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Android/.test(ua) ? 'Android'
    : /CrOS/.test(ua) ? 'ChromeOS'
    : /Linux/.test(ua) ? 'Linux'
    : null;
  const browser = /Edg\//.test(ua) ? `Edge ${version(/Edg\/([\d.]+)/)}`
    : /OPR\//.test(ua) ? `Opera ${version(/OPR\/([\d.]+)/)}`
    : /HeadlessChrome\//.test(ua) ? `Headless Chrome ${version(/HeadlessChrome\/([\d.]+)/)}`
    : /Firefox\//.test(ua) ? `Firefox ${version(/Firefox\/([\d.]+)/)}`
    : /Chrome\//.test(ua) ? `Chrome ${version(/Chrome\/([\d.]+)/)}`
    : /Safari\//.test(ua) && /Version\//.test(ua) ? `Safari ${version(/Version\/([\d.]+)/)}`
    : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? ua;
}

/** A process uptime in seconds, as days and hours, hours and minutes, or minutes. */
export function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** A repository as people name it: its host and its path there, without how it is fetched (`https://`, `git@`, `.git`). A directory is its path. */
export function repositoryName(address: string): string {
  return address
    .replace(/^[a-z][a-z0-9+.-]*:\/\/(?:[^/@]+@)?/i, '')
    .replace(/^[\w.-]+@([\w.-]+):/, '$1/')
    .replace(/(?<=[^/])\/?(?:\.git)?\/?$/, '');
}

/** What a finding says is wrong, without why its rule matters: that is said once, with the rule. */
export const statementOf = (description: string): string => description.split('\n\nWhy it matters: ')[0]!;
