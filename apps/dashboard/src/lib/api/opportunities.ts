/**
 * @module Opportunities API
 *
 * Opportunities are produced deterministically from rule findings. Their
 * shape is the server's, unchanged: the dashboard does not derive or invent
 * scores. Impact is either a quantified range with its formula and
 * assumptions, or explicitly not quantified with the missing data listed.
 */

import { apiFetch, apiFetchPage, query, seg, type Page } from './client';
import type { Evidence, KnownName, PlaceWithCode, Severity, SourceLocation } from './analysis';
import type { IssueLinkInfo } from './connections';
import type { RuleExample } from './settings';

// ─── Types ───────────────────────────────────────────────────────────────────

export type ImpactQuantification =
  | {
      status: 'quantified';
      metric: string;
      unit: string;
      low: number;
      high: number;
      period?: string;
      formula: string;
      assumptions: string[];
      evidence_ids?: string[];
    }
  | {
      status: 'not_quantified';
      /** Data that would allow quantification. */
      missing_data: string[];
    };

export interface OpportunityImpact {
  summary: string;
  quantification?: ImpactQuantification;
  metrics: Array<{
    name: string;
    current_value?: string | number;
    expected_value?: string | number;
    change_percent?: number;
    direction?: 'increase' | 'decrease' | 'unchanged';
  }>;
  affected_services: string[];
  affected_users?: string;
  business_value?: string;
}

export interface OpportunityEffort {
  t_shirt: 'xs' | 's' | 'm' | 'l' | 'xl';
  estimated_hours?: number;
  estimated_days?: number;
  skills_required: string[];
  dependencies: string[];
}

export interface ValidationPlan {
  steps: Array<{ description: string; type: string; duration?: string }>;
  success_criteria: string[];
  monitoring_duration?: string;
  /** What verifies a fix: the next analysis, or the git history for a rule that reads it (the steps say what must change, and when). */
  verified_by?: 'next_analysis' | 'history';
  /** What no analysis can see of the fix, and a person has to do or look at. */
  check_yourself?: string;
}

/** LLM-written narrative; never carries scores or figures. */
/** The model's reading of one location whose code it was shown. */
export type FindingVerdict = 'confirmed' | 'likely_false_positive' | 'unclear';

/** A line a debater relied on: `path:line` and words copied from it. */
export interface Citation {
  at: string;
  quote: string;
}

/** One round of a debate on a verdict: what the repository was asked and showed, the challenge, and its answer. */
export interface DebateRound {
  lookups: Array<{ kind: 'definition' | 'mentions'; term: string }>;
  /** What was shown that had not been shown before. */
  evidence: string[];
  /** Absent when the exchange failed. */
  challenge?: { stands: boolean; verdict: FindingVerdict; reason: string; cites: Citation[]; ungrounded?: boolean };
  defense?: { concedes: boolean; reason: string; cites: Citation[]; ungrounded?: boolean };
}

/**
 * A verdict checked against more of the repository than its first reading
 * saw; a rule, not a model, decides how it ends.
 */
export interface FindingDebate {
  outcome: 'upheld' | 'changed' | 'disputed' | 'unresolved';
  first: { verdict: FindingVerdict; reason: string };
  rounds: DebateRound[];
  error?: string;
  model: string;
  generated_at: string;
}

/** One location's reading: the verdict (after its debate, when it had one) and why. */
export interface FindingReading {
  location: string;
  verdict: FindingVerdict;
  reason: string;
  debate?: FindingDebate;
}

/** Written by a language model from the rule's evidence; it changes no number or rank. */
export interface OpportunityExplanation {
  summary: string;
  /** Each location whose code the model read, and whether the code there does what the rule says. */
  findings: FindingReading[];
  /** What its priority is made of and whether this project makes it more or less urgent than its rank. */
  priority: string;
  /** What the work consists of here and whether the estimate looks low or high for this code. */
  effort: string;
  steps: string[];
  caveats: string[];
  model: string;
  generated_at: string;
}

/**
 * Where an opportunity ranks among the project's open ones and what its
 * priority is made of (the rule engine's numbers): the severity weights of
 * its locations × confidence ÷ effort hours, the risk a fix removes per hour.
 */
export interface Ranking {
  /** 1 for the highest priority open opportunity; null when closed. */
  rank: number | null;
  /** How many are open. */
  of: number;
  /** The severity weights of its locations, summed. */
  severity_total: number;
  confidence: number;
  occurrences: number;
  /** Effort hours as the formula uses them (at least 1). */
  effort_hours: number;
  priority: number;
  /** The priority in one sentence with its own numbers, as the engine states it on every surface. */
  formula: string;
}

export type OpportunityStatus =
  | 'proposed'
  | 'accepted'
  | 'rejected'
  | 'in_progress'
  | 'implemented'
  | 'validated'
  | 'archived';

/** Statuses that need no more work. */
export const CLOSED_STATUSES: ReadonlySet<OpportunityStatus> = new Set<OpportunityStatus>(['validated', 'rejected', 'archived']);

export const OPPORTUNITY_STATUSES: readonly OpportunityStatus[] = [
  'proposed',
  'accepted',
  'rejected',
  'in_progress',
  'implemented',
  'validated',
  'archived',
];

/**
 * The moves a person can make from each status, as the server allows them
 * (`STATUS_TRANSITIONS` in opportunities; a test holds the two
 * equal). "Validated" is never one: only a re-analysis in which the rule no
 * longer fires validates.
 */
export const STATUS_MOVES: Readonly<Record<OpportunityStatus, readonly OpportunityStatus[]>> = {
  proposed: ['accepted', 'rejected', 'archived'],
  accepted: ['in_progress', 'rejected', 'archived', 'proposed'],
  in_progress: ['implemented', 'rejected', 'archived', 'accepted'],
  implemented: ['in_progress', 'rejected'],
  validated: [],
  rejected: ['proposed'],
  archived: ['proposed'],
};

/** One finding of an opportunity's rule: what is wrong there, the code, and what else it rests on. */
export interface OpportunityCase {
  finding_id: string;
  statement: string;
  severity: Severity;
  locations: PlaceWithCode[];
  /** What it rests on besides the places: the commits a rule counted. */
  evidence: Evidence[];
  /** Among what the code added to the opportunity since it was first found: such cases come first. */
  added?: true;
}

/** One change that settles several findings of an opportunity, or that one command makes. */
export interface OpportunityStep {
  says: string;
  /** The command that does it, and the directory of the project to run it in ('' for its own); null when it is done by hand. */
  run: { command: string; dir: string } | null;
  /** What it changes, by name: the packages. */
  about: string[];
  finding_count: number;
  /** As severe as the most severe of its findings. */
  severity: Severity;
}

/** What is wrong and where, in the latest analysis: given with one opportunity, never in a list of them. */
export interface OpportunityCases {
  /** What to do first, the one that takes the most away first; none when no change is for several and none is a command. */
  steps: OpportunityStep[];
  /** The most severe first; none when the latest analysis found nothing of its rule. */
  cases: OpportunityCase[];
  case_count: number;
  /** Why some places have no code; null when each has. */
  code_note: string | null;
}

export interface OpportunityWithCases extends Opportunity, OpportunityCases {
  /** What its rule finds and advises, shown in the language of its first place. Null when its rule is no more; absent from a server before it was served. */
  example?: RuleExample | null;
  /** What hands it to a coding agent: the prompt, and `owner/name` of its repository when it is on GitHub. Null when it is closed. */
  fix: { prompt: string; github: string | null } | null;
  /** The fixes the model wrote of its cases; absent from a server before it wrote any. */
  fixes?: OpportunityFixes;
}

/** A change the model wrote, and what the rules said of it. */
export interface WrittenFix {
  /** Whether the rules proved it: the finding is gone, nothing new is found, every file still parses and every import still leads to a file. */
  proven: boolean;
  /** Why it is not proven, a sentence each. */
  because: string[];
  /** What it does, in the model's words. */
  says: string;
  /** What it leaves to a person, in the model's words. */
  leaves: string[];
  /** The change as `git diff` writes it, credentials redacted. */
  diff: string;
  /** Whether `git apply` takes it: not where a credential in it was redacted. */
  applies: boolean;
  commit: string;
  model: string;
  /** The places elsewhere in the project the model was shown, to do as they do: `file:line`. */
  seen: string[];
  written_at: string;
}

/** A fix that was asked for of one case. */
export interface FixAsked {
  finding_id: string;
  state: 'writing' | 'written' | 'failed';
  /** What is being done, and at which answer of the model; null when nothing is. */
  stage: { is: 'reading' | 'looking' | 'writing' | 'proving'; answer: number } | null;
  asked_by: string | null;
  asked_at: string;
  /** Why it could not be written. */
  why: string | null;
  fix: WrittenFix | null;
  /** Whether the project was analyzed at another commit since. */
  outdated: boolean;
  /** Other proven fixes written against the same lines: once one is made, the others no longer go in. */
  meets: Array<{ opportunity: string; title: string; finding_id: string; files: string[] }>;
  /** The pull request it was opened as; null when it was not. */
  pull_request: { label: string; url: string; branch: string; into: string; opened_by: string | null; opened_at: string } | null;
}

export interface OpportunityFixes {
  /** Why none can be asked for here; null when one can. */
  refused: string | null;
  /** Why none is written of one of its cases, by its finding. */
  refused_of: Record<string, string>;
  asked: FixAsked[];
  /** Whether a proven one can be opened as a pull request, and why not; null where the project's repository is not on GitHub. */
  pull_requests: { repository: string; calls: 'pull request' | 'merge request'; refused: string | null; code: 'PULL_REQUESTS_OFF' | 'CLOSED' | null } | null;
}

export interface Opportunity {
  id: string;
  title: string;
  type: 'opportunity' | 'risk' | 'debt' | string;
  category: string;
  severity: Severity;
  problem: string;
  evidence: Evidence[];
  recommendation: string;
  expected_impact: OpportunityImpact;
  /** Detection precision of the rule (0–1), weighted by occurrences. */
  confidence: number;
  effort: OpportunityEffort;
  risk: {
    level: string;
    description: string;
    mitigations: string[];
    cost_of_inaction?: string;
  };
  validation: ValidationPlan;
  rollback: { strategy: string; steps: string[]; estimated_duration?: string; data_impact?: string };
  reasoning: {
    proposer: string;
    /** Detection basis of the rule. */
    reasoning_trace?: string;
  };
  locations: SourceLocation[];
  related: string[];
  status: OpportunityStatus;
  /** The issue it is tracked in, when its project is tracked in its repository's issue tracker (the opportunity's own page only). */
  issue?: IssueLinkInfo | null;
  /** Why it was decided (a person's words), or how re-analysis closed it. */
  decision_reason?: string;
  /** On a rejection: true when rejected as a false positive, false when real but not worth doing. */
  false_positive?: boolean;
  /** What its latest decision replaced, while that can still be undone (until the next analysis). */
  before_decision?: { at: string; status: OpportunityStatus };
  /** How re-analysis closed it; absent when a person closed it. */
  resolution?: 'verified' | 'no_longer_detected' | 'suppressed';
  /** What re-analysis measured after the change. */
  actual_impact?: OpportunityImpact;
  implemented_at?: string;
  validated_at?: string;
  /** Effort formula and confidence basis, as stated by the engine. */
  assumptions?: string[];
  explanation?: OpportunityExplanation;
  /** What the model read at places whose code says the same since, when the explanation they were part of no longer holds. */
  readings?: FindingReading[];
  /** Where it ranks and why (computed by the server on every read). */
  ranking: Ranking;
  /** What the rest of the world calls what its rule finds. Absent from an analysis made before it was said. */
  known_as?: KnownName[];
  tags: string[];
  created_at: string;
  updated_at: string;
}

/** The rule an opportunity comes from: the one whose findings it groups. */
export function ruleOf(o: Pick<Opportunity, 'reasoning'>): string {
  return o.reasoning.proposer.replace(/^rule:/, '');
}

export interface OpportunitiesQuery {
  category?: string;
  severity?: string;
  /** A status, or `open` (still to act on) / `closed` (validated, rejected, archived). */
  status?: OpportunityStatus | 'open' | 'closed';
  /** The project (slug or id); by default the project whose pages are shown. */
  project?: string;
  limit?: number;
  offset?: number;
}

// ─── API ─────────────────────────────────────────────────────────────────────

/** `GET /api/v1/opportunities` */
export function getOpportunities(params: OpportunitiesQuery = {}): Promise<Page<Opportunity>> {
  return apiFetchPage<Opportunity>(`/api/v1/opportunities${query({ ...params })}`);
}

/** `GET /api/v1/opportunities/:id` */
export function getOpportunity(id: string): Promise<OpportunityWithCases> {
  return apiFetch<OpportunityWithCases>(`/api/v1/opportunities/${seg(id)}`);
}

/** `POST /api/v1/opportunities/:id/fix`: have the model write a fix of one case, and the rules prove it. */
export function askForFix(id: string, finding: string): Promise<FixAsked> {
  return apiFetch<FixAsked>(`/api/v1/opportunities/${seg(id)}/fix`, { method: 'POST', body: { finding_id: finding } });
}

/** `POST /api/v1/opportunities/:id/fix/pull-request`: open the proven fix of a case in the project's repository on GitHub. */
export function openPullRequest(id: string, finding: string): Promise<FixAsked> {
  return apiFetch<FixAsked>(`/api/v1/opportunities/${seg(id)}/fix/pull-request`, { method: 'POST', body: { finding_id: finding } });
}

/**
 * `PATCH /api/v1/opportunities/:id` — move an opportunity through its
 * lifecycle. `falsePositive` goes with a rejection only.
 */
export function updateOpportunityStatus(
  id: string,
  status: OpportunityStatus,
  reason?: string,
  falsePositive?: boolean,
): Promise<OpportunityWithCases> {
  return apiFetch<OpportunityWithCases>(`/api/v1/opportunities/${seg(id)}`, {
    method: 'PATCH',
    body: {
      status,
      ...(reason ? { reason } : {}),
      ...(status === 'rejected' && falsePositive !== undefined ? { false_positive: falsePositive } : {}),
    },
  });
}

/** What came of a change asked of several: each as it is now (without its cases), and those refused with why. */
export interface Changed {
  changed: Opportunity[];
  refused: Array<{ id: string; message: string }>;
}

/** `POST /api/v1/opportunities/decisions` — one decision on several opportunities. */
export function decideOpportunities(ids: readonly string[], status: OpportunityStatus, reason?: string, falsePositive?: boolean): Promise<Changed> {
  return apiFetch<Changed>('/api/v1/opportunities/decisions', {
    method: 'POST',
    body: { ids, status, ...(reason ? { reason } : {}), ...(status === 'rejected' && falsePositive !== undefined ? { false_positive: falsePositive } : {}) },
  });
}

/** `POST /api/v1/opportunities/decisions/undo` — each as it was before its latest decision. */
export function undoDecisions(ids: readonly string[]): Promise<Changed> {
  return apiFetch<Changed>('/api/v1/opportunities/decisions/undo', { method: 'POST', body: { ids } });
}
