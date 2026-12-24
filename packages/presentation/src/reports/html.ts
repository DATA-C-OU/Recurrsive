/**
 * @module @recurrsive/presentation/reports/html
 *
 * A report of an analysis as one self-contained HTML page (embedded CSS,
 * inline SVG, nothing loaded from elsewhere). It says what the Markdown
 * report says, in the same words (`wording.ts`). Every value from the
 * analysis is escaped: titles, paths and explanations come from the
 * repository and from a model.
 *
 * @packageDocumentation
 */

import { appendAll, evidenceLines, inlinePieces, OPPORTUNITY_KINDS, placeCount, placeName, placeShown, plural, pointsAt, type PlaceWithCode } from '@recurrsive/core';
import { describeGateRules, describeGateVerdict } from '@recurrsive/engine';
import type { AnalysisReport, ReportOpportunity } from './model.js';
import {
  BRIEF_ATTRIBUTION, closedLine, debateLine, detailedLine, effortLine, EXPLANATION_ATTRIBUTION, gateThresholdText, healthLine, impactLines,
  LOCATIONS_SHOWN, priorityLine, problemStatements, projectLine, verdictWords,
} from './wording.js';
import type { ReportSection } from './sections.js';
import { REPORT_MARK, REPORT_THEME } from './theme.js';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** Escaped text in which what stands between backticks is code. */
const inline = (text: string): string => inlinePieces(text).map((piece) => (piece.code ? `<code>${esc(piece.text)}</code>` : esc(piece.text))).join('');

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
const SEVERITY_CLASS = new Set<string>(SEVERITIES);

function gauge(score: number): string {
  const radius = 80;
  const circumference = 2 * Math.PI * radius;
  const shown = Math.max(0, Math.min(100, score));
  return `<svg width="180" height="180" viewBox="0 0 200 200" role="img" aria-label="Health index ${shown} of 100">
<circle cx="100" cy="100" r="${radius}" fill="none" stroke="var(--rc-fill)" stroke-width="12"/>
<circle cx="100" cy="100" r="${radius}" fill="none" stroke="var(--rc-brand)" stroke-width="12" stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${(circumference - (shown / 100) * circumference).toFixed(2)}" stroke-linecap="round" transform="rotate(-90 100 100)"/>
<text x="100" y="98" text-anchor="middle" fill="var(--rc-text-primary)" font-size="40" font-weight="bold">${shown}</text>
<text x="100" y="124" text-anchor="middle" fill="var(--rc-text-secondary)" font-size="15">/ 100</text>
</svg>`;
}

const CSS = `
${REPORT_THEME}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; background: var(--rc-bg-canvas); color: var(--rc-text-primary); line-height: 1.55; padding: 2.5rem 2rem; }
main { max-width: 1000px; margin: 0 auto; }
h1 { font-size: 1.6rem; line-height: 1.25; letter-spacing: -0.015em; }
h2 { font-size: 1.2rem; margin: 2.5rem 0 0.9rem; }
h3 { font-size: 1.05rem; margin-bottom: 0.4rem; }
p, ul, ol { margin-bottom: 0.6rem; }
p, li, h1, h3 { overflow-wrap: anywhere; } /* paths and names from the repository are long words */
ul, ol { padding-left: 1.4rem; }
code { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.85em; background: var(--rc-fill); padding: 1px 5px; border-radius: 4px; overflow-wrap: anywhere; }
.subtitle, .muted { color: var(--rc-text-secondary); font-size: 0.9rem; }
.health { display: flex; align-items: center; gap: 2rem; flex-wrap: wrap; margin-bottom: 1rem; }
.health > div { flex: 1 1 18rem; min-width: 0; }
.card { background: var(--rc-bg-surface); border: 1px solid var(--rc-border-subtle); border-radius: 10px; padding: 1.25rem; margin-bottom: 1rem; }
.scroll { overflow-x: auto; margin-bottom: 1rem; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 0.5rem 0.8rem 0.5rem 0; text-align: left; border-bottom: 1px solid var(--rc-border-subtle); vertical-align: top; }
th { color: var(--rc-text-secondary); font-size: 0.85rem; font-weight: 500; }
.badge { font-size: 0.85rem; font-weight: 600; white-space: nowrap; }
.badge::before { content: ''; display: inline-block; width: 0.5rem; height: 0.5rem; margin-right: 0.35rem; border-radius: 50%; background: currentColor; }
${SEVERITIES.map((s) => `.sev-${s} { color: var(--rc-severity-${s}); }`).join('\n')}
.meta { color: var(--rc-text-secondary); font-size: 0.85rem; margin-bottom: 0.6rem; }
.label { font-weight: 600; }
.case { margin: 0 0 1rem; }
a { color: var(--rc-brand); }
.code { background: var(--rc-code-bg); border: 1px solid var(--rc-border); border-radius: 8px; padding: 0.5rem 0; margin-bottom: 0.8rem; overflow-x: auto; font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.8rem; line-height: 1.55; }
.code span { display: block; width: max-content; min-width: 100%; padding-right: 1rem; border-left: 2px solid transparent; }
.code .marked { border-left-color: var(--rc-code-mark); background: color-mix(in oklab, var(--rc-code-mark) 10%, transparent); }
.code .gap { color: var(--rc-text-secondary); padding-left: 1rem; }
.code i { display: inline-block; width: 3.5rem; padding-right: 0.9rem; text-align: right; font-style: normal; color: var(--rc-text-tertiary); user-select: none; }
.by-model { border-left: 2px solid var(--rc-border); padding-left: 0.9rem; margin-top: 0.8rem; }
.attribution { color: var(--rc-text-secondary); font-size: 0.85rem; }
@media (max-width: 640px) { body { padding: 1.25rem 1rem; } h1 { font-size: 1.35rem; } }
@media print { body { padding: 0; } .card, .code { break-inside: avoid; } }
`;

function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  return `<div class="scroll"><table><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function health(report: AnalysisReport): string {
  const rows = report.health.dimensions.map((d) => d.score === null
    ? [esc(d.dimension), '<span class="muted">not measured</span>', '—', `0 of ${d.rules.total}`]
    : [esc(d.dimension), String(d.score), String(d.findings), `${d.rules.run} of ${d.rules.total}`]);
  return `<h2>Health</h2>
<div class="health">${gauge(report.health.overall)}<div><p class="label">${esc(healthLine(report))}.</p><p>${esc(report.coverage.summary)}</p><p class="muted">${esc(report.health.formula)} ${esc(report.health.size_description)}</p></div></div>
${table(['Dimension', 'Score', 'Findings', 'Rules run'], rows)}`;
}

function gate(report: AnalysisReport): string {
  const g = report.gate;
  const rows = [
    ...g.failing.map((h) => ['fails', esc(h.title), esc(h.severity), esc(gateThresholdText(h))]),
    ...g.warnings.map((h) => ['warns', esc(h.title), esc(h.severity), esc(gateThresholdText(h))]),
  ];
  return `<h2>Gate</h2>
<p><span class="label">${esc(describeGateVerdict(g))}</span> ${esc(describeGateRules(g.in_force))}</p>
${g.notes.map((n) => `<p class="muted">${esc(n)}</p>`).join('\n')}
${rows.length > 0 ? table(['Verdict', 'Opportunity', 'Severity', 'Judged at'], rows) : ''}`;
}

function findings(report: AnalysisReport): string {
  const f = report.findings;
  if (f.total === 0) return `<h2>Findings</h2><p>${report.coverage.complete ? 'None: every rule ran and none matched.' : 'None from the rules that ran.'}</p>`;
  const bySeverity = Object.entries(f.by_severity).filter(([, n]) => n > 0).map(([s, n]) => `${esc(s)} ${n}`).join(' · ');
  return `<h2>Findings</h2><p><span class="label">${esc(plural(f.total, 'finding'))}</span>: ${bySeverity}</p>
${table(['Category', 'Findings'], Object.entries(f.by_category).map(([c, n]) => [esc(c), String(n)]))}`;
}

function brief(report: AnalysisReport): string {
  const b = report.brief;
  if (!b) return '';
  const item = (i: { title: string; why: string }) => `<li><span class="label">${esc(i.title)}</span>: ${esc(i.why)}</li>`;
  return `<h2>Brief</h2><div class="card"><p class="attribution">${esc(BRIEF_ATTRIBUTION)} Model: ${esc(b.model)}, ${esc(b.generated_at)}.</p>
<p>${esc(b.summary)}</p><p class="label">Start with</p><ol>${b.start_with.map(item).join('')}</ol>
${b.likely_noise.length > 0 ? `<p class="label">Probably noise here</p><ul>${b.likely_noise.map(item).join('')}</ul>` : ''}
<p><span class="label">Health index:</span> ${esc(b.health)}</p></div>`;
}

/** The problem: beside its label when it is one statement, a list under the label when it is several. */
function problemHtml(problem: string): string[] {
  const statements = problemStatements(problem);
  if (statements.length <= 1) return [`<p><span class="label">Problem:</span> ${inline(statements[0] ?? '')}</p>`];
  return ['<p><span class="label">Problem:</span></p>', `<ul>${statements.map((s) => `<li>${inline(s)}</li>`).join('')}</ul>`];
}

/** A place, leading to it on the repository's host when its address is known, with its code: the lines it points at marked. */
function placeHtml(place: PlaceWithCode): string {
  const { name: named, note } = placeShown(place);
  const name = place.about?.kind === 'project' ? esc(named) : `<code>${esc(named)}</code>`;
  // The address was built from the repository's own (`sourceUrl`): https or http, never a script
  const linked = place.url ? `<a href="${esc(place.url)}">${name}</a>` : name;
  if (!place.code) return `<p>${linked}${note ? ` (${esc(note)})` : ''}</p>`;
  const { lines, gap } = place.code;
  const rows = lines.map((l) => `${gap && l.n === gap.to + 1 ? `<span class="gap">lines ${gap.from}–${gap.to} not shown</span>` : ''}<span${pointsAt(place, l.n) ? ' class="marked"' : ''}><i>${l.n}</i>${esc(l.text)}\n</span>`);
  return `<p>${linked}</p><pre class="code" tabindex="0" role="region" aria-label="Code at ${esc(placeName(place))}">${rows.join('')}</pre>`;
}

/** What is wrong, case by case, with the code of each. */
function casesHtml(o: ReportOpportunity): string[] {
  const more = o.case_count > o.cases.length ? ` (${o.cases.length} of ${o.case_count})` : '';
  return [
    `<p class="label">What is wrong${esc(more)}</p>`,
    ...(o.code_note ? [`<p class="muted">${inline(o.code_note)}</p>`] : []),
    ...o.cases.map((c) => `<div class="case"><p>${inline(c.statement)}</p>${c.locations.slice(0, LOCATIONS_SHOWN).map(placeHtml).join('')}${c.evidence.map((e) => {
      const [description = e.description, ...rest] = evidenceLines(e);
      return `<p>${esc(description)}</p>${rest.length > 0 ? `<ul>${rest.map((line) => `<li><code>${esc(line)}</code></li>`).join('')}</ul>` : ''}`;
    }).join('')}</div>`),
  ];
}

function opportunity(o: ReportOpportunity): string {
  const severity = SEVERITY_CLASS.has(o.severity) ? o.severity : 'info';
  const parts = [
    `<article class="card" id="o-${esc(o.id)}">`,
    `<h3>${o.ranking.rank}. ${esc(o.title)}</h3>`,
    `<p class="meta"><span class="badge sev-${severity}">${esc(o.severity)}</span> ${esc(OPPORTUNITY_KINDS[o.type].one)} · ${esc(o.category)} · confidence ${Math.round(o.confidence * 100)}% · ${esc(o.status.replace(/_/g, ' '))} · <code>${esc(o.id)}</code></p>`,
    `<p><span class="label">Priority:</span> ${esc(priorityLine(o))}</p>`,
    ...(o.cases.length > 0 ? casesHtml(o) : problemHtml(o.problem)),
    `<p><span class="label">Recommendation:</span> ${inline(o.recommendation)}</p>`,
  ];
  if (o.locations.length > o.cases.reduce((n, c) => n + placeCount(c.locations), 0)) {
    parts.push(`<p class="label">Where (${esc(plural(o.locations.length, 'location'))})</p><ul>${o.locations.slice(0, LOCATIONS_SHOWN).map((l) => `<li><code>${esc(placeName(l))}</code></li>`).join('')}${o.locations.length > LOCATIONS_SHOWN ? `<li>and ${o.locations.length - LOCATIONS_SHOWN} more</li>` : ''}</ul>`);
  }
  const [summary, ...detail] = impactLines(o);
  parts.push(`<p><span class="label">Impact:</span> ${esc(summary)}${detail.map((d) => `<br>${esc(d)}`).join('')}</p>`);
  parts.push(`<p><span class="label">Effort:</span> ${esc(effortLine(o))}</p>`);
  if (o.cases.length === 0 && o.evidence.length > 0) parts.push(`<p class="label">Evidence</p><ul>${o.evidence.map((e) => `<li><em>${esc(e.type)}</em>: ${esc(e.description)}${e.commits ? `<ul>${e.commits.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ul>` : ''}</li>`).join('')}</ul>`);
  if (o.validation.length > 0) parts.push(`<p class="label">Done when</p><ul>${o.validation.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`);
  const e = o.explanation;
  if (e) {
    parts.push(`<div class="by-model"><p class="attribution">Explanation. ${esc(EXPLANATION_ATTRIBUTION)} Model: ${esc(e.model)}.</p><p>${inline(e.summary)}</p>`);
    if (e.findings.length > 0) {
      parts.push(`<p>Findings checked (${e.findings.length} of ${esc(plural(o.locations.length, 'location'))}, those whose code the model read):</p><ul>${e.findings.map((f) => {
        const debate = debateLine(f);
        return `<li>${esc(verdictWords(f.verdict))}: <code>${esc(f.location)}</code>: ${inline(f.reason)}${debate ? ` <em>${esc(debate)}</em>` : ''}</li>`;
      }).join('')}</ul>`);
    }
    parts.push(`<p>Priority here: ${esc(e.priority)}</p><p>Effort here: ${esc(e.effort)}</p>`);
    if (e.steps.length > 0) parts.push(`<ol>${e.steps.map((s) => `<li>${inline(s)}</li>`).join('')}</ol>`);
    if (e.caveats.length > 0) parts.push(`<p>Caveats:</p><ul>${e.caveats.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`);
    parts.push('</div>');
  }
  parts.push('</article>');
  return parts.join('\n');
}

function opportunities(report: AnalysisReport, limit?: number): string {
  const open = report.opportunities.open;
  const closed = closedLine(report);
  const parts = [`<h2>Open opportunities (${open.length})</h2>`];
  if (closed) parts.push(`<p class="muted">Closed, not listed: ${esc(closed)}.</p>`);
  if (open.length === 0) {
    parts.push('<p>None open.</p>');
    return parts.join('\n');
  }
  parts.push(table(['Rank', 'Opportunity', 'Severity', 'Priority', 'Where'],
    open.map((o) => [String(o.ranking.rank), `<a href="#o-${esc(o.id)}">${esc(o.title)}</a>`, esc(o.severity), o.ranking.priority.toFixed(2), esc(plural(o.locations.length, 'location'))])));
  const detailed = limit === undefined ? open : open.slice(0, limit);
  if (detailed.length < open.length) parts.push(`<p class="muted">${esc(detailedLine(detailed.length, open.length))}</p>`);
  appendAll(parts, detailed.map(opportunity));
  return parts.join('\n');
}

/** The report as one HTML page; `sections` limits it to some of its parts (default: all), `limit` the opportunities shown in detail. */
export function renderHtml(report: AnalysisReport, sections?: readonly ReportSection[], limit?: number): string {
  const wants = (s: ReportSection) => !sections || sections.includes(s);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(report.title)}</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(REPORT_MARK)}">
<style>${CSS}</style>
</head>
<body>
<main>
<h1>${esc(report.title)}</h1>
<p class="subtitle">${esc(projectLine(report))}</p>
${wants('health') ? health(report) : ''}
${wants('gate') ? gate(report) : ''}
${wants('findings') ? findings(report) : ''}
${wants('opportunities') ? `${brief(report)}\n${opportunities(report, limit)}` : ''}
</main>
</body>
</html>
`;
}
