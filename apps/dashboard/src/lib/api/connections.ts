/**
 * @module Connections API (admin)
 *
 * The services the product works with on a team's behalf. Today GitHub (or
 * GitHub Enterprise): a project's opportunities worked as issues of its own
 * repository, and proven fixes opened as pull requests. A token is sent once
 * and never returned.
 */

import { apiFetch, apiSend, seg } from './client';

/** A GitHub host the product holds a token for: the token itself is never returned. */
export interface GitHubHost {
  host: string;
  /** The host's REST API (api.github.com, or an Enterprise host's /api/v3 unless set). */
  api_url: string;
  created_at: string;
  created_by: string;
}

/** Whether something is turned on for a project, since when and by whom. */
interface TurnedOn {
  on: boolean;
  since: string | null;
  by: string | null;
}

/** A project, its repository on GitHub, and what is turned on for it there. */
export interface GitHubProject {
  project_id: string;
  project: string;
  slug: string;
  /** owner/name on a GitHub host, or null when the project's repository is not on one. */
  repository: string | null;
  host: string | null;
  issues: TurnedOn & {
    /** The last call to the tracker that failed, kept until one works. */
    last_error: { at: string; message: string } | null;
    /** What the tracker does not say yet: issues to open or reopen, and to close (done when issues are turned on). */
    to_open: number;
    to_close: number;
    /** Whether anyone can read the repository's issues, as last read (null: not read yet). */
    public: boolean | null;
    /** Security and privacy opportunities taken on that are not opened as issues while the repository is public (or not read yet). */
    withheld: number;
    open: number;
    closed: number;
  };
  /** Whether analysts can open a proven fix as a pull request. */
  pull_requests: TurnedOn;
}

export interface GitHubConnection {
  hosts: GitHubHost[];
  projects: GitHubProject[];
}

/** The issue an opportunity is tracked in. */
export interface IssueLinkInfo {
  number: number;
  url: string;
  state: 'open' | 'closed';
  updated_at: string;
}

/** `GET /api/v1/connections/github` */
export function getGitHub(): Promise<GitHubConnection> {
  return apiFetch<GitHubConnection>('/api/v1/connections/github');
}

/** `PUT /api/v1/connections/github/hosts/:host` */
export function setGitHubToken(host: string, token: string, apiUrl?: string): Promise<GitHubHost> {
  return apiFetch<GitHubHost>(`/api/v1/connections/github/hosts/${seg(host)}`, { method: 'PUT', body: apiUrl ? { token, api_url: apiUrl } : { token } });
}

/** `DELETE /api/v1/connections/github/hosts/:host` */
export function deleteGitHubToken(host: string): Promise<void> {
  return apiSend(`/api/v1/connections/github/hosts/${seg(host)}`, { method: 'DELETE' });
}

/** `PUT /api/v1/connections/github/projects/:project`: the project as it is then; with issues turned on, how many were brought up to date (`changed`), or the `error` that stopped it. */
export function turnOnGitHub(project: string, what: { issues?: boolean; pull_requests?: boolean }): Promise<GitHubProject & { changed: number; error: string | null }> {
  return apiFetch(`/api/v1/connections/github/projects/${seg(project)}`, { method: 'PUT', body: what });
}
