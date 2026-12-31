/**
 * @module cli/commands/analyze
 *
 * `analyze [path]` — run the shared analysis pipeline
 * (`engine`): AST fact extraction → knowledge graph → rule-based
 * analyzers → ranked opportunities. Deterministic and offline.
 *
 * `--explain` then has the language model you configured read them
 * (LLM_API_KEY; it costs tokens): the one reasoning step every
 * surface runs (`reasonOverAnalysis`), which explains each open opportunity,
 * debates its verdicts against more of the code and briefs the analysis. It
 * changes no finding, rank or number. What it wrote is kept with the
 * opportunities and reused while what it read is unchanged; on every run,
 * asked or not, what it wrote about code that changed is dropped.
 *
 * Results are written to the project's output directory (default
 * the project's folder): `findings.json`, `opportunities.json`, `analysis.json`,
 * the knowledge graph, and a report in the requested format.
 *
 * `--fail-on <severity>` exits with code 2 when any finding is at or above
 * that severity, for use as a CI gate. It also exits 2 when an analyzer
 * failed: an analysis that did not finish cannot be said to pass.
 *
 * `--metrics-url <url>` reads the deployment's Prometheus metrics first
 * (runtime evidence; the token comes from METRICS_TOKEN, never an
 * argument): firing alerts and the measured AI spend are reported, and the
 * impact a measured series bounds is quantified.
 */

import { projectDirProblem, writable } from '../local/project-dir.js';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import type { Command } from 'commander';
import type { Finding, ProjectBrief, Severity } from '#core';
import { PRODUCT, durationSaid, effortSaid, SeveritySchema, plural, counted } from '#core';
import {
  analyzeProject, describeCoverage, describeGateRules, describeGateVerdict, describeUnreadable, evaluateGate, healthIndex, healthOfWeight, productionEstimators,
  ranInFull, readProductionMetrics, readStoredAnalysis, reconcileScopeOf, scoreFindings, sizeFactor, SEVERITY_WEIGHT, userFactCacheFile, withFailOn,
  writeStoredCode,
} from '#engine';
import { notAskedLines } from '../output/not-asked.js';
import { llmFromEnvironment, reasonOverAnalysis } from '#reasoning';
import type { PipelineStage, ProductionSignals } from '#engine';
import { CLOSED_STATUSES, OpportunityManager, describeOutcomes, judgeRun, outcomeLines, priority, ruleFeedback, settleRun, type Judgment } from '#opportunities';
import type { Opportunity } from '#core';
import { BRIEF_ATTRIBUTION, generateReport, reasoningLines, REPORT_FILE_TYPES, REPORT_FORMATS } from '#presentation';
import { gateOf, loadConfig } from '../config/loader.js';
import { gateFailureLines } from '../local/gate-output.js';
import { ANALYZER_DEFINITIONS } from '#analyzers';
import { appendRunHistory, buildRunRecord, createProjectGraph, keepResultsOutOfGit, type AnalysisSummaryFile } from '../local/analysis-output.js';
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
    .option('--gate', 'Exit with code 2 when the gate fails: what the code added to an open opportunity at "high" or above, any open opportunity at "critical" (gate in the config states other thresholds), or an analyzer that failed')
    .option('--fail-on <severity>', 'As --gate, with this severity as the one failing threshold for this run: for what was there and for what the code added')
    .option('--no-graph', 'Do not persist the knowledge graph')
    .option('--metrics-url <url>', `Read the deployment's Prometheus metrics first (token from ${PRODUCT.setting('METRICS_TOKEN')})`)
    .option('--vulnerabilities', 'Ask an advisory database (osv.dev) which installed package versions have known vulnerabilities. It sends the names and versions in your lockfiles, never those under a scope your .npmrc keeps on another registry (vulnerabilities.lookup in the config asks in every run)')
    .option('--explain', `Have the language model you configured read the open opportunities: an explanation of each, a debate on its verdicts, a brief of the analysis (${PRODUCT.setting('LLM_API_KEY')}; it costs tokens)`)
    .option('--verbose', 'Show parse errors and every opportunity')
    .action(async (pathArg: string, opts: AnalyzeFlags) => {
      // Each phase reads what the ones before it produced; nothing is written until the analysis and its reading are whole
      const request = await requestOf(pathArg, opts);
      const production = await productionOf(opts.metricsUrl);
      // The previous run's decisions: carried over, used to calibrate rules, and checked for fixes
      const previous = await readPrevious(request.outputDir);
      const analyzed = await analyze(request, opts, previous, production);
      const read = await readByModel(request, analyzed.run, analyzed.judged.opportunities, previous, Boolean(opts.explain));
      // A decision made in the project's directory meanwhile (another terminal) is judged with the run, not written over
      const { opportunities, outcomes } = settleRun(analyzed.judged, read.opportunities, (await readPrevious(request.outputDir)).opportunities);
      const reasoned: Reasoned = { ...read, opportunities };
      const result: Result = { run: analyzed.run, outcomes, reasoned, open: reasoned.opportunities.filter((o) => !CLOSED_STATUSES.has(o.status)), production };
      warnOfWhatWasSkipped(analyzed.run, Boolean(opts.verbose));
      await persist(request, opts, result);

      const gate = evaluateGate({ opportunities: reasoned.opportunities, coverage: analyzed.run.coverage, inForce: analyzed.run.gate });
      printSummary(result, gate, previous.opportunities.length > 0, Boolean(opts.verbose));
      printReading(result, Boolean(opts.explain));
      printOpportunities(result, request.outputDir, Boolean(opts.verbose));
      if ((opts.gate || opts.failOn) && gate.verdict === 'fail') {
        for (const line of gateFailureLines(gate)) error(line);
        process.exit(2);
      }
    });
}

interface AnalyzeFlags {
  format?: string; analyzers?: string; output?: string; gate?: boolean; failOn?: string; graph: boolean; verbose?: boolean; metricsUrl?: string; explain?: boolean; vulnerabilities?: boolean;
}

type Loaded = Awaited<ReturnType<typeof loadConfig>>;
type Previous = Awaited<ReturnType<typeof readPrevious>>;
type Run = Awaited<ReturnType<typeof analyzeProject>>;
type Reasoned = Awaited<ReturnType<typeof reasonOverAnalysis>>;
type Outcomes = Judgment['outcomes'];
type Gate = ReturnType<typeof evaluateGate>;

/** What a run was asked for, checked before any work is done. */
interface Request {
  projectPath: string;
  loaded: Loaded;
  format: (typeof REPORT_FORMATS)[number];
  analyzerIds: string[] | undefined;
  llm: ReturnType<typeof llmFromEnvironment>;
  outputDir: string;
}

/** An analysis with everything said of it: the run, what changed since the last one, its opportunities in rank order with the model's reading, the deployment's metrics. */
interface Result {
  run: Run;
  outcomes: Outcomes;
  reasoned: Reasoned;
  open: Opportunity[];
  production: ProductionSignals | null;
}

/** What was asked cannot be done: said, and the command ends. */
function refuse(message: string): never {
  error(message);
  process.exit(1);
}

/** The request, or a refusal that names what is wrong with it: a run that cannot give what was asked is not a run to wait for. */
async function requestOf(pathArg: string, opts: AnalyzeFlags): Promise<Request> {
  const projectPath = resolve(pathArg);
  banner();
  const pathProblem = projectDirProblem(projectPath);
  if (pathProblem) refuse(pathProblem);
  const loaded = await loadConfig({ cwd: projectPath });
  const { config, projectRoot } = loaded;
  const requested = opts.format ?? config.output.format;
  const format = REPORT_FORMATS.find((f) => f === requested);
  if (!format) refuse(`Unknown format "${requested}"${opts.format ? '' : ' (output.format in the config)'}. Use ${REPORT_FORMATS.join(', ')}.`);
  const selection = selectAnalyzers(opts.analyzers, config.analyzers.enabled, config.analyzers.disabled);
  for (const unknown of selection.unknown) warning(`No analyzer is called "${unknown}"; known: ${ANALYZER_IDS.join(', ')}.`);
  if (selection.ids?.length === 0) refuse('No analyzer is left to run: check analyzers.enabled and analyzers.disabled in the config, or --analyzers.');
  if (opts.failOn && !SEVERITIES.includes(opts.failOn as Severity)) refuse(`--fail-on must be one of ${SEVERITIES.join(', ')}`);
  const llm = opts.explain ? llmFromEnvironment() : null;
  if (opts.explain && !llm) refuse(`--explain asks a language model, and none is configured: set ${PRODUCT.setting('LLM_API_KEY')} (${PRODUCT.setting('LLM_PROVIDER')} and ${PRODUCT.setting('LLM_MODEL')} choose which one; Claude by default).`);
  if (opts.metricsUrl && !/^https?:\/\//i.test(opts.metricsUrl)) refuse('--metrics-url must be an http(s) URL, e.g. https://app.example.com/metrics');
  const outputDir = resolve(projectRoot, config.output.directory);
  // Where the analysis is kept must take it, and that is found out before the reading, not after it
  await writable(outputDir);
  return { projectPath, loaded, format, analyzerIds: selection.ids, llm, outputDir };
}

/** The deployment's metrics, when a URL was given: read first, and the analysis continues without them when they cannot be read. */
async function productionOf(url: string | undefined): Promise<ProductionSignals | null> {
  if (!url) return null;
  const reading = new Spinner('Reading production metrics...').start();
  const production = await readProductionMetrics(url, { token: process.env[PRODUCT.setting('METRICS_TOKEN')] || null });
  if (production.ok) reading.succeed(`Read ${production.series_count} series from ${production.source}`);
  else reading.fail(`Production metrics not read: ${production.error} The analysis continues without them.`);
  return production;
}

/** The analysis, judged against the previous run: its decisions carried over, its fixes validated and its regressions reopened. */
async function analyze(request: Request, opts: AnalyzeFlags, previous: Previous, production: ProductionSignals | null): Promise<{ run: Run; judged: Judgment }> {
  const { loaded } = request;
  const spinner = new Spinner('Extracting facts...').start();
  let run: Run;
  try {
    run = await analyzeProject(request.projectPath, {
      name: loaded.config.project.name,
      ruleFeedback: ruleFeedback(previous.opportunities),
      estimators: productionEstimators(production),
      // The project's own gate rules, or the defaults; --fail-on replaces their threshold for this run
      gate: opts.failOn ? withFailOn(gateOf(loaded), opts.failOn as Severity) : gateOf(loaded),
      ...(request.analyzerIds ? { analyzerIds: request.analyzerIds } : {}),
      // Asked for this run, or by the project's configuration for every run; otherwise nothing leaves the machine
      vulnerabilities: opts.vulnerabilities === true || loaded.config.vulnerabilities?.lookup === true,
      // Each file's facts are kept in the user's cache directory: an unchanged file is not read again
      factCacheFile: userFactCacheFile(request.projectPath),
      onStage: (stage, detail) => spinner.update(`${STAGE_LABEL[stage]}: ${detail}`),
    });
  } catch (err) {
    spinner.fail('Analysis failed');
    refuse(err instanceof Error ? err.message : String(err));
  }
  // Only rules that ran were checked, and a location suppressed in the repository is not a fix
  const { scope } = reconcileScopeOf(run, previous.suppressedByRule, previous.engineVersion, previous.ranInFull);
  const judged = judgeRun(previous.opportunities, run.opportunities, run.startedAt, scope);
  const { stats } = run.facts;
  spinner.succeed(`Analyzed ${bold(plural(stats.files, 'file'))} (${stats.sourceFiles} source, ${stats.testFiles} test) in ${durationSaid(run.durationMs)}`);
  return { run, judged };
}

/** The model's reading: asked for with --explain; what an earlier run wrote about code that changed is dropped either way. */
async function readByModel(request: Request, run: Run, ranked: Opportunity[], previous: Previous, requested: boolean): Promise<Reasoned> {
  const { facts, findings } = run;
  const { llm } = request;
  const index = healthIndex(findings, run.coverage);
  const reading = llm ? new Spinner(`Asking ${llm.model} to read ${plural(ranked.filter((o) => !CLOSED_STATUSES.has(o.status)).length, 'open opportunity', 'open opportunities')}...`).start() : null;
  const progress = (stage: string, done: number, total: number): string => (stage === 'explaining'
    ? `Explained ${counted(done)} of ${plural(total, 'open opportunity', 'open opportunities')}`
    : stage === 'debating'
      ? `Debating verdicts against more of the code: ${counted(done)} of ${plural(total, 'opportunity', 'opportunities')} done`
      : 'Writing the brief of this analysis');
  const reasoned = await reasonOverAnalysis(
    {
      root: request.projectPath,
      facts,
      opportunities: ranked,
      brief: {
        project: facts.name,
        findings,
        health: {
          overall: index.overall,
          dimensions: index.dimensions,
          // Both over the size measured now, so the change says what the findings did
          ...(previous.findings ? { previous: scoreFindings(previous.findings, run.coverage.productLines).overall } : {}),
          size: sizeFactor(run.coverage.productLines),
          ...(run.coverage.complete ? {} : { coverage: describeCoverage(run.coverage) }),
        },
        severityWeight: SEVERITY_WEIGHT,
        indexOfWeight: (weight: number) => healthOfWeight(weight, run.coverage.productLines),
      },
      ...(previous.brief ? { previousBrief: previous.brief } : {}),
    },
    { requested, llm, onProgress: (stage, done, total) => reading?.update(progress(stage, done, total)) },
  );
  if (reading) {
    const { record } = reasoned;
    const [first = ''] = reasoningLines(record);
    if (record.explained + record.reused === 0 && record.error) reading.fail(`The model wrote nothing: ${record.error}`);
    else reading.succeed(`Explanations: ${first}`);
  }
  return reasoned;
}

/** What the analysis could not read or apply, said before its results: files it could not parse, analyzers that failed, suppressions that are wrong or match nothing. */
function warnOfWhatWasSkipped(run: Run, verbose: boolean): void {
  const unreadable = describeUnreadable(run.coverage);
  if (unreadable) warning(`${unreadable}.`);
  // Every one of them, where the sentence names the first
  if (verbose) for (const p of run.facts.stats.parseErrors) console.log(dim(`  ${p.file}: ${p.error}`));
  for (const f of run.analyzers.failed) warning(`Analyzer ${f.id} failed: ${f.error}`);
  for (const i of run.suppressions.invalid) warning(`Suppression not applied at ${i.loc.file}:${i.loc.line}: ${i.problem}`);
  const unused = run.suppressions.unused;
  if (unused.length > 0) {
    warning(`${plural(unused.length, 'suppression')} ${unused.length === 1 ? 'matches' : 'match'} nothing any more; remove ${unused.length === 1 ? 'it' : 'them'}: ${unused.slice(0, 5).map((u) => `${u.loc.file}:${u.loc.line}`).join(', ')}${unused.length > 5 ? ', …' : ''}`);
  }
}

/** The knowledge graph of this run, kept beside its results; a graph that cannot be saved does not lose the analysis. */
async function saveGraph(outputDir: string, run: Run, verbose: boolean): Promise<void> {
  try {
    const graph = await createProjectGraph(outputDir);
    try {
      const r = await graph.syncSnapshot(`engine:${run.facts.name}`, run.entities, run.relationships);
      if (verbose) info(`Graph synced: ${r.upserted} upserted, ${r.removed} stale removed`);
    } finally {
      await graph.dispose();
    }
  } catch (err) {
    warning(`Knowledge graph not saved: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** What `analysis.json` keeps of a run. */
function summaryOf({ run, open, reasoned, production }: Result, explained: boolean): AnalysisSummaryFile {
  const { facts, findings } = run;
  return {
    engine_version: run.engineVersion,
    ran_in_full: ranInFull(run),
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
    ...(explained ? { explanations: reasoned.record } : {}),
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
}

/** The results on disk: the graph, the findings, the opportunities with their decisions, the summary, the run's line of history, and the one report. */
async function persist(request: Request, opts: AnalyzeFlags, result: Result): Promise<void> {
  const { outputDir, format } = request;
  const { run, reasoned, open } = result;
  const { facts, findings } = run;
  await mkdir(join(outputDir, 'reports'), { recursive: true });
  await keepResultsOutOfGit(outputDir);
  if (opts.graph) await saveGraph(outputDir, run, Boolean(opts.verbose));

  await writeFile(join(outputDir, 'findings.json'), JSON.stringify(findings, null, 2), 'utf-8');
  await new OpportunityManager(reasoned.opportunities).save(join(outputDir, 'opportunities.json'));
  await writeStoredCode(outputDir, run.code);
  const summary = summaryOf(result, Boolean(opts.explain));
  await writeFile(join(outputDir, 'analysis.json'), JSON.stringify(summary, null, 2), 'utf-8');
  // One line per run, read by `timeline`.
  await appendRunHistory(outputDir, buildRunRecord(summary, findings, open));

  // The one report of this analysis, as `report` and the server render it
  const reportPath = opts.output ? resolve(opts.output) : join(outputDir, 'reports', `analysis-report.${REPORT_FILE_TYPES[format].extension}`);
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, generateReport({
    project: { name: facts.name, commit: facts.commit ?? null },
    analyzedAt: run.startedAt,
    findings,
    code: run.code,
    opportunities: reasoned.opportunities,
    coverage: run.coverage,
    gate: run.gate,
    ...(reasoned.brief ? { brief: reasoned.brief } : {}),
  }, format), 'utf-8');
  success(`Report saved to ${dim(reportPath)}`);
}

/** What the rules covered and what was asked outside the repository, said whenever the numbers below need it. */
function printCoverage(run: Run): void {
  // Said whenever not every rule ran: the numbers below are from the rules that did
  if (!run.coverage.complete) {
    const said = describeCoverage(run.coverage);
    console.log(`  ${bold('Rules:')}          ${run.coverage.failed.length === 0 ? yellow(said) : red(said)}`);
    // the sentence above names what was not asked for; how to ask is the CLI's to say
    for (const { how } of notAskedLines(run.coverage)) for (const line of how) console.log(dim(`                  ${line}`));
    return;
  }
  // What was asked outside the repository, whenever something was (the line above says it too when it is printed)
  for (const asked of run.coverage.asked ?? []) console.log(`  ${bold('Asked:')}          ${asked}`);
  printNotAsked(run);
}

/** The rules that were no part of the analysis, and how to ask for them: a count of rules never passes one over. */
function printNotAsked(run: Run): void {
  for (const { label, said, how } of notAskedLines(run.coverage)) {
    console.log(`  ${bold(label.padEnd(16))}${said}`);
    for (const line of how) console.log(dim(`                  ${line}`));
  }
}

/** The deployment's metrics, when they were read. */
function printProduction(production: ProductionSignals | null): void {
  if (!production?.ok) return;
  const firing = production.alerts.filter((a) => a.firing).map((a) => a.name);
  const alerts = production.alerts.length === 0 ? dim('no alert series') : firing.length > 0 ? firing.join(', ') : `none of ${production.alerts.length}`;
  console.log(`  ${bold('Production:')}     ${production.series_count} series from ${production.source}`);
  console.log(`  ${bold('Alerts firing:')}  ${alerts}`);
  if (production.ai_spend) console.log(`  ${bold('AI spend (24 h):')} $${production.ai_spend.usd.toFixed(2)} ${dim('(measured by the service)')}`);
}

/** The verdict of the gate, in its color, with the rules that judged. */
function printGate(gate: Gate, run: Run): void {
  const said = describeGateVerdict(gate);
  const colored = gate.verdict !== 'pass' ? red(said) : gate.warnings.length + gate.held.length > 0 ? yellow(said) : green(said);
  console.log(`  ${bold('Gate:')}           ${colored}`);
  console.log(dim(`                  ${describeGateRules(run.gate)}`));
  for (const note of gate.notes) warning(note);
}

/** The analysis in a few lines: what was read, what was found, whether it passes its gate, what changed. */
function printSummary(result: Result, gate: Gate, hadPreviousRun: boolean, verbose: boolean): void {
  const { run, open, reasoned, outcomes, production } = result;
  const { facts, findings } = run;
  const closed = reasoned.opportunities.length - open.length;
  header('Analysis Summary');
  console.log(`  ${bold('Project:')}        ${cyan(facts.name)}${facts.commit ? dim(` @ ${facts.commit.slice(0, 10)}`) : ''}`);
  console.log(`  ${bold('Languages:')}      ${Object.entries(facts.languages).map(([l, n]) => `${l} (${n})`).join(', ') || '—'}`);
  if (facts.frameworks.length) console.log(`  ${bold('Frameworks:')}     ${facts.frameworks.join(', ')}`);
  if (facts.aiProviders.length) console.log(`  ${bold('AI providers:')}   ${facts.aiProviders.join(', ')} ${dim(`(${facts.llmCalls.length} model call sites)`)}`);
  console.log(`  ${bold('Knowledge graph:')} ${plural(run.entities.length, 'entity', 'entities')}, ${plural(run.relationships.length, 'relationship')}`);
  printCoverage(run);
  console.log(`  ${bold('Findings:')}       ${findings.length}`);
  console.log(`  ${bold('Opportunities:')}  ${open.length} open${closed > 0 ? dim(` (${closed} closed: validated, rejected or archived)`) : ''}`);
  printGate(gate, run);
  if (hadPreviousRun) {
    console.log(`  ${bold('Since last run:')} ${describeOutcomes(outcomes)}`);
    // Which opportunity each is about: a count alone does not say what was fixed, what grew or what is new
    const titles = new Map(reasoned.opportunities.map((o) => [o.id, o.title]));
    for (const line of outcomeLines(outcomes, (id) => titles.get(id))) console.log(dim(`                  ${line}`));
  }
  if (run.suppressions.applied.length > 0) {
    console.log(`  ${bold('Suppressed:')}     ${plural(run.suppressions.applied.length, 'location')}, by ${PRODUCT.ignoreMarker} comments or ${PRODUCT.ignoreFile} ${dim('(listed in analysis.json)')}`);
    if (verbose) for (const a of run.suppressions.applied) console.log(dim(`    ${a.rule_id} at ${a.file}${a.line ? `:${a.line}` : ''}: ${a.reason}`));
  }
  printProduction(production);
  console.log('');
}

/** What the model wrote, when it was asked, and its brief of the analysis. */
function printReading({ reasoned }: Result, explained: boolean): void {
  const { record, opportunities } = reasoned;
  if (explained) {
    header('The model\'s reading');
    for (const line of reasoningLines(record)) console.log(`  ${line}`);
    for (const f of record.failures ?? []) console.log(dim(`  Not explained: ${opportunities.find((o) => o.id === f.opportunity_id)?.title ?? f.opportunity_id}: ${f.error}`));
    console.log('');
  }
  if (reasoned.brief) printBrief(reasoned.brief, opportunities);
}

/** One open opportunity in two lines: what it is, and its priority, confidence, effort and impact. */
function printOpportunity(o: Opportunity): void {
  const q = o.expected_impact.quantification;
  // Said when it is known; that it is not, and what would tell, is in the opportunity's detail
  const impact = q?.status === 'quantified' ? `${q.metric}: ${q.low}–${q.high} ${q.unit}${q.period ? ` per ${q.period}` : ''}` : null;
  console.log(`  ${severityBadge(o.severity)} ${bold(o.title)}`);
  console.log(dim(`     priority ${priority(o).toFixed(2)} · ${Math.round(o.confidence * 100)}% confidence · ~${effortSaid(o.effort)}${impact ? ` · ${impact}` : ''}`));
}

/** The findings by severity and the open opportunities in rank order, or why there are none. */
function printOpportunities({ run, open, reasoned }: Result, outputDir: string, verbose: boolean): void {
  const bySeverity = SEVERITIES.map((s) => [s, run.findings.filter((f) => f.severity === s).length] as const).filter(([, n]) => n > 0);
  if (bySeverity.length) {
    console.log(table(['Severity', 'Findings'], bySeverity.map(([s, n]) => [severityColor(s), String(n)])));
    console.log('');
  }
  if (open.length === 0) {
    if (reasoned.opportunities.length > 0) success('Nothing open: every opportunity is validated, rejected or archived.');
    else if (run.coverage.complete) success(`No issues found: ${run.coverage.notAsked?.length ? 'every rule of this analysis' : 'every rule'} ran and none matched.`);
    else info(`No issues found by the rules that ran. ${describeCoverage(run.coverage)}`);
    return;
  }
  header('Top Opportunities');
  for (const o of open.slice(0, verbose ? open.length : 10)) printOpportunity(o);
  console.log('');
  info(`What to do now, with the code: ${cyan(`${PRODUCT.command} next`)}  ·  every one of them: ${cyan(`${PRODUCT.command} opportunities`)}`);
  info(`Details: ${dim(join(outputDir, 'opportunities.json'))}`);
  const explained = open.filter((o) => o.explanation).length;
  if (explained > 0) info(`${counted(explained)} of ${counted(open.length)} open ${open.length === 1 ? 'opportunity has' : 'opportunities have'} the model's reading: ${cyan(`${PRODUCT.command} opportunities <id>`)}`);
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
async function readPrevious(outputDir: string): Promise<{ opportunities: Opportunity[]; findings: Finding[] | null; brief: ProjectBrief | null; suppressedByRule: Record<string, number>; engineVersion: string | undefined; ranInFull: string[] | undefined }> {
  const read = async (file: string): Promise<unknown> => {
    try {
      return JSON.parse(await readFile(join(outputDir, file), 'utf-8'));
    } catch {
      return null; // first run, or a file this version cannot read: start afresh
    }
  };
  // What the next analysis compares with is read where the local MCP tools read it too: one record of a directory
  const stored = await readStoredAnalysis(outputDir);
  const summary = (await read('analysis.json')) as AnalysisSummaryFile | null;
  const findings = await read('findings.json');
  return {
    opportunities: stored?.opportunities ?? [], findings: Array.isArray(findings) ? (findings as Finding[]) : null, brief: summary?.brief ?? null,
    suppressedByRule: stored?.suppressedByRule ?? {}, engineVersion: stored?.engineVersion, ranInFull: stored?.ranInFull,
  };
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
