/**
 * @module engine
 *
 * The single analysis pipeline: inventory → AST fact extraction → typed
 * {@link ProjectFacts}. Shared by the CLI, MCP server and API server.
 */

export { Checkout, sourceExcerpt } from './checkout.js';
export { extractFacts, isCheckedCode } from './facts.js';
export { FileFactCache, userFactCacheFile } from './fact-cache.js';
export { userConfigDir } from './user-places.js';
export { putInPlace } from './put-in-place.js';
export { extractorVersion, engineVersion, standingVersion } from './code-version.js';
export type { FactCache } from './fact-cache.js';
export type { ExtractOptions } from './facts.js';
export { commitsHere, git, gitLine, repositoryHere } from './git.js';
export { inventory, languageOf, roleOf, gitHead, MAX_PARSE_BYTES, PARSED_LANGUAGES } from './inventory.js';
export { readHistory, historyOf, parseLog, versionsToFetch, FETCH_VERSIONS, type HistoryOptions } from './history.js';
export type { InventoryEntry } from './inventory.js';
export { extractTypeScript } from './extract/typescript.js';
export { packageNameOf } from './extract/frameworks.js';
export { extractPython } from './extract/python.js';
export { scanSecrets } from './extract/secrets.js';
export { analyzeProject, InMemoryGraph, ranInFull, reconcileScopeOf, suppressedCounts } from './pipeline.js';
export type { AnalyzeOptions, AnalysisRun, PipelineStage } from './pipeline.js';
export { factsToGraph, entityId } from './graph.js';
export type { GraphData } from './graph.js';
export {
  scoreFindings, healthIndex, healthOfWeight, dimensionScore, sizeFactor, sameHealthScale, describeHealthSize,
  HEALTH_DIMENSIONS, CATEGORY_DIMENSION, SEVERITY_WEIGHT, HEALTH_INDEX_EXPLANATION,
} from './health.js';
export type { DimensionHealth, HealthCoverage, HealthIndex } from './health.js';
export { FINDINGS_FILTERS, findingsCounted, findingsWhere, placesIn, rulesFound } from './findings.js';
export type { FindingsFilter, RuleFound } from './findings.js';
export { COVERAGE_NOT_RECORDED, coverageOf, coverageReport, describeCoverage, describeNotAsked, describeUnreadable, evidenceGaps, partialGaps, fullCoverage, isConclusive, namedRules, storedCoverage, unreadCode } from './coverage.js';
export type { AnalysisCoverage, CoverageReport, EvidenceCoverageSkip } from './coverage.js';
export { describeLookup, lookupVulnerabilities, osvSource, privateModules, privateScopes, withoutDuplicates } from './vulnerabilities.js';
export type { AdvisorySource } from './vulnerabilities.js';
export { DEFAULT_GATE, describeGateRules, describeGateVerdict, evaluateGate, reaches, withFailOn } from './gate.js';
export { byNeed, foundByRule, projectInbox, standingOf } from './inbox.js';
export type { ProjectInbox, ProjectStanding, FoundByRule, FoundState } from './inbox.js';
export { analyzeChange, changeLine, headDescription, isAskedOfAChange, leadsNowhereLine, movedText, notJudgedLine, sidesKeptIn, toCheckYourself } from './change.js';
export type { ChangeOptions, ChangeReport, FindingChange, ImportOfNothing, SideAnalysis } from './change.js';
export type { GateInput } from './gate.js';
export { PROJECT_CONFIG_FILES, asksForVulnerabilities, configProblems, decideVulnerabilityLookup, vulnerabilityChoice, gateRulesOf, projectConfigFileAt, projectConfigOf, readProjectConfigData, selectAnalyzers } from './project-config.js';
export {
  parsePrometheusText, seriesKey, summarizeMetrics, readProductionMetrics, productionEstimators, describeSource, MAX_KEPT_SERIES,
} from './runtime.js';
export type { MetricSeries, ParsedMetrics, ProductionAlert, ProductionSignals, ReadMetricsOptions } from './runtime.js';
export { atCommit } from './at-commit.js';
export { ImpossibleEdit, isFoundAt, proveFix, whereTheyMeet, withEdits } from './proof.js';
export type { AtCommit, LineEdit, Proof } from './proof.js';
export { applySuppressions, extractInlineSuppressions, parseIgnoreFile, IGNORE_FILE } from './suppressions.js';
export type { SuppressedLocation, SuppressionResult } from './suppressions.js';
export {
  graphFileIn, keepCodeIn, keepOpportunities, keepResultsOutOfGit, keepRun, loadOpportunityManager, outputDirectoryOf, readAnalysisSummary, readFindings, readRunHistory,
  readStoredAnalysis, readStoredCode, runRecordOf, stampOf, suppressionsSaid,
} from './project-folder.js';
export type { AnalysisSummaryFile, FinishedRun, ProductionNote, RunRecord, StoredAnalysis, SuppressionsSaid } from './project-folder.js';
