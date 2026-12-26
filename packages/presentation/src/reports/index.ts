/**
 * @module @recurrsive/presentation/reports
 *
 * One report of an analysis, in the format asked for. Every surface calls
 * {@link generateReport} with what it knows of the analysis
 * ({@link ReportInput}); Markdown, HTML and JSON render the one
 * {@link AnalysisReport} built from it, SARIF lists its open opportunities
 * for code scanning.
 *
 * @packageDocumentation
 */

import { exampleFor } from '@recurrsive/analyzers';
import { exportToSarif } from '@recurrsive/opportunities';
import { buildReport, codeSourceOf, type AnalysisReport, type ReportInput } from './model.js';
import { renderMarkdown } from './markdown.js';
import { renderHtml } from './html.js';
import type { ReportSection } from './sections.js';

export const REPORT_FORMATS = ['markdown', 'html', 'json', 'sarif'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/** How a report in each format is saved and served. */
export const REPORT_FILE_TYPES = {
  markdown: { extension: 'md', contentType: 'text/markdown; charset=utf-8' },
  html: { extension: 'html', contentType: 'text/html; charset=utf-8' },
  json: { extension: 'json', contentType: 'application/json; charset=utf-8' },
  sarif: { extension: 'sarif', contentType: 'application/sarif+json; charset=utf-8' },
} as const satisfies Record<ReportFormat, { extension: string; contentType: string }>;

export interface ReportOptions {
  /** Only these parts of the report (default: all). SARIF always lists the open opportunities. */
  sections?: readonly ReportSection[];
  /** Markdown and HTML: how many open opportunities to show in detail (default: all; the table lists every one). */
  limit?: number;
}

/** The parts of the report object a JSON rendering keeps for `sections`. */
function jsonOf(report: AnalysisReport, sections?: readonly ReportSection[]): Partial<AnalysisReport> {
  if (!sections) return report;
  const { health, gate, findings, opportunities, brief, coverage, ...head } = report;
  return {
    ...head,
    ...(sections.includes('health') ? { coverage, health } : {}),
    ...(sections.includes('gate') ? { coverage, gate } : {}),
    ...(sections.includes('findings') ? { coverage, findings } : {}),
    ...(sections.includes('opportunities') ? { opportunities, brief } : {}),
  };
}

/** The report of an analysis in `format`. Deterministic: the same input gives the same text. */
export function generateReport(input: ReportInput, format: ReportFormat, options: ReportOptions = {}): string {
  if (format === 'sarif') {
    // The one SARIF implementation: open opportunities, in rank order
    const report = buildReport(input);
    const byId = new Map(input.opportunities.map((o) => [o.id, o]));
    return exportToSarif(report.opportunities.open.map((o) => byId.get(o.id)!), { ...codeSourceOf(input), branch: input.project.branch, exampleFor });
  }
  const report = buildReport(input);
  switch (format) {
    case 'markdown':
      return renderMarkdown(report, options.sections, options.limit);
    case 'html':
      return renderHtml(report, options.sections, options.limit);
    case 'json':
      return `${JSON.stringify(jsonOf(report, options.sections), null, 2)}\n`;
    default: {
      const unsupported: never = format;
      throw new Error(`Unsupported report format: ${String(unsupported)}`);
    }
  }
}

export { buildReport } from './model.js';
export type { AnalysisReport, ReportBrief, ReportInput, ReportOpportunity } from './model.js';
export { REPORT_SECTIONS, type ReportSection } from './sections.js';
export { BRIEF_ATTRIBUTION, debateLine, debateRoundLines, debateSummary, EXPLANATION_ATTRIBUTION, gateThresholdText, labelledStatements, problemStatements, readingLine, reasoningLines, verdictWords } from './wording.js';
