/**
 * @module cli/commands/fix
 *
 * `fix`: a fix of one case of an opportunity, written by the
 * language model you configured and proven by the rules. The model is shown
 * the files of the case and how the rest of the project does the same thing;
 * what it writes is made on a copy of the commit
 * analyzed and the rules are asked again: it holds when the rule that asked
 * for it finds the case no more, no rule finds anything new, every file still
 * parses and every import still leads to a file. What does not hold it is told, and tries again.
 *
 * The change is printed as `git apply` takes it, and made in the working tree
 * with `--apply`, when it was proven. Exit code 0 when it was, 2 when it was
 * not, 1 when none could be written.
 *
 * @packageDocumentation
 */

import { join } from 'node:path';
import type { Command } from 'commander';
import { exampleFor } from '#analyzers';
import { PRODUCT, CHECK_YOURSELF, placeName, plural, type Opportunity } from '#core';
import { git, gitLine, readStoredCode, sidesKeptIn, userFactCacheFile } from '#engine';
import { casesOf, ruleOf, type OpportunityCase } from '#opportunities';
import { llmFromEnvironment, whyNoFix, whyNoFixOf, writeFixAt, type FixStage, type LLMAdapter, type WrittenFix } from '#reasoning';
import { loadConfig } from '../config/loader.js';
import { loadOpportunityManager, outputDirOf, readAnalysisSummary, readFindings } from '../local/analysis-output.js';
import { wholeNumber } from '../options.js';
import { banner, bold, cyan, dim, error, green, header, info, red, success, warning, withCode, yellow } from '../output/terminal.js';
import { selectAnalyzers } from './analyze.js';
import { idOf } from './opportunities.js';

interface FixFlags {
  case?: number;
  apply?: boolean;
  json?: boolean;
}

/** What is being done, as a person waits for it. */
const STAGES: Readonly<Record<FixStage['is'], (answer: number) => string>> = {
  reading: () => 'Asking the rules what is there…',
  looking: () => 'Looking at how the rest of the project does it…',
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

function printFix(fix: WrittenFix, o: Opportunity, { asked, applied }: { asked: boolean; applied: boolean }): void {
  header(fix.proven ? 'A Fix, Proven by the Rules' : 'A Change, Not Proven');
  console.log(`  ${withCode(fix.says)}\n`);
  if (fix.diff) console.log(`${colored(fix.diff)}\n`);
  for (const why of fix.because) console.log(`  ${yellow('✗')} ${withCode(why)}`);
  if (fix.proven) console.log(`  ${green('✓')} ${withCode(fix.verdict ?? '')}`);
  for (const left of fix.leaves) console.log(`  ${dim('•')} ${bold('Left to you:')} ${withCode(left)}`);
  if (fix.proven && o.validation.check_yourself) console.log(`  ${dim('•')} ${bold(`${CHECK_YOURSELF}:`)} ${withCode(o.validation.check_yourself)}`);
  console.log(dim(`\n  Written by ${fix.model} for commit ${fix.commit.slice(0, 10)}, in ${plural(fix.answers, 'answer')}. Nothing of the project was run: read the change, and run its tests.`));
  if (fix.proven && !asked) {
    console.log(`\n  ${dim('To make it in your working tree, add')} ${cyan('--apply')}${fix.applies ? `${dim(', or give the output of')} ${cyan('--json')} ${dim('to your own tools')}` : ''}${dim('.')}`);
    if (!fix.applies) console.log(dim('  A credential in these lines is redacted, so what is printed is no patch.'));
  }
  console.log('');
  if (applied) success(`Made in your working tree. Run the project's tests, then \`${PRODUCT.command} analyze\` after you commit: it records the fix as verified.`);
  else if (asked && !fix.proven) warning('It was not made: only a change the rules proved is.');
}

/** What a fix is written of: the case, in the project as it was analyzed. */
interface ToFix {
  root: string;
  commit: string;
  opportunity: Opportunity;
  its: OpportunityCase;
  analyze: { factCacheFile: string; analyzerIds?: string[] };
  /** Where the analyses of commits are kept. */
  sides: string;
}

/** What was asked for, from the latest analysis; or why no fix can be written of it, in a sentence. */
async function whatToFix(ref: string, asked: number | undefined): Promise<ToFix | string> {
  const { config, projectRoot: root } = await loadConfig();
  const outputDir = outputDirOf(config, root);
  const [manager, summary] = [await loadOpportunityManager(outputDir), await readAnalysisSummary(outputDir)];
  if (!manager || !summary) return `There is no analysis to fix anything of. Run \`${PRODUCT.command} analyze\` first.`;
  const found = idOf(manager, ref);
  if ('problem' in found) return found.problem;
  const opportunity = manager.get(found.id)!;
  const { steps, cases } = casesOf(opportunity, (await readFindings(outputDir)) ?? [], { kept: await readStoredCode(outputDir), commit: summary.commit });
  const its = whyNoFix(opportunity, steps) ?? chosenCase(cases, asked);
  if (typeof its === 'string') return its;
  if (!summary.commit) return `It was analyzed without a commit, and a fix is proven on the files of one: commit, and run \`${PRODUCT.command} analyze\` again.`;
  const { ids: analyzerIds } = selectAnalyzers(undefined, config.analyzers.enabled, config.analyzers.disabled);
  return { root, commit: summary.commit, opportunity, its, analyze: { factCacheFile: userFactCacheFile(root), ...(analyzerIds ? { analyzerIds } : {}) }, sides: join(outputDir, 'commits') };
}

/** Make the change in the working tree; whether it is there now. Said why when it does not go in. */
async function makeIt({ root, commit }: ToFix, patch: string): Promise<boolean> {
  try {
    await git(root, ['apply', '--whitespace=nowarn', '-'], patch);
    return true;
  } catch {
    const moved = (await gitLine(root, ['rev-parse', 'HEAD']).catch(() => commit)) !== commit;
    warning(`The working tree is not as it was at ${commit.slice(0, 10)} where the change goes, so it was not made.${moved ? ` The branch has moved since the analysis: run \`${PRODUCT.command} analyze\` again.` : ''}`);
    return false;
  }
}

/** Have it written, said as it happens unless `quiet`, and made where that was asked for and it was proven. */
async function writeIt(toFix: ToFix, adapter: LLMAdapter, { apply, quiet }: { apply: boolean; quiet: boolean }): Promise<{ fix: WrittenFix; applied: boolean }> {
  const { root, commit, opportunity, its, analyze, sides } = toFix;
  const example = exampleFor(ruleOf(opportunity), its.locations[0]?.file) ?? undefined;
  const { fix, patch } = await writeFixAt(root, { opportunity, case: its, example, commit }, adapter, {
    analyze, cache: sidesKeptIn(sides), ...(quiet ? {} : { onStage: ({ is, answer }) => info(dim(STAGES[is](answer))) }),
  });
  return { fix, applied: apply && fix.proven ? await makeIt(toFix, patch) : false };
}

/** Register the `fix` command on the Commander program. */
export function registerFixCommand(program: Command): void {
  program
    .command('fix')
    .description(`Have the language model you configured write a fix of an opportunity, and the rules prove it on a copy of the commit (${PRODUCT.setting('LLM_API_KEY')}; it costs tokens)`)
    .argument('<id>', 'The opportunity: its id, or the first characters of it that the list shows')
    .option('--case <n>', `Which of its cases, by its number in \`${PRODUCT.command} opportunities <id>\` (default: the first a fix can be written of)`, wholeNumber())
    .option('--apply', 'Make the change in the working tree, when the rules proved it')
    .option('--json', 'Output the fix as JSON, with its diff')
    .action(async (ref: string, { case: asked, apply = false, json = false }: FixFlags) => {
      if (!json) banner();
      const toFix = await whatToFix(ref, asked);
      const llm = llmFromEnvironment();
      if (typeof toFix === 'string' || !llm) {
        error(typeof toFix === 'string' ? toFix : `A fix is written by a language model, and none is configured: set ${PRODUCT.setting('LLM_API_KEY')} (${PRODUCT.setting('LLM_PROVIDER')} and ${PRODUCT.setting('LLM_MODEL')} choose which one; Claude by default).`);
        process.exitCode = 1;
        return;
      }
      if (!json) info(`${withCode(toFix.its.statement)} ${dim(toFix.its.locations[0] ? placeName(toFix.its.locations[0]) : '')}`);
      try {
        const { fix, applied } = await writeIt(toFix, llm.adapter, { apply, quiet: json });
        if (json) console.log(JSON.stringify({ ...fix, applied }, null, 2));
        else printFix(fix, toFix.opportunity, { asked: apply, applied });
        process.exitCode = fix.proven ? 0 : 2;
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
        process.exitCode = 1;
      }
    });
}
