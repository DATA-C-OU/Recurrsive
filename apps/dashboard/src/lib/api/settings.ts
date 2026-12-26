/**
 * @module Configuration & rules API
 *
 * `GET /api/v1/config` reports the deployment's effective configuration;
 * every value is read-only except the fields `PATCH /api/v1/config`
 * accepts ({@link ConfigChanges}), which apply to the next analysis. Individual rules are switched with `PUT /api/v1/rules/:id`.
 */

import type { KnownName } from './analysis';
import { apiFetch, apiFetchPage, query, seg } from './client';

// ─── Configuration ───────────────────────────────────────────────────────────

export interface AnalyzerConfig {
  id: string;
  name: string;
  enabled: boolean;
  /** Number of rules the analyzer has, and how many of them are disabled. */
  rules: number;
  rules_disabled: number;
}

/** `GET /api/v1/config`: effective values; only what {@link ConfigChanges} names is editable. */
export interface EffectiveConfig {
  version: string;
  graph: { provider: string };
  store: { backend: string };
  analyzers: AnalyzerConfig[];
  reasoning: { configured: boolean; provider: string; enabled_by_default: boolean };
  /** Whether people may ask in words; answered where a model is configured. */
  assistant: { enabled: boolean };
  /** The advisory database asked about installed packages, and whether every analysis on this server asks it. */
  vulnerabilities: { source: string; lookup_by_default: boolean };
  /** Whether an analysis keeps the lines of code its results point at. */
  code: { kept: boolean };
  /** Whether the server looks at each repository and analyzes again what is out of date, and how often it looks. */
  current: { kept: boolean; looks_every_minutes: number };
  security: {
    session_max_age_minutes: number;
    /** Requests per window: `max` for an address that is not signed in, `account_max` for a signed-in account. */
    rate_limit: { max: number; account_max: number; window_seconds: number } | null;
    sso_providers: number;
    setup_token_required: boolean;
  };
  updated_at: string | null;
}

export interface ConfigChanges {
  /** At least one analyzer id. */
  enabled_analyzers?: string[];
  enable_reasoning?: boolean;
  lookup_vulnerabilities?: boolean;
  /** Off deletes what was kept, at once. */
  keep_code?: boolean;
  assistant?: boolean;
  keep_current?: boolean;
}

/** `GET /api/v1/config` */
export function getConfig(): Promise<EffectiveConfig> {
  return apiFetch<EffectiveConfig>('/api/v1/config');
}

/** `PATCH /api/v1/config` (admin) — returns the stored analysis settings. */
export function updateConfig(changes: ConfigChanges): Promise<ConfigChanges & { updated_at?: string }> {
  return apiFetch('/api/v1/config', { method: 'PATCH', body: changes });
}

// ─── Rules & outcomes ────────────────────────────────────────────────────────

export interface Rule {
  id: string;
  analyzer: string;
  analyzer_name: string;
  title: string;
  /** What the rest of the world calls it, the most common name first. Absent from a server before it was served. */
  known_as?: KnownName[];
  category: string;
  severity: string;
  /** Detection precision (0–1): the author's estimate, brought to what reviewers judged of the rule's findings when any were. */
  precision: number;
  /** The rule author's estimate (equal to `precision` when no finding of the rule has been judged). */
  stated_precision: number;
  /** What reviewers judged of the rule's findings on audited repositories; null when none was judged. */
  judged: { true_positive: number; false_positive: number; debatable: number } | null;
  /** How the rule detects the issue. */
  basis: string;
  rationale: string;
  fix: string;
  /** What no analysis can see of the fix, and a person has to do or look at; null where nothing stays. Absent from a server before it was served. */
  check_yourself?: string | null;
  effort: { baseHours: number; perOccurrenceHours: number };
  quantifiable_with: string[];
  /** The languages whose code it reads (a project with none of it does not count the rule); null for one that reads the repository, whatever its code is written in. Absent from a server before it was served. */
  languages?: string[] | null;
  /** Reads evidence gathered only when an analysis asks for it (the lookup of known vulnerabilities): no part of an analysis that did not ask. */
  when_asked: boolean;
  enabled: boolean;
  /** What it found in the projects analyzed here, and what became of that. */
  found: FoundInProject[];
}

/** What a rule found in one project: open (nobody has decided), accepted, its fix verified, or rejected (as wrong, or as not worth doing). */
export interface FoundInProject {
  project: { id: string; slug: string; name: string };
  opportunity: string;
  state: 'open' | 'accepted' | 'fixed' | 'false_positive' | 'set_aside';
  /** In how many places it is now; none once it is fixed. */
  places: number;
}

export type OutcomeKind = 'validated' | 'progress' | 'grown' | 'recounted' | 'regressed' | 'resolved_untracked' | 'suppressed' | 'new';

/** A verified change between two analyses for one opportunity. */
export interface Outcome {
  opportunityId: string;
  ruleId: string;
  kind: OutcomeKind;
  /** Occurrences before and after. */
  before: number;
  after: number;
  /** Of the occurrences that left, how many a suppression in the repository took out (absent when none). */
  suppressed?: number;
  /** Of a count that shows no change to the code (`recounted`): why it moved. The counts in words say it. */
  cause?: 'rule_changed' | 'engine_changed' | 'suppressed' | 'not_judged' | 'code_unchanged';
  /** The counts in words, as the server says them: "11 → 0 occurrences (10 fixed, 1 suppressed in the repository)". */
  counts: string;
  at: string;
}

/** `GET /api/v1/rules` — the rule catalog with enabled state. */
export async function getRules(): Promise<Rule[]> {
  return (await apiFetchPage<Rule>('/api/v1/rules')).data;
}

/** What a rule finds and what it advises, shown: a small project as the change from the one to the other, checked by the rule itself. */
export interface RuleExample {
  /** What it is written in, as a person says it: `TypeScript`, `Dockerfile`. */
  language: string;
  /** Each file whole, a line of a diff each: `-` as found, `+` as advised, a space for what stays. */
  files: Array<{ file: string; change: string }>;
  /** What the git history says, for a rule that reads it. */
  history?: string;
  /** What the history says once it is settled, where that takes time. */
  later?: string;
}

/** `GET /api/v1/rules/:id` — one rule, with an example in each language it reads. */
export function getRule(id: string): Promise<Rule & { examples: RuleExample[] }> {
  return apiFetch(`/api/v1/rules/${seg(id)}`);
}

/** `PUT /api/v1/rules/:id` (admin) — enable or disable a rule for the next analysis. */
export function setRuleEnabled(id: string, enabled: boolean): Promise<{ id: string; enabled: boolean; disabled: string[] }> {
  return apiFetch(`/api/v1/rules/${seg(id)}`, { method: 'PUT', body: { enabled } });
}

/** `GET /api/v1/outcomes` — verified outcomes, newest first. */
export async function getOutcomes(limit = 100): Promise<Outcome[]> {
  return (await apiFetchPage<Outcome>(`/api/v1/outcomes${query({ limit })}`)).data;
}
