/**
 * @module presentation
 *
 * Barrel export for the presentation package.
 *
 * @packageDocumentation
 */

// An opportunity's cases, with their code, as Markdown
export { caseLines, stepLines } from './cases.js';

// What a change does, as Markdown
export { changeMarkdown } from './change.js';
// and beside its lines, as each pipeline takes it
export { asCodeQuality, asLoggingCommand, asWorkflowCommand, commandsNothing, remarksOf } from './annotations.js';
export type { Remark } from './annotations.js';

// An opportunity handed to a coding agent
export { FIX_CONDUCT, fixPrompt } from './fix-prompt.js';

// Reports: one report of an analysis, in every format
export { buildReport, generateReport, REPORT_FILE_TYPES, REPORT_FORMATS, REPORT_SECTIONS } from './reports/index.js';
export { BRIEF_ATTRIBUTION, debateLine, debateRoundLines, debateSummary, EXPLANATION_ATTRIBUTION, GATE_HELD_SAYS, gateThresholdText, labelledStatements, problemStatements, readingLine, reasoningLines, verdictWords } from './reports/index.js';
export type { AnalysisReport, ReportBrief, ReportFormat, ReportInput, ReportOpportunity, ReportOptions, ReportSection } from './reports/index.js';

// A page written as one file, which loads nothing
export { esc, htmlTable, inline, pageStyle, standalonePage } from './page.js';
