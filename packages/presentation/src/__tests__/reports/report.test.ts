/**
 * One report of an analysis, on a real analysis (the engine's sample app, no
 * mocks): every format says the same things, with the engine's numbers.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { PRODUCT, GateRulesSchema, inCode, inlinePieces, OpportunitySchema, placeName, plural, renderExcerpt, rulePage, type Opportunity } from '#core';
import { analyzeProject, COVERAGE_NOT_RECORDED, describeGateRules, describeGateVerdict, evaluateGate, scoreFindings, type AnalysisRun } from '#engine';
import { rankingOf } from '#opportunities';
import { buildReport, generateReport, type ReportInput } from '../../reports/index.js';
import { debateRoundLines, debateSummary, healthLine, labelledStatements, priorityLine, problemStatements } from '../../reports/wording.js';

const FIXTURE = resolve(__dirname, '../../../../engine/src/__tests__/fixtures/sample-app');
let run: AnalysisRun;
let partial: AnalysisRun;

/** HTML escaping, to look for a sentence in the HTML report. */
const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

/** An analysis that found nothing of these any more: what is wrong is said as it was stated, not case by case. */
const NOTHING_NOW = { findings: [] };

function input(r: AnalysisRun, overrides: Partial<ReportInput> = {}): ReportInput {
  return {
    project: { name: 'sample-app', repository: 'https://example.test/sample-app.git', branch: 'main', commit: '0123456789abcdef' },
    analyzedAt: '2026-12-08T05:30:00.000Z',
    findings: r.findings,
    code: r.code,
    opportunities: r.opportunities,
    coverage: r.coverage,
    ...overrides,
  };
}

/** Two of the opportunities decided: one validated, one rejected. */
function withClosed(opportunities: readonly Opportunity[]): Opportunity[] {
  return opportunities.map((o, i): Opportunity => (i === 0 ? { ...o, status: 'validated' } : i === 1 ? { ...o, status: 'rejected', false_positive: true } : o));
}

beforeAll(async () => {
  run = await analyzeProject(FIXTURE);
  partial = await analyzeProject(FIXTURE, { analyzerIds: ['security'] });
}, 60_000);

describe('the report of an analysis', () => {
  it('has the engine numbers: health index, coverage, open opportunities in rank order', () => {
    const opportunities = withClosed(run.opportunities);
    const report = buildReport(input(run, { opportunities }));
    expect(report.health.overall).toBe(scoreFindings(run.findings, run.coverage.productLines).overall);
    // The size the points were divided over, as a number and in words (the sample app is within the scale's 20,000 lines)
    expect(run.coverage.productLines).toBeGreaterThan(0);
    expect(report.health.size).toBe(1);
    expect(report.health.size_description).toBe(`This project has ${run.coverage.productLines!.toLocaleString('en-US')} lines of product code, so its size is 1.`);
    // the index is a number; no name of a maturity level is put on it, in the report or in any dimension
    expect(report.health).not.toHaveProperty('level');
    for (const d of report.health.dimensions) expect(d).not.toHaveProperty('level');
    expect(report.coverage).toMatchObject({
      recorded: true,
      complete: run.coverage.complete,
      evidence_skipped: run.coverage.evidenceSkipped.map((skip) => ({ rule_id: skip.ruleId, need_id: skip.needId, state: skip.state, reason: skip.reason })),
    });
    expect(report.findings.total).toBe(run.findings.length);

    const rankings = rankingOf(opportunities);
    expect(report.opportunities.open.map((o) => o.ranking.rank)).toEqual(report.opportunities.open.map((_, i) => i + 1));
    for (const o of report.opportunities.open) expect(o.ranking).toEqual(rankings.get(o.id));
    // Closed ones are counted, never listed as open
    expect(report.opportunities.open).toHaveLength(opportunities.length - 2);
    expect(report.opportunities.open.some((o) => o.id === opportunities[0]!.id || o.id === opportunities[1]!.id)).toBe(false);
    expect(report.opportunities.closed).toEqual({ validated: 1, rejected: 1, archived: 0 });
  });

  it('lists the commits a finding made from the history counted, the same lines in every format', () => {
    const lead = run.opportunities[0]!;
    const commits = [
      { id: '5f3a2b1c9d', at: '2026-03-08T10:00:00.000Z', subject: 'fix: upload fails for <docx>', fix: true },
      { id: '0a1b2c3d4e', at: '2026-02-27T09:00:00.000Z', subject: 'Add retries', fix: false },
    ];
    const history = {
      id: '0b1c2d3e-4f50-4a61-8b72-c3d4e5f6a7b9', type: 'historical' as const, source: 'rule:architecture.hotspot',
      description: 'src/upload.ts: the 2 commits that changed it since 2025-06-23', data: { file: 'src/upload.ts', commits, total: 2 },
      entity_ids: [], collected_at: '2026-12-08T00:00:00.000Z', confidence: 0.8,
    };
    const opportunities = run.opportunities.map((o) => (o.id === lead.id ? { ...o, evidence: [...o.evidence, history] } : o));
    const lines = ['2026-03-08 5f3a2b1c9d [fix] fix: upload fails for <docx>', '2026-02-27 0a1b2c3d4e Add retries'];
    const report = buildReport(input(run, { opportunities }));
    expect(report.opportunities.open.find((o) => o.id === lead.id)!.evidence.at(-1)).toEqual({ type: 'historical', description: history.description, commits: lines });
    // Beside the case it was counted for
    const findings = run.findings.map((f) => (f.metadata?.['rule_id'] === lead.tags![0] ? { ...f, evidence: [...f.evidence, history] } : f));
    expect(generateReport(input(run, { opportunities, findings }), 'markdown')).toContain(`${history.description}\n\n- \`${lines[0]}\`\n- \`${lines[1]}\`\n`);
    expect(generateReport(input(run, { opportunities, findings }), 'html')).toContain(`<p>${html(history.description)}</p><ul><li><code>${html(lines[0]!)}</code></li><li><code>${html(lines[1]!)}</code></li></ul>`);
    // And as the opportunity's evidence, when the analysis found nothing of it now
    const markdown = generateReport(input(run, { opportunities, ...NOTHING_NOW }), 'markdown');
    expect(markdown).toContain(`- _historical_: ${history.description}\n  - \`${lines[0]}\`\n  - \`${lines[1]}\``);
    const page = generateReport(input(run, { opportunities, ...NOTHING_NOW }), 'html');
    expect(page).toContain(`<li><em>historical</em>: ${html(history.description)}<ul><li><code>${html(lines[0]!)}</code></li><li><code>${html(lines[1]!)}</code></li></ul></li>`);
    expect(generateReport(input(run, { opportunities }), 'json')).toContain(JSON.stringify(lines[0]));
  });

  it('is deterministic: the same analysis gives the same text in every format', () => {
    for (const format of ['markdown', 'html', 'json', 'sarif'] as const) {
      expect(generateReport(input(run), format)).toBe(generateReport(input(run), format));
    }
    expect(JSON.parse(generateReport(input(run), 'json'))).toEqual(buildReport(input(run)));
  });

  it('says the same things in Markdown and HTML, in the same words', () => {
    const opportunities = withClosed(run.opportunities);
    const report = buildReport(input(run, { opportunities }));
    const md = generateReport(input(run, { opportunities }), 'markdown');
    const page = generateReport(input(run, { opportunities }), 'html');
    const sentences = [
      healthLine(report),
      report.coverage.summary,
      report.health.formula,
      'Closed, not listed: 1 validated, 1 rejected.',
      `Open opportunities (${report.opportunities.open.length})`,
      'https://example.test/sample-app.git · branch main · commit 0123456789 · analyzed 2026-12-08T05:30:00.000Z',
      ...report.opportunities.open.flatMap((o) => [priorityLine(o)]),
    ];
    for (const s of sentences) {
      expect(md, s).toContain(s);
      expect(page, s).toContain(html(s));
    }
    // What stands between backticks is code: as it is written in Markdown, an element in HTML
    const asCode = (s: string) => inlinePieces(s).map((piece) => (piece.code ? `<code>${html(piece.text)}</code>` : html(piece.text))).join('');
    for (const s of report.opportunities.open.flatMap((o) => [...o.cases.map((c) => c.statement), o.recommendation])) {
      expect(md, s).toContain(s);
      expect(page, s).toContain(asCode(s));
    }
    for (const d of report.health.dimensions) {
      if (d.score === null) {
        expect(md).toContain(`| ${d.dimension} | not measured | — | 0 of ${d.rules.total} |`);
      } else {
        expect(md).toContain(`| ${d.dimension} | ${d.score} | ${d.findings} | ${d.rules.run} of ${d.rules.total} |`);
      }
    }
  });

  it('shows a problem as its statements: one beside its label, several as a list, in Markdown and HTML', () => {
    const [first, second, ...rest] = run.opportunities;
    const opportunities = [
      { ...first!, problem: 'src/a.ts has 1,700 lines.' },
      { ...second!, problem: '`a` is exported from src/a.ts, and no product code uses it.\n`b` and `c` are exported from src/b.ts, and no product code uses them.\n…and 3 more.' },
      ...rest,
    ];
    const md = generateReport(input(run, { opportunities, ...NOTHING_NOW }), 'markdown');
    const page = generateReport(input(run, { opportunities, ...NOTHING_NOW }), 'html');
    expect(md).toContain('**Problem:** src/a.ts has 1,700 lines.');
    expect(md).toContain('**Problem:**\n\n- `a` is exported from src/a.ts, and no product code uses it.\n- `b` and `c` are exported from src/b.ts, and no product code uses them.\n- …and 3 more.\n');
    expect(page).toContain('<p><span class="label">Problem:</span> src/a.ts has 1,700 lines.</p>');
    expect(page).toContain('<p><span class="label">Problem:</span></p>\n<ul><li><code>a</code> is exported from src/a.ts, and no product code uses it.</li><li><code>b</code> and <code>c</code> are exported from src/b.ts, and no product code uses them.</li><li>…and 3 more.</li></ul>');
    // The statements themselves: lines of the problem, blank ones dropped
    expect(problemStatements('one\n\n  two  \n')).toEqual(['one', 'two']);
    expect(labelledStatements('Problem', '')).toEqual(['**Problem:** ']);
    // Every real opportunity of the analysis: each statement its finding wrote is in both formats
    for (const o of buildReport(input(run)).opportunities.open) expect(problemStatements(o.problem).length).toBeGreaterThan(0);
  });

  it('says how a place is reached before the place, each step leading to its line, in every format for a person', () => {
    const from = input(run, { project: { name: 'sample-app', repository: 'https://github.com/o/sample-app.git', commit: '0123456789abcdef' } });
    const place = buildReport(from).opportunities.open.flatMap((o) => o.cases.flatMap((c) => c.locations)).find((l) => l.way)!;
    const [entry] = place.way!;
    expect(entry).toMatchObject({ text: expect.any(String), url: `https://github.com/o/sample-app/blob/0123456789abcdef/${entry!.file}#L${entry!.start_line}` });
    const md = generateReport(from, 'markdown');
    expect(md).toContain(`How it is reached:\n\n1. ${inCode(entry!.says)} at [\`${entry!.file}:${entry!.start_line}\`](${entry!.url}): ${inCode(entry!.text!, 160)}\n`);
    const page = generateReport(from, 'html');
    expect(page).toContain(`<p>How it is reached:</p><ol class="way"><li><code>${html(entry!.says)}</code> at <a href="${entry!.url}"><code>${html(entry!.file)}:${entry!.start_line}</code></a><code class="line">${html(entry!.text!)}</code></li>`);

    // What a step says is the code's words: it is shown, never markup
    const evil = '<img src=x onerror=alert(1)>';
    const findings = run.findings.map((f) => ({ ...f, locations: f.locations.map((l) => (l.way ? { ...l, way: [{ says: evil, file: evil, start_line: 1 }] } : l)) }));
    const hostilePage = generateReport({ ...from, findings }, 'html');
    expect(hostilePage).toContain(`<li><code>${html(evil)}</code>`);
    expect(hostilePage).not.toContain(evil);
  });

  it('shows the place another is read beside after it, with its code, in every format for a person', () => {
    const [first, second] = run.findings.flatMap((f) => f.locations).filter((l) => l.start_line !== undefined && l.file !== '.' && run.code.files[l.file]);
    const beside = { says: 'the same code since the fix in c0', file: second!.file, start_line: second!.start_line! };
    const findings = run.findings.map((f) => ({ ...f, locations: f.locations.map((l) => (l === first ? { ...l, beside } : l)) }));
    const from = { ...input(run), findings };
    expect(generateReport(from, 'markdown')).toContain(`Beside it, the same code since the fix in c0: \`${beside.file}:${beside.start_line}\`\n\n\`\`\``);
    expect(generateReport(from, 'html')).toContain(`<p>Beside it, the same code since the fix in c0:</p><p><code>${html(beside.file)}:${beside.start_line}</code></p><pre class="code"`);
  });

  it('says how severe a place is beside its name when the place says so, in every format for a person', () => {
    const from = input(run);
    const target = buildReport(from).opportunities.open.find((o) => o.cases[0]?.locations[0]?.code && o.severity !== 'info')!;
    const at = target.cases[0]!.locations[0]!;
    // One place of that finding is less severe than the others
    const findings = run.findings.map((f) => ({ ...f, locations: f.locations.map((l) => (l.file === at.file && l.start_line === at.start_line ? { ...l, severity: 'info' as const } : l)) }));
    const md = generateReport({ ...from, findings }, 'markdown');
    expect(md).toContain(`\`${placeName(at)}\` (info)\n`);
    expect(generateReport({ ...from, findings }, 'html')).toContain(`<code>${html(placeName(at))}</code> (info)</p><pre class="code"`);
    expect(generateReport(from, 'markdown')).not.toContain(`\`${placeName(at)}\` (`);
  });

  it('shows the code of the first cases, the lines they point at marked, and leads to it on the host, in every format', () => {
    const from = input(run, { project: { name: 'sample-app', repository: 'https://github.com/o/sample-app.git', commit: '0123456789abcdef' } });
    const o = buildReport(from).opportunities.open.find((x) => x.cases[0]?.locations[0]?.code && !x.cases[0].locations[0].code.gap)!;
    const place = o.cases[0]!.locations[0]!;
    const marked = place.code!.lines.find((l) => l.n === place.start_line)!;
    const url = `https://github.com/o/sample-app/blob/0123456789abcdef/${place.file}`;
    expect(place.url).toContain(url);
    expect(o.cases.length).toBeLessThanOrEqual(3);

    const md = generateReport(from, 'markdown');
    expect(md).toContain(`[\`${placeName(place)}\`](${place.url})\n\n\`\`\`\n${renderExcerpt(place.code!)}\n\`\`\``);
    const page = generateReport(from, 'html');
    expect(page).toContain(`<a href="${html(place.url!)}"><code>${html(placeName(place))}</code></a>`);
    expect(page).toContain(`<span class="marked"><i>${marked.n}</i>${html(marked.text)}\n</span>`);

    const sarif = JSON.parse(generateReport(from, 'sarif')) as { runs: Array<{ versionControlProvenance: unknown; results: Array<{ properties: { opportunityId: string }; locations: Array<{ physicalLocation: { region: { startLine: number; snippet?: { text: string } }; contextRegion?: { startLine: number; endLine: number; snippet: { text: string } } } }> }> }> };
    const { rules } = (sarif.runs[0] as unknown as { tool: { driver: { rules: Array<{ id: string; helpUri: string; help: { markdown: string } }> } } }).tool.driver;
    for (const rule of rules) {
      expect(rule.helpUri).toBe(rulePage(rule.id));
      expect(rule.help.markdown, rule.id).toMatch(/\*\*In an example\*\*[^]*```+diff\n[^]*^[-+]/m);
    }
    expect(sarif.runs[0]!.versionControlProvenance).toEqual([{ repositoryUri: 'https://github.com/o/sample-app', revisionId: '0123456789abcdef' }]);
    const { region, contextRegion } = sarif.runs[0]!.results.find((r) => r.properties.opportunityId === o.id && r.locations[0]!.physicalLocation.region.startLine === place.start_line)!.locations[0]!.physicalLocation;
    expect(region.snippet!.text.split('\n')[0]).toBe(marked.text);
    expect(contextRegion!.snippet.text.split('\n')).toHaveLength(contextRegion!.endLine - contextRegion!.startLine + 1);

    // Nothing kept: the same places, no code, and why
    const without = generateReport({ ...from, code: { files: {}, off: 'repository' } }, 'markdown');
    expect(without).toContain(`[\`${placeName(place)}\`](${place.url})`);
    expect(without).toContain('No code is kept');
    expect(without).not.toContain('\n```\n');
  });

  it('code that holds fences or markup stays inside its block', () => {
    const [first] = run.opportunities;
    const finding = run.findings.find((f) => f.metadata?.['rule_id'] === first!.tags![0])!;
    const file = finding.locations[0]!.file;
    const n = finding.locations[0]!.start_line!;
    const text = ['# Title', '```', '</pre><script>alert(1)</script>', '`````'];
    const code = { files: { [file]: { lines: n + 3, kept: [{ from: Math.max(1, n - 3), text: Array.from({ length: Math.min(n - 1, 3) }, () => '').concat(text) }] } } };
    const md = generateReport(input(run, { findings: [finding], opportunities: [first!], code }), 'markdown');
    expect(md).toMatch(/\n``````\n[^]*\| `````[^]*\n``````\n/);
    const page = generateReport(input(run, { findings: [finding], opportunities: [first!], code }), 'html');
    expect(page).toContain('&lt;/pre&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(page).not.toContain('<script>');
  });

  it('says what was not measured, in every format, when not every rule ran', () => {
    const report = buildReport(input(partial));
    expect(report.coverage).toMatchObject({ complete: false, conclusive: true });
    expect(healthLine(report)).toMatch(/, from the rules that ran$/);
    const unmeasured = report.health.dimensions.filter((d) => d.score === null);
    expect(unmeasured.length).toBeGreaterThan(0);
    const md = generateReport(input(partial), 'markdown');
    const page = generateReport(input(partial), 'html');
    expect(md).toContain(report.coverage.summary);
    expect(page).toContain(html(report.coverage.summary));
    for (const d of unmeasured) {
      expect(md).toContain(`| ${d.dimension} | not measured | — | 0 of ${d.rules.total} |`);
      expect(page).toContain(`<td>${d.dimension}</td><td><span class="muted">not measured</span></td>`);
    }
    // An analysis stored before coverage was recorded says so
    expect(buildReport(input(run, { coverage: null })).coverage.summary).toBe(COVERAGE_NOT_RECORDED);
  });

  it('lists only the open opportunities in SARIF, in rank order', () => {
    const opportunities = withClosed(run.opportunities);
    const sarif = JSON.parse(generateReport(input(run, { opportunities }), 'sarif')) as { runs: Array<{ results: Array<{ properties: { opportunityId: string } }> }> };
    const ids = [...new Set(sarif.runs[0]!.results.map((r) => r.properties.opportunityId))];
    expect(ids).toEqual(buildReport(input(run, { opportunities })).opportunities.open.map((o) => o.id));
  });

  it('gives only the parts asked for', () => {
    const md = generateReport(input(run), 'markdown', { sections: ['health'] });
    expect(md).toContain('## Health');
    expect(md).not.toContain('## Findings');
    expect(md).not.toContain('## Open opportunities');
    const json = JSON.parse(generateReport(input(run), 'json', { sections: ['findings'] })) as Record<string, unknown>;
    expect(Object.keys(json).sort()).toEqual(['analyzed_at', 'coverage', 'findings', 'project', 'report', 'title', 'version']);
    expect(Object.keys(JSON.parse(generateReport(input(run), 'json', { sections: ['gate'] })) as object)).toContain('gate');
    const page = generateReport(input(run), 'html', { sections: ['opportunities'] });
    expect(page).not.toContain('<h2>Health</h2>');
    expect(page).not.toContain('<h2>Gate</h2>');
    expect(page).toContain('<h2>Open opportunities');
    const gate = generateReport(input(run), 'markdown', { sections: ['gate'] });
    expect(gate).toContain('## Gate');
    expect(gate).not.toContain('## Health');
  });

  it('says whether the project passes its gate, the same in every format, and a decision changes it', () => {
    const expected = evaluateGate({ opportunities: run.opportunities, coverage: run.coverage, inForce: run.gate });
    const report = buildReport(input(run, { gate: run.gate }));
    expect(report.gate).toEqual(expected);
    expect(report.gate.verdict).toBe('fail');
    const sentence = `${describeGateVerdict(expected)}`;
    const rules = describeGateRules(run.gate);
    const md = generateReport(input(run, { gate: run.gate }), 'markdown');
    expect(md).toContain(`## Gate\n\n**${sentence}** ${rules}`);
    const first = expected.failing[0]!;
    expect(md).toContain(`| fails | ${first.title} | ${first.severity} | "critical", the project's threshold |`);
    // What is high in a first analysis was there: held where it is, and said so under the table
    expect(md).toContain(`| held | ${expected.held[0]!.title} | high | "high", the project's threshold |`);
    expect(md).toContain('Held: it was there when it was first found, and fails the gate once the code adds to it.');
    expect(md).toContain(`| warns | ${expected.warnings[0]!.title} |`);
    const page = generateReport(input(run, { gate: run.gate }), 'html');
    expect(page).toContain(`<h2>Gate</h2>\n<p><span class="label">${html(sentence)}</span> ${html(rules)}</p>`);
    expect(page).toContain(`<td>fails</td><td>${html(first.title)}</td>`);
    expect(page).toContain(`<td>held</td><td>${html(expected.held[0]!.title)}</td>`);
    // What the code added to says how many places it has and had
    const grown = run.opportunities.map((o): Opportunity => (o.id === expected.held[0]!.id ? { ...o, baseline: { critical: 0, high: 0, medium: 0, low: 0, info: 0 } } : o));
    const places = run.opportunities.find((o) => o.id === expected.held[0]!.id)!.locations.filter((l) => (l.severity ?? 'high') === 'high').length;
    expect(generateReport(input(run, { opportunities: grown, gate: run.gate }), 'markdown'))
      .toContain(`| fails | ${expected.held[0]!.title} | high | "high", the project's threshold for what the code added: ${plural(places, 'place')} where 0 were there |`);
    expect((JSON.parse(generateReport(input(run, { gate: run.gate }), 'json')) as { gate: unknown }).gate).toEqual(expected);

    // The gate reads open opportunities: with every failing one decided, it passes, and says what it holds and its warnings
    const failing = new Set(expected.failing.map((h) => h.id));
    const decided = run.opportunities.map((o): Opportunity => (failing.has(o.id) ? { ...o, status: 'rejected' } : o));
    const cleared = buildReport(input(run, { opportunities: decided, gate: run.gate }));
    expect(cleared.gate).toMatchObject({ verdict: 'pass', failing: [], reasons: [] });
    expect(generateReport(input(run, { opportunities: decided, gate: run.gate }), 'markdown'))
      .toContain(`**The gate passes: ${cleared.gate.held.length} open opportunities (at or above "high") were there when first found, and the code has added to none. ${cleared.gate.warnings.length} warnings.**`);

    // A project's own rules judge it, and the report says where they are from
    const own = { rules: GateRulesSchema.parse({ fail_on: 'none', warn_on: 'none', categories: { security: { fail_on: 'critical' } } }), source: 'repository' as const, file: `${PRODUCT.folder}/config.json` };
    const byOwn = buildReport(input(run, { gate: own }));
    expect(byOwn.gate.failing.every((h) => h.category === 'security' && h.severity === 'critical' && h.stated_by === 'category')).toBe(true);
    expect(generateReport(input(run, { gate: own }), 'markdown')).toContain('"critical", the threshold of security');
    expect(generateReport(input(run, { gate: own }), 'markdown')).toContain(`(the rules in ${PRODUCT.folder}/config.json).`);

    // Without rules given (an analysis stored before the gate), the defaults judge it
    expect(buildReport(input(run)).gate).toEqual(evaluateGate({ opportunities: run.opportunities, coverage: run.coverage }));
  });

  it("names the brief's opportunities by title, even one decided since, and attributes it to its model", () => {
    const first = run.opportunities[0]!;
    const brief = {
      summary: 'Start with the token.', start_with: [{ opportunity_id: first.id, why: 'It is a security risk.' }],
      likely_noise: [{ opportunity_id: 'no-longer-there', why: 'Gone.' }], health: 'Driven by security.',
      model: 'claude-opus-5-5', generated_at: '2026-12-08T05:31:00.000Z', input_hash: 'h',
    };
    const decided = run.opportunities.map((o): Opportunity => (o.id === first.id ? { ...o, status: 'archived' } : o));
    const report = buildReport(input(run, { opportunities: decided, brief }));
    expect(report.brief?.start_with[0]).toEqual({ opportunity_id: first.id, title: first.title, why: 'It is a security risk.' });
    expect(report.brief?.likely_noise[0]!.title).toBe('no-longer-there');
    const md = generateReport(input(run, { opportunities: decided, brief }), 'markdown');
    expect(md).toContain(`1. ${first.title}: It is a security risk.`);
    expect(md).toContain('Model: claude-opus-5-5, 2026-12-08T05:31:00.000Z.');
  });
});

describe('the HTML report', () => {
  const evil = '"><img src=x onerror=alert(1)><script>alert(2)</script>';
  const hostile: Opportunity = OpportunitySchema.parse({
    id: '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b', title: evil, type: 'risk', category: 'security', severity: 'high', problem: evil,
    evidence: [{ id: '0b1c2d3e-4f50-4a61-8b72-c3d4e5f6a7b8', type: 'code', source: evil, description: evil, entity_ids: [], collected_at: '2026-12-08T00:00:00.000Z', confidence: 0.9 }],
    recommendation: evil,
    expected_impact: { summary: evil, metrics: [], affected_services: [], quantification: { status: 'not_quantified', missing_data: [evil] } },
    confidence: 0.8, effort: { t_shirt: 's', estimated_hours: 2, skills_required: [evil], dependencies: [] },
    risk: { level: 'low', description: '', mitigations: [] }, validation: { steps: [], success_criteria: [evil] },
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: 'rules' },
    locations: Array.from({ length: 12 }, (_, i) => ({ file: `src/${evil}${i}.ts`, start_line: i + 1 })),
    related: [], status: 'proposed', created_at: '2026-12-08T00:00:00.000Z', updated_at: '2026-12-08T00:00:00.000Z',
    explanation: {
      summary: evil, findings: [{ location: `src/${evil}0.ts:1`, verdict: 'confirmed', reason: evil }], priority: evil, effort: evil,
      steps: [evil], caveats: [evil], model: 'claude-opus-5-5', generated_at: '2026-12-08T00:00:00.000Z', input_hash: 'h',
    },
  });

  it('lets nothing from the analysis inject markup, and loads nothing from elsewhere', () => {
    const hostileInput: ReportInput = {
      project: { name: evil, repository: evil, branch: evil, commit: null }, analyzedAt: '2026-12-08T00:00:00.000Z',
      findings: [{ severity: 'high', category: 'security' }], opportunities: [hostile], coverage: run.coverage, title: evil,
      brief: { summary: evil, start_with: [{ opportunity_id: hostile.id, why: evil }], likely_noise: [], health: evil, model: evil, generated_at: '2026-12-08T00:00:00.000Z', input_hash: 'h' },
    };
    const page = generateReport(hostileInput, 'html');
    expect(page).not.toContain('<script>alert');
    expect(page).not.toContain('<img src=x');
    expect(page).not.toMatch(/<(script|iframe|img)\b/i);
    // The one link is the icon of the tab, which is written into the page
    expect([...page.matchAll(/<link\b[^>]*>/gi)].map(([link]) => link.replace(/,[^"]*"/, ',…"'))).toEqual(['<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,…">']);
    expect(page).not.toMatch(/\b(src|href)="(https?:)?\/\//);
    expect(page).not.toContain('@import');
    // Ten locations, then how many more
    expect(page).toContain('<li>and 2 more</li>');
    expect(generateReport(hostileInput, 'markdown')).toContain('- and 2 more');
  });
});

describe('the changes to start with', () => {
  const rule = 'dependency.known-vulnerability';
  const step = { key: 'refresh', says: 'Take each to its fixed version <now>.', about: ['a'], run: { command: 'npm update', with: ['a'], dir: 'web' } };
  const found = (name: string) => ({ id: `f-${name}`, title: 't', description: `\`${name}\` is old.`, severity: 'high', category: 'security', evidence: [], locations: [], metadata: { rule_id: rule, steps: [{ ...step, about: [name], run: { ...step.run, with: [name] } }] } });
  const reported = (format: 'markdown' | 'html' | 'json'): string => generateReport(input(run, {
    findings: [found('a'), found('b')] as never,
    opportunities: [{ ...run.opportunities[0]!, status: 'proposed', tags: [rule], reasoning: { proposer: `rule:${rule}` } }],
  }), format);

  it('stand before what is wrong, each with what it is for and its command', () => {
    const md = reported('markdown');
    expect(md).toContain('**Start here**\n\n1. Take each to its fixed version <now>. For both findings, up to high. Run it in `web`.\n\n```\nnpm update a b\n```');
    expect(md.indexOf('**Start here**')).toBeLessThan(md.indexOf('**What is wrong**'));
    expect(reported('html')).toContain('<p class="label">Start here</p><ol><li>Take each to its fixed version &lt;now&gt;. For both findings, up to high. Run it in <code>web</code>.<pre class="code command">npm update a b</pre></li></ol>'.replace('</p><ol>', '</p>\n<ol>'));
    expect(JSON.parse(reported('json')).opportunities.open[0].steps).toEqual([{ says: step.says, run: { command: 'npm update a b', dir: 'web' }, about: ['a', 'b'], finding_count: 2, severity: 'high' }]);
  });

  it('are not spoken of where there are none', () => {
    expect(generateReport(input(run), 'markdown')).not.toContain('Start here');
  });
});

describe('a debated verdict in the report', () => {
  const debate = {
    outcome: 'changed' as const,
    first: { verdict: 'unclear' as const, reason: 'A loader may need it.' },
    rounds: [
      {
        lookups: [{ kind: 'mentions' as const, term: 'csv-kit' }],
        evidence: ['"csv-kit" at package-lock.json:12 (under packages › node_modules/loaders › peerDependencies)'],
        challenge: { stands: true, verdict: 'unclear' as const, reason: 'A peer, but is the loader used?', cites: [] },
      },
      {
        lookups: [{ kind: 'mentions' as const, term: 'CsvLoader' }, { kind: 'definition' as const, term: 'load' }],
        evidence: ['"CsvLoader" at src/csv.ts:1', 'Definition of load (declaration) at src/csv.ts:2'],
        challenge: { stands: false, verdict: 'likely_false_positive' as const, reason: 'src/csv.ts uses the loader that needs it.', cites: [{ at: 'src/csv.ts:1', quote: "import { CsvLoader } from 'loaders/csv'" }] },
        defense: { concedes: true, reason: 'The import settles it.', cites: [] },
      },
    ],
    model: 'claude-opus-5-5', generated_at: '2026-12-08T00:00:00.000Z', input_hash: 'h',
  };

  it('says in every text format what the debate did to each verdict, and keeps the whole debate in JSON', () => {
    const o = run.opportunities[0]!;
    const debated: Opportunity = {
      ...o,
      explanation: {
        summary: 'What is wrong here.', priority: 'As ranked.', effort: 'As estimated.', steps: ['Fix it.'], caveats: [],
        findings: [{ location: 'src/csv.ts:1', verdict: 'likely_false_positive', reason: 'src/csv.ts uses the loader that needs it.', debate }],
        model: 'claude-opus-5-5', generated_at: '2026-12-08T00:00:00.000Z', input_hash: 'h',
      },
    };
    const sentence = 'Debated: changed from unclear after 2 rounds that added code the first reading had not seen (the summary and plan were written from the first reading).';
    const reportInput = input(run, { opportunities: [debated, ...run.opportunities.slice(1)] });
    expect(generateReport(reportInput, 'markdown')).toContain(`- likely false positive: \`src/csv.ts:1\`: src/csv.ts uses the loader that needs it. _${sentence}_`);
    expect(generateReport(reportInput, 'html')).toContain(`<em>${html(sentence)}</em>`);
    const json = JSON.parse(generateReport(reportInput, 'json'));
    expect(json.opportunities.open.find((x: { id: string }) => x.id === o.id).explanation.findings[0].debate).toEqual(debate);
  });

  it('reads each round as what was looked up, what the challenger said and how it was answered', () => {
    expect(debateRoundLines(debate)).toEqual([
      'Round 1: looked up where "csv-kit" appears; shown: "csv-kit" at package-lock.json:12 (under packages › node_modules/loaders › peerDependencies).',
      '  Challenge: the verdict stands. A peer, but is the loader used?',
      'Round 2: looked up where "CsvLoader" appears, the definition of load; shown: "CsvLoader" at src/csv.ts:1; Definition of load (declaration) at src/csv.ts:2.',
      `  Challenge: likely false positive. src/csv.ts uses the loader that needs it. (cites src/csv.ts:1 "import { CsvLoader } from 'loaders/csv'")`,
      '  Answer: conceded. The import settles it.',
    ]);
  });

  it('says how the debated verdicts stand, which analysis debated them, and nothing when there are none', () => {
    expect(debateSummary({ debated: 4, reused: 7, upheld: 4, changed: 7, disputed: 0, unresolved: 0, stale_dropped: 1 }))
      .toBe('Debate: 11 verdicts checked against more of the code: 4 upheld, 7 changed, 0 disputed, 0 unresolved (4 in this analysis; 7 kept from an earlier one, the code they read unchanged); 1 debate dropped because the code it read changed.');
    expect(debateSummary({ debated: 0, reused: 6, upheld: 4, changed: 2, disputed: 0, unresolved: 0, stale_dropped: 0 }))
      .toBe('Debate: 6 verdicts checked against more of the code: 4 upheld, 2 changed, 0 disputed, 0 unresolved (6 kept from an earlier one, the code they read unchanged).');
    expect(debateSummary({ debated: 0, reused: 0, upheld: 0, changed: 0, disputed: 0, unresolved: 0, stale_dropped: 0 })).toBeNull();
    expect(debateSummary(undefined)).toBeNull();
  });
});
