/**
 * @module Projects API
 *
 * Registered projects, their cached analysis results, and batch runs.
 */

import { apiFetch, apiFetchPage, apiSend, seg } from './client';
import type { Inbox, InboxItem, InboxSectionKey } from './inbox';

export interface Project {
  id: string;
  name: string;
  slug: string;
  description: string;
  repository: string;
  /** The branch analyzed (git URLs only); null = the repository's default branch. */
  branch?: string | null;
  /** Where its commits are on its repository's host: a commit's id follows it. Null for a directory, or a host whose addresses are not known. */
  commitsUrl: string | null;
  /** Dominant source language detected by the latest analysis. */
  language: string | null;
  /** Frameworks detected by the latest analysis. */
  frameworks?: string[];
  /** Health score of the latest analysis; null until the project has been analyzed. */
  healthScore: number | null;
  /** An admin's choice for this project's lookup of known vulnerabilities; null or absent: the repository's configuration, then the workspace's setting. */
  lookupVulnerabilities?: boolean | null;
  lastAnalysis: string | null;
  /**
   * The latest analysis was made by another version of the engine than the
   * server runs: what the project shows is what that version found, until it
   * is analyzed again.
   */
  engineChanged: boolean;
  /** Whether it passes its gate and what its inbox asks, counted; null until it has been analyzed. */
  standing: ProjectStanding | null;
  createdAt: string;
  updatedAt: string;
}

/** Where a project stands, as the server says it on every list of projects (`standingOf` in @recurrsive/engine). */
export interface ProjectStanding {
  gate: Inbox['gate'];
  /** What asks something, a section of the inbox at a time, in order. */
  asks: Array<{ key: InboxSectionKey; title: string; count: number }>;
  /** That in words: `2 came back, 5 to decide`; before it, why the gate fails beyond the opportunities. */
  asked: string;
  /** The gate's verdict and that: `Fails the gate: 2 came back, 5 to decide`. */
  summary: string;
  /** How many opportunities ask something. */
  open: number;
  /** The one thing to do next. */
  next: Pick<InboxItem, 'id' | 'title' | 'severity' | 'action'> | null;
}

export interface ProjectInput {
  name: string;
  repository: string;
  /** For a git URL: the branch to analyze (default: the repository's default branch). */
  branch?: string;
  description?: string;
}

export interface BatchProject {
  /** What was asked for: a project's ID or slug, a git URL, or a directory on the server. */
  target: string;
  /** The project it is here, known once its analysis has started. */
  project?: { id: string; slug: string; name: string };
  status: 'pending' | 'running' | 'completed' | 'failed';
  started_at?: string | null;
  completed_at?: string | null;
  error?: string;
  findings_count?: number;
  opportunities_count?: number;
}

export interface BatchRun {
  batch_id: string;
  status: 'pending' | 'running' | 'completed' | 'partial' | 'failed';
  projects: BatchProject[];
  created_at: string;
  completed_at?: string | null;
}

// ─── Projects ────────────────────────────────────────────────────────────────

/** `GET /api/v1/projects` */
export async function getProjects(): Promise<Project[]> {
  return (await apiFetchPage<Project>('/api/v1/projects')).data;
}

/** `POST /api/v1/projects` */
export function createProject(input: ProjectInput): Promise<Project> {
  return apiFetch<Project>('/api/v1/projects', { method: 'POST', body: input });
}

/**
 * `PUT /api/v1/projects/:id` with a new `repository`: where the project's
 * repository now lives. The server accepts it when it is the same repository
 * (renamed, transferred, moved) and keeps everything recorded about the project.
 */
export function moveProject(id: string, repository: string): Promise<Project> {
  return apiFetch<Project>(`/api/v1/projects/${seg(id)}`, { method: 'PUT', body: { repository } });
}

/** `PUT /api/v1/projects/:id` with what people call the project and what is said of it. Its address in the dashboard stays. */
export function describeProject(id: string, said: { name: string; description: string }): Promise<Project> {
  return apiFetch<Project>(`/api/v1/projects/${seg(id)}`, { method: 'PUT', body: said });
}

/** `PUT /api/v1/projects/:id` with `lookupVulnerabilities` (admin): true always asks osv.dev, false never does, null follows the repository, then the workspace. */
export function setProjectLookup(id: string, lookupVulnerabilities: boolean | null): Promise<Project> {
  return apiFetch<Project>(`/api/v1/projects/${seg(id)}`, { method: 'PUT', body: { lookupVulnerabilities } });
}

/** `DELETE /api/v1/projects/:id` */
export function deleteProject(id: string): Promise<void> {
  return apiSend(`/api/v1/projects/${seg(id)}`, { method: 'DELETE' });
}

// ─── Batch analysis ──────────────────────────────────────────────────────────

/** `GET /api/v1/batch/history` */
export async function getBatchHistory(): Promise<BatchRun[]> {
  return (await apiFetchPage<BatchRun>('/api/v1/batch/history')).data;
}

/** `GET /api/v1/batch/status/:id` */
export function getBatchRun(id: string): Promise<BatchRun> {
  return apiFetch<BatchRun>(`/api/v1/batch/status/${seg(id)}`);
}

/** `POST /api/v1/batch/analyze`: 1 to 10 entries, each a project's ID or slug, a git URL, or a directory on the server. */
export function createBatchRun(projects: string[]): Promise<BatchRun> {
  return apiFetch<BatchRun>('/api/v1/batch/analyze', { method: 'POST', body: { projects } });
}
