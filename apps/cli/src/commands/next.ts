/**
 * @module cli/commands/next
 *
 * `next`: what to do now, and why. The one thing to do next with
 * its code, then every opportunity of the latest analysis that asks
 * something, once, in the first section it fits; and what that analysis
 * found fixed. The dashboard's Overview and MCP's `what_next_here` say the same.
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import type { Opportunity } from '#core';
import { PRODUCT, hoursSaid, placeShown, plural, counted } from '#core';
import { projectInbox, readStoredCode, storedCoverage, type ProjectInbox } from '#engine';
import { casesOf, isClosed, type InboxItem, type OpportunityCases } from '#opportunities';
import { gateOf, loadConfig } from '../config/loader.js';
import { OTHER_ENGINE_NOTE, loadOpportunityManager, madeByAnotherEngine, outputDirOf, readAnalysisSummary, readFindings } from '../local/analysis-output.js';
import { printCode, printSteps } from '../output/cases.js';
import { bold, cyan, dim, error, header, info, severityBadge, success, warning, withCode, yellow } from '../output/terminal.js';

/** How many of a section are listed before the rest are counted. */
const ITEMS_SHOWN = 10;

/** The commands that do what an item asks, where a command does. */
function commandsFor(item: InboxItem): string[] {
  const id = item.id.slice(0, 8);
  if (item.action === 'decide') return [`${PRODUCT.command} opportunities --accept ${id}`, `${PRODUCT.command} opportunities --reject ${id} --reason "<why>"`];
  return item.action === 'analyze' ? [`${PRODUCT.command} analyze`] : [`${PRODUCT.command} opportunities ${id}`, `${PRODUCT.command} opportunities --prompt ${id}   # for your coding agent`];
}

/** The one thing to do next: what is wrong, with the code of its first place, why it comes first, and what to run. */
function printNext(item: InboxItem, { steps, cases, case_count }: OpportunityCases): void {
  header('Do This Next');
  console.log(`  ${severityBadge(item.severity)} ${bold(item.title)}  ${dim(item.id.slice(0, 8))}`);
  const [first] = cases;
  if (first) {
    // What the code added stands first: it is what the gate fails on, and the rest was there
    if (first.added) console.log(`\n  ${yellow('Added since this was first found:')}`);
    console.log(`${first.added ? '' : '\n'}  ${withCode(first.statement)}`);
    const [place] = first.locations;
    if (place) {
      const { name, note } = placeShown(place);
      console.log(`     ${cyan(name)}${note ? dim(` (${note})`) : ''}`);
      printCode(place);
    }
  }
  console.log(`\n  ${bold('Why first:')} ${item.why}`);
  console.log(`  ${bold('What to do:')} ${withCode(item.next)}`);
  for (const command of commandsFor(item)) console.log(`     ${cyan(command)}`);
  printSteps({ steps, case_count });
}

/** One line of a section: how grave, what, where, how long, and the ID a decision is recorded with. */
function itemLine(item: InboxItem): string {
  const where = item.first_place ? `${item.first_place}${item.places > 1 ? ` and ${counted(item.places - 1)} more` : ''}` : '';
  const about = [where, item.action && item.effort_hours !== null ? `~${hoursSaid(item.effort_hours)}` : ''].filter(Boolean).join(' · ');
  return `  ${severityBadge(item.severity)} ${item.title}  ${dim(item.id.slice(0, 8))}${about ? `\n     ${dim(about)}` : ''}`;
}

function printInbox(inbox: ProjectInbox, all: boolean): void {
  for (const section of inbox.sections) {
    header(`${section.title} (${section.items.length})`);
    const rest = section.items.filter((i) => i.id !== inbox.next?.id);
    console.log(dim(`  ${section.says}${rest.length < section.items.length ? ' The first is above.' : ''}`));
    for (const item of all ? rest : rest.slice(0, ITEMS_SHOWN)) {
      console.log(itemLine(item));
      // Of one the analysis closed, what became of it, and what it could not see; of one that waits for time, when it can be known
      if (isClosed(item) || (item.action === null && item.next !== '')) console.log(`     ${dim(item.why)}${item.next === '' ? '' : ` ${withCode(item.next)}`}`);
    }
    if (!all && rest.length > ITEMS_SHOWN) console.log(dim(`  and ${plural(rest.length - ITEMS_SHOWN, 'more', 'more')}: ${PRODUCT.command} next --all`));
  }
  console.log('');
  info(inbox.gate.summary);
}

/**
 * Register the `next` command on the given Commander program.
 *
 * @param program - The root Commander program.
 */
export function registerNextCommand(program: Command): void {
  program
    .command('next')
    .description('What to do now, and why: the one thing to do next with its code, then everything that asks for a decision, a fix or an analysis')
    .option('--all', 'List every opportunity of each section')
    .option('--json', 'Output it as JSON')
    .action(async (options: { all?: boolean; json?: boolean }) => {
      const loaded = await loadConfig();
      const outputDir = outputDirOf(loaded.config, loaded.projectRoot);
      const manager = await loadOpportunityManager(outputDir);
      const summary = await readAnalysisSummary(outputDir);
      if (!manager || !summary) {
        error(`Nothing to say yet. Run \`${PRODUCT.command} analyze\` first.`);
        process.exitCode = 1;
        return;
      }
      const kept = await readStoredCode(outputDir);
      const inbox = projectInbox({ opportunities: manager.list(), coverage: storedCoverage(summary.coverage), inForce: gateOf(loaded), since: summary.analyzed_at, kept });
      if (options.json) {
        console.log(JSON.stringify(inbox, null, 2));
        return;
      }
      if (madeByAnotherEngine(summary)) warning(OTHER_ENGINE_NOTE);
      if (inbox.next) {
        const opportunity: Opportunity = manager.get(inbox.next.id)!;
        printNext(inbox.next, casesOf(opportunity, (await readFindings(outputDir)) ?? [], { kept }));
      } else {
        success('Nothing to do: no opportunity asks for a decision, a fix or an analysis.');
      }
      printInbox(inbox, options.all === true);
    });
}
