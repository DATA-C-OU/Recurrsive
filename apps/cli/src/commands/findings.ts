/**
 * @module @recurrsive/cli/commands/findings
 *
 * `recurrsive findings` — what the rules found in the latest analysis, asked
 * by how severe, category, health dimension, rule or where.
 *
 * The same listing the dashboard's Findings page and MCP's `list_findings_here`
 * give, by the one filter and in the one order every surface lists findings
 * (`findingsWhere` in @recurrsive/engine). A rule's findings stand under its
 * name once, each with its places; asked where, with its places there.
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import { OpportunityCategorySchema, SeveritySchema, counted, placeNames, plural, ruleOfFinding, type Finding } from '@recurrsive/core';
import { findingsWhere, HEALTH_DIMENSIONS, placesIn, type FindingsFilter } from '@recurrsive/engine';
import { ruleOf } from '@recurrsive/opportunities';
import { loadConfig } from '../config/loader.js';
import { wholeNumber } from '../options.js';
import { OTHER_ENGINE_NOTE, loadOpportunityManager, madeByAnotherEngine, outputDirOf, readAnalysisSummary, readFindings } from '../local/analysis-output.js';
import { bold, cyan, dim, error, header, info, severityBadge, warning } from '../output/terminal.js';

/** Findings listed when no --limit says otherwise. */
const LISTED = 50;

interface FindingsOptions extends FindingsFilter {
  limit: number;
  json?: boolean;
}

/** What a filter may be, where its values are a closed list. */
const VOCABULARY: ReadonlyArray<[keyof FindingsFilter, readonly string[]]> = [
  ['severity', SeveritySchema.options],
  ['category', OpportunityCategorySchema.options],
  ['dimension', HEALTH_DIMENSIONS],
];

/** What was asked that cannot be answered, in words; nothing when all of it can. */
function refused(options: FindingsOptions): string | undefined {
  for (const [name, values] of VOCABULARY) {
    const value = options[name];
    if (value !== undefined && !values.includes(value)) return `--${name} must be one of ${values.join(', ')}`;
  }
  return undefined;
}

/** A finding's line: its places (those asked about), the first by name and how many more. */
function placeLine(finding: Finding, path: string | undefined): string {
  const there = placesIn(finding, path);
  const { names, more } = placeNames(there, 1);
  const elsewhere = finding.locations.length - there.length;
  return [
    names[0] ?? '(no place named)',
    more > 0 ? ` and ${plural(more, 'more place')}` : '',
    elsewhere > 0 ? dim(` (${plural(elsewhere, 'place')} elsewhere)`) : '',
  ].join('');
}

/** The findings, each rule's under its name once: how severe, what, by which rule, and where its opportunity is shown. */
function printListing(shown: readonly Finding[], path: string | undefined, opportunityOf: ReadonlyMap<string, string>): void {
  let heading = '';
  for (const finding of shown) {
    const rule = ruleOfFinding(finding);
    const under = `${finding.severity}\n${rule}\n${finding.title}`;
    if (under !== heading) {
      heading = under;
      const opportunity = opportunityOf.get(rule);
      console.log(`\n  ${severityBadge(finding.severity)} ${bold(finding.title)}`);
      console.log(dim(`     ${rule} · ${finding.category}${opportunity ? ` · its opportunity: ${cyan(`recurrsive opportunities ${opportunity.slice(0, 8)}`)}` : ''}`));
    }
    console.log(`     ${placeLine(finding, path)}`);
  }
  console.log('');
}

/** Register the `findings` command on the Commander program. */
export function registerFindingsCommand(program: Command): void {
  program
    .command('findings')
    .description('List what the rules found in the latest analysis, the most severe first: asked by severity, category, rule, or where (a file or a directory)')
    .option('--severity <severity>', `Only findings of this severity (${SeveritySchema.options.join(', ')})`)
    .option('--category <category>', 'Only findings of this category')
    .option('--dimension <dimension>', `Only the findings a health dimension is scored from (${HEALTH_DIMENSIONS.join(', ')})`)
    .option('--analyzer <id>', 'Only the findings of this analyzer, by its ID')
    .option('--rule <id>', 'Only the findings of this rule, by its ID: what its opportunity is made of')
    .option('--path <text>', 'Only findings with a place whose path contains this text: a file or a directory')
    .option('--limit <n>', 'How many to list', wholeNumber(), LISTED)
    .option('--json', 'Output as JSON')
    .action(async (options: FindingsOptions) => {
      const no = refused(options);
      if (no) {
        error(no);
        process.exitCode = 1;
        return;
      }
      const { config, projectRoot } = await loadConfig();
      const outputDir = outputDirOf(config, projectRoot);
      const [summary, findings, manager] = [await readAnalysisSummary(outputDir), await readFindings(outputDir), await loadOpportunityManager(outputDir)];
      if (!summary || !findings) {
        error(`No analysis results in ${outputDir}. Run \`recurrsive analyze\` first.`);
        process.exitCode = 1;
        return;
      }

      const matching = findingsWhere(findings, options);
      const shown = matching.slice(0, options.limit);
      if (options.json) {
        console.log(JSON.stringify({ total: matching.length, findings: shown }, null, 2));
        return;
      }

      header('Findings');
      if (madeByAnotherEngine(summary)) warning(OTHER_ENGINE_NOTE);
      if (matching.length === 0) {
        info(findings.length === 0 ? 'The latest analysis reported no findings.' : `None of the ${plural(findings.length, 'finding')} of the latest analysis matches.`);
        return;
      }
      info(dim(`${shown.length < matching.length ? `The first ${counted(shown.length)} of ${counted(matching.length)}` : plural(matching.length, 'finding')}${matching.length < findings.length ? ` of the ${counted(findings.length)} of the latest analysis` : ''}, the most severe first.`));
      printListing(shown, options.path, new Map((manager?.list() ?? []).map((o) => [ruleOf(o), o.id])));
      if (shown.length < matching.length) info(dim(`List more with ${cyan('--limit <n>')}, or narrow with ${cyan('--rule')}, ${cyan('--path')}, ${cyan('--severity')}.`));
    });
}
