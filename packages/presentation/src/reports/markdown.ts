/**
 * @module presentation/reports/markdown
 *
 * A report of an analysis as Markdown, for a pull request, an issue or a
 * file in the repository. It says what the HTML report says, in the same
 * words (`wording.ts`).
 *
 * @packageDocumentation
 */

import { appendAll, OPPORTUNITY_KINDS, placeCount, placeName, plural, counted } from '#core';
import { describeGateRules, describeGateVerdict } from '#engine';
import { caseLines, stepLines } from '../cases.js';
import type { AnalysisReport, ReportOpportunity } from './model.js';
import {
  BRIEF_ATTRIBUTION, closedLine, debateLine, detailedLine, effortLine, EXPLANATION_ATTRIBUTION, GATE_HELD_SAYS, gateThresholdText, healthLine, impactLines,
  labelledStatements, LOCATIONS_SHOWN, priorityLine, projectLine, readingLine,
} from './wording.js';
import type { ReportSection } from './sections.js';

/** A table cell: one line, pipes escaped. */
function cell(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

function health(report: AnalysisReport): string[] {
  const lines = ['## Health', '', `**${healthLine(report)}.** ${report.coverage.summary}`, '', `_${report.health.formula} ${report.health.size_description}_`, ''];
  lines.push('| Dimension | Score | Findings | Rules run |', '|---|---|---|---|');
  for (const d of report.health.dimensions) {
    lines.push(d.score === null
      ? `| ${d.dimension} | not measured | — | 0 of ${d.rules.total} |`
      : `| ${d.dimension} | ${d.score} | ${d.findings} | ${counted(d.rules.run)} of ${counted(d.rules.total)} |`);
  }
  lines.push('');
  return lines;
}

function gate(report: AnalysisReport): string[] {
  const g = report.gate;
  const lines = ['## Gate', '', `**${describeGateVerdict(g)}** ${describeGateRules(g.in_force)}`, ''];
  for (const note of g.notes) lines.push(note, '');
  if (g.failing.length + g.held.length + g.warnings.length > 0) {
    lines.push('| Verdict | Opportunity | Severity | Judged at |', '|---|---|---|---|');
    for (const h of g.failing) lines.push(`| fails | ${cell(h.title)} | ${h.severity} | ${gateThresholdText(h)} |`);
    for (const h of g.held) lines.push(`| held | ${cell(h.title)} | ${h.severity} | ${gateThresholdText(h)} |`);
    for (const h of g.warnings) lines.push(`| warns | ${cell(h.title)} | ${h.severity} | ${gateThresholdText(h)} |`);
    lines.push('');
    if (g.held.length > 0) lines.push(GATE_HELD_SAYS, '');
  }
  return lines;
}

function findings(report: AnalysisReport): string[] {
  const f = report.findings;
  const lines = ['## Findings', ''];
  if (f.total === 0) {
    lines.push(report.coverage.complete ? 'None: every rule ran and none matched.' : 'None from the rules that ran.', '');
    return lines;
  }
  const bySeverity = Object.entries(f.by_severity).filter(([, n]) => n > 0).map(([s, n]) => `${s} ${n}`).join(' · ');
  lines.push(`**${plural(f.total, 'finding')}**: ${bySeverity}`, '', '| Category | Findings |', '|---|---|');
  for (const [category, n] of Object.entries(f.by_category)) lines.push(`| ${category} | ${n} |`);
  lines.push('');
  return lines;
}

function brief(report: AnalysisReport): string[] {
  const b = report.brief;
  if (!b) return [];
  const lines = ['## Brief', '', `_${BRIEF_ATTRIBUTION} Model: ${b.model}, ${b.generated_at}._`, '', b.summary, '', '**Start with:**', ''];
  b.start_with.forEach((i, n) => lines.push(`${n + 1}. ${i.title}: ${i.why}`));
  lines.push('');
  if (b.likely_noise.length > 0) {
    lines.push('**Probably noise here:**', '');
    for (const i of b.likely_noise) lines.push(`- ${i.title}: ${i.why}`);
    lines.push('');
  }
  lines.push(`**Health index:** ${b.health}`, '');
  return lines;
}

/** A heading over its lines, with a blank line after; nothing when there are none. */
function block(heading: string, items: readonly string[]): string[] {
  return items.length > 0 ? [heading, '', ...items, ''] : [];
}

/** Where it is: the first locations, and how many more. */
function whereLines(o: ReportOpportunity): string[] {
  const more = o.locations.length - LOCATIONS_SHOWN;
  return block(`**Where** (${plural(o.locations.length, 'location')}):`, [
    ...o.locations.slice(0, LOCATIONS_SHOWN).map((l) => `- \`${placeName(l)}\``),
    ...(more > 0 ? [`- and ${counted(more)} more`] : []),
  ]);
}

/** The model's reading of it, when one was written: what it checked, the priority and effort here, the steps and caveats. */
function explanationLines(o: ReportOpportunity): string[] {
  const e = o.explanation;
  if (!e) return [];
  return [
    `**Explanation** _(${EXPLANATION_ATTRIBUTION} Model: ${e.model}.)_`, '', `> ${e.summary}`, '',
    ...block(
      `Findings checked (${counted(e.findings.length)} of ${plural(o.locations.length, 'location')}, those whose code the model read):`,
      e.findings.map((f) => {
        const debate = debateLine(f);
        return `- ${readingLine(f)}${debate ? ` _${debate}_` : ''}`;
      }),
    ),
    `Priority here: ${e.priority}`, '', `Effort here: ${e.effort}`, '',
    ...(e.steps.length > 0 ? [...e.steps.map((step, i) => `${i + 1}. ${step}`), ''] : []),
    ...block('Caveats:', e.caveats.map((c) => `- ${c}`)),
  ];
}

function opportunity(o: ReportOpportunity): string[] {
  const [summary, ...detail] = impactLines(o);
  return [
    `### ${o.ranking.rank}. ${o.title}`,
    '',
    `\`${o.severity}\` · ${OPPORTUNITY_KINDS[o.type].one} · ${o.category} · confidence ${Math.round(o.confidence * 100)}% · ${o.status.replace(/_/g, ' ')} · \`${o.id}\``,
    '',
    `**Priority:** ${priorityLine(o)}`,
    '',
    ...block('**Start here**', stepLines(o)),
    // With its cases, what is wrong is said beside the code; without them (nothing found now), as it was stated
    ...(o.cases.length > 0 ? [`**What is wrong**${o.case_count > o.cases.length ? ` (${counted(o.cases.length)} of ${counted(o.case_count)})` : ''}`, '', ...caseLines(o)] : [...labelledStatements('Problem', o.problem), '']),
    `**Recommendation:** ${o.recommendation}`,
    '',
    ...(o.locations.length > o.cases.reduce((n, c) => n + placeCount(c.locations), 0) ? whereLines(o) : []),
    `**Impact:** ${summary}`, ...detail, '',
    `**Effort:** ${effortLine(o)}`, '',
    ...block('**Evidence:**', o.cases.length > 0 ? [] : o.evidence.flatMap((e) => [`- _${e.type}_: ${e.description}`, ...(e.commits ?? []).map((c) => `  - \`${c}\``)])),
    ...block('**Done when:**', o.validation.map((c) => `- [ ] ${c}`)),
    ...explanationLines(o),
  ];
}

function opportunities(report: AnalysisReport, limit?: number): string[] {
  const open = report.opportunities.open;
  const closed = closedLine(report);
  const lines = [`## Open opportunities (${open.length})`, ''];
  if (closed) lines.push(`Closed, not listed: ${closed}.`, '');
  if (open.length === 0) {
    lines.push('None open.', '');
    return lines;
  }
  lines.push('| Rank | Opportunity | Severity | Priority | Where |', '|---|---|---|---|---|');
  for (const o of open) {
    lines.push(`| ${o.ranking.rank} | ${cell(o.title)} | ${o.severity} | ${o.ranking.priority.toFixed(2)} | ${plural(o.locations.length, 'location')} |`);
  }
  lines.push('');
  const detailed = limit === undefined ? open : open.slice(0, limit);
  if (detailed.length < open.length) lines.push(detailedLine(detailed.length, open.length), '');
  for (const o of detailed) {
    appendAll(lines, opportunity(o));
    lines.push('---', '');
  }
  return lines;
}

/** The report as Markdown; `sections` limits it to some of its parts (default: all), `limit` the opportunities shown in detail. */
export function renderMarkdown(report: AnalysisReport, sections?: readonly ReportSection[], limit?: number): string {
  const wants = (s: ReportSection) => !sections || sections.includes(s);
  const lines = [`# ${report.title}`, '', projectLine(report), ''];
  if (wants('health')) appendAll(lines, health(report));
  if (wants('gate')) appendAll(lines, gate(report));
  if (wants('findings')) appendAll(lines, findings(report));
  if (wants('opportunities')) {
    appendAll(lines, brief(report));
    appendAll(lines, opportunities(report, limit));
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
