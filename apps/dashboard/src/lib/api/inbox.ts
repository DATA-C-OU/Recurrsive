/**
 * @module Inbox API
 *
 * What to do now in a project, as the server says it on every surface
 * (`projectInbox` in @recurrsive/engine).
 */

import { apiFetch } from './client';
import type { Severity } from './analysis';
import type { OpportunityStatus, Ranking } from './opportunities';

export type InboxSectionKey = 'came_back' | 'fails_gate' | 'to_decide' | 'to_fix' | 'to_verify' | 'to_wait' | 'to_know' | 'verified' | 'gone';

/** One opportunity that asks something, or that the latest analysis closed. */
export interface InboxItem {
  id: string;
  title: string;
  severity: Severity;
  category: string;
  status: OpportunityStatus;
  ranking: Ranking;
  confidence: number;
  effort_hours: number | null;
  /** How many places it was found in, and the first of them, named: `src/a.ts:12`, `SECURITY.md (missing)`. */
  places: number;
  first_place: string | null;
  /** Why it stands in its section, in a sentence. */
  why: string;
  /** What it asks for; null of one for information, or that the latest analysis closed. */
  action: 'decide' | 'fix' | 'analyze' | null;
  /** The action in words. */
  next: string;
}

export interface InboxSection {
  key: InboxSectionKey;
  title: string;
  says: string;
  items: InboxItem[];
}

export interface Inbox {
  /** The sections that hold something, the most pressing first: each opportunity is in one. */
  sections: InboxSection[];
  /** The one thing to do next; null when nothing asks anything. */
  next: InboxItem | null;
  open: number;
  /** `not_judged`: why it fails beyond the opportunities, which no decision on one clears. */
  gate: { verdict: 'pass' | 'fail'; summary: string; not_judged: string[] };
  analyzed_at: string;
}

/** `GET /api/v1/inbox` */
export function getInbox(): Promise<Inbox> {
  return apiFetch<Inbox>('/api/v1/inbox');
}
