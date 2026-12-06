/**
 * @module Reports API
 *
 * Timeline, search, scheduled reports and report downloads.
 */

import { withProject } from '../project-selection';
import { apiFetch, apiFetchPage, apiSend, query, seg, type Page } from './client';

// ─── Timeline ────────────────────────────────────────────────────────────────

/** One completed analysis, as recorded when it finished. */
export interface EvolutionSnapshot {
  /** The analysis run. */
  id: string;
  timestamp: string;
  duration_ms: number;
  /** Null for runs recorded before the score was stored. */
  overall_health: number | null;
  finding_count: number;
  /** Open opportunities after the run. */
  opportunity_count: number;
  /** Empty when the run did not record findings per dimension. */
  maturity_scores: Array<{ dimension: string; score: number; findings: number }>;
  /** Outcomes this run observed. */
  changes: { validated: number; progress: number; regressed: number; no_longer_detected: number };
}

export interface TrendSeries {
  dimension: string;
  data_points: Array<{ timestamp: string; value: number }>;
}

export type TimelineEventType = 'analysis' | 'analysis_failed' | 'fix_verified' | 'progress' | 'regression' | 'no_longer_detected';

export interface TimelineEvent {
  id: string;
  type: TimelineEventType;
  timestamp: string;
  title: string;
  description: string;
  metadata?: Record<string, unknown>;
}

/** `GET /api/v1/timeline/snapshots` */
export async function getTimelineSnapshots(): Promise<EvolutionSnapshot[]> {
  return (await apiFetchPage<EvolutionSnapshot>('/api/v1/timeline/snapshots')).data;
}

/** `GET /api/v1/timeline/trends` */
export async function getTimelineTrends(): Promise<TrendSeries[]> {
  return (await apiFetchPage<TrendSeries>('/api/v1/timeline/trends')).data;
}

/** `GET /api/v1/timeline/events` */
export async function getTimelineEvents(limit = 50): Promise<TimelineEvent[]> {
  return (await apiFetchPage<TimelineEvent>(`/api/v1/timeline/events${query({ limit })}`)).data;
}

// ─── Search ──────────────────────────────────────────────────────────────────

export interface SearchResult {
  type: 'finding' | 'opportunity' | 'entity' | string;
  id: string;
  name: string;
  match: string;
  score: number;
}

/** `GET /api/v1/search` — findings, opportunities and graph entities. */
export async function searchAll(q: string, scope?: string): Promise<SearchResult[]> {
  return (await apiFetchPage<SearchResult>(`/api/v1/search${query({ q, scope })}`)).data;
}

// ─── Report downloads ────────────────────────────────────────────────────────

export const REPORT_FORMATS = ['markdown', 'html', 'sarif', 'json'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/**
 * URL of `GET /api/v1/reports/:format` for the selected project (opened as a
 * download through the proxy, so it carries the project itself).
 */
export function reportUrl(format: ReportFormat): string {
  return withProject(`/api/v1/reports/${seg(format)}`);
}

// ─── Scheduled reports ───────────────────────────────────────────────────────

export interface ReportSchedule {
  id: string;
  name: string;
  description: string;
  /** Cron expression. */
  schedule: string;
  timezone: string;
  formats: string[];
  /** Analyzer IDs whose opportunities the report includes (empty = all). */
  analyzers: string[];
  includeExecutiveSummary: boolean;
  /** The project reported on; null = the project analysed most recently. */
  projectId: string | null;
  /** Re-analyse the project before writing the report. */
  reanalyze: boolean;
  status: 'active' | 'paused' | 'error';
  lastRunAt: string | null;
  nextRunAt: string | null;
  totalRuns: number;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleRun {
  id: string;
  scheduleId: string;
  status: 'generating' | 'completed' | 'failed';
  /** The project reported on. */
  project?: { id: string | null; name: string };
  /** Whether the run re-analysed the project first. */
  reanalyzed?: boolean;
  format: string;
  startedAt: string;
  completedAt: string | null;
  durationMs?: number;
  sizeBytes?: number;
  /** Generated files, downloadable through the API proxy. */
  files?: Array<{ format: string; sizeBytes: number; downloadUrl: string }>;
  error: string | null;
}

export interface ScheduleInput {
  name: string;
  schedule: string;
  description?: string;
  timezone?: string;
  formats?: string[];
  analyzers?: string[];
  includeExecutiveSummary?: boolean;
  projectId?: string | null;
  reanalyze?: boolean;
}

/** `GET /api/v1/schedules` */
export async function getSchedules(): Promise<ReportSchedule[]> {
  return (await apiFetchPage<ReportSchedule>('/api/v1/schedules')).data;
}

/** `GET /api/v1/schedules/history` */
export function getScheduleHistory(): Promise<Page<ScheduleRun>> {
  return apiFetchPage<ScheduleRun>('/api/v1/schedules/history');
}

/** `POST /api/v1/schedules` */
export function createSchedule(input: ScheduleInput): Promise<ReportSchedule> {
  return apiFetch<ReportSchedule>('/api/v1/schedules', { method: 'POST', body: input });
}

/** `POST /api/v1/schedules/:id/toggle` — active ⇄ paused. */
export function toggleSchedule(id: string): Promise<ReportSchedule> {
  return apiFetch<ReportSchedule>(`/api/v1/schedules/${seg(id)}/toggle`, { method: 'POST' });
}

/** `DELETE /api/v1/schedules/:id` */
export function deleteSchedule(id: string): Promise<void> {
  return apiSend(`/api/v1/schedules/${seg(id)}`, { method: 'DELETE' });
}

/** `POST /api/v1/schedules/:id/run` — generate the report now. */
/** `POST /api/v1/schedules/:id/run`: answers at once with the run, which completes in the background. */
export function runScheduleNow(id: string): Promise<ScheduleRun> {
  return apiFetch<ScheduleRun>(`/api/v1/schedules/${seg(id)}/run`, { method: 'POST' });
}
