/**
 * The server's response shapes that the tools read (the `data` of
 * each envelope). They mirror apps/server/src (the route named on each type)
 * and are exercised against the real server by the tests of apps/mcp.
 */

import type { GateVerdict, Opportunity, RuleExample } from '#core';
import type { CoverageReport, FoundByRule, ProductionSignals, ProjectInbox, ProjectStanding } from '#engine';
import type { OpportunityCases } from '#opportunities';

/** GET /api/v1/projects, /projects/:id (apps/server/src/project-records.ts). */
export interface ProjectRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  /** Git URL or local path, as given. */
  repository: string;
  /** Dominant language of the latest analysis; null before one. */
  language: string | null;
  frameworks: string[];
  /** Health score of the latest analysis; null before one. */
  healthScore: number | null;
  lastAnalysis: string | null;
  /** Another version of the engine than the server runs made the latest analysis: the project shows what that version found. */
  engineChanged?: boolean;
  /** The analysis after `lastAnalysis` failed, and why; null once one completes. */
  lastFailure: { at: string; error: string } | null;
  /** Whether it passes its gate, what it asks and the one thing to do next; null until it has been analyzed. */
  standing: ProjectStanding | null;
  createdAt: string;
  updatedAt: string;
}

/** GET /api/v1/projects/compare/health (one row per project, best first). */
export interface ProjectHealthRow {
  id: string;
  name: string;
  slug: string;
  healthScore: number | null;
  language: string | null;
  frameworks: string[];
  lastAnalysis: string | null;
}

/** Outcomes a run recorded (apps/server/src/timeline.ts, RunChanges). */
export interface RunChanges {
  validated: number;
  progress: number;
  /** Open opportunities with more occurrences than at the analysis before (absent from a server before it recorded them). */
  grown?: number;
  regressed: number;
  no_longer_detected: number;
  /** Counts that moved with no change to the code to show for it (absent from a server before it recorded them). */
  recounted?: number;
}

/** One completed analysis on the timeline. */
export interface TimelineSnapshot {
  id: string;
  timestamp: string;
  duration_ms: number;
  /** Of that time, what the model's explanations took, when the run asked for them and recorded it. */
  model_ms?: number;
  overall_health: number;
  finding_count: number;
  opportunity_count: number;
  /** A score of null: none of the dimension's rules ran in that run (not measured). */
  maturity_scores: Array<{ dimension: string; score: number | null; findings: number }>;
  coverage: CoverageReport;
  /** Its health is on the latest analysis's scale (false: scored before the size of the code was counted). */
  same_scale: boolean;
  changes: RunChanges;
}

/** GET /api/v1/timeline (apps/server/src/timeline.ts, Timeline). */
export interface Timeline {
  /** Completed analyses, oldest first. */
  snapshots: TimelineSnapshot[];
  trends: Array<{ dimension: string; data_points: Array<{ timestamp: string; value: number; complete: boolean | null }> }>;
  /** Newest first; what was verified is counted from the ledger, whether or not the analysis that saw it is still kept. */
  months: Array<{
    month: string; overall_health: number | null; opportunity_count: number | null; complete: boolean | null; same_scale: boolean;
    changes: RunChanges; days_to_fix: number | null; engine_changed: boolean;
  }>;
  /** Newest first. */
  events: Array<{ id: string; type: string; timestamp: string; title: string; description: string; metadata: Record<string, unknown> }>;
}

/** GET /api/v1/analytics/summary (apps/server/src/routes/analytics.ts). */
export interface AnalyticsSummary {
  analysis_runs: number;
  successful_runs: number;
  total_findings: number;
  open_opportunities: number;
  opportunities_validated: number;
  no_longer_detected: number;
  regressions: number;
  health_score: number | null;
  trends: Array<{ date: string; findings: number; opportunities: number; health: number }>;
}

/** GET /api/v1/health-score (apps/server/src/routes/health.ts). */
export interface HealthScore {
  overall: number;
  dimensions: Record<string, number | null>;
  dimension_details: Array<{ dimension: string; score: number | null; rules: { run: number; total: number }; trend: string; evidence: string[] }>;
  /** What the analysis checked. */
  coverage: CoverageReport;
  previous_score: number | null;
  change: number | null;
  /** What the index is and how it is computed. */
  formula: string;
  finding_count: number;
  opportunity_count: number;
  analyzed_at: string;
}

/** GET /api/v1/rules (apps/server/src/routes/rules.ts): what a rule finds, how sure it is and why, and what it found in the projects here. */
export interface ServerRule {
  id: string;
  analyzer_name: string;
  title: string;
  category: string;
  severity: string;
  precision: number;
  rationale: string;
  fix: string;
  /** The languages whose code it reads; null for one that reads the repository itself. */
  languages: string[] | null;
  enabled: boolean;
  found: Array<Omit<FoundByRule, 'rule'> & { project: { id: string; name: string; slug: string } }>;
}

/** GET /api/v1/rules/:id: one rule, and what it finds and advises, shown in each language it reads. */
export interface ServerRuleInFull extends ServerRule {
  examples: RuleExample[];
}

/** GET /api/v1/production (apps/server/src/routes/production.ts): where a project's metrics are read, and the latest read. */
export interface ServerProduction {
  source: { url: string } | null;
  signals: ProductionSignals | null;
}

/** GET /api/v1/health/detailed (apps/server/src/routes/health.ts): what is read of it here. */
export interface ServerHealth {
  version: string;
  /** The commit it was built from, when its build recorded it. */
  commit: string | null;
  /** In seconds. */
  uptime: number;
  /** Where its records are kept. */
  store: string;
  system: { load_average: number[] };
  /** The server process's resident memory, in bytes. */
  process: { rss: number };
}

/** GET /api/v1/webhooks (apps/server/src/routes/webhooks.ts, `publicWebhook`): its address without what would let anyone post there, and never its secret. */
export interface Webhook {
  id: string;
  address: string;
  format: string;
  /** What it is sent, in a sentence. */
  sends: string;
  events: string[];
  min_severity: string;
  projects: Array<{ id: string; name: string; slug: string }> | null;
  active: boolean;
  signed: boolean;
  created_at: string;
  delivery_count: number;
  failure_count: number;
  last_delivery: { at: string; event: string; status: 'success' | 'failure'; error?: string } | null;
}

/** The forms a webhook's deliveries take (apps/server/src/deliveries/formats.ts, WEBHOOK_FORMATS). */
export const WEBHOOK_FORMATS = ['json', 'slack', 'teams', 'google_chat', 'discord'] as const;

/** Events a webhook can subscribe to (apps/server/src/deliveries/events.ts, WEBHOOK_EVENTS). */
export const WEBHOOK_EVENTS = [
  'analysis.complete',
  'analysis.failed',
  'opportunity.created',
  'outcome.grown',
  'outcome.regressed',
  'outcome.validated',
  'opportunity.updated',
  'report.generated',
] as const;

/** One opportunity the brief names, with its current title, rank and status (GET /api/v1/analysis/brief). */
export interface ServerBriefItem {
  opportunity_id: string;
  why: string;
  title: string;
  status: string;
  rank: number | null;
}

/** The model's brief of a project's latest analysis (GET /api/v1/analysis/brief; null when there is none). */
export interface ServerBrief {
  summary: string;
  start_with: ServerBriefItem[];
  likely_noise: ServerBriefItem[];
  health: string;
  model: string;
  generated_at: string;
}

/** GET /api/v1/inbox (apps/server/src/routes/inbox.ts): what to do now, as every surface says it. */
export type ServerInbox = ProjectInbox & { analyzed_at: string };

/** GET /api/v1/gate (apps/server/src/routes/gate.ts): the engine's verdict, in the sentences every surface says. */
export type ServerGate = GateVerdict & { summary: string; rules_summary: string; analyzed_at: string };

/** The issue an opportunity is tracked in (apps/server/src/connections/issues.ts, `issueJson`). */
export interface ServerIssueLink {
  /** What people call it: `#12`, `SHOP-12`. */
  label: string;
  /** The system it is in, by its name. */
  system: string;
  url: string;
  state: 'open' | 'closed';
  updated_at: string;
}

/**
 * GET /api/v1/opportunities, /opportunities/:id (apps/server/src/routes/opportunities.ts): an
 * opportunity with its rank; `issue` on the opportunity's own read only.
 */
export type ServerOpportunity = Opportunity & {
  ranking: { rank: number | null; of: number };
  issue?: ServerIssueLink | null;
};

/** A fix that was asked for of one case (apps/server/src/fixes.ts): what is being done, or what came of it. */
export interface ServerFix {
  finding_id: string;
  state: 'writing' | 'written' | 'failed';
  why: string | null;
  fix: { proven: boolean; because: string[]; says: string; leaves: string[]; diff: string; applies: boolean; commit: string; model: string; seen: string[]; written_at: string } | null;
  outdated: boolean;
  /** Other proven fixes written against the same lines: one of them can be made, not both. */
  meets: Array<{ opportunity: string; title: string; finding_id: string; files: string[] }>;
  /** The pull request a person opened it as; absent from a server before it opened any. */
  pull_request?: { label: string; url: string; branch: string; into: string; opened_by: string | null; opened_at: string } | null;
}

/** GET /api/v1/opportunities/:id: with its cases in the latest analysis, the code of each, and the fixes written of them. */
export type ServerOpportunityWithCases = ServerOpportunity & OpportunityCases & {
  fix: { prompt: string; github: string | null } | null;
  /** Absent from a server before it wrote any. */
  fixes?: { refused: string | null; refused_of: Record<string, string>; asked: ServerFix[] };
};
