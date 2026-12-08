/**
 * @module @recurrsive/presentation/reports/markdown
 *
 * A report of an analysis as Markdown, for a pull request, an issue or a
 * file in the repository. It says what the HTML report says, in the same
 * words (`wording.ts`).
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import { describeGateRules, describeGateVerdict } from '@recurrsive/engine';
import type { AnalysisReport, ReportOpportunity } from './model.js';
import {
  BRIEF_ATTRIBUTION, closedLine, debateLine, detailedLine, effortLine, EXPLANATION_ATTRIBUTION, gateThresholdText, healthLine, impactLines, locationText,
  labelledStatements, LOCATIONS_SHOWN, priorityLine, projectLine, readingLine,
} from './wording.js';
import type { ReportSection } from './sections.js';

/** A table cell: one line, pipes escaped. */
function cell(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

function health(report: AnalysisReport): string[] {
  const lines = ['## Health', '', `**${healthLine(report)}.** ${report.coverage.summary}`, '', `_${report.health.formula}_`, ''];
  lines.push('| Dimension | Score | Level | Findings | Rules run |', '|---|---|---|---|---|');
  for (const d of report.health.dimensions) {
    lines.push(d.score === null
      ? `| ${d.dimension} | not measured | — | — | 0 of ${d.rules.total} |`
      : `| ${d.dimension} | ${d.score} | ${d.level} | ${d.findings} | ${d.rules.run} of ${d.rules.total} |`);
  }
  lines.push('');
  return lines;
}

function gate(report: AnalysisReport): string[] {
  const g = report.gate;
  const lines = ['## Gate', '', `**${describeGateVerdict(g)}** ${describeGateRules(g.in_force)}`, ''];
  for (const note of g.notes) lines.push(note, '');
  if (g.failing.length + g.warnings.length > 0) {
    lines.push('| Verdict | Opportunity | Severity | Judged at |', '|---|---|---|---|');
    for (const h of g.failing) lines.push(`| fails | ${cell(h.title)} | ${h.severity} | ${gateThresholdText(h)} |`);
    for (const h of g.warnings) lines.push(`| warns | ${cell(h.title)} | ${h.severity} | ${gateThresholdText(h)} |`);
    lines.push('');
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

function opportunity(o: ReportOpportunity): string[] {
  const lines = [
    `### ${o.ranking.rank}. ${o.title}`,
    '',
    `\`${o.severity}\` · ${o.type} · ${o.category} · confidence ${Math.round(o.confidence * 100)}% · ${o.status.replace(/_/g, ' ')} · \`${o.id}\``,
    '',
    `**Priority:** ${priorityLine(o)}`,
    '',
    ...labelledStatements('Problem', o.problem),
    '',
    `**Recommendation:** ${o.recommendation}`,
    '',
  ];
  if (o.locations.length > 0) {
    lines.push(`**Where** (${plural(o.locations.length, 'location')}):`, '');
    for (const l of o.locations.slice(0, LOCATIONS_SHOWN)) lines.push(`- \`${locationText(l)}\``);
    if (o.locations.length > LOCATIONS_SHOWN) lines.push(`- and ${o.locations.length - LOCATIONS_SHOWN} more`);
    lines.push('');
  }
  const [summary, ...detail] = impactLines(o);
  lines.push(`**Impact:** ${summary}`, ...detail.map((d) => `${d}`), '');
  lines.push(`**Effort:** ${effortLine(o)}`, '');
  if (o.evidence.length > 0) {
    lines.push('**Evidence:**', '');
    for (const e of o.evidence) lines.push(`- _${e.type}_: ${e.description}`, ...(e.commits ?? []).map((c) => `  - \`${c}\``));
    lines.push('');
  }
  if (o.validation.length > 0) {
    lines.push('**Done when:**', '');
    for (const c of o.validation) lines.push(`- [ ] ${c}`);
    lines.push('');
  }
  const e = o.explanation;
  if (e) {
    lines.push(`**Explanation** _(${EXPLANATION_ATTRIBUTION} Model: ${e.model}.)_`, '', `> ${e.summary}`, '');
    if (e.findings.length > 0) {
      lines.push(`Findings checked (${e.findings.length} of ${plural(o.locations.length, 'location')}, those whose code the model read):`, '');
      for (const f of e.findings) {
        const debate = debateLine(f);
        lines.push(`- ${readingLine(f)}${debate ? ` _${debate}_` : ''}`);
      }
      lines.push('');
    }
    lines.push(`Priority here: ${e.priority}`, '', `Effort here: ${e.effort}`, '');
    if (e.steps.length > 0) {
      e.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
      lines.push('');
    }
    if (e.caveats.length > 0) {
      lines.push('Caveats:', '');
      for (const c of e.caveats) lines.push(`- ${c}`);
      lines.push('');
    }
  }
  return lines;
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
  for (const o of detailed) lines.push(...opportunity(o), '---', '');
  return lines;
}

/** The report as Markdown; `sections` limits it to some of its parts (default: all), `limit` the opportunities shown in detail. */
export function renderMarkdown(report: AnalysisReport, sections?: readonly ReportSection[], limit?: number): string {
  const wants = (s: ReportSection) => !sections || sections.includes(s);
  const lines = [`# ${report.title}`, '', projectLine(report), ''];
  if (wants('health')) lines.push(...health(report));
  if (wants('gate')) lines.push(...gate(report));
  if (wants('findings')) lines.push(...findings(report));
  if (wants('opportunities')) lines.push(...brief(report), ...opportunities(report, limit));
  return `${lines.join('\n').trimEnd()}\n`;
}
