/**
 * @module @recurrsive/presentation/reports/model
 *
 * What a report of an analysis says, once: every surface (the CLI's
 * `analyze` and `report`, the server's reports, exports and schedules, MCP)
 * builds this from its analysis and renders it in the format asked for, so
 * the same analysis reads the same in Markdown, HTML, JSON and SARIF.
 *
 * Everything in it is computed by the one engine: the health index and its
 * levels (`healthIndex`), what the analysis checked (`coverageReport`), the
 * rank and priority of each open opportunity (`rankingOf`). Closed
 * opportunities (validated, rejected, archived) are counted apart, never
 * listed or counted as open. The report has no "generated at": the same
 * analysis gives the same report.
 *
 * @packageDocumentation
 */

import { CHECK_YOURSELF, evidenceLines, SeveritySchema, type CodeSource, type Finding, type GateRulesInForce, type GateVerdict, type KeptCode, type MaturityDimension, type Opportunity, type OpportunityExplanation, type ProjectBrief, type Severity, inTextOrder } from '@recurrsive/core';
import { coverageReport, describeHealthSize, evaluateGate, healthIndex, HEALTH_INDEX_EXPLANATION, sizeFactor, storedCoverage, type AnalysisCoverage, type CoverageReport } from '@recurrsive/engine';
import { casesOf, CLOSED_STATUSES, rankingOf, rankOpportunities, type CasesSize, type OpportunityCases, type Ranking } from '@recurrsive/opportunities';

/** What a surface knows about an analysis, from which the report is built. */
export interface ReportInput {
  project: { name: string; repository?: string | null; branch?: string | null; commit?: string | null };
  /** When the analysis ran. */
  analyzedAt: string;
  findings: readonly Finding[];
  /** The code kept with the analysis; none when it keeps none. */
  code?: KeptCode | null;
  /** Every opportunity of the analysis, open and closed. */
  opportunities: readonly Opportunity[];
  /** What the analysis checked; null or absent for one stored before that was recorded. */
  coverage?: AnalysisCoverage | null;
  /** The model's brief of the analysis, when it has one. */
  brief?: ProjectBrief | null;
  /** The gate rules in force for the project; the defaults when it states none (or was analyzed before it could). */
  gate?: GateRulesInForce | null;
  /** Default: "Recurrsive report: <project>". */
  title?: string;
}

/** An open opportunity as a report shows it. */
export interface ReportOpportunity extends OpportunityCases {
  id: string;
  title: string;
  type: Opportunity['type'];
  category: Opportunity['category'];
  severity: Severity;
  status: Opportunity['status'];
  confidence: number;
  /** Its rank among the open ones and what its priority is made of. */
  ranking: Ranking;
  problem: string;
  recommendation: string;
  impact: { summary: string; quantification: Opportunity['expected_impact']['quantification'] | null; metrics: Opportunity['expected_impact']['metrics'] };
  effort: { hours: number | null; t_shirt: Opportunity['effort']['t_shirt']; skills: string[] };
  locations: Array<{ file: string; start_line: number | null; end_line: number | null }>;
  /** What each finding was made from: a location in the code, or (for a finding made from the history) the commits the rule counted, one line each. */
  evidence: Array<{ type: string; description: string; commits?: string[] }>;
  /** What would show it is done. */
  validation: string[];
  /** The model's reading of it (it changes no number or rank), or null. */
  explanation: OpportunityExplanation | null;
}

/** A report of one analysis. Its JSON rendering is this object. */
export interface AnalysisReport {
  report: 'recurrsive-analysis';
  version: 1;
  title: string;
  project: { name: string; repository: string | null; branch: string | null; commit: string | null };
  analyzed_at: string;
  /** What the analysis checked: every number below is computed from the rules that ran. */
  coverage: CoverageReport;
  health: {
    overall: number;
    /** Every dimension measured. */
    complete: boolean;
    /** What the number is and how it is computed. */
    formula: string;
    /** The size its points were divided over (product lines ÷ 20,000, at least 1). */
    size: number;
    /** That size, in one sentence. */
    size_description: string;
    dimensions: Array<{ dimension: MaturityDimension; score: number | null; findings: number; rules: { run: number; total: number } }>;
  };
  /** Whether the project passes its gate as it stands: read from the open opportunities below, by the rules it names. */
  gate: GateVerdict;
  findings: { total: number; by_severity: Record<Severity, number>; by_category: Record<string, number> };
  opportunities: {
    /** Open ones, in rank order. */
    open: ReportOpportunity[];
    /** Closed ones, counted. */
    closed: { validated: number; rejected: number; archived: number };
  };
  /** The model's brief, with each item's opportunity titled (it may have been decided since), or null. */
  brief: ReportBrief | null;
}

/** A brief as a report shows it. */
export interface ReportBrief {
  summary: string;
  start_with: Array<{ opportunity_id: string; title: string; why: string }>;
  likely_noise: Array<{ opportunity_id: string; title: string; why: string }>;
  health: string;
  model: string;
  generated_at: string;
}

const SEVERITIES: readonly Severity[] = SeveritySchema.options;

/** Cases of each opportunity a report shows with their code: enough to see what is meant; the rest are listed by place. */
const CASES_SHOWN: CasesSize = { cases: 3, withCode: 6 };

function reportOpportunity(o: Opportunity, ranking: Ranking, cases: OpportunityCases): ReportOpportunity {
  return {
    ...cases,
    id: o.id,
    title: o.title,
    type: o.type,
    category: o.category,
    severity: o.severity,
    status: o.status,
    confidence: o.confidence,
    ranking,
    problem: o.problem,
    recommendation: o.recommendation,
    impact: { summary: o.expected_impact.summary, quantification: o.expected_impact.quantification ?? null, metrics: o.expected_impact.metrics },
    effort: { hours: o.effort.estimated_hours ?? null, t_shirt: o.effort.t_shirt, skills: o.effort.skills_required },
    locations: o.locations.map((l) => ({ file: l.file, start_line: l.start_line ?? null, end_line: l.end_line ?? null })),
    evidence: o.evidence.map((e) => {
      const [description = e.description, ...commits] = evidenceLines(e);
      return { type: e.type, description, ...(commits.length > 0 ? { commits } : {}) };
    }),
    validation: [...o.validation.success_criteria, ...(o.validation.check_yourself ? [`${CHECK_YOURSELF}: ${o.validation.check_yourself}`] : [])],
    explanation: o.explanation ?? null,
  };
}

/** Where the code of a report's results is. */
export function codeSourceOf({ code, project }: Pick<ReportInput, 'code' | 'project'>): CodeSource {
  return { kept: code, repository: project.repository, commit: project.commit };
}

/** The report of an analysis. Deterministic: the same input gives the same report. */
export function buildReport(input: ReportInput): AnalysisReport {
  const index = healthIndex(input.findings, storedCoverage(input.coverage));
  const rankings = rankingOf(input.opportunities);
  const open = rankOpportunities(input.opportunities.filter((o) => !CLOSED_STATUSES.has(o.status)));
  const closedCount = (status: 'validated' | 'rejected' | 'archived') => input.opportunities.filter((o) => o.status === status).length;

  const source = codeSourceOf(input);

  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, input.findings.filter((f) => f.severity === s).length])) as Record<Severity, number>;
  const byCategory: Record<string, number> = {};
  for (const f of input.findings) byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;

  return {
    report: 'recurrsive-analysis',
    version: 1,
    title: input.title ?? `Recurrsive report: ${input.project.name}`,
    project: {
      name: input.project.name,
      repository: input.project.repository ?? null,
      branch: input.project.branch ?? null,
      commit: input.project.commit ?? null,
    },
    analyzed_at: input.analyzedAt,
    coverage: coverageReport(input.coverage),
    health: {
      overall: index.overall,
      complete: index.complete,
      formula: HEALTH_INDEX_EXPLANATION,
      size: sizeFactor(input.coverage?.productLines),
      size_description: describeHealthSize(input.coverage?.productLines),
      dimensions: index.dimensions.map((d) => ({ dimension: d.dimension, score: d.score, findings: d.findings, rules: d.rules })),
    },
    gate: evaluateGate({ opportunities: open, coverage: storedCoverage(input.coverage), ...(input.gate ? { inForce: input.gate } : {}) }),
    findings: {
      total: input.findings.length,
      by_severity: bySeverity,
      by_category: Object.fromEntries(Object.entries(byCategory).sort(([a], [b]) => inTextOrder(a, b))),
    },
    opportunities: {
      open: open.map((o) => reportOpportunity(o, rankings.get(o.id)!, casesOf(o, input.findings, source, CASES_SHOWN))),
      closed: { validated: closedCount('validated'), rejected: closedCount('rejected'), archived: closedCount('archived') },
    },
    brief: input.brief ? reportBrief(input.brief, input.opportunities) : null,
  };
}

function reportBrief(brief: ProjectBrief, opportunities: readonly Opportunity[]): ReportBrief {
  const titles = new Map(opportunities.map((o) => [o.id, o.title]));
  const item = (i: { opportunity_id: string; why: string }) => ({ opportunity_id: i.opportunity_id, title: titles.get(i.opportunity_id) ?? i.opportunity_id, why: i.why });
  return {
    summary: brief.summary,
    start_with: brief.start_with.map(item),
    likely_noise: brief.likely_noise.map(item),
    health: brief.health,
    model: brief.model,
    generated_at: brief.generated_at,
  };
}
