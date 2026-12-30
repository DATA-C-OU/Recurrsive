/**
 * @module Analysis API
 *
 * Analysis runs, findings and run comparison.
 */

import { apiFetch, apiFetchBody, apiFetchPage, query, seg, type Page } from './client';
import type { OpportunityStatus } from './opportunities';

// ─── Types ───────────────────────────────────────────────────────────────────

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface Evidence {
  id: string;
  type: string;
  source: string;
  description: string;
  data?: Record<string, unknown>;
  entity_ids: string[];
  collected_at: string;
  /** Detection confidence of this piece of evidence (0–1). */
  confidence: number;
}

/** A commit a finding made from the git history counted: when, its id, what its subject says. Never who. */
export interface EvidenceCommit {
  id: string;
  at: string;
  subject: string;
  /** The rule read its subject as a repair. */
  fix: boolean;
}

/**
 * The commits a piece of `historical` evidence lists (what the rule counted,
 * newest first) and how many it counted in all, or null for any other
 * evidence. `data` arrives untyped, so it is read field by field.
 */
export function evidenceCommits(evidence: Pick<Evidence, 'type' | 'data'>): { commits: EvidenceCommit[]; total: number } | null {
  if (evidence.type !== 'historical' || !Array.isArray(evidence.data?.['commits'])) return null;
  const commits = evidence.data['commits'].flatMap((c: unknown): EvidenceCommit[] => {
    if (typeof c !== 'object' || c === null) return [];
    const { id, at, subject, fix } = c as Record<string, unknown>;
    return typeof id === 'string' && typeof at === 'string' && typeof subject === 'string' ? [{ id, at, subject, fix: fix === true }] : [];
  });
  const total = evidence.data['total'];
  return { commits, total: typeof total === 'number' ? total : commits.length };
}

/** A step on the way to a place: what happens there, and where; with its line and its address on the repository's host when they are known. */
export interface WayStep {
  says: string;
  file: string;
  start_line: number;
  text?: string;
  url?: string;
}

/** A place another is read beside: what stands there, where, and with its code and its address on the repository's host when they are known. */
export interface PlaceBeside {
  says: string;
  file: string;
  start_line: number;
  end_line?: number;
  code?: CodeExcerpt;
  url?: string;
}

export interface SourceLocation {
  file: string;
  start_line?: number;
  end_line?: number;
  start_column?: number;
  end_column?: number;
  repository?: string;
  commit?: string;
  /** How what is wrong there is reached, when that is not at the place itself. */
  way?: WayStep[];
  /** Another place to read beside it, where what is wrong shows only next to what is right. */
  beside?: PlaceBeside;
  /** How severe it is there, when that is not what it is listed under says. */
  severity?: Severity;
}

/** Lines of a file as they were in the analyzed commit, credentials redacted; `gap` says which of a long stretch are left out. */
export interface CodeExcerpt {
  lines: Array<{ n: number; text: string }>;
  gap?: { from: number; to: number };
}

/** A place as a page shows it: with its code when it was kept, and its address on the repository's host when that is known. */
export interface PlaceWithCode extends SourceLocation {
  code?: CodeExcerpt;
  url?: string;
  /** What it is about when it is not lines of a file: the whole of one, one the project does not have, or the project itself. */
  about?: { kind: 'file'; lines: number } | { kind: 'missing' } | { kind: 'project' };
  /** The lines pointed at, when they are not one stretch: places that stand together are shown as one. */
  marks?: Array<{ from: number; to: number }>;
  /** How many places this one shows, when more than one. */
  places?: number;
}

/** A name the rest of the world has for what a rule finds; an entry of a public catalog has its address there. */
export interface KnownName {
  name: string;
  address?: string;
}

/** Rule metadata the engine attaches to every finding. */
export interface FindingMetadata {
  rule_id?: string;
  rule_key?: string;
  occurrences?: number;
  /** How the rule detects the issue; the basis for `confidence`. */
  confidence_basis?: string;
  effort?: { baseHours?: number; perOccurrenceHours?: number };
  known_as?: KnownName[];
  /** Data that would allow the impact to be quantified. */
  quantifiable_with?: string[];
  [key: string]: unknown;
}

export interface Finding {
  id: string;
  analyzer_id: string;
  title: string;
  description: string;
  severity: Severity;
  category: string;
  evidence: Evidence[];
  locations: SourceLocation[];
  suggested_fix?: string;
  /** Rule precision (0–1); see `metadata.confidence_basis`. */
  confidence: number;
  tags: string[];
  metadata?: FindingMetadata;
  created_at: string;
}

/** One finding, with the code at its places. */
export interface FindingWithCode extends Finding {
  locations: PlaceWithCode[];
  /** Why some of its places have no code; null when each has. */
  code_note: string | null;
}

/**
 * What a listing of findings counts under the filter it is asked by: how many
 * it holds, and how many findings each severity, category, analyzer and rule
 * has with the rest of the filter kept (what choosing it would give).
 */
export interface FindingsSummary {
  total: number;
  by_severity: Partial<Record<Severity, number>>;
  by_category: Record<string, number>;
  by_analyzer: Record<string, number>;
  /** The rules that found something, the one with the most findings first: what a listing can be asked for by `rule`. */
  by_rule: Array<{ rule: string; title: string; findings: number; places: number }>;
}

export interface AnalysisStatus {
  phase: string;
  progress: number;
  message: string;
  startedAt: string | null;
  completedAt: string | null;
  error: string | null;
  /** The project this status is about (null while the server has none). */
  project_id: string | null;
  /** An analysis of this project waits for its turn: how many run before it. Null when none waits. */
  waiting: { ahead: number } | null;
  /** The analysis running on the server now, whichever project it is for. */
  running: { projectId: string; name: string; trigger: 'manual' | 'schedule' | 'push' } | null;
  /** Analyses waiting behind it. */
  queued: number;
}

export interface AnalysisRun {
  id: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  findingCount: number;
  opportunityCount: number;
  includeReasoning: boolean;
  /** The commit analyzed (successful runs of a git repository, recorded since 2026-12-12). */
  commit?: string;
  /** What the explanation step of the run did (successful runs). */
  explanations?: ExplanationOutcome;
  /** The production metrics read for the run, when the project has a source. */
  production?: { ok: boolean; read_at: string; source: string; error?: string; series_count: number; alerts_firing: string[]; ai_spend_usd_24h?: number };
  status: 'success' | 'error';
  error: string | null;
}

export interface ExplanationOutcome {
  requested: boolean;
  /** Open opportunities the step covered (every one). */
  considered: number;
  /** Written by the model in this run. */
  explained: number;
  /** Kept from an earlier run: what they explain had not changed. */
  reused: number;
  failed: number;
  /** Dropped because what they explained changed. */
  stale_dropped: number;
  model?: string;
  error?: string;
  /** Each opportunity a failure left without an explanation, and why. */
  failures?: Array<{ opportunity_id: string; error: string }>;
  /** How long the model's part of the run took, when the model was asked (recorded since 2026-12-23). */
  duration_ms?: number;
  /** Tokens sent to and written by the model in this run (explanations and brief). */
  usage?: { input_tokens: number; output_tokens: number };
  /** What happened to the brief; `none` when no opportunity was open. */
  brief?: { status: 'written' | 'reused' | 'failed' | 'none'; error?: string };
  /** The debate on verdicts: debated in this run, kept from an earlier one, dropped (the code changed), and how the open opportunities' debated verdicts stand. */
  debate?: { debated: number; reused: number; upheld: number; changed: number; disputed: number; unresolved: number; stale_dropped: number; error?: string };
}

export interface AnalyzeStarted {
  message: string;
  status: AnalysisStatus;
  /** The project the analysis belongs to (registered when its first analysis starts, or takes its place in the line). */
  project: { id: string; name: string; slug: string };
}

// ─── Analysis runs ───────────────────────────────────────────────────────────

/** The workspace's analyses: the one running now (whichever project), how many wait, and the projects that wait, first in line first. */
export interface AnalysisQueue {
  running: AnalysisStatus['running'];
  queued: number;
  waiting: Array<{ projectId: string; name: string }>;
}

/** `GET /api/v1/analysis/status`: of the project shown, or of the project named. */
export function getAnalysisStatus(project?: string): Promise<AnalysisStatus> {
  return apiFetch<AnalysisStatus>(`/api/v1/analysis/status${project ? `?project=${encodeURIComponent(project)}` : ''}`);
}

/** `GET /api/v1/analysis/queue`: about the workspace, no project. */
export function getAnalysisQueue(): Promise<AnalysisQueue> {
  return apiFetch<AnalysisQueue>('/api/v1/analysis/queue');
}

/** What to analyze: a project the server has, or a git URL or server-side path. */
export type AnalyzeRequest = { project: string } | { path: string } | { gitUrl: string; branch?: string };

/** What asking for several analyses came to: those the server took, and those it refused with the reason, each in the order they were given. */
export interface AskedForEach<R> {
  asked: AnalyzeStarted[];
  refused: Array<{ request: R; why: unknown }>;
}

/**
 * Ask for several analyses, all at once: the first is answered when its
 * repository is fetched, and none of the others waits for that to stand in
 * line. One that is refused keeps no other back.
 */
export async function triggerAnalyses<R extends AnalyzeRequest>(requests: readonly R[]): Promise<AskedForEach<R>> {
  const answers = await Promise.allSettled(requests.map((request) => triggerAnalysis(request)));
  const came: AskedForEach<R> = { asked: [], refused: [] };
  answers.forEach((answer, i) => {
    if (answer.status === 'fulfilled') came.asked.push(answer.value);
    else came.refused.push({ request: requests[i]!, why: answer.reason });
  });
  return came;
}

/** One opportunity the brief names, with its current title, rank and status. */
export interface BriefItem {
  opportunity_id: string;
  why: string;
  title: string;
  status: OpportunityStatus;
  rank: number | null;
}

/** The model's brief of the latest analysis: where to start, likely noise, what drives the health index. */
export interface ProjectBrief {
  summary: string;
  start_with: BriefItem[];
  likely_noise: BriefItem[];
  health: string;
  model: string;
  generated_at: string;
}

/** `GET /api/v1/analysis/brief` — null when the latest analysis has no brief. */
export function getAnalysisBrief(): Promise<ProjectBrief | null> {
  return apiFetch<ProjectBrief | null>('/api/v1/analysis/brief');
}

/** `GET /api/v1/analysis/history` — newest run first. */
export async function getAnalysisHistory(): Promise<AnalysisRun[]> {
  return (await apiFetchPage<AnalysisRun>('/api/v1/analysis/history')).data;
}

/** One opportunity that appeared or disappeared between two runs. */
export interface RunDiffItem {
  id: string;
  title: string;
  category: string;
  severity: Severity;
  occurrences: number;
  files: number;
}

/** One opportunity present in both runs whose severity or occurrence count moved. */
export interface RunDiffChanged {
  id: string;
  title: string;
  category: string;
  before: { severity: Severity; occurrences: number; files: number };
  after: { severity: Severity; occurrences: number; files: number };
}

/** Item-by-item difference between an earlier run and the latest run; null when either run has no stored snapshot. */
export interface RunDiff {
  code_changed: boolean | null;
  engine_changed: boolean | null;
  resolved: RunDiffItem[];
  introduced: RunDiffItem[];
  changed: RunDiffChanged[];
}

export interface RunCounts {
  run_id: string;
  finding_count: number;
  opportunity_count: number;
  analyzed_at: string;
  commit?: string;
  engine_version?: string;
}

export interface RunComparison {
  comparison: { finding_delta: number; opportunity_delta: number; summary: string } | null;
  is_first_run: boolean;
  current: RunCounts;
  baseline?: RunCounts;
  diff?: RunDiff | null;
}

/** `GET /api/v1/analysis/compare` — compare the latest successful run against an earlier one. */
export function compareAnalyses(baseline?: string): Promise<RunComparison> {
  return apiFetch<RunComparison>(`/api/v1/analysis/compare${query({ baseline })}`);
}


/**
 * `POST /api/v1/analyze` — start an analysis: of a project the server has, named by its id or slug and analyzed
 * at the address it has, or of a git URL or server-side path, which becomes a project when it is not one yet.
 * Answers 202 with a body that is not enveloped.
 */
export function triggerAnalysis(target: AnalyzeRequest): Promise<AnalyzeStarted> {
  if ('project' in target) return apiFetchBody<AnalyzeStarted>(`/api/v1/analyze${query({ project: target.project })}`, { method: 'POST', body: {} });
  return apiFetchBody<AnalyzeStarted>('/api/v1/analyze', { method: 'POST', body: target });
}

// ─── Findings ────────────────────────────────────────────────────────────────

export interface FindingsQuery {
  severity?: string;
  category?: string;
  /** A health dimension: the findings in the categories it scores. */
  dimension?: string;
  analyzer?: string;
  /** A rule's ID: the findings its opportunity is made of. */
  rule?: string;
  /** A text the path of one of a finding's places contains: a file or a directory. */
  path?: string;
  limit?: number;
  offset?: number;
}

/** `GET /api/v1/findings` */
export function getFindings(params: FindingsQuery = {}): Promise<Page<Finding>> {
  return apiFetchPage<Finding>(`/api/v1/findings${query({ ...params })}`);
}

/** `GET /api/v1/findings/:id` */
export function getFinding(id: string): Promise<FindingWithCode> {
  return apiFetch<FindingWithCode>(`/api/v1/findings/${seg(id)}`);
}

/**
 * `GET /api/v1/findings/summary`: what a listing asked by the same filter
 * counts. Asked nothing, the counts of the whole analysis.
 */
export function getFindingsSummary(filter: Omit<FindingsQuery, 'limit' | 'offset'> = {}): Promise<FindingsSummary> {
  return apiFetch<FindingsSummary>(`/api/v1/findings/summary${query({ ...filter })}`);
}

export interface Suppressions {
  /** Locations taken out, each with its reason and where the suppression is written. */
  applied: Array<{ rule_id: string; file: string; line?: number; reason: string; by: string }>;
  /** Suppressions that match nothing any more. */
  unused: Array<{ rules: string[]; reason: string; at: string }>;
  /** Suppressions that cannot apply, and why. */
  invalid: Array<{ at: string; text: string; problem: string }>;
}

/** `GET /api/v1/findings/suppressed` */
export function getSuppressions(): Promise<Suppressions> {
  return apiFetch<Suppressions>('/api/v1/findings/suppressed');
}

