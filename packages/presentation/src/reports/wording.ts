/**
 * @module @recurrsive/presentation/reports/wording
 *
 * The sentences a report says, once, for every format that shows text
 * (Markdown, HTML): the same analysis reads the same in both.
 */

import { plural } from '@recurrsive/core';
import type { AnalysisReport, ReportOpportunity } from './model.js';

/** "owner/repo · branch main · commit 0123456789 · analysed 2026-12-08T05:30:00.000Z" */
export function projectLine(report: AnalysisReport): string {
  const p = report.project;
  return [
    p.repository ?? p.name,
    p.branch ? `branch ${p.branch}` : null,
    p.commit ? `commit ${p.commit.slice(0, 10)}` : null,
    `analysed ${report.analyzed_at}`,
  ].filter((x): x is string => x !== null).join(' · ');
}

/** "Health index 78/100 (managed)", with "from the rules that ran" when not every dimension was measured. */
export function healthLine(report: AnalysisReport): string {
  return `Health index ${report.health.overall}/100 (${report.health.level})${report.health.complete ? '' : ', from the rules that ran'}`;
}

/** "5 validated, 1 rejected, 2 archived", or null when nothing is closed. */
export function closedLine(report: AnalysisReport): string | null {
  const c = report.opportunities.closed;
  const parts = [
    c.validated > 0 ? `${c.validated} validated` : null,
    c.rejected > 0 ? `${c.rejected} rejected` : null,
    c.archived > 0 ? `${c.archived} archived` : null,
  ].filter((x): x is string => x !== null);
  return parts.length > 0 ? parts.join(', ') : null;
}

/** The priority and what it is made of, with the opportunity's rank. */
export function priorityLine(o: ReportOpportunity): string {
  const r = o.ranking;
  return `Rank ${r.rank} of ${r.of}. Priority ${r.priority.toFixed(2)} = severity weight ${r.severity_weight} × confidence ${r.confidence} × (1 + log2 of ${plural(r.occurrences, 'occurrence')}) ÷ √${plural(r.effort_hours, 'effort hour')}.`;
}

/** "src/a.ts:12–14" */
export function locationText(l: ReportOpportunity['locations'][number]): string {
  if (l.start_line === null) return l.file;
  return l.end_line !== null && l.end_line !== l.start_line ? `${l.file}:${l.start_line}–${l.end_line}` : `${l.file}:${l.start_line}`;
}

/** The impact as the rules quantified it, or what would quantify it. */
export function impactLines(o: ReportOpportunity): string[] {
  const q = o.impact.quantification;
  const lines = [o.impact.summary];
  if (q?.status === 'quantified') {
    lines.push(`${q.metric}: ${q.low === q.high ? q.low : `${q.low}–${q.high}`} ${q.unit}${q.period ? ` per ${q.period}` : ''} (${q.formula})`);
  } else if (q?.status === 'not_quantified') {
    lines.push(q.missing_data.length > 0 ? `Not quantified: it needs ${q.missing_data.join(', ')}.` : 'Not quantified.');
  }
  return lines;
}

/** "XS · 1.75 hours · skills: typescript" */
export function effortLine(o: ReportOpportunity): string {
  return [
    o.effort.t_shirt.toUpperCase(),
    o.effort.hours !== null ? plural(o.effort.hours, 'hour') : 'hours not estimated',
    o.effort.skills.length > 0 ? `skills: ${o.effort.skills.join(', ')}` : null,
  ].filter((x): x is string => x !== null).join(' · ');
}

/** "The first 10 of 16 are shown in detail; the table lists every one." */
export function detailedLine(shown: number, open: number): string {
  return `The first ${shown} of ${open} are shown in detail; the table lists every one.`;
}

/** Locations listed in a text report before "and N more". */
export const LOCATIONS_SHOWN = 10;

/** Who wrote a brief or an explanation, and what it may not change. */
export const BRIEF_ATTRIBUTION = "Written by a language model from this analysis: the rule engine's numbers and the explanations read together. It changes no number or rank.";
export const EXPLANATION_ATTRIBUTION = 'Written by a language model from the evidence and the code at the locations it read. It changes no number, rank, effort or impact.';
