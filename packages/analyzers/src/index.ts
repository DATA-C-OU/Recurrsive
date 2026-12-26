/**
 * @module @recurrsive/analyzers
 *
 * The rules of Recurrsive and the analyzers that run them: each analyzer
 * implements the core {@link Analyzer} interface over the typed facts of a
 * project and produces {@link Finding}s. The engine's pipeline
 * (`analyzeProject`) is what runs them.
 *
 * @packageDocumentation
 */

// ─── Built-in Analyzers (rules over typed project facts) ─────────────────────

export {
  RuleAnalyzer,
  FactIndex,
  viewsOf,
  hitToFinding,
  precisionBasis,
  perFile,
  fileLoc,
  wholeFile,
  dependencyLoc,
  isOptIn,
  languagesRead,
  notAskedFor,
  partialEvidence,
  needsOf,
  codeRead,
  unreadByLanguage,
  unknownKinds,
  importCycles,
  cycleLocations,
  createRuleAnalyzers,
  allRules,
  replacementOf,
  unknownRules,
  standingRules,
  ANALYZER_DEFINITIONS,
  type CodeReader,
  type Rule,
  type RuleHit,
  type NotAssessed,
  type EvidenceNeedId,
  type RepositoryFacts,
  type CodeRead,
} from './rules/index.js';

// ─── What each rule finds, shown ─────────────────────────────────────────────

export { examplesOf, exampleFor } from './examples/index.js';

// ─── What a request passes through before its handler, asked in three answers ──

export { bodiesChecked, bodyChecked, passes, type Answer } from './rules/passes.js';

// ─── Factory ──────────────────────────────────────────────────────────────────

export { createDefaultAnalyzers } from './create-defaults.js';
