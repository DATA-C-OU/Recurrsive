/**
 * The health index: one documented formula, used by every surface (server,
 * dashboard, CLI, MCP) so the same repository gets the same number
 * everywhere.
 *
 * - Each open finding adds severity points: critical 10, high 5, medium 2,
 *   low 0.5, info 0.
 * - Overall = round(100 × e^(−points / 200)): 100 with no findings, about 61
 *   with 100 points, never below 0.
 * - Per dimension (the rule categories grouped as below) = round(100 ×
 *   e^(−findings / 10)), counting findings, not points. A dimension none of
 *   whose rules ran has no score: it was not measured.
 *
 * The weights are a choice, not a measurement: the index is for comparing a
 * project with itself over time (did it improve?), not projects with each
 * other.
 */

import type { Finding, MaturityDimension } from '@recurrsive/core';

/** Points per finding by severity. */
export const SEVERITY_HEALTH_POINTS: Readonly<Record<string, number>> = { critical: 10, high: 5, medium: 2, low: 0.5, info: 0 };

/** The dimensions the index reports (every rule category maps to one). */
export const HEALTH_DIMENSIONS: readonly MaturityDimension[] = [
  'security', 'reliability', 'architecture', 'ai', 'operational', 'data', 'documentation', 'developer_experience', 'product',
];

/** Rule category → dimension. */
export const CATEGORY_DIMENSION: Readonly<Record<string, MaturityDimension>> = {
  architecture: 'architecture',
  ai_quality: 'ai',
  security: 'security',
  privacy: 'security',
  compliance: 'security',
  reliability: 'reliability',
  performance: 'operational',
  cost: 'operational',
  infrastructure: 'operational',
  data: 'data',
  documentation: 'documentation',
  developer_experience: 'developer_experience',
  accessibility: 'product',
  ux: 'product',
  product: 'product',
};

export type MaturityLevel = 'initial' | 'developing' | 'defined' | 'managed' | 'optimizing';

/** Score of one dimension from its finding count. */
export function dimensionScore(findings: number): number {
  return Math.round(100 * Math.exp(-findings / 10));
}

export function maturityLevel(score: number): MaturityLevel {
  return score >= 80 ? 'optimizing' : score >= 60 ? 'managed' : score >= 40 ? 'defined' : score >= 20 ? 'developing' : 'initial';
}

/** The overall index a sum of severity points gives: the index's formula, in one place. */
export function healthOfPoints(points: number): number {
  return Math.round(100 * Math.exp(-points / 200));
}

/** Overall index and findings per dimension of a set of findings. */
export function scoreFindings(findings: readonly Pick<Finding, 'severity' | 'category'>[]): { overall: number; counts: Record<string, number> } {
  let points = 0;
  const counts: Record<string, number> = {};
  for (const f of findings) {
    points += SEVERITY_HEALTH_POINTS[f.severity] ?? 0;
    const dim = CATEGORY_DIMENSION[f.category];
    if (dim) counts[dim] = (counts[dim] ?? 0) + 1;
  }
  return { overall: healthOfPoints(points), counts };
}

/** One dimension of the index. Its score is null when none of its rules ran: not measured is not 100. */
export interface DimensionHealth {
  dimension: MaturityDimension;
  score: number | null;
  level: MaturityLevel | null;
  findings: number;
  /** Its rules that ran, of its rules. */
  rules: { run: number; total: number };
}

export interface HealthIndex {
  /** From the findings of the rules that ran (see `complete`). */
  overall: number;
  dimensions: DimensionHealth[];
  /** Whether every rule ran. When not, the index describes less than the whole project. */
  complete: boolean;
}

/** What the index needs to know about the analysis the findings came from (`AnalysisCoverage` has it). */
export interface HealthCoverage {
  dimensions: Readonly<Record<MaturityDimension, { run: number; total: number }>>;
  complete: boolean;
}

/** The index of a set of findings, given what the analysis that found them checked. */
export function healthIndex(findings: readonly Pick<Finding, 'severity' | 'category'>[], coverage: HealthCoverage): HealthIndex {
  const { overall, counts } = scoreFindings(findings);
  return {
    overall,
    dimensions: HEALTH_DIMENSIONS.map((dimension) => {
      const n = counts[dimension] ?? 0;
      const rules = coverage.dimensions[dimension];
      const score = rules.run > 0 ? dimensionScore(n) : null;
      return { dimension, score, level: score === null ? null : maturityLevel(score), findings: n, rules: { run: rules.run, total: rules.total } };
    }),
    complete: coverage.complete,
  };
}

/** One sentence that says what the number is, for every surface that shows it. */
export const HEALTH_INDEX_EXPLANATION =
  'Health index: 100 × e^(−points/200), where each finding adds severity points (critical 10, high 5, medium 2, low 0.5). '
  + 'The weights are a choice, not a measurement: use it to compare a project with itself over time.';
