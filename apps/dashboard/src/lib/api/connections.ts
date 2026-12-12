/**
 * @module Connections API (admin)
 *
 * The services Recurrsive works with on a team's behalf. Today: the issue
 * tracker of each project's repository (GitHub or GitHub Enterprise), where an
 * opportunity taken on is opened as an issue that Recurrsive keeps true. A
 * token is sent once and never returned.
 */

import { apiFetch, apiSend, seg } from './client';

/** A GitHub host Recurrsive holds an issues token for: the token itself is never returned. */
export interface IssueHost {
  host: string;
  /** The host's REST API (api.github.com, or an Enterprise host's /api/v3 unless set). */
  api_url: string;
  created_at: string;
  created_by: string;
}

/** A project, where its issues would go, and whether they do. */
export interface IssueTrackingProject {
  project_id: string;
  project: string;
  slug: string;
  /** owner/name on a GitHub host, or null when the project's repository is not on one. */
  repository: string | null;
  host: string | null;
  tracked: boolean;
  enabled_at: string | null;
  enabled_by: string | null;
  /** The last call to the tracker that failed, kept until one works. */
  last_error: { at: string; message: string } | null;
  /** What the tracker does not say yet: issues to open or reopen, and to close (done when tracking is turned on). */
  to_open: number;
  to_close: number;
  /** Whether anyone can read the repository's issues, as last read (null: not read yet, the project was never tracked). */
  public: boolean | null;
  /** Security and privacy opportunities taken on that are not opened as issues while the repository is public (or not read yet). */
  withheld: number;
  open_issues: number;
  closed_issues: number;
}

export interface IssueConnections {
  hosts: IssueHost[];
  projects: IssueTrackingProject[];
}

/** The issue an opportunity is tracked in. */
export interface IssueLinkInfo {
  number: number;
  url: string;
  state: 'open' | 'closed';
  updated_at: string;
}

/** `GET /api/v1/connections/issues` */
export function getIssueConnections(): Promise<IssueConnections> {
  return apiFetch<IssueConnections>('/api/v1/connections/issues');
}

/** `PUT /api/v1/connections/issues/hosts/:host` */
export function setIssueToken(host: string, token: string, apiUrl?: string): Promise<IssueHost> {
  return apiFetch<IssueHost>(`/api/v1/connections/issues/hosts/${seg(host)}`, { method: 'PUT', body: apiUrl ? { token, api_url: apiUrl } : { token } });
}

/** `DELETE /api/v1/connections/issues/hosts/:host` */
export function deleteIssueToken(host: string): Promise<void> {
  return apiSend(`/api/v1/connections/issues/hosts/${seg(host)}`, { method: 'DELETE' });
}

/** `PUT /api/v1/connections/issues/projects/:project`: turned on, the tracker is brought to the record (`changed` issues). */
export function setIssueTracking(
  project: string,
  enabled: boolean,
): Promise<{ project_id: string; enabled: boolean; repository?: string; host?: string; changed?: number; error?: string | null }> {
  return apiFetch(`/api/v1/connections/issues/projects/${seg(project)}`, { method: 'PUT', body: { enabled } });
}
