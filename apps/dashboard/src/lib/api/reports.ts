/**
 * @module Reports API
 *
 * Timeline, search, scheduled reports and report downloads.
 */

import { withProject } from '../project-selection';
import { apiFetch, apiFetchPage, apiSend, query, seg, type Page } from './client';
import type { Coverage } from './health';
import type { OpportunityStatus } from './opportunities';

// ─── Timeline ────────────────────────────────────────────────────────────────

/** One completed analysis, as recorded when it finished. */
export interface EvolutionSnapshot {
  /** The analysis run. */
  id: string;
  timestamp: string;
  duration_ms: number;
  /** Of that time, what the model's explanations took, when the run asked for them and recorded it. */
  model_ms?: number;
  overall_health: number;
  finding_count: number;
  /** Open opportunities after the run. */
  opportunity_count: number;
  /** Per dimension: its score and the run's findings in it. */
  maturity_scores: Array<{ dimension: string; score: number | null; findings: number }>;
  /** What the run checked. */
  coverage: Coverage;
  /** Its health is on the latest analysis's scale (false: scored before the size of the code was counted; absent from a server before it was reported). */
  same_scale?: boolean;
  /** Outcomes this run observed. */
  /** `grown` and `recounted` are absent from a server before it recorded them. */
  changes: { validated: number; progress: number; grown?: number; regressed: number; no_longer_detected: number; recounted?: number };
}

export interface TrendSeries {
  dimension: string;
  /** `complete`: every rule ran in that analysis; null when not recorded. `same_scale`: on the latest analysis's scale (absent from a server before it was reported). */
  data_points: Array<{ timestamp: string; value: number; complete: boolean | null; same_scale?: boolean }>;
}

export type TimelineEventType = 'analysis' | 'analysis_failed' | 'fix_verified' | 'progress' | 'grew' | 'regression' | 'no_longer_detected' | 'recounted';

export interface TimelineEvent {
  id: string;
  type: TimelineEventType;
  timestamp: string;
  title: string;
  description: string;
  metadata?: Record<string, unknown>;
}

/** What became of one opportunity between two analyses; `new` is one first reported after the earlier of them. */
export interface ChangeSince extends Omit<TimelineEvent, 'type'> {
  type: TimelineEventType | 'new';
}

/** One month (UTC) of the project: where its last analysis left it, and what was verified in it. */
export interface TimelineMonth {
  /** `2026-12`. */
  month: string;
  /** At the month's last completed analysis; null in a month without one. */
  overall_health: number | null;
  opportunity_count: number | null;
  /** Of that analysis: every rule ran; null when not recorded, or when there was none. */
  complete: boolean | null;
  /** Its health is on the latest analysis's scale. */
  same_scale: boolean;
  /** What the month's analyses verified, whether or not each of them is still kept. */
  changes: EvolutionSnapshot['changes'];
  /** The median number of days from an opportunity's first report to its verified fix, of those verified in the month; null when none says. */
  days_to_fix: number | null;
  /** Another version of the engine analyzed the project than before. */
  engine_changed: boolean;
}

/** `GET /api/v1/timeline/months`: newest first. */
export async function getTimelineMonths(): Promise<TimelineMonth[]> {
  return (await apiFetchPage<TimelineMonth>('/api/v1/timeline/months')).data;
}

/** `GET /api/v1/timeline/snapshots` */
export async function getTimelineSnapshots(): Promise<EvolutionSnapshot[]> {
  return (await apiFetchPage<EvolutionSnapshot>('/api/v1/timeline/snapshots')).data;
}

/** `GET /api/v1/timeline/trends` */
export async function getTimelineTrends(): Promise<TrendSeries[]> {
  return (await apiFetchPage<TrendSeries>('/api/v1/timeline/trends')).data;
}

/** `GET /api/v1/timeline/events`: newest first, a page of them. */
export async function getTimelineEvents({ type, limit = 50, offset = 0 }: { type?: string | undefined; limit?: number; offset?: number } = {}): Promise<Page<TimelineEvent> & { by_type?: Partial<Record<TimelineEventType, number>> }> {
  return apiFetchPage<TimelineEvent>(`/api/v1/timeline/events${query({ type, limit, offset })}`);
}

// ─── Search ──────────────────────────────────────────────────────────────────

export interface SearchResult {
  type: 'finding' | 'opportunity' | 'entity';
  id: string;
  name: string;
  /** What holds what was searched for: the name, or the text or place that does when the name has none of it. */
  match: string;
  place: string | null;
  severity?: string;
  status?: OpportunityStatus;
  /** Of an entity: `file`, `function`, … */
  entity_type?: string;
}

/** `GET /api/v1/search` — opportunities, findings and entities, the closest first; at most `limit` of each. */
export async function searchAll(q: string, options: { scope?: string | undefined; limit?: number } = {}): Promise<SearchResult[]> {
  return (await apiFetchPage<SearchResult>(`/api/v1/search${query({ q, ...options })}`)).data;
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
  /** Cron expression. */
  schedule: string;
  timezone: string;
  formats: string[];
  /** The project reported on (its id): each run writes the one report of its latest analysis. */
  projectId: string;
  /** Re-analyze the project before writing the report. */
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
  /** The project reported on, as it was named when the run started. */
  project: { id: string; name: string };
  /** Whether the run re-analyzed the project first. */
  reanalyzed: boolean;
  format: string;
  startedAt: string;
  completedAt: string | null;
  durationMs: number;
  sizeBytes: number;
  /** Generated files, downloadable through the API proxy. */
  files: Array<{ format: string; sizeBytes: number; downloadUrl: string }>;
  error: string | null;
}

export interface ScheduleInput {
  name: string;
  schedule: string;
  formats?: string[];
  /** The project reported on: its id or slug. */
  projectId: string;
  reanalyze?: boolean;
}

/** What a schedule's change may set: anything but its project, whose reports its runs are. */
export type ScheduleChange = Partial<Omit<ScheduleInput, 'projectId'>> & { status?: 'active' | 'paused' };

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

/** `PUT /api/v1/schedules/:id`: the one way to change a schedule, pausing and resuming it included. */
export function updateSchedule(id: string, change: ScheduleChange): Promise<ReportSchedule> {
  return apiFetch<ReportSchedule>(`/api/v1/schedules/${seg(id)}`, { method: 'PUT', body: change });
}

/** `DELETE /api/v1/schedules/:id` */
export function deleteSchedule(id: string): Promise<void> {
  return apiSend(`/api/v1/schedules/${seg(id)}`, { method: 'DELETE' });
}

/** `POST /api/v1/schedules/:id/run`: answers at once with the run, which completes in the background. */
export function runScheduleNow(id: string): Promise<ScheduleRun> {
  return apiFetch<ScheduleRun>(`/api/v1/schedules/${seg(id)}/run`, { method: 'POST' });
}
