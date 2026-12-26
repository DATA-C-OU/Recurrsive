/**
 * @module Projects API
 *
 * The projects of the workspace, where each stands, and what changes them.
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
  /** The commit the latest analysis read; null for a directory without one. Absent from a server before it was served. */
  commit?: string | null;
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
  /** false: no model may read it, neither to explain its analyses nor to answer about it. */
  modelReads?: boolean;
  /** Whether a model explains its analyses: an admin's choice for this project; null or absent, the workspace's setting. */
  explained?: boolean | null;
  /** Whether the server keeps it current by itself: a choice for this project; null or absent, the workspace's setting. */
  keepCurrent?: boolean | null;
  /** What that comes to. Absent from a server before it was served. */
  staysCurrent?: boolean;
  /** What the server saw when it last looked whether the project is current; null before it did, and where it does not look. */
  look?: Look | null;
  lastAnalysis: string | null;
  /** The analysis after it failed, and why; null once one completes. */
  lastFailure: { at: string; error: string } | null;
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

/** What the server saw of a project when it last looked whether it is current. */
export interface Look {
  at: string;
  found: 'current' | 'analyzed' | 'resting' | 'unreachable' | 'failed';
  why: 'moved' | 'upgraded' | 'answers' | null;
  /** The same in a sentence. */
  says: string;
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

// ─── Projects ────────────────────────────────────────────────────────────────

/** `GET /api/v1/projects` */
export async function getProjects(): Promise<Project[]> {
  return (await apiFetchPage<Project>('/api/v1/projects')).data;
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

/** `PUT /api/v1/projects/:id` with `modelReads` (admin): whether a model may read the project. */
export function setModelReads(id: string, modelReads: boolean): Promise<Project> {
  return apiFetch<Project>(`/api/v1/projects/${seg(id)}`, { method: 'PUT', body: { modelReads } });
}

/** `PUT /api/v1/projects/:id` with `explained` (admin): whether a model explains the project's analyses; null follows the workspace's setting. */
export function setExplained(id: string, explained: boolean | null): Promise<Project> {
  return apiFetch<Project>(`/api/v1/projects/${seg(id)}`, { method: 'PUT', body: { explained } });
}

/** `PUT /api/v1/projects/:id` with `keepCurrent`: whether the server keeps the project current by itself; null follows the workspace's setting. */
export function setKeepCurrent(id: string, keepCurrent: boolean | null): Promise<Project> {
  return apiFetch<Project>(`/api/v1/projects/${seg(id)}`, { method: 'PUT', body: { keepCurrent } });
}

/** `PUT /api/v1/projects/:id` with `lookupVulnerabilities` (admin): true always asks osv.dev, false never does, null follows the repository, then the workspace. */
export function setProjectLookup(id: string, lookupVulnerabilities: boolean | null): Promise<Project> {
  return apiFetch<Project>(`/api/v1/projects/${seg(id)}`, { method: 'PUT', body: { lookupVulnerabilities } });
}

/** `DELETE /api/v1/projects/:id` */
export function deleteProject(id: string): Promise<void> {
  return apiSend(`/api/v1/projects/${seg(id)}`, { method: 'DELETE' });
}
