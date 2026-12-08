/**
 * @module @recurrsive/analyzers
 *
 * Analysis plugins for the Recurrsive engineering intelligence platform.
 *
 * This package provides a suite of analyzers that inspect the
 * knowledge graph to detect architecture, AI, performance, cost,
 * reliability, security, data, documentation, UX, and product
 * issues. Each analyzer implements the core {@link Analyzer}
 * interface and produces raw {@link Finding} objects.
 *
 * @packageDocumentation
 */

// ─── Base Infrastructure ──────────────────────────────────────────────────────

export { AnalyzerRegistry } from './base/index.js';
export { AnalyzerRunner, type AnalysisResult, type RunOptions } from './base/index.js';
export {
  createFinding,
  createEvidence,
  locationFromEntity,
  type CreateFindingOptions,
  type CreateEvidenceOptions,
} from './base/index.js';

// ─── Built-in Analyzers (rules over typed project facts) ─────────────────────

export {
  RuleAnalyzer,
  FactIndex,
  hitToFinding,
  perFile,
  fileLoc,
  wholeFile,
  dependencyLoc,
  importCycles,
  cycleLocations,
  createRuleAnalyzers,
  allRules,
  ANALYZER_DEFINITIONS,
  type Rule,
  type RuleHit,
} from './rules/index.js';

// ─── Factory ──────────────────────────────────────────────────────────────────

export { createDefaultAnalyzers } from './create-defaults.js';
