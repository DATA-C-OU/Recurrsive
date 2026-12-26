/**
 * @module @recurrsive/cli/commands/fix
 *
 * `recurrsive fix`: a fix of one case of an opportunity, written by the
 * language model you configured and proven by the rules. The model is shown
 * the files of the case; what it writes is made on a copy of the commit
 * analyzed and the rules are asked again: it holds when the rule that asked
 * for it finds the case no more, no rule finds anything new and every file
 * still parses. What does not hold it is told, and tries again.
 *
 * The change is printed as `git apply` takes it, and made in the working tree
 * with `--apply`, when it was proven. Exit code 0 when it was, 2 when it was
 * not, 1 when none could be written.
 *
 * @packageDocumentation
 */

import { join } from 'node:path';
import type { Command } from 'commander';
import { exampleFor } from '@recurrsive/analyzers';
import { CHECK_YOURSELF, placeName, plural, type Opportunity } from '@recurrsive/core';
import { git, gitLine, readStoredCode, sidesKeptIn, userFactCacheFile } from '@recurrsive/engine';
import { casesOf, ruleOf, type OpportunityCase } from '@recurrsive/opportunities';
import { llmFromEnvironment, whyNoFix, whyNoFixOf, writeFixAt, type FixStage, type WrittenFix } from '@recurrsive/reasoning';
import { loadConfig } from '../config/loader.js';
import { loadOpportunityManager, outputDirOf, readAnalysisSummary, readFindings } from '../local/analysis-output.js';
import { wholeNumber } from '../options.js';
import { banner, bold, cyan, dim, error, green, header, info, red, success, warning, withCode, yellow } from '../output/terminal.js';
import { selectAnalyzers } from './analyze.js';
import { resolveId } from './opportunities.js';

interface FixFlags {
  case?: number;
  apply?: boolean;
  json?: boolean;
}

/** What is being done, as a person waits for it. */
const STAGES: Readonly<Record<FixStage['is'], (answer: number) => string>> = {
  reading: () => 'Asking the rules what is there…',
  writing: (n) => (n === 1 ? 'The model writes a fix…' : `The rules refused it. The model writes another (${n})…`),
  proving: () => 'The rules read the change…',
};

/** A diff as a terminal shows it. */
const colored = (diff: string): string => diff.trimEnd().split('\n').map((l) => (/^(diff|index|---|\+\+\+) /.test(l) ? dim(l) : l.startsWith('+') ? green(l) : l.startsWith('-') ? red(l) : l.startsWith('@@') ? cyan(l) : l)).map((l) => `  ${l}`).join('\n');

/** The case asked for by its number in the opportunity's list, or the first a fix can be written of; refused with why. */
function chosenCase(cases: readonly OpportunityCase[], asked: number | undefined): OpportunityCase | string {
  const its = asked === undefined ? (cases.find((c) => whyNoFixOf(c) === null) ?? cases[0]) : cases[asked - 1];
  if (!its) return asked === undefined ? 'The latest analysis finds nothing of it, so there is nothing to change.' : `It has ${plural(cases.length, 'case')}: there is no case ${asked}.`;
  return whyNoFixOf(its) ?? its;
}

function printFix(fix: WrittenFix, o: Opportunity, applied: boolean): void {
  header(fix.proven ? 'A Fix, Proven by the Rules' : 'A Change, Not Proven');
  console.log(`  ${withCode(fix.says)}\n`);
  if (fix.diff) console.log(`${colored(fix.diff)}\n`);
  for (const why of fix.because) console.log(`  ${yellow('✗')} ${withCode(why)}`);
  if (fix.proven) console.log(`  ${green('✓')} ${withCode(fix.verdict ?? '')}`);
  for (const left of fix.leaves) console.log(`  ${dim('•')} ${bold('Left to you:')} ${withCode(left)}`);
  if (fix.proven && o.validation.check_yourself) console.log(`  ${dim('•')} ${bold(`${CHECK_YOURSELF}:`)} ${withCode(o.validation.check_yourself)}`);
  console.log(dim(`\n  Written by ${fix.model} for commit ${fix.commit.slice(0, 10)}, in ${plural(fix.answers, 'answer')}. Nothing of the project was run: read the change, and run its tests.`));
  if (fix.proven && !applied) console.log(`\n  ${dim('To make it in your working tree, add')} ${cyan('--apply')}${dim(', or give the output of')} ${cyan('--json')} ${dim('to your own tools.')}`);
  console.log('');
}

/** Register the `fix` command on the Commander program. */
export function registerFixCommand(program: Command): void {
  program
    .command('fix')
    .description('Have the language model you configured write a fix of an opportunity, and the rules prove it on a copy of the commit (RECURRSIVE_LLM_API_KEY; it costs tokens)')
    .argument('<id>', 'The opportunity: its id, or the first characters of it that the list shows')
    .option('--case <n>', 'Which of its cases, by its number in `recurrsive opportunities <id>` (default: the first a fix can be written of)', wholeNumber())
    .option('--apply', 'Make the change in the working tree, when the rules proved it')
    .option('--json', 'Output the fix as JSON, with its diff')
    .action(async (ref: string, opts: FixFlags) => {
      const refuse = (why: string): void => {
        error(why);
        process.exitCode = 1;
      };
      if (!opts.json) banner();
      const loaded = await loadConfig();
      const outputDir = outputDirOf(loaded.config, loaded.projectRoot);
      const manager = await loadOpportunityManager(outputDir);
      const summary = await readAnalysisSummary(outputDir);
      if (!manager || !summary) return refuse('There is no analysis to fix anything of. Run `recurrsive analyze` first.');
      const id = resolveId(manager, ref);
      if (!id) return;
      const opportunity = manager.get(id)!;
      const { steps, cases } = casesOf(opportunity, (await readFindings(outputDir)) ?? [], { kept: await readStoredCode(outputDir), commit: summary.commit });
      const its = whyNoFix(opportunity, steps) ?? chosenCase(cases, opts.case);
      if (typeof its === 'string') return refuse(its);
      const { commit } = summary;
      if (!commit) return refuse('It was analyzed without a commit, and a fix is proven on the files of one: commit, and run `recurrsive analyze` again.');
      const llm = llmFromEnvironment();
      if (!llm) return refuse('A fix is written by a language model, and none is configured: set RECURRSIVE_LLM_API_KEY (RECURRSIVE_LLM_PROVIDER and RECURRSIVE_LLM_MODEL choose which one; Claude by default).');

      if (!opts.json) info(`${withCode(its.statement)} ${dim(its.locations[0] ? placeName(its.locations[0]) : '')}`);
      const root = loaded.projectRoot;
      const { ids: analyzerIds } = selectAnalyzers(undefined, loaded.config.analyzers.enabled, loaded.config.analyzers.disabled);
      let fix: WrittenFix;
      try {
        fix = await writeFixAt(root, { opportunity, case: its, example: exampleFor(ruleOf(opportunity), its.locations[0]?.file) ?? undefined, commit }, llm.adapter, {
          analyze: { factCacheFile: userFactCacheFile(root), ...(analyzerIds ? { analyzerIds } : {}) },
          cache: sidesKeptIn(join(outputDir, 'commits')),
          ...(opts.json ? {} : { onStage: ({ is, answer }) => info(dim(STAGES[is](answer))) }),
        });
      } catch (err) {
        return refuse(err instanceof Error ? err.message : String(err));
      }

      let applied = false;
      if (opts.apply && fix.proven) {
        try {
          await git(root, ['apply', '--whitespace=nowarn', '-'], fix.diff);
          applied = true;
        } catch {
          warning(`The working tree is not as it was at ${commit.slice(0, 10)} where the change goes, so it was not made.${await headMoved(root, commit)}`);
        }
      }
      if (opts.json) console.log(JSON.stringify({ ...fix, applied }, null, 2));
      else {
        printFix(fix, opportunity, applied);
        if (applied) success('Made in your working tree. Run the project\'s tests, then `recurrsive analyze` after you commit: it records the fix as verified.');
        else if (opts.apply && !fix.proven) warning('It was not made: only a change the rules proved is.');
      }
      process.exitCode = fix.proven ? 0 : 2;
    });
}

const headMoved = async (root: string, commit: string): Promise<string> => ((await gitLine(root, ['rev-parse', 'HEAD']).catch(() => commit)) === commit ? '' : ' The branch has moved since the analysis: run `recurrsive analyze` again.');
