/**
 * What a system a team works in does for the product, whichever it is: one
 * contract for where work is tracked and one for where code is reviewed. A
 * system is a row that fulfills one or both (systems.ts); what is done with
 * them is written once, for all (issues.ts, pull-requests.ts).
 */

import type { TeamSystemId, TeamUse } from '#core';
import type { Words } from './words.js';

export type SystemId = TeamSystemId;

/** What a token is used for. */
export type Use = TeamUse;

/** Asks a system for something, signed with the account it is asked as: the answer, or a {@link ConnectionError} that says why not. */
export interface Ask {
  (method: 'GET' | 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown): Promise<unknown>;
  /** Whether somebody with no account there can read the same address. */
  byAnyone: (path: string) => Promise<boolean>;
}

/** Something in a system: a repository, a Jira project, a Linear team. */
export interface Place {
  system: SystemId;
  host: string;
  /** What the system calls it: `owner/name`, `SHOP`, an id. */
  at: string;
  /** What people call it. */
  name: string;
}

/** An issue or a pull request that was opened. */
export interface Opened {
  /** What the system is asked for it by. */
  id: string;
  /** What people call it: `#12`, `SHOP-12`. */
  label: string;
  url: string;
}

/** What becomes of an issue: worked again, done, or not to be done. */
export type Settled = 'open' | 'completed' | 'not_planned';

/** Where work is tracked. */
export interface Tracker {
  /** Whether it can open an issue only the team reads in a place anyone reads. */
  keepsPrivate?: true;
  /** Where a repository's work is tracked, when that is not the repository itself: an Azure DevOps project has many. */
  ofRepository?: (repository: Place) => Pick<Place, 'at' | 'name'>;
  /** The places an account reaches, for a tracker that is not a repository's own. */
  places?: (ask: Ask) => Promise<Array<Pick<Place, 'at' | 'name'>>>;
  /** Proves that issues can be worked there, without writing anything, and says whether anyone can read them. */
  look: (ask: Ask, place: Place) => Promise<{ public: boolean }>;
  open: (ask: Ask, place: Place, issue: { title: string; words: Words; isPrivate: boolean }) => Promise<Opened>;
  say: (ask: Ask, place: Place, id: string, words: Words) => Promise<void>;
  settle: (ask: Ask, place: Place, id: string, to: Settled) => Promise<void>;
}

/** Where code is reviewed. The branch is pushed by git, the same way to each. */
export interface Reviews {
  /** What it calls a change put up for review. */
  calls: 'pull request' | 'merge request';
  /** The name git signs in under, with the token as its password. */
  signsInAs: string;
  /** Proves that they can be opened there, without writing anything; whether anyone can read them, and the branch the repository starts from. */
  look: (ask: Ask, place: Place) => Promise<{ public: boolean; branch: string }>;
  open: (ask: Ask, place: Place, change: { from: string; into: string; title: string; words: Words }) => Promise<Opened>;
}

/** Whose a token is: what is done with it appears as theirs. */
export interface Person {
  name: string;
  /** The address the system knows their commits by; null where it gives none. */
  email: string | null;
}

/** One system. */
export interface System {
  id: SystemId;
  name: string;
  /** Where it is, when it is its maker's own for everybody; else an example of what each customer's is called. */
  home?: string;
  example?: string;
  /** Nobody has one of their own: its home is its only host. */
  isOneHost?: true;
  /** How a host of it is written, where it is not a host alone: null for what is none. */
  hostOf?: (asked: string) => string | null;
  /** The repository an address of it names, where that is not `host/owner/name`. */
  reads?: (address: string) => Pick<Place, 'host' | 'at'> | null;
  /** The page where a person makes a token, on a host of it. */
  tokenPage: (host: string) => string;
  /** What a token has to be allowed, by what it is used for. */
  needs: Partial<Record<Use, string>>;
  /** A token is asked for with the e-mail address of its account. */
  asksEmail?: true;
  /** Where its API is, on a host of it. */
  api: (host: string) => string;
  /** How a request is signed. */
  signs: (token: string, email: string | undefined) => Record<string, string>;
  /** Whose the token is: asked when it is saved, which proves it. */
  who: (ask: Ask, host: string) => Promise<Person>;
  /** The page of a repository in it. */
  page?: (place: Place) => string;
  issues?: Tracker;
  reviews?: Reviews;
}
