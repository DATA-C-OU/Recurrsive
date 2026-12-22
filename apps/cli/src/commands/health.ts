/**
 * @module @recurrsive/cli/commands/health
 *
 * `recurrsive health` — what the latest `recurrsive analyze` run found.
 *
 * Reads `analysis.json`, `findings.json` and `opportunities.json` from the
 * output directory and shows counts by severity and category, the run's
 * coverage (files, analyzers) and the highest-priority open items.
 *
 * It also shows the health index, the same number the server and dashboard
 * show for these findings (one formula, in @recurrsive/engine). Its weights
 * are a choice, not a measurement, and the command says so: the index is for
 * comparing a project with itself over time.
 *
 * @packageDocumentation
 */

import { addUnder, OPPORTUNITY_KINDS, plural } from '@recurrsive/core';
import type { Command } from 'commander';
import type { Finding, Opportunity, Severity } from '@recurrsive/core';
import { CLOSED_STATUSES, computeScore } from '@recurrsive/opportunities';
import { COVERAGE_NOT_RECORDED, coverageReport, describeCoverage, describeHealthSize, healthIndex, HEALTH_INDEX_EXPLANATION, sizeFactor, storedCoverage } from '@recurrsive/engine';
import { notAskedLines } from '../output/not-asked.js';
import type { AnalysisCoverage, HealthIndex } from '@recurrsive/engine';
import { loadConfig } from '../config/loader.js';
import {
  OTHER_ENGINE_NOTE,
  madeByAnotherEngine,
  outputDirOf,
  readAnalysisSummary,
  type AnalysisSummaryFile,
  readFindings,
  loadOpportunityManager,
  countBySeverity,
  SEVERITY_ORDER,
} from '../local/analysis-output.js';
import {
  warning,
  header,
  info,
  error,
  bold,
  cyan,
  dim,
  red,
  yellow,
  magenta,
  table,
  severityBadge,
  severityColor,
  banner,
} from '../output/terminal.js';


function countByCategory(findings: Finding[]): Array<[string, Record<Severity, number>, number]> {
  const map = new Map<string, Finding[]>();
  for (const f of findings) addUnder(map, f.category, f);
  return [...map.entries()]
    .map(([cat, list]) => [cat, countBySeverity(list), list.length] as [string, Record<Severity, number>, number])
    .sort((a, b) => b[2] - a[2]);
}

function impactLabel(o: Opportunity): string {
  const q = o.expected_impact.quantification;
  return q?.status === 'quantified' ? `${q.low}–${q.high} ${q.unit}` : 'impact not quantified';
}

/** What `health` shows, computed once from the stored analysis; both the JSON and the text read it. */
interface HealthView {
  summary: AnalysisSummaryFile;
  findings: Finding[];
  opportunities: Opportunity[];
  /** Open (not validated, rejected or archived, as the server counts), highest priority first. */
  open: Opportunity[];
  bySeverity: Record<Severity, number>;
  byCategory: Array<[string, Record<Severity, number>, number]>;
  byType: Record<string, number>;
  coverage: AnalysisCoverage;
  index: HealthIndex;
}

function healthView(summary: AnalysisSummaryFile, findings: Finding[], opportunities: Opportunity[]): HealthView {
  const open = opportunities
    .filter((o) => !CLOSED_STATUSES.has(o.status))
    .sort((a, b) => computeScore(b) - computeScore(a));
  const byType: Record<string, number> = { risk: 0, debt: 0, opportunity: 0 };
  for (const o of open) byType[o.type] = (byType[o.type] ?? 0) + 1;
  // A summary written before coverage was recorded is scored as it was then; its report says so
  const coverage = storedCoverage(summary.coverage);
  return {
    summary, findings, opportunities, open, byType, coverage,
    bySeverity: countBySeverity(findings),
    byCategory: countByCategory(findings),
    index: healthIndex(findings, coverage),
  };
}

function healthJson(v: HealthView): object {
  const { summary, findings, opportunities, open, index } = v;
  return {
    project: summary.project,
    commit: summary.commit ?? null,
    analyzed_at: summary.analyzed_at,
    files: summary.stats.files,
    parse_errors: summary.stats.parseErrors.length,
    analyzers: summary.analyzers,
    coverage: coverageReport(summary.coverage),
    health_index: { overall: index.overall, complete: index.complete, dimensions: index.dimensions, formula: HEALTH_INDEX_EXPLANATION, size: sizeFactor(summary.coverage?.productLines) },
    findings: { total: findings.length, by_severity: v.bySeverity, by_category: Object.fromEntries(v.byCategory.map(([c, , n]) => [c, n])) },
    opportunities: { total: opportunities.length, open: open.length, open_by_type: v.byType },
    top_open: open.slice(0, 10).map((o) => ({ id: o.id, title: o.title, type: o.type, severity: o.severity, priority: Number(computeScore(o).toFixed(3)) })),
  };
}

/** The run: which project and commit, what was read, which analyzers and rules ran, and the index. */
function printRun({ summary, coverage, index }: HealthView): void {
  const { stats, analyzers } = summary;
  const parseErrors = stats.parseErrors.length;
  const failed = analyzers.failed;
  console.log(`  ${bold('Project:')}    ${cyan(summary.project)}${summary.commit ? dim(` @ ${summary.commit.slice(0, 10)}`) : ''}`);
  console.log(`  ${bold('Analyzed:')}   ${summary.analyzed_at}`);
  console.log(`  ${bold('Coverage:')}   ${plural(stats.files, 'file')} (${stats.sourceFiles} source, ${stats.testFiles} test)` +
    (parseErrors ? red(` · ${parseErrors} could not be parsed`) : ''));
  console.log(`  ${bold('Analyzers:')}  ${analyzers.run.length} run` +
    (failed.length ? red(` · ${failed.length} failed (${failed.map((f) => f.id).join(', ')})`) : ''));
  // What the numbers below are of: the rules that ran, and those that were no part of the analysis with how to ask for them
  if (!summary.coverage) console.log(`  ${bold('Rules:')}      ${dim(COVERAGE_NOT_RECORDED)}`);
  else {
    console.log(`  ${bold('Rules:')}      ${coverage.failed.length ? red(describeCoverage(coverage)) : describeCoverage(coverage)}`);
    for (const { how } of notAskedLines(coverage)) for (const line of how) console.log(dim(`              ${line}`));
  }
  console.log(`  ${bold('Health index:')} ${cyan(`${index.overall}/100`)}${index.complete ? '' : dim(' (from the rules that ran)')}`);
  console.log('');
}

function printDimensions({ index }: HealthView): void {
  header('Health by Dimension');
  console.log(table(
    ['Dimension', 'Score', 'Findings', 'Rules run'],
    index.dimensions.map((d) => {
      const measured = d.score !== null;
      return [
        d.dimension.replace(/_/g, ' '),
        measured ? String(d.score) : dim('not measured'),
        measured ? String(d.findings) : dim('—'),
        `${d.rules.run} of ${d.rules.total}`,
      ];
    }),
  ));
  console.log('');
}

function printFindingCounts({ bySeverity, byCategory, index }: HealthView): void {
  header('Findings by Severity');
  const sevRows = SEVERITY_ORDER.filter((s) => bySeverity[s] > 0).map((s) => [severityColor(s), String(bySeverity[s])]);
  if (sevRows.length === 0) {
    info(index.complete ? 'No findings: every rule ran and none matched.' : 'No findings from the rules that ran.');
  } else {
    console.log(table(['Severity', 'Findings'], sevRows));
    console.log('');
    header('Findings by Category');
    console.log(table(
      ['Category', 'Total', 'Critical', 'High', 'Medium', 'Low'],
      byCategory.map(([cat, c, n]) => [cat, String(n), String(c.critical), String(c.high), String(c.medium), String(c.low)]),
    ));
  }
  console.log('');
}

function printOpenItems({ open, opportunities, byType }: HealthView): void {
  console.log(
    `  ${bold('Open items:')} ${open.length} of ${opportunities.length}  │  ` +
    `${red(`${OPPORTUNITY_KINDS.risk.many}:`)} ${byType['risk'] ?? 0}  │  ${yellow(`${OPPORTUNITY_KINDS.debt.many}:`)} ${byType['debt'] ?? 0}  │  ${magenta(`${OPPORTUNITY_KINDS.opportunity.many}:`)} ${byType['opportunity'] ?? 0}`,
  );
  console.log('');
  if (open.length === 0) return;
  header('Highest Priority Open Items');
  for (const o of open.slice(0, 5)) {
    console.log(`  ${severityBadge(o.severity)} ${bold(o.title)}`);
    console.log(dim(`     ${OPPORTUNITY_KINDS[o.type].one} · ${o.category} · ${Math.round(o.confidence * 100)}% confidence · ` +
      `~${o.effort.estimated_hours ?? '?'}h (${o.effort.t_shirt}) · ${impactLabel(o)}`));
  }
  console.log('');
}

/** Register the `health` command on the Commander program. */
export function registerHealthCommand(program: Command): void {
  program
    .command('health')
    .description('Summarize the latest analysis: findings by severity and category, top open items')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      const { config, projectRoot } = await loadConfig();
      const outputDir = outputDirOf(config, projectRoot);

      const summary = await readAnalysisSummary(outputDir);
      const findings = await readFindings(outputDir);
      const manager = await loadOpportunityManager(outputDir);
      if (!summary || !findings || !manager) {
        error(`No analysis results in ${outputDir}. Run \`recurrsive analyze\` first.`);
        process.exitCode = 1;
        return;
      }

      const view = healthView(summary, findings, manager.list());
      if (!opts.json && madeByAnotherEngine(summary)) warning(OTHER_ENGINE_NOTE);
      if (opts.json) {
        console.log(JSON.stringify(healthJson(view), null, 2));
        return;
      }

      banner();
      header('Latest Analysis');
      printRun(view);
      printDimensions(view);
      printFindingCounts(view);
      printOpenItems(view);
      console.log(dim(`  ${HEALTH_INDEX_EXPLANATION} ${describeHealthSize(view.summary.coverage?.productLines)}`));
      console.log(dim(`  Details: ${cyan('recurrsive opportunities')} · history: ${cyan('recurrsive timeline')}`));
      console.log('');
    });
}
