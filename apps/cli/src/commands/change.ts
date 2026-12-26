/**
 * @module @recurrsive/cli/commands/change
 *
 * `recurrsive change`: what the working tree's change does, before it lands.
 *
 * The base (a branch, tag or commit; by default where HEAD leaves the
 * default branch) and the working tree are analyzed by the same rules, and
 * the change is said as the findings it introduces, fixes and suppresses,
 * judged by the project's gate. A person before a push, a coding agent
 * between two edits and a CI job on a pull request get the same answer.
 * Exit code 0 when it passes, 2 when it does not, 1 when it cannot be judged.
 *
 * The base's analysis is kept in the output directory by commit and rules,
 * so asking again after another edit analyzes only the working tree.
 *
 * @packageDocumentation
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Command } from 'commander';
import { CHECK_YOURSELF, namesOf, SeveritySchema, type Severity } from '@recurrsive/core';
import { changeMarkdown } from '@recurrsive/presentation';
import { analyzeChange, changeLine, headDescription, notJudgedLine, toCheckYourself, userFactCacheFile, withFailOn, type ChangeReport, type FindingChange, type SideAnalysis } from '@recurrsive/engine';
import { gateOf, loadConfig } from '../config/loader.js';
import { outputDirOf } from '../local/analysis-output.js';
import { projectDirProblem } from '../local/project-dir.js';
import { selectAnalyzers } from './analyze.js';
import { printCaseBody } from '../output/cases.js';
import { banner, bold, dim, error, green, header, info, red, warning, withCode, yellow } from '../output/terminal.js';

const SEVERITIES: readonly Severity[] = SeveritySchema.options;

interface ChangeFlags {
  base?: string;
  failOn?: string;
  analyzers?: string;
  json?: boolean;
  markdown?: boolean;
}

/** The base analyses, kept by key in the output directory (`commits/<key>.json`). */
function fileCache(outputDir: string) {
  const dir = join(outputDir, 'commits');
  const path = (key: string): string => join(dir, `${key}.json`);
  return {
    read: async (key: string): Promise<SideAnalysis | undefined> => {
      try {
        const kept: unknown = JSON.parse(await readFile(path(key), 'utf-8'));
        const whole = kept && typeof kept === 'object' && 'findings' in kept && Array.isArray(kept.findings)
          && 'suppressions' in kept && Array.isArray(kept.suppressions) && 'failed' in kept && Array.isArray(kept.failed)
          && 'notAssessed' in kept && kept.notAssessed !== null && typeof kept.notAssessed === 'object';
        return whole ? (kept as SideAnalysis) : undefined; // another shape is another build's: analyzed again
      } catch {
        return undefined; // not kept yet, or unreadable: the base is analyzed again
      }
    },
    write: async (key: string, value: SideAnalysis): Promise<void> => {
      await mkdir(dir, { recursive: true });
      // Its own to forget: what is kept here is no part of the repository, nor of what a change does
      await writeFile(join(dir, '.gitignore'), '*\n', 'utf-8');
      await writeFile(path(key), JSON.stringify(value), 'utf-8');
    },
  };
}

function printList(title: string, list: readonly FindingChange[]): void {
  if (list.length === 0) return;
  header(`${title} (${list.length})`);
  for (const c of list) console.log(`  ${withCode(changeLine(c))}`);
  console.log('');
}

/** What a change introduces: each with what is wrong, the code there and how to fix it, as far as it is said in full. */
function printIntroduced(list: readonly FindingChange[]): void {
  if (list.length === 0) return;
  header(`Introduced (${list.length})`);
  for (const c of list) {
    const gate = c.gate === 'fail' ? red('fails the gate · ') : c.gate === 'warn' ? yellow('warns · ') : '';
    console.log(`  ${gate}${withCode(changeLine(c))}`);
    if (!c.detail) continue;
    if (c.detail.known_as.length > 0) console.log(dim(`     also called ${namesOf(c.detail.known_as)}`));
    console.log(`\n     ${withCode(c.detail.statement)}`);
    if (c.detail.code_note) console.log(dim(`     ${c.detail.code_note}`));
    if ((c.before > 0 || c.among !== undefined) && c.detail.on_written_lines) console.log(dim('     The places this change wrote or leads to:'));
    printCaseBody(c.detail);
    if (c.detail.fix) console.log(`\n     ${bold('Fix:')} ${withCode(c.detail.fix)}`);
    console.log('');
  }
}

function printReport(report: ChangeReport): void {
  const at = headDescription(report.head);
  info(dim(`Judged against ${report.base.ref} (${report.base.commit.slice(0, 10)}), at ${at}.`));
  info(dim(report.rules));
  console.log('');
  printIntroduced(report.introduced);
  printList('Fixed', report.fixed);
  for (const says of toCheckYourself(report.fixed)) console.log(`  ${bold(`${CHECK_YOURSELF}:`)} ${withCode(says)}\n`);
  printList('Suppressed in the code (a decision, not a fix)', report.suppressed);
  printList('No longer judged (not counted as fixed)', report.noLongerAssessed);
  printList('Judged now (not counted as introduced)', report.newlyAssessed);
  const unasked = notJudgedLine(report);
  if (unasked) info(dim(unasked));
  const say = report.verdict === 'pass' ? green : red;
  console.log(`\n  ${bold(say(report.summary))}\n`);
}

/** Register the `change` command on the Commander program. */
export function registerChangeCommand(program: Command): void {
  program
    .command('change')
    .description('What the working tree\'s change does against its base: the findings it introduces, fixes and suppresses, judged by the gate (exit code 2 when it does not pass)')
    .argument('[path]', 'A directory in the repository (its project root)', '.')
    .option('--base <ref>', 'Branch, tag or commit to judge the change against (default: where HEAD leaves the default branch)')
    .option('--fail-on <severity>', 'Judge introduced findings with this severity as the failing threshold, over the project\'s')
    .option('--analyzers <ids>', 'Comma-separated analyzer IDs to run on both sides')
    .option('--json', 'Output the report as JSON')
    .option('--markdown', 'Output the report as Markdown (for a pull request or a job summary)')
    .action(async (pathArg: string, opts: ChangeFlags) => {
      const quiet = Boolean(opts.json || opts.markdown);
      if (!quiet) banner();
      const root = resolve(pathArg);
      const pathProblem = projectDirProblem(root);
      if (pathProblem) {
        error(pathProblem);
        process.exitCode = 1;
        return;
      }
      if (opts.failOn && !SEVERITIES.includes(opts.failOn as Severity)) {
        error(`--fail-on must be one of ${SEVERITIES.join(', ')}`);
        process.exitCode = 1;
        return;
      }
      const loaded = await loadConfig({ cwd: root });
      const selection = selectAnalyzers(opts.analyzers, loaded.config.analyzers.enabled, loaded.config.analyzers.disabled);
      for (const unknown of selection.unknown) warning(`No analyzer is called "${unknown}".`);
      const project = gateOf(loaded);
      const gate = opts.failOn ? withFailOn(project, opts.failOn as Severity) : project;

      let report: ChangeReport;
      try {
        report = await analyzeChange(loaded.projectRoot, {
          ...(opts.base ? { base: opts.base } : {}),
          analyze: { gate, factCacheFile: userFactCacheFile(loaded.projectRoot), ...(selection.ids ? { analyzerIds: selection.ids } : {}) },
          cache: fileCache(outputDirOf(loaded.config, loaded.projectRoot)),
          ...(quiet ? {} : { onStage: (_stage, detail) => info(dim(`${detail}…`)) }),
        });
      } catch (err) {
        // Not a git repository, or a base it does not have: said, never judged as passing
        error(err instanceof Error ? err.message : String(err));
        process.exitCode = 1;
        return;
      }

      if (opts.json) console.log(JSON.stringify(report, null, 2));
      else if (opts.markdown) process.stdout.write(changeMarkdown(report));
      else printReport(report);
      process.exitCode = report.verdict === 'pass' ? 0 : 2;
    });
}
