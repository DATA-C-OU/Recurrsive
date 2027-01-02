/**
 * @module Connections API (admin)
 *
 * The systems a team works in, where the product works with it: an account
 * in each (its token is sent once and never returned), and for each project
 * its opportunities worked as issues and its proven fixes opened for review.
 */

import { apiFetch, apiSend, seg } from './client';

/** A system that can be connected. */
export interface TeamSystem {
  id: string;
  name: string;
  /** Its host, when it is the same for everybody; null where each customer has their own. */
  home: string | null;
  example: string | null;
  /** Nobody has a host of their own of it. */
  is_one_host: boolean;
  asks_email: boolean;
  /** Where a token is made, with `{host}` for the host. */
  token_page: string;
  /** What a token has to be allowed, by what it is used for; null for what the system does not do. */
  needs: { issues: string | null; pull_requests: string | null };
  /** What it calls a change put up for review; null for one that only tracks work. */
  calls: 'pull request' | 'merge request' | null;
  /** Its issues are in places of their own (Jira's projects, Linear's teams), and not in a project's repository. */
  has_places: boolean;
}

/** An account in one: the token itself is never returned. */
export interface TeamAccount {
  system: string;
  host: string;
  /** Whose token it is: what is done with it appears as theirs. */
  acts_as: string;
  api_url: string;
  created_at: string;
  created_by: string;
}

/** Something in a system: a repository, a Jira project, a Linear team. */
export interface Place {
  system: string;
  host: string;
  /** What the system calls it, and what people do. */
  at: string;
  name: string;
}

/** Whether something is turned on for a project, since when and by whom. */
interface TurnedOn {
  on: boolean;
  since: string | null;
  by: string | null;
}

/** A project, its repository where that can be connected, and what is turned on for it. */
export interface ConnectedProject {
  project_id: string;
  project: string;
  slug: string;
  repository: Place | null;
  address: string;
  issues: TurnedOn & {
    /** Where they go; null while nothing was chosen and its repository has no tracker that can be connected. */
    place: Place | null;
    /** Where its repository's own system tracks its work; null where that is none. */
    own: Place | null;
    /** The last call to the tracker that failed, kept until one works. */
    last_error: { at: string; message: string } | null;
    /** What the tracker does not say yet: issues to open or reopen, and to close (done when issues are turned on). */
    to_open: number;
    to_close: number;
    /** Whether anyone can read that place, as last asked (null: not asked yet). */
    public: boolean | null;
    /** Security and privacy opportunities taken on that are not opened as issues while anyone reads the place (or that was not asked yet). */
    withheld: number;
    open: number;
    closed: number;
  };
  /** Whether analysts can open a proven fix for review. */
  pull_requests: TurnedOn;
}

export interface Connections {
  systems: TeamSystem[];
  accounts: TeamAccount[];
  projects: ConnectedProject[];
}

/** The issue an opportunity is tracked in. */
export interface IssueLinkInfo {
  /** What people call it: `#12`, `SHOP-12`. */
  label: string;
  /** The system it is in, by its name. */
  system: string;
  url: string;
  state: 'open' | 'closed';
  updated_at: string;
}

/** `GET /api/v1/connections` */
export function getConnections(): Promise<Connections> {
  return apiFetch<Connections>('/api/v1/connections');
}

const at = ({ system, host }: Pick<TeamAccount, 'system' | 'host'>): string => `system=${encodeURIComponent(system)}&host=${encodeURIComponent(host)}`;

/** `PUT /api/v1/connections/accounts`: kept once the system said whose the token is. */
export function connectAccount(account: { system: string; host: string; token: string; email?: string; api_url?: string }): Promise<TeamAccount> {
  return apiFetch<TeamAccount>('/api/v1/connections/accounts', { method: 'PUT', body: account });
}

/** `DELETE /api/v1/connections/accounts` */
export function disconnectAccount(account: Pick<TeamAccount, 'system' | 'host'>): Promise<void> {
  return apiSend(`/api/v1/connections/accounts?${at(account)}`, { method: 'DELETE' });
}

/** `GET /api/v1/connections/places` */
export function getPlaces(account: Pick<TeamAccount, 'system' | 'host'>): Promise<Place[]> {
  return apiFetch<Place[]>(`/api/v1/connections/places?${at(account)}`);
}

/** `PUT /api/v1/connections/projects/:project`: the project as it is then; with issues turned on, how many were brought up to date (`changed`), or the `error` that stopped it. */
export function turnOnFor(project: string, what: { issues?: boolean; issues_in?: Pick<Place, 'system' | 'host' | 'at'>; pull_requests?: boolean }): Promise<ConnectedProject & { changed: number; error: string | null }> {
  return apiFetch(`/api/v1/connections/projects/${seg(project)}`, { method: 'PUT', body: what });
}
