/**
 * @module Projects API
 *
 * Registered projects, their cached analysis results, and batch runs.
 */

import { apiFetch, apiFetchBody, apiFetchPage, apiSend, seg } from './client';
import type { Finding } from './analysis';
import type { Opportunity } from './opportunities';

export interface Project {
  id: string;
  name: string;
  slug: string;
  description: string;
  repository: string;
  /** The branch analysed (git URLs only); null = the repository's default branch. */
  branch?: string | null;
  /** Dominant source language detected by the latest analysis. */
  language: string | null;
  /** Frameworks detected by the latest analysis. */
  frameworks?: string[];
  /** Health score of the latest analysis; null until the project has been analysed. */
  healthScore: number | null;
  lastAnalysis: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectInput {
  name: string;
  repository?: string;
  gitUrl?: string;
  /** For a git URL: the branch to analyse (default: the repository's default branch). */
  branch?: string;
  description?: string;
}

export interface BatchProject {
  path: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  started_at?: string;
  completed_at?: string;
  error?: string;
  findings_count?: number;
  opportunities_count?: number;
}

export interface BatchRun {
  batch_id: string;
  status: 'pending' | 'running' | 'completed' | 'partial' | 'failed';
  projects: BatchProject[];
  options?: Record<string, unknown>;
  created_at: string;
  completed_at?: string;
}

// ─── Projects ────────────────────────────────────────────────────────────────

/** `GET /api/v1/projects` */
export async function getProjects(): Promise<Project[]> {
  return (await apiFetchPage<Project>('/api/v1/projects')).data;
}

/** `GET /api/v1/projects/:id` */
export function getProject(id: string): Promise<Project> {
  return apiFetch<Project>(`/api/v1/projects/${seg(id)}`);
}

/** `POST /api/v1/projects` */
export function createProject(input: ProjectInput): Promise<Project> {
  return apiFetch<Project>('/api/v1/projects', { method: 'POST', body: input });
}

/** `DELETE /api/v1/projects/:id` */
export function deleteProject(id: string): Promise<void> {
  return apiSend(`/api/v1/projects/${seg(id)}`, { method: 'DELETE' });
}

/** `GET /api/v1/projects/:id/findings` — findings from the project's last analysis. */
export async function getProjectFindings(id: string): Promise<Finding[]> {
  return (await apiFetchPage<Finding>(`/api/v1/projects/${seg(id)}/findings`)).data;
}

/** `GET /api/v1/projects/:id/opportunities` — opportunities from the project's last analysis. */
export async function getProjectOpportunities(id: string): Promise<Opportunity[]> {
  return (await apiFetchPage<Opportunity>(`/api/v1/projects/${seg(id)}/opportunities`)).data;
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

/** `POST /api/v1/batch/analyze` — 1 to 10 server-side paths. Answers 202 without an envelope. */
export function createBatchRun(projects: string[]): Promise<BatchRun> {
  return apiFetchBody<BatchRun>('/api/v1/batch/analyze', { method: 'POST', body: { projects } });
}
