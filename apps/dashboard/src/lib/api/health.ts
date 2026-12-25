/**
 * @module Health API
 *
 * Health score from the latest analysis, its history, and server status.
 *
 * The health score is the deterministic formula documented on the server
 * (severity-weighted findings); each run's score is recorded when it
 * completes, so history and the current score agree.
 */

import { apiFetch, apiFetchBody } from './client';

/** What an analysis checked: the numbers computed from its findings are read with it. */
export interface Coverage {
  /** Whether the analysis recorded what it checked (one stored before that was kept did not). */
  recorded: boolean;
  /** Every rule ran, over all of the project's source; null when not recorded. */
  complete: boolean | null;
  /** No analyzer failed, no required evidence was missing and no rule ran on part of it; null when not recorded. */
  conclusive: boolean | null;
  rules: { run: number; total: number } | null;
  failed: Array<{ id: string; error: string }>;
  not_run: string[];
  disabled_rules: string[];
  /** Rules skipped because their declared evidence requirements were unavailable. */
  evidence_skipped: Array<{ rule_id: string; need_id: string; state: 'unavailable' | 'failed'; reason: string }>;
  /** Rules that ran on evidence that shows what is there but not what is not (absent from a server before it was reported). */
  evidence_partial?: Array<{ rule_id: string; need_id: string; reason: string }>;
  /** Files a rule ran over but could not judge, and why: what it did not find there was not checked. */
  not_assessed?: Array<{ rule_id: string; files: string[]; reason: string }>;
  /** What the analysis asked outside the repository, each in a sentence (the lookup of known vulnerabilities). */
  asked: string[];
  /** Rules that were no part of the analysis, reading evidence it did not ask for: not counted in `rules`, and named in `summary` (absent from a server before it was reported). */
  not_asked?: Array<{ rule_id: string; need_id: string; reason: string }>;
  /**
   * The project's source files, how many the rules that read code read, and
   * those they did not by language; null when not recorded (absent from a
   * server before it was reported).
   */
  code?: { files: number; read: number; unread: Record<string, number>; unknown?: Record<string, number> } | null;
  /** The files that could not be read, whatever their role: how many, and the first of them by name with why, said in `summary`; null when every file was (absent from a server before it was reported). */
  unreadable?: { count: number; files: Array<{ file: string; reason: string }> } | null;
  /** Lines of product source code the analysis read; null when not recorded (absent from a server before it was reported). */
  product_lines?: number | null;
  /** All of it, in words. */
  summary: string;
}

export interface HealthScore {
  overall_health: number;
  /** Score (0–100) per dimension; null where none of its rules ran (not measured). */
  dimensions: Record<string, number | null>;
  /** What the analysis checked. */
  coverage: Coverage;
  finding_count: number;
  opportunity_count: number;
  analyzed_at?: string;
  /** Score of the previous successful run, when recorded. */
  previous_score: number | null;
  /** What the number is and how it is computed. */
  formula: string;
  /** The size the points were divided over (absent from a server before it was reported). */
  size?: number;
}

export interface HealthScorePoint {
  timestamp: string;
  score: number;
  grade?: string;
  /** Every rule ran in that analysis; null when not recorded. */
  complete: boolean | null;
  /** On the latest analysis's scale (false: scored before the size of the code was counted; absent from a server before it was reported). */
  same_scale?: boolean;
}

export interface PerformanceMetric {
  label: string;
  value: string;
  unit: string;
}

export interface ServerHealth {
  status: string;
  timestamp: string;
  uptime: number;
  version: string;
  /** The commit the server was built from, when its build recorded it. */
  commit?: string | null;
  system?: {
    platform?: string;
    arch?: string;
    node_version?: string;
    cpus?: number;
    load_average?: number[];
    total_memory?: number;
    free_memory?: number;
    memory_usage_percent?: number;
  };
  process?: {
    pid?: number;
    rss?: number;
    heap_total?: number;
    heap_used?: number;
    external?: number;
  };
}

/** `GET /api/v1/health-score` — 404 `NO_ANALYSIS` until an analysis has run. */
export async function getHealthScore(): Promise<HealthScore> {
  const raw = await apiFetch<HealthScore & Record<string, unknown>>('/api/v1/health-score');
  return {
    overall_health: raw.overall_health,
    dimensions: raw.dimensions ?? {},
    coverage: raw.coverage,
    finding_count: raw.finding_count,
    opportunity_count: raw.opportunity_count,
    analyzed_at: raw.analyzed_at,
    previous_score: typeof raw['previous_score'] === 'number' ? raw['previous_score'] : null,
    formula: typeof raw['formula'] === 'string' ? raw['formula'] : '',
    ...(typeof raw['size'] === 'number' ? { size: raw['size'] } : {}),
  };
}

/** `GET /api/v1/health-score/history` — one point per completed analysis. */
export function getHealthScoreHistory(): Promise<HealthScorePoint[]> {
  return apiFetch<HealthScorePoint[]>('/api/v1/health-score/history');
}

/** `GET /api/v1/metrics/performance` — measurements of the latest analysis. */
export async function getPerformanceMetrics(): Promise<PerformanceMetric[]> {
  const raw = await apiFetch<Array<PerformanceMetric & Record<string, unknown>>>('/api/v1/metrics/performance');
  return raw.map(({ label, value, unit }) => ({ label, value, unit }));
}

/** `GET /api/v1/health/detailed` — API server process status (not enveloped). */
export function getServerHealth(): Promise<ServerHealth> {
  return apiFetchBody<ServerHealth>('/api/v1/health/detailed');
}
