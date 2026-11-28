/**
 * @module Health API
 *
 * Health score from the latest analysis, its history, and server status.
 *
 * Deliberately not used: `tech_debt` and `health_trend` from
 * `/api/v1/health-score` (a fixed price per finding and a finding-count
 * ratio), and the `/api/v1/health/dashboard` service uptime/latency figures,
 * which the server does not measure.
 */

import { apiFetch, apiFetchBody } from './client';

export interface HealthScore {
  overall_health: number;
  /** Score (0–100) per maturity dimension. */
  dimensions: Record<string, number>;
  finding_count: number;
  opportunity_count: number;
  analyzed_at?: string;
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

/** `GET /api/v1/health-score` — 503 "Server not initialized" until an analysis has run. */
export async function getHealthScore(): Promise<HealthScore> {
  const raw = await apiFetch<HealthScore & Record<string, unknown>>('/api/v1/health-score');
  return {
    overall_health: raw.overall_health,
    dimensions: raw.dimensions ?? {},
    finding_count: raw.finding_count,
    opportunity_count: raw.opportunity_count,
    analyzed_at: raw.analyzed_at,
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
