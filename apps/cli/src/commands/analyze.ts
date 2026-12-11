/**
 * @module @recurrsive/cli/commands/analyze
 *
 * `recurrsive analyze [path]` — run the shared analysis pipeline
 * (`@recurrsive/engine`): AST fact extraction → knowledge graph → rule-based
 * analyzers → ranked opportunities. Deterministic and offline.
 *
 * `--explain` then has the language model you configured read them
 * (RECURRSIVE_LLM_API_KEY; it costs tokens): the one reasoning step every
 * surface runs (`reasonOverAnalysis`), which explains each open opportunity,
 * debates its verdicts against more of the code and briefs the analysis. It
 * changes no finding, rank or number. What it wrote is kept with the
 * opportunities and reused while what it read is unchanged; on every run,
 * asked or not, what it wrote about code that changed is dropped.
 *
 * Results are written to the project's output directory (default
 * `.recurrsive/`): `findings.json`, `opportunities.json`, `analysis.json`,
 * the knowledge graph, and a report in the requested format.
 *
 * `--fail-on <severity>` exits with code 2 when any finding is at or above
 * that severity, for use as a CI gate. It also exits 2 when an analyzer
 * failed: an analysis that did not finish cannot be said to pass.
 *
 * `--metrics-url <url>` reads the deployment's Prometheus metrics first
 * (runtime evidence; the token comes from RECURRSIVE_METRICS_TOKEN, never an
 * argument): firing alerts and the measured AI spend are reported, and the
 * impact a measured series bounds is quantified.
 */

import { existsSync } from 'node:fs';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import type { Command } from 'commander';
import type { Finding, ProjectBrief, Severity } from '@recurrsive/core';
import { formatDuration, SeveritySchema, plural } from '@recurrsive/core';
import {
  analyzeProject, describeCoverage, describeGateRules, describeGateVerdict, evaluateGate, healthIndex, healthOfPoints, productionEstimators,
  readProductionMetrics, scoreFindings, SEVERITY_HEALTH_POINTS, withFailOn,
} from '@recurrsive/engine';
import { llmFromEnvironment, reasonOverAnalysis } from '@recurrsive/reasoning';
import type { PipelineStage, ProductionSignals } from '@recurrsive/engine';
import { CLOSED_STATUSES, OpportunityManager, computeScore, rankOpportunities, reconcileOpportunities, ruleFeedback } from '@recurrsive/opportunities';
import type { Opportunity } from '@recurrsive/core';
import { BRIEF_ATTRIBUTION, generateReport, reasoningLines, REPORT_FILE_TYPES, REPORT_FORMATS } from '@recurrsive/presentation';
import { gateOf, loadConfig } from '../config/loader.js';
import { gateFailureLines } from '../local/gate-output.js';
import { ANALYZER_DEFINITIONS } from '@recurrsive/analyzers';
import { appendRunHistory, buildRunRecord, createProjectGraph, type AnalysisSummaryFile } from '../local/analysis-output.js';
import {
  banner, Spinner, success, error, warning, info, header, bold, cyan, dim, green, red, yellow, table, severityColor, severityBadge,
} from '../output/terminal.js';

const SEVERITIES: readonly Severity[] = SeveritySchema.options;
const STAGE_LABEL: Record<PipelineStage, string> = {
  extract: 'Extracting facts',
  graph: 'Building knowledge graph',
  analyze: 'Running analyzers',
  opportunities: 'Ranking opportunities',
};

export function registerAnalyzeCommand(program: Command): void {
  program
    .command('analyze')
    .description('Analyze a project: facts → knowledge graph → findings → ranked opportunities')
    .argument('[path]', 'Path to analyze', '.')
    .option('--format <format>', `Report format: ${REPORT_FORMATS.join(', ')} (default: output.format in the config, else markdown)`)
    .option('--analyzers <list>', 'Comma-separated analyzer IDs to run (default: analyzers.enabled minus analyzers.disabled in the config, else all)')
    .option('--output <path>', 'Report file path (default: <output dir>/reports/analysis-report.<ext>)')
    .option('--gate', 'Exit with code 2 when the gate fails: an open opportunity at or above the project\'s threshold (gate in the config; "high" by default), or an analyzer that failed')
    .option('--fail-on <severity>', 'As --gate, with this severity as the failing threshold for this run')
    .option('--no-graph', 'Do not persist the knowledge graph')
    .option('--metrics-url <url>', "Read the deployment's Prometheus metrics first (token from RECURRSIVE_METRICS_TOKEN)")
    .option('--vulnerabilities', 'Ask an advisory database (osv.dev) which installed package versions have known vulnerabilities. It sends the names and versions in your lockfiles, never those under a scope your .npmrc keeps on another registry (vulnerabilities.lookup in the config asks in every run)')
    .option('--explain', 'Have the language model you configured read the open opportunities: an explanation of each, a debate on its verdicts, a brief of the analysis (RECURRSIVE_LLM_API_KEY; it costs tokens)')
    .option('--verbose', 'Show parse errors and every opportunity')
    .action(async (pathArg: string, opts: {
      format?: string; analyzers?: string; output?: string; gate?: boolean; failOn?: string; graph: boolean; verbose?: boolean; metricsUrl?: string; explain?: boolean; vulnerabilities?: boolean;
    }) => {
      const projectPath = resolve(pathArg);
      banner();
      if (!existsSync(projectPath)) {
        error(`Path does not exist: ${projectPath}`);
        process.exit(1);
      }
      const loaded = await loadConfig({ cwd: projectPath });
      const { config, projectRoot } = loaded;
      const requested = opts.format ?? config.output.format;
      const format = REPORT_FORMATS.find((f) => f === requested);
      if (!format) {
        error(`Unknown format "${requested}"${opts.format ? '' : ' (output.format in the config)'}. Use ${REPORT_FORMATS.join(', ')}.`);
        process.exit(1);
      }
      const selection = selectAnalyzers(opts.analyzers, config.analyzers.enabled, config.analyzers.disabled);
      for (const unknown of selection.unknown) warning(`No analyzer is called "${unknown}"; known: ${ANALYZER_IDS.join(', ')}.`);
      if (selection.ids?.length === 0) {
        error('No analyzer is left to run: check analyzers.enabled and analyzers.disabled in the config, or --analyzers.');
        process.exit(1);
      }
      if (opts.failOn && !SEVERITIES.includes(opts.failOn as Severity)) {
        error(`--fail-on must be one of ${SEVERITIES.join(', ')}`);
        process.exit(1);
      }

      // Said before any work is done: a run that asked for the model's reading and cannot have it is not a run to wait for
      const llm = opts.explain ? llmFromEnvironment() : null;
      if (opts.explain && !llm) {
        error('--explain asks a language model, and none is configured: set RECURRSIVE_LLM_API_KEY (RECURRSIVE_LLM_PROVIDER and RECURRSIVE_LLM_MODEL choose which one; Claude by default).');
        process.exit(1);
      }

      let production: ProductionSignals | null = null;
      if (opts.metricsUrl) {
        if (!/^https?:\/\//i.test(opts.metricsUrl)) {
          error('--metrics-url must be an http(s) URL, e.g. https://app.example.com/metrics');
          process.exit(1);
        }
        const reading = new Spinner('Reading production metrics...').start();
        production = await readProductionMetrics(opts.metricsUrl, { token: process.env['RECURRSIVE_METRICS_TOKEN'] || null });
        if (production.ok) reading.succeed(`Read ${production.series_count} series from ${production.source}`);
        else reading.fail(`Production metrics not read: ${production.error} The analysis continues without them.`);
      }
      // The previous run's decisions: carried over, used to calibrate rules, and checked for fixes
      const outputDir = resolve(projectRoot, config.output.directory);
      const previous = await readPrevious(outputDir);

      const spinner = new Spinner('Extracting facts...').start();
      let run;
      try {
        run = await analyzeProject(projectPath, {
          name: config.project.name,
          ruleFeedback: ruleFeedback(previous.opportunities),
          estimators: productionEstimators(production),
          // The project's own gate rules, or the defaults; --fail-on replaces their threshold for this run
          gate: opts.failOn ? withFailOn(gateOf(loaded), opts.failOn as Severity) : gateOf(loaded),
          ...(selection.ids ? { analyzerIds: selection.ids } : {}),
          // Asked for this run, or by the project's configuration for every run; otherwise nothing leaves the machine
          vulnerabilities: opts.vulnerabilities === true || config.vulnerabilities?.lookup === true,
          onStage: (stage, detail) => spinner.update(`${STAGE_LABEL[stage]}: ${detail}`),
        });
      } catch (err) {
        spinner.fail('Analysis failed');
        error(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }
      const { facts, findings } = run;
      // Carry decisions over, validate what was fixed, reopen regressions; only rules that ran were checked,
      // and a location suppressed in the repository is not a fix
      const suppressedByRule: Record<string, number> = {};
      for (const a of run.suppressions.applied) suppressedByRule[a.rule_id] = (suppressedByRule[a.rule_id] ?? 0) + 1;
      const reconciled = reconcileOpportunities(previous.opportunities, run.opportunities, run.startedAt, {
        rulesRun: new Set(run.rulesRun),
        ruleBasis: run.ruleBasis,
        suppressed: { before: previous.suppressedByRule, after: suppressedByRule },
      });
      const ranked = rankOpportunities(reconciled.opportunities);
      const outcomeCount = (kind: string) => reconciled.outcomes.filter((o) => o.kind === kind).length;
      spinner.succeed(
        `Analyzed ${bold(plural(facts.stats.files, 'file'))} (${facts.stats.sourceFiles} source, ${facts.stats.testFiles} test) in ${formatDuration(run.durationMs)}`,
      );

      // The model's reading: asked for with --explain; what an earlier run wrote about code that changed is dropped either way
      const index = healthIndex(findings, run.coverage);
      const reading = llm ? new Spinner(`Asking ${llm.model} to read ${plural(ranked.filter((o) => !CLOSED_STATUSES.has(o.status)).length, 'open opportunity', 'open opportunities')}...`).start() : null;
      const reasoned = await reasonOverAnalysis(
        {
          root: projectPath,
          facts,
          opportunities: ranked,
          brief: {
            project: facts.name,
            findings,
            health: {
              overall: index.overall,
              dimensions: index.dimensions,
              ...(previous.findings ? { previous: scoreFindings(previous.findings).overall } : {}),
              ...(run.coverage.complete ? {} : { coverage: describeCoverage(run.coverage) }),
            },
            severityPoints: SEVERITY_HEALTH_POINTS,
            indexOfPoints: healthOfPoints,
          },
          ...(previous.brief ? { previousBrief: previous.brief } : {}),
        },
        {
          requested: Boolean(opts.explain),
          llm,
          onProgress: (stage, done, total) => reading?.update(stage === 'explaining'
            ? `Explained ${done} of ${plural(total, 'open opportunity', 'open opportunities')}`
            : stage === 'debating'
              ? `Debating verdicts against more of the code: ${done} of ${plural(total, 'opportunity', 'opportunities')} done`
              : 'Writing the brief of this analysis'),
        },
      );
      const opportunities = reasoned.opportunities;
      const open = opportunities.filter((o) => !CLOSED_STATUSES.has(o.status));
      const record = reasoned.record;
      if (reading) {
        const [first = ''] = reasoningLines(record);
        if (record.explained + record.reused === 0 && record.error) reading.fail(`The model wrote nothing: ${record.error}`);
        else reading.succeed(`Explanations: ${first}`);
      }

      if (facts.stats.parseErrors.length > 0) {
        warning(`${plural(facts.stats.parseErrors.length, 'file')} could not be parsed and ${facts.stats.parseErrors.length === 1 ? 'was' : 'were'} skipped.`);
        if (opts.verbose) for (const p of facts.stats.parseErrors) console.log(dim(`  ${p.file}: ${p.error}`));
      }
      for (const f of run.analyzers.failed) warning(`Analyzer ${f.id} failed: ${f.error}`);
      for (const i of run.suppressions.invalid) warning(`Suppression not applied at ${i.loc.file}:${i.loc.line}: ${i.problem}`);
      const unused = run.suppressions.unused;
      if (unused.length > 0) {
        warning(`${plural(unused.length, 'suppression')} ${unused.length === 1 ? 'matches' : 'match'} nothing any more; remove ${unused.length === 1 ? 'it' : 'them'}: ${unused.slice(0, 5).map((u) => `${u.loc.file}:${u.loc.line}`).join(', ')}${unused.length > 5 ? ', …' : ''}`);
      }

      // ── Persist ────────────────────────────────────────────────────────
      await mkdir(join(outputDir, 'reports'), { recursive: true });

      if (opts.graph) {
        try {
          const graph = await createProjectGraph(outputDir);
          try {
            const r = await graph.syncSnapshot(`engine:${facts.name}`, run.entities, run.relationships);
            if (opts.verbose) info(`Graph synced: ${r.upserted} upserted, ${r.removed} stale removed`);
          } finally {
            await graph.dispose();
          }
        } catch (err) {
          warning(`Knowledge graph not saved: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      const manager = new OpportunityManager(opportunities);
      await writeFile(join(outputDir, 'findings.json'), JSON.stringify(findings, null, 2), 'utf-8');
      await manager.save(join(outputDir, 'opportunities.json'));
      const summary: AnalysisSummaryFile = {
        project: facts.name,
        commit: facts.commit,
        analyzed_at: run.startedAt,
        duration_ms: run.durationMs,
        stats: facts.stats,
        languages: facts.languages,
        frameworks: facts.frameworks,
        ai_providers: facts.aiProviders,
        graph: { entities: run.entities.length, relationships: run.relationships.length },
        analyzers: run.analyzers,
        coverage: run.coverage,
        counts: { findings: findings.length, opportunities: open.length },
        ...(opts.explain ? { explanations: record } : {}),
        ...(reasoned.brief ? { brief: reasoned.brief } : {}),
        suppressions: {
          applied: run.suppressions.applied,
          unused: run.suppressions.unused.map((u) => ({ rules: u.rules, reason: u.reason, at: `${u.loc.file}:${u.loc.line}` })),
          invalid: run.suppressions.invalid.map((i) => ({ at: `${i.loc.file}:${i.loc.line}`, text: i.text, problem: i.problem })),
        },
        ...(production ? {
          production: {
            ok: production.ok, read_at: production.read_at, source: production.source,
            ...(production.error ? { error: production.error } : {}),
            series_count: production.series_count,
            alerts_firing: production.alerts.filter((a) => a.firing).map((a) => a.name),
            ...(production.ai_spend ? { ai_spend_usd_24h: production.ai_spend.usd } : {}),
          },
        } : {}),
      };
      await writeFile(join(outputDir, 'analysis.json'), JSON.stringify(summary, null, 2), 'utf-8');
      // One line per run, read by `recurrsive timeline`.
      await appendRunHistory(outputDir, buildRunRecord(summary, findings, open));

      // The one report of this analysis, as `recurrsive report` and the server render it
      const reportPath = opts.output ? resolve(opts.output) : join(outputDir, 'reports', `analysis-report.${REPORT_FILE_TYPES[format].extension}`);
      await mkdir(dirname(reportPath), { recursive: true });
      await writeFile(reportPath, generateReport({
        project: { name: facts.name, commit: facts.commit ?? null },
        analyzedAt: run.startedAt,
        findings,
        opportunities,
        coverage: run.coverage,
        gate: run.gate,
        ...(reasoned.brief ? { brief: reasoned.brief } : {}),
      }, format), 'utf-8');
      success(`Report saved to ${dim(reportPath)}`);

      // ── Summary ───────────────────────────────────────────────────────
      header('Analysis Summary');
      console.log(`  ${bold('Project:')}        ${cyan(facts.name)}${facts.commit ? dim(` @ ${facts.commit.slice(0, 10)}`) : ''}`);
      console.log(`  ${bold('Languages:')}      ${Object.entries(facts.languages).map(([l, n]) => `${l} (${n})`).join(', ') || '—'}`);
      if (facts.frameworks.length) console.log(`  ${bold('Frameworks:')}     ${facts.frameworks.join(', ')}`);
      if (facts.aiProviders.length) console.log(`  ${bold('AI providers:')}   ${facts.aiProviders.join(', ')} ${dim(`(${facts.llmCalls.length} model call sites)`)}`);
      console.log(`  ${bold('Knowledge graph:')} ${plural(run.entities.length, 'entity', 'entities')}, ${plural(run.relationships.length, 'relationship')}`);
      // Said whenever not every rule ran: the numbers below are from the rules that did
      if (!run.coverage.complete) console.log(`  ${bold('Rules:')}          ${run.coverage.failed.length === 0 ? yellow(describeCoverage(run.coverage)) : red(describeCoverage(run.coverage))}`);
      // What was asked outside the repository, whenever something was (the line above says it too when it is printed)
      if (run.coverage.complete) for (const asked of run.coverage.asked ?? []) console.log(`  ${bold('Asked:')}          ${asked}`);
      console.log(`  ${bold('Findings:')}       ${findings.length}`);
      console.log(`  ${bold('Opportunities:')}  ${open.length} open${opportunities.length > open.length ? dim(` (${opportunities.length - open.length} closed: validated, rejected or archived)`) : ''}`);
      const gate = evaluateGate({ opportunities, coverage: run.coverage, inForce: run.gate });
      console.log(`  ${bold('Gate:')}           ${gate.verdict === 'pass' ? (gate.warnings.length > 0 ? yellow(describeGateVerdict(gate)) : green(describeGateVerdict(gate))) : red(describeGateVerdict(gate))}`);
      console.log(dim(`                  ${describeGateRules(run.gate)}`));
      for (const note of gate.notes) warning(note);
      if (previous.opportunities.length > 0) {
        const parts = [
          [outcomeCount('validated'), 'validated (fixed, confirmed by this run)'],
          [outcomeCount('progress'), 'with fewer occurrences'],
          [outcomeCount('regressed'), 'regressed'],
          [outcomeCount('resolved_untracked'), 'no longer detected (not counted as a fix)'],
          [outcomeCount('suppressed'), 'suppressed in the repository'],
          [outcomeCount('new'), 'new'],
        ].filter(([n]) => (n as number) > 0).map(([n, label]) => `${n} ${label}`);
        console.log(`  ${bold('Since last run:')} ${parts.length > 0 ? parts.join(', ') : 'no change'}`);
      }
      if (run.suppressions.applied.length > 0) {
        console.log(`  ${bold('Suppressed:')}     ${plural(run.suppressions.applied.length, 'location')}, by recurrsive-ignore comments or .recurrsiveignore ${dim('(listed in analysis.json)')}`);
        if (opts.verbose) for (const a of run.suppressions.applied) console.log(dim(`    ${a.rule_id} at ${a.file}${a.line ? `:${a.line}` : ''}: ${a.reason}`));
      }
      if (production?.ok) {
        const firing = production.alerts.filter((a) => a.firing).map((a) => a.name);
        console.log(`  ${bold('Production:')}     ${production.series_count} series from ${production.source}`);
        console.log(`  ${bold('Alerts firing:')}  ${production.alerts.length === 0 ? dim('no alert series') : firing.length > 0 ? firing.join(', ') : `none of ${production.alerts.length}`}`);
        if (production.ai_spend) console.log(`  ${bold('AI spend (24 h):')} $${production.ai_spend.usd.toFixed(2)} ${dim('(measured by the service)')}`);
      }
      console.log('');

      if (opts.explain) {
        header('The model\'s reading');
        for (const line of reasoningLines(record)) console.log(`  ${line}`);
        for (const f of record.failures ?? []) console.log(dim(`  Not explained: ${opportunities.find((o) => o.id === f.opportunity_id)?.title ?? f.opportunity_id}: ${f.error}`));
        console.log('');
      }
      if (reasoned.brief) printBrief(reasoned.brief, opportunities);

      const bySeverity = SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length] as const).filter(([, n]) => n > 0);
      if (bySeverity.length) {
        console.log(table(['Severity', 'Findings'], bySeverity.map(([s, n]) => [severityColor(s), String(n)])));
        console.log('');
      }

      if (open.length) {
        header('Top Opportunities');
        for (const o of open.slice(0, opts.verbose ? open.length : 10)) {
          const q = o.expected_impact.quantification;
          const impact = q?.status === 'quantified' ? `${q.metric}: ${q.low}–${q.high} ${q.unit}${q.period ? ` per ${q.period}` : ''}` : 'impact not quantified';
          console.log(`  ${severityBadge(o.severity)} ${bold(o.title)}`);
          console.log(dim(`     priority ${computeScore(o).toFixed(2)} · ${Math.round(o.confidence * 100)}% confidence · ~${o.effort.estimated_hours}h (${o.effort.t_shirt}) · ${impact}`));
        }
        console.log('');
        info(`Details: ${dim(join(outputDir, 'opportunities.json'))}  ·  ${cyan('recurrsive opportunities')}`);
        const explained = open.filter((o) => o.explanation).length;
        if (explained > 0) info(`${explained} of ${open.length} open ${open.length === 1 ? 'opportunity has' : 'opportunities have'} the model's reading: ${cyan('recurrsive opportunities --detail <id>')}`);
      } else if (opportunities.length > 0) {
        success('Nothing open: every opportunity is validated, rejected or archived.');
      } else if (run.coverage.complete) {
        success('No issues found: every rule ran and none matched.');
      } else {
        info(`No issues found by the rules that ran. ${describeCoverage(run.coverage)}`);
      }

      if ((opts.gate || opts.failOn) && gate.verdict === 'fail') {
        for (const line of gateFailureLines(gate)) error(line);
        process.exit(2);
      }
    });
}

/** The model's brief of the analysis: where to start, what looks like noise here, what drives the health index. */
function printBrief(brief: ProjectBrief, opportunities: readonly Opportunity[]): void {
  const titled = (id: string) => opportunities.find((o) => o.id === id)?.title ?? id;
  header('Brief');
  console.log(dim(`  ${BRIEF_ATTRIBUTION} (${brief.model}, ${brief.generated_at.slice(0, 10)})`));
  console.log('');
  console.log(`  ${brief.summary}`);
  console.log('');
  console.log(`  ${bold('Start with:')}`);
  brief.start_with.forEach((item, n) => console.log(`  ${n + 1}. ${bold(titled(item.opportunity_id))}: ${item.why}`));
  if (brief.likely_noise.length > 0) {
    console.log('');
    console.log(`  ${bold('Probably noise here:')}`);
    for (const item of brief.likely_noise) console.log(`  ${dim('•')} ${bold(titled(item.opportunity_id))}: ${item.why}`);
  }
  console.log('');
  console.log(`  ${bold('Health index:')} ${brief.health}`);
  console.log('');
}

/** The previous run: its opportunities (with their decisions and the model's readings), its findings, its brief and its suppressed locations per rule, when there is one. */
async function readPrevious(outputDir: string): Promise<{ opportunities: Opportunity[]; findings: Finding[] | null; brief: ProjectBrief | null; suppressedByRule: Record<string, number> }> {
  const read = async (file: string): Promise<unknown> => {
    try {
      return JSON.parse(await readFile(join(outputDir, file), 'utf-8'));
    } catch {
      return null; // first run, or a file this version cannot read: start afresh
    }
  };
  const manager = new OpportunityManager();
  const opportunities = await read('opportunities.json');
  if (Array.isArray(opportunities)) manager.import(opportunities);
  const summary = (await read('analysis.json')) as AnalysisSummaryFile | null;
  const suppressedByRule: Record<string, number> = {};
  for (const a of summary?.suppressions?.applied ?? []) suppressedByRule[a.rule_id] = (suppressedByRule[a.rule_id] ?? 0) + 1;
  const findings = await read('findings.json');
  return { opportunities: manager.list(), findings: Array.isArray(findings) ? (findings as Finding[]) : null, brief: summary?.brief ?? null, suppressedByRule };
}

const ANALYZER_IDS = ANALYZER_DEFINITIONS.map((a) => a.id);

/** Escape a literal for a regular expression. */
const escapeRegExp = (text: string): string => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** `ai`, `*` or `a*`: an analyzer ID or a glob over them. */
function matches(pattern: string, id: string): boolean {
  if (!pattern.includes('*')) return pattern === id;
  return new RegExp(`^${pattern.split('*').map(escapeRegExp).join('.*')}$`).test(id);
}

/**
 * The analyzers to run: `--analyzers` when given, else the config's
 * `analyzers.enabled` minus `analyzers.disabled`. `ids` is undefined when
 * every analyzer runs. Names that match no analyzer are returned to be reported.
 */
export function selectAnalyzers(flag: string | undefined, enabled: string[], disabled: string[]): { ids: string[] | undefined; unknown: string[] } {
  const wanted = flag ? flag.split(',').map((x) => x.trim()).filter(Boolean) : enabled;
  const off = flag ? [] : disabled;
  const unknown = [...wanted, ...off].filter((p) => !ANALYZER_IDS.some((id) => matches(p, id)));
  const ids = ANALYZER_IDS.filter((id) => wanted.some((p) => matches(p, id)) && !off.some((p) => matches(p, id)));
  return { ids: ids.length === ANALYZER_IDS.length ? undefined : ids, unknown };
}
