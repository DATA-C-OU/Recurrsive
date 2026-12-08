/**
 * @module @recurrsive/presentation
 *
 * Barrel export for the presentation package.
 *
 * @packageDocumentation
 */

// Reports: one report of an analysis, in every format
export { buildReport, generateReport, REPORT_FILE_TYPES, REPORT_FORMATS, REPORT_SECTIONS } from './reports/index.js';
export { BRIEF_ATTRIBUTION, debateLine, debateRoundLines, debateSummary, EXPLANATION_ATTRIBUTION, gateThresholdText, labelledStatements, problemStatements, readingLine, reasoningLines, verdictWords } from './reports/index.js';
export type { AnalysisReport, ReportBrief, ReportFormat, ReportInput, ReportOpportunity, ReportOptions, ReportSection } from './reports/index.js';
