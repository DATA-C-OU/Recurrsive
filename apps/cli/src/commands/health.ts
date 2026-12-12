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

import { plural } from '@recurrsive/core';
import type { Command } from 'commander';
import type { Finding, Opportunity, Severity } from '@recurrsive/core';
import { CLOSED_STATUSES, computeScore } from '@recurrsive/opportunities';
import { COVERAGE_NOT_RECORDED, coverageReport, describeCoverage, healthIndex, HEALTH_INDEX_EXPLANATION, storedCoverage } from '@recurrsive/engine';
import { loadConfig } from '../config/loader.js';
import {
  outputDirOf,
  readAnalysisSummary,
  readFindings,
  loadOpportunityManager,
  countBySeverity,
  SEVERITY_ORDER,
} from '../local/analysis-output.js';
import {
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
  for (const f of findings) map.set(f.category, [...(map.get(f.category) ?? []), f]);
  return [...map.entries()]
    .map(([cat, list]) => [cat, countBySeverity(list), list.length] as [string, Record<Severity, number>, number])
    .sort((a, b) => b[2] - a[2]);
}

function impactLabel(o: Opportunity): string {
  const q = o.expected_impact.quantification;
  return q?.status === 'quantified' ? `${q.low}–${q.high} ${q.unit}` : 'impact not quantified';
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

      const opportunities = manager.list();
      const open = opportunities
        .filter((o) => !CLOSED_STATUSES.has(o.status)) // open: not validated, rejected or archived (as the server counts)
        .sort((a, b) => computeScore(b) - computeScore(a));
      const bySeverity = countBySeverity(findings);
      const byCategory = countByCategory(findings);
      const byType = { risk: 0, debt: 0, opportunity: 0 } as Record<string, number>;
      // A summary written before coverage was recorded is scored as it was then; its report says so
      const coverage = storedCoverage(summary.coverage);
      const index = healthIndex(findings, coverage);
      for (const o of open) byType[o.type] = (byType[o.type] ?? 0) + 1;

      if (opts.json) {
        console.log(JSON.stringify({
          project: summary.project,
          commit: summary.commit ?? null,
          analyzed_at: summary.analyzed_at,
          files: summary.stats.files,
          parse_errors: summary.stats.parseErrors.length,
          analyzers: summary.analyzers,
          coverage: coverageReport(summary.coverage),
          health_index: { overall: index.overall, complete: index.complete, dimensions: index.dimensions, formula: HEALTH_INDEX_EXPLANATION },
          findings: { total: findings.length, by_severity: bySeverity, by_category: Object.fromEntries(byCategory.map(([c, , n]) => [c, n])) },
          opportunities: { total: opportunities.length, open: open.length, open_by_type: byType },
          top_open: open.slice(0, 10).map((o) => ({ id: o.id, title: o.title, type: o.type, severity: o.severity, priority: Number(computeScore(o).toFixed(3)) })),
        }, null, 2));
        return;
      }

      banner();
      header('Latest Analysis');
      console.log(`  ${bold('Project:')}    ${cyan(summary.project)}${summary.commit ? dim(` @ ${summary.commit.slice(0, 10)}`) : ''}`);
      console.log(`  ${bold('Analyzed:')}   ${summary.analyzed_at}`);
      console.log(`  ${bold('Coverage:')}   ${plural(summary.stats.files, 'file')} (${summary.stats.sourceFiles} source, ${summary.stats.testFiles} test)` +
        (summary.stats.parseErrors.length ? red(` · ${summary.stats.parseErrors.length} could not be parsed`) : ''));
      console.log(`  ${bold('Analyzers:')}  ${summary.analyzers.run.length} run` +
        (summary.analyzers.failed.length ? red(` · ${summary.analyzers.failed.length} failed (${summary.analyzers.failed.map((f) => f.id).join(', ')})`) : ''));
      if (!summary.coverage) console.log(`  ${bold('Rules:')}      ${dim(COVERAGE_NOT_RECORDED)}`);
      else if (!coverage.complete) console.log(`  ${bold('Rules:')}      ${coverage.failed.length ? red(describeCoverage(coverage)) : describeCoverage(coverage)}`);
      console.log(`  ${bold('Health index:')} ${cyan(`${index.overall}/100`)}${index.complete ? '' : dim(' (from the rules that ran)')}`);
      console.log('');

      header('Health by Dimension');
      console.log(table(
        ['Dimension', 'Score', 'Findings', 'Rules run'],
        index.dimensions.map((d) => [
          d.dimension.replace(/_/g, ' '),
          d.score === null ? dim('not measured') : String(d.score),
          d.score === null ? dim('—') : String(d.findings),
          `${d.rules.run} of ${d.rules.total}`,
        ]),
      ));
      console.log('');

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

      console.log(
        `  ${bold('Open items:')} ${open.length} of ${opportunities.length}  │  ` +
        `${red('risks:')} ${byType['risk'] ?? 0}  │  ${yellow('debt:')} ${byType['debt'] ?? 0}  │  ${magenta('opportunities:')} ${byType['opportunity'] ?? 0}`,
      );
      console.log('');

      if (open.length > 0) {
        header('Highest Priority Open Items');
        for (const o of open.slice(0, 5)) {
          console.log(`  ${severityBadge(o.severity)} ${bold(o.title)}`);
          console.log(dim(`     ${o.type} · ${o.category} · ${Math.round(o.confidence * 100)}% confidence · ` +
            `~${o.effort.estimated_hours ?? '?'}h (${o.effort.t_shirt}) · ${impactLabel(o)}`));
        }
        console.log('');
      }
      console.log(dim(`  ${HEALTH_INDEX_EXPLANATION}`));
      console.log(dim(`  Details: ${cyan('recurrsive opportunities')} · history: ${cyan('recurrsive timeline')}`));
      console.log('');
    });
}
