/**
 * @module cli/commands/gate
 *
 * `gate`: whether the project passes its gate as it stands.
 *
 * It reads the latest analysis and the decisions recorded since, by the
 * rules in force now (`gate` in the project's configuration, or the
 * defaults): what the code added to an open opportunity fails it at one
 * severity, an open opportunity as it stands at another, and one at or above
 * the warning threshold warns. Exit code 0 when it passes, 2 when it fails,
 * 1 when there is no analysis to judge.
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import { PRODUCT, SeveritySchema, plural, type GateHit, type GateVerdict, type Severity } from '#core';
import { describeGateRules, describeGateVerdict, evaluateGate, loadOpportunityManager, readAnalysisSummary, storedCoverage, withFailOn } from '#engine';
import { gateOf, loadConfig } from '../config/loader.js';
import { OTHER_ENGINE_NOTE, madeByAnotherEngine, outputDirOf } from '../local/analysis-output.js';
import { GATE_HELD_SAYS } from '#presentation';
import { gateFailureLines, gateHitLine } from '../local/gate-output.js';
import { banner, dim, error, green, header, info, success, warning, yellow } from '../output/terminal.js';

const SEVERITIES: readonly Severity[] = SeveritySchema.options;

/** A list of hits under its title: what the gate holds, and what warns. */
function printHits(title: string, hits: readonly GateHit[]): void {
  if (hits.length === 0) return;
  console.log();
  info(title);
  for (const hit of hits) console.log(`  ${gateHitLine(hit)}`);
}

/** The verdict as a person reads it: the rules in force, what was judged, the verdict, and what is held and what warns. */
function printVerdict(verdict: GateVerdict, of: { analyzedAt: string; opportunities: number; otherEngine: boolean }): void {
  header('Gate');
  if (of.otherEngine) warning(OTHER_ENGINE_NOTE);
  info(dim(describeGateRules(verdict.in_force)));
  info(dim(`Judging the ${verdict.open} open of the ${plural(of.opportunities, 'opportunity', 'opportunities')} of the analysis of ${of.analyzedAt}.`));
  for (const note of verdict.notes) warning(note);
  console.log();
  if (verdict.verdict === 'pass') success(verdict.warnings.length + verdict.held.length > 0 ? yellow(describeGateVerdict(verdict)) : green(describeGateVerdict(verdict)));
  else {
    // A failure reported comes with the failing exit code, where it is reported
    for (const line of gateFailureLines(verdict)) error(line);
    process.exitCode = 2;
  }
  printHits(`Held (${verdict.held.length}): ${GATE_HELD_SAYS.replace(/^Held: it was/, 'each was')}`, verdict.held);
  printHits(`Warnings (${verdict.warnings.length}):`, verdict.warnings);
}

/**
 * Register the `gate` command on the given Commander program.
 *
 * @param program - The root Commander program.
 */
export function registerGateCommand(program: Command): void {
  program
    .command('gate')
    .description('Whether the project passes its gate as it stands: exit code 0 when it does, 2 when it does not')
    .option('--fail-on <severity>', 'Judge with this severity as the one failing threshold, for what was there and what the code added, over the project\'s')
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
        error(`No analysis to judge. Run \`${PRODUCT.command} analyze\` first.`);
        process.exitCode = 1;
        return;
      }
      const project = gateOf(loaded);
      const inForce = options.failOn ? withFailOn(project, options.failOn as Severity) : project;
      const verdict = evaluateGate({ opportunities: manager.list(), coverage: storedCoverage(summary.coverage), inForce });

      if (options.json) {
        console.log(JSON.stringify(verdict, null, 2));
        if (verdict.verdict === 'fail') process.exitCode = 2;
        return;
      }
      printVerdict(verdict, { analyzedAt: summary.analyzed_at, opportunities: manager.list().length, otherEngine: madeByAnotherEngine(summary) });
    });
}
