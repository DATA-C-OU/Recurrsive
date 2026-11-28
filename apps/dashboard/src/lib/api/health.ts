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

export interface HealthScore {
  overall_health: number;
  /** Score (0–100) per maturity dimension. */
  dimensions: Record<string, number>;
  finding_count: number;
  opportunity_count: number;
  analyzed_at?: string;
  /** Score of the previous successful run, when recorded. */
  previous_score: number | null;
  /** What the number is and how it is computed. */
  formula: string;
}

export interface HealthScorePoint {
  timestamp: string;
  score: number;
  grade?: string;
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
  initialized: boolean;
  version: string;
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
    finding_count: raw.finding_count,
    opportunity_count: raw.opportunity_count,
    analyzed_at: raw.analyzed_at,
    previous_score: typeof raw['previous_score'] === 'number' ? raw['previous_score'] : null,
    formula: typeof raw['formula'] === 'string' ? raw['formula'] : '',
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
