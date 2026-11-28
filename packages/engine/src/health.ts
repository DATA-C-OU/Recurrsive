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
 *   e^(−findings / 10)), counting findings, not points.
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

/** Overall index and findings per dimension of a set of findings. */
export function scoreFindings(findings: readonly Pick<Finding, 'severity' | 'category'>[]): { overall: number; counts: Record<string, number> } {
  let points = 0;
  const counts: Record<string, number> = {};
  for (const f of findings) {
    points += SEVERITY_HEALTH_POINTS[f.severity] ?? 0;
    const dim = CATEGORY_DIMENSION[f.category];
    if (dim) counts[dim] = (counts[dim] ?? 0) + 1;
  }
  return { overall: Math.round(100 * Math.exp(-points / 200)), counts };
}

export interface HealthIndex {
  overall: number;
  dimensions: Array<{ dimension: MaturityDimension; score: number; level: MaturityLevel; findings: number }>;
}

/** The full index of a set of findings. */
export function healthIndex(findings: readonly Pick<Finding, 'severity' | 'category'>[]): HealthIndex {
  const { overall, counts } = scoreFindings(findings);
  return {
    overall,
    dimensions: HEALTH_DIMENSIONS.map((dimension) => {
      const n = counts[dimension] ?? 0;
      const score = dimensionScore(n);
      return { dimension, score, level: maturityLevel(score), findings: n };
    }),
  };
}

/** One sentence that says what the number is, for every surface that shows it. */
export const HEALTH_INDEX_EXPLANATION =
  'Health index: 100 × e^(−points/200), where each finding adds severity points (critical 10, high 5, medium 2, low 0.5). '
  + 'The weights are a choice, not a measurement: use it to compare a project with itself over time.';
