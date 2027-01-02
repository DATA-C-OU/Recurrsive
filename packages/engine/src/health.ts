/**
 * The health index: one documented formula, used by every surface (server,
 * dashboard, CLI, MCP) so the same repository gets the same number
 * everywhere.
 *
 * - Each open finding adds a weight by its severity: critical 10, high 5, medium 2,
 *   low 0.5, info 0.
 * - The scale is set for a project of 20,000 lines of product code. A larger
 *   project's weight is divided over its size (`size` = its product lines ÷
 *   20,000, at least 1): it is judged by how dense its findings are, not how
 *   many, so a large system's index can still move as it improves (counted
 *   whole, hundreds of findings held it at 0 whatever was fixed).
 * - Overall = round(100 × e^(−weight / (200 × size))): 100 with no findings,
 *   about 61 with a weight of 100 on 20,000 lines, never below 0.
 * - Per dimension (the rule categories grouped as below) = round(100 ×
 *   e^(−findings / (10 × size))), counting findings, not weights. A dimension
 *   none of whose rules ran has no score: it was not measured.
 * - 100 says that nothing counts against it. What still weighs, however little
 *   in a large project, leaves it at 99: rounded up, it would say all is well
 *   beside the finding that says otherwise.
 *
 * The weights are a choice, not a measurement: the index is for comparing a
 * project with itself over time (did it improve?).
 */

import type { Finding, MaturityDimension } from '#core';
import { plural } from '#core';

/** Points per finding by severity. */
export const SEVERITY_WEIGHT: Readonly<Record<string, number>> = { critical: 10, high: 5, medium: 2, low: 0.5, info: 0 };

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

/** The lines of product code the index's scale is set for: a project this size or smaller is counted whole. */
export const HEALTH_SCALE_LINES = 20_000;

/** How many times the scale's size a project is, at least 1 (1 when its size was not recorded). */
export function sizeFactor(productLines: number | undefined): number {
  return Math.max(1, (productLines ?? 0) / HEALTH_SCALE_LINES);
}

/**
 * Whether two analyses' indexes are on one scale, so that their difference
 * says what the findings did. An analysis that did not record the size of its
 * code was scored at size 1; one that did, over its size. Two that both
 * recorded it are on one scale (the index is then a density, whatever the
 * size), and so are two at size 1. Takes each analysis's product lines.
 */
export function sameHealthScale(a: number | null | undefined, b: number | null | undefined): boolean {
  if (a !== null && a !== undefined && b !== null && b !== undefined) return true;
  return sizeFactor(a ?? undefined) === 1 && sizeFactor(b ?? undefined) === 1;
}

/** A score out of 100 from what counts against it, a power of e: whole, and 100 only when nothing does. */
const outOfHundred = (against: number, scale: number): number => (against > 0 ? Math.min(99, Math.round(100 * Math.exp(-against / scale))) : 100);

/** Score of one dimension from its finding count, over the project's size (its product lines; undefined when not recorded: size 1). Required, so no surface scores without it. */
export function dimensionScore(findings: number, productLines: number | undefined): number {
  return outOfHundred(findings, 10 * sizeFactor(productLines));
}

/** The overall index a sum of severity weights gives, over the project's size: the index's formula, in one place. */
export function healthOfWeight(weight: number, productLines: number | undefined): number {
  return outOfHundred(weight, 200 * sizeFactor(productLines));
}

/** Overall index and findings per dimension of a set of findings, over the project's size. */
export function scoreFindings(findings: readonly Pick<Finding, 'severity' | 'category'>[], productLines: number | undefined): { overall: number; counts: Record<string, number> } {
  let weight = 0;
  const counts: Record<string, number> = {};
  for (const f of findings) {
    weight += SEVERITY_WEIGHT[f.severity] ?? 0;
    const dim = CATEGORY_DIMENSION[f.category];
    if (dim) counts[dim] = (counts[dim] ?? 0) + 1;
  }
  return { overall: healthOfWeight(weight, productLines), counts };
}

/** One dimension of the index. Its score is null when none of its rules ran: not measured is not 100. */
export interface DimensionHealth {
  dimension: MaturityDimension;
  score: number | null;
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
  /** Lines of product code, when the analysis measured them. */
  productLines?: number;
}

/** The index of a set of findings, given what the analysis that found them checked. */
export function healthIndex(findings: readonly Pick<Finding, 'severity' | 'category'>[], coverage: HealthCoverage): HealthIndex {
  const { overall, counts } = scoreFindings(findings, coverage.productLines);
  return {
    overall,
    dimensions: HEALTH_DIMENSIONS.map((dimension) => {
      const n = counts[dimension] ?? 0;
      const rules = coverage.dimensions[dimension];
      const score = rules.run > 0 ? dimensionScore(n, coverage.productLines) : null;
      return { dimension, score, findings: n, rules: { run: rules.run, total: rules.total } };
    }),
    complete: coverage.complete,
  };
}

/** One sentence that says what the number is, for every surface that shows it. */
export const HEALTH_INDEX_EXPLANATION =
  'Health index: 100 × e^(−weight / (200 × size)), where each finding adds a weight by its severity (critical 10, high 5, medium 2, low 0.5; '
  + 'a weight goes into the formula, it is not points off the index) and size is the product code in units of 20,000 lines, at least 1: a large project is judged by how dense its findings are, not how many. 100 says that nothing weighs: what still does leaves it at 99 or less. '
  + 'The weights are a choice, not a measurement: use it to compare a project with itself over time. '
  + 'A dimension\'s score is 100 × e^(−findings / (10 × size)): it counts that dimension\'s findings whatever their severity, '
  + 'so it is a number of its own, not a part of the index, and the two are not on one scale.';

/** What size an analysis's index was divided over, in one sentence for every surface that states the formula. */
export function describeHealthSize(productLines: number | undefined): string {
  if (productLines === undefined) return 'This analysis did not record the size of its product code, so its size is 1.';
  const size = sizeFactor(productLines);
  const lines = plural(productLines, 'line');
  return `This project has ${lines} of product code, so its size is ${size === 1 ? '1' : size.toFixed(1)}.`;
}
