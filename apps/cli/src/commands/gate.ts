/**
 * @module @recurrsive/cli/commands/gate
 *
 * `recurrsive gate`: whether the project passes its gate as it stands.
 *
 * It reads the latest analysis and the decisions recorded since, by the
 * rules in force now (`gate` in the project's configuration, or the
 * defaults): an open opportunity at or above the failing threshold fails it,
 * one at or above the warning threshold warns. Exit code 0 when it passes,
 * 2 when it fails, 1 when there is no analysis to judge.
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import { SeveritySchema, plural, type Severity } from '@recurrsive/core';
import { describeGateRules, describeGateVerdict, evaluateGate, storedCoverage, withFailOn } from '@recurrsive/engine';
import { gateOf, loadConfig } from '../config/loader.js';
import { OTHER_ENGINE_NOTE, loadOpportunityManager, madeByAnotherEngine, outputDirOf, readAnalysisSummary } from '../local/analysis-output.js';
import { gateFailureLines, gateHitLine } from '../local/gate-output.js';
import { banner, dim, error, green, header, info, success, warning, yellow } from '../output/terminal.js';

const SEVERITIES: readonly Severity[] = SeveritySchema.options;

/**
 * Register the `gate` command on the given Commander program.
 *
 * @param program - The root Commander program.
 */
export function registerGateCommand(program: Command): void {
  program
    .command('gate')
    .description('Whether the project passes its gate as it stands: exit code 0 when it does, 2 when it does not')
    .option('--fail-on <severity>', 'Judge with this severity as the failing threshold, over the project\'s')
    .option('--json', 'Output the verdict as JSON')
    .action(async (options: { failOn?: string; json?: boolean }) => {
      if (!options.json) banner();
      if (options.failOn && !SEVERITIES.includes(options.failOn as Severity)) {
        error(`--fail-on must be one of ${SEVERITIES.join(', ')}`);
        process.exitCode = 1;
        return;
      }
      const loaded = await loadConfig();
      const outputDir = outputDirOf(loaded.config, loaded.projectRoot);
      const manager = await loadOpportunityManager(outputDir);
      const summary = await readAnalysisSummary(outputDir);
      if (!manager || !summary) {
        error('No analysis to judge. Run `recurrsive analyze` first.');
        process.exitCode = 1;
        return;
      }
      const project = gateOf(loaded);
      const inForce = options.failOn ? withFailOn(project, options.failOn as Severity) : project;
      const verdict = evaluateGate({ opportunities: manager.list(), coverage: storedCoverage(summary.coverage), inForce });

      if (options.json) {
        console.log(JSON.stringify(verdict, null, 2));
      } else {
        header('Gate');
        if (madeByAnotherEngine(summary)) warning(OTHER_ENGINE_NOTE);
        info(dim(describeGateRules(inForce)));
        info(dim(`Judging the ${verdict.open} open of the ${plural(manager.list().length, 'opportunity', 'opportunities')} of the analysis of ${summary.analyzed_at}.`));
        for (const note of verdict.notes) warning(note);
        console.log();
        if (verdict.verdict === 'pass') success(verdict.warnings.length > 0 ? yellow(describeGateVerdict(verdict)) : green(describeGateVerdict(verdict)));
        else for (const line of gateFailureLines(verdict)) error(line);
        if (verdict.warnings.length > 0) {
          console.log();
          info(`Warnings (${verdict.warnings.length}):`);
          for (const hit of verdict.warnings) console.log(`  ${gateHitLine(hit)}`);
        }
      }
      if (verdict.verdict === 'fail') process.exitCode = 2;
    });
}
