/**
 * @module @recurrsive/cli/commands/opportunities
 *
 * `recurrsive opportunities` — View and manage opportunities.
 *
 * Lists them with filters, shows one in full, and records decisions
 * (accept, reject). The report of the analysis, in any format, is
 * `recurrsive report`.
 *
 * @packageDocumentation
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Command } from 'commander';
import type { OpportunityCategory, OpportunityStatus, Opportunity } from '@recurrsive/core';
import { CHECK_YOURSELF, evidenceLines, hoursSaid, namesOf, OPPORTUNITY_KINDS, placeName, plural, counted } from '@recurrsive/core';
import { readStoredCode } from '@recurrsive/engine';
import { debateLine, debateRoundLines, EXPLANATION_ATTRIBUTION, fixPrompt, problemStatements, readingLine } from '@recurrsive/presentation';
import { casesOf, OpportunityManager, priorityFormula, rankingOf, ruleOf, type OpportunityCases, type Ranking } from '@recurrsive/opportunities';
import { loadConfig } from '../config/loader.js';
import { OTHER_ENGINE_NOTE, madeByAnotherEngine, readAnalysisSummary, readFindings } from '../local/analysis-output.js';
import {
  header,
  success,
  error,
  warning,
  info,
  bold,
  cyan,
  dim,
  green,
  withCode,
  yellow,
  red,
  magenta,
  table,
  severityColor,
  severityBadge,
} from '../output/terminal.js';
import { printCases, printSteps } from '../output/cases.js';
import { wholeNumber } from '../options.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Load the OpportunityManager from the saved opportunities file.
 *
 * @param projectRoot - The project root directory.
 * @param outputDir - The .recurrsive output directory name.
 * @returns Loaded OpportunityManager or null if no data.
 */
async function loadOpportunities(
  projectRoot: string,
  outputDir: string,
): Promise<OpportunityManager | null> {
  const filePath = join(projectRoot, outputDir, 'opportunities.json');

  if (!existsSync(filePath)) {
    return null;
  }

  const manager = new OpportunityManager();
  try {
    await manager.load(filePath);
    return manager;
  } catch {
    return null;
  }
}

/**
 * Save the OpportunityManager back to disk.
 *
 * @param manager - The manager to save.
 * @param projectRoot - The project root directory.
 * @param outputDir - The .recurrsive output directory name.
 */
async function saveOpportunities(
  manager: OpportunityManager,
  projectRoot: string,
  outputDir: string,
): Promise<void> {
  const filePath = join(projectRoot, outputDir, 'opportunities.json');
  await manager.save(filePath);
}

/** What it is, at a glance: how grave, of what kind, where it stands and ranks, what it takes; and why it matters. */
function printSummary(opp: Opportunity, ranking?: Ranking): void {
  const hours = opp.effort.estimated_hours;
  console.log('');
  console.log(bold(`  ${opp.title}`));
  console.log(`  ${severityColor(opp.severity)} · ${opp.category} · ${OPPORTUNITY_KINDS[opp.type].one} · ${formatStatus(opp.status)}  ${dim(opp.id)}`);
  console.log(`  ${[
    ranking ? (ranking.rank === null ? 'not ranked (decided)' : `rank ${ranking.rank} of ${ranking.of} open`) : '',
    hours !== undefined ? `~${hoursSaid(hours)} of effort` : '',
    `${Math.round(opp.confidence * 100)}% confidence`,
  ].filter(Boolean).join(' · ')}`);
  console.log(`\n  ${withCode(opp.expected_impact.summary)}`);
}

/** The quantified range when there is one, or what is missing to state it. */
function impactText({ quantification: q }: Opportunity['expected_impact']): string {
  if (q?.status === 'quantified') return `${q.metric}: ${q.low}–${q.high} ${q.unit}${q.period ? ` per ${q.period}` : ''}. ${q.formula}${q.assumptions.length > 0 ? `. Assumes: ${q.assumptions.join('; ')}` : ''}`;
  return q?.missing_data.length ? `not quantified; it needs ${q.missing_data.join('; ')}` : 'not quantified: no runtime data measures this effect';
}

/** What it was found on, for an opportunity the latest analysis found nothing of: the first evidence items with their source, and the first locations. */
function printEvidence(opp: Opportunity): void {
  if (opp.evidence.length > 0) {
    header('Evidence');
    for (const ev of opp.evidence.slice(0, 5)) {
      const [description, ...commits] = evidenceLines(ev);
      console.log(`  ${dim('•')} [${ev.type}] ${description}`);
      for (const commit of commits) console.log(`      ${commit}`);
      console.log(`    ${dim(`Source: ${ev.source} · Confidence: ${Math.round(ev.confidence * 100)}%`)}`);
    }
  }
  if (opp.locations.length > 0) {
    header('Locations');
    for (const loc of opp.locations.slice(0, 10)) console.log(`  ${dim('→')} ${placeName(loc)}`);
  }
}

/** What was decided, or how to decide it. */
function printDecision(opp: Opportunity): void {
  const id = opp.id.slice(0, 8);
  if (opp.status !== 'proposed') {
    if (!opp.decision_reason) return;
    header('Decision');
    console.log(`  ${opp.decision_reason}`);
    return;
  }
  header('Decide');
  if (opp.decision_reason) console.log(`  ${opp.decision_reason}\n`);
  console.log(`  ${cyan(`recurrsive opportunities --accept ${id}`)}`);
  console.log(`  ${cyan(`recurrsive opportunities --reject ${id} --reason "<why>"`)}`);
}

/** What the numbers rest on, a line each: the formula of its rank, how the effort and the confidence were made, the impact, the fix's own risk. */
function printBasis(opp: Opportunity, ranking?: Ranking): void {
  header('What It Rests On');
  const row = (name: string, text: string): void => console.log(`  ${bold(name.padEnd(12))} ${text}`);
  if (ranking && ranking.rank !== null) row('Priority', priorityFormula(ranking));
  const effort = (opp.assumptions ?? []).find((a) => a.startsWith('Effort'));
  row('Effort', effort ?? `size ${opp.effort.t_shirt.toUpperCase()}`);
  if (opp.reasoning?.reasoning_trace) row('Confidence', opp.reasoning.reasoning_trace);
  row('Impact', impactText(opp.expected_impact));
  // The fix's risk, said as the fix's: the severity above is the problem's
  row('Fix risk', `${opp.risk.level}. ${[opp.risk.description, ...opp.risk.mitigations].filter(Boolean).join(' ')}`);
  row('Rule', `${ruleOf(opp)}  ${dim(`with an example: recurrsive rules ${ruleOf(opp)}`)}`);
  if (opp.known_as) row('Also called', namesOf(opp.known_as));

  header('How a Fix Is Verified');
  for (const s of opp.validation.steps) console.log(`  ${dim('•')} ${s.description}`);
  if (opp.validation.success_criteria.length > 0) {
    console.log(`\n  ${bold('Success criteria:')}`);
    for (const c of opp.validation.success_criteria) console.log(`    • ${c}`);
  }
  if (opp.validation.check_yourself) console.log(`\n  ${bold(`${CHECK_YOURSELF}:`)} ${withCode(opp.validation.check_yourself)}`);
}

/**
 * An opportunity in full, in the order its page in the dashboard has: what to
 * change first, what is wrong with the code of each place, how to fix it, the decision, then what
 * it rests on, how the fix is verified and the model's reading when there is
 * one.
 */
function printDetail(opp: Opportunity, cases: OpportunityCases, ranking?: Ranking): void {
  printSummary(opp, ranking);
  printSteps(cases);

  if (cases.cases.length > 0) {
    printCases(cases);
  } else {
    header('What Is Wrong');
    for (const statement of problemStatements(opp.problem)) console.log(`  ${withCode(statement)}`);
    printEvidence(opp);
  }

  header('How to Fix It');
  console.log(`  ${withCode(opp.recommendation)}`);

  printDecision(opp);
  printBasis(opp, ranking);
  if (opp.explanation) printExplanation(opp);

  console.log('');
}

/**
 * The model's reading of an opportunity (`recurrsive analyze --explain`):
 * what is wrong here, each location it read with its verdict and how a
 * debate left it, what the priority and the effort mean here, a fix plan.
 */
function printExplanation(opp: Opportunity): void {
  const e = opp.explanation;
  if (!e) return;
  header('The Model\'s Reading');
  console.log(dim(`  ${EXPLANATION_ATTRIBUTION} (${e.model}, ${e.generated_at.slice(0, 10)})`));
  console.log('');
  console.log(`  ${e.summary}`);
  if (e.findings.length > 0) {
    console.log(`\n  ${bold(`Findings checked (${counted(e.findings.length)} of ${plural(opp.locations.length, 'location')}, those whose code the model read):`)}`);
    for (const f of e.findings) {
      const debate = debateLine(f);
      console.log(`  ${dim('•')} ${readingLine(f)}`);
      if (debate) console.log(dim(`    ${debate}`));
      for (const line of f.debate ? debateRoundLines(f.debate) : []) console.log(dim(`      ${line}`));
    }
  }
  console.log(`\n  ${bold('Priority here:')} ${e.priority}`);
  console.log(`\n  ${bold('Effort here:')} ${e.effort}`);
  console.log(`\n  ${bold('Fix plan:')}`);
  e.steps.forEach((step, i) => console.log(`  ${i + 1}. ${step}`));
  if (e.caveats.length > 0) {
    console.log(`\n  ${bold('Caveats:')}`);
    for (const c of e.caveats) console.log(`  ${dim('•')} ${c}`);
  }
}

/**
 * Format a status string with color.
 *
 * @param status - Opportunity status.
 * @returns Colored status string.
 */
function formatStatus(status: OpportunityStatus): string {
  switch (status) {
    case 'proposed':
      return yellow('PROPOSED');
    case 'accepted':
      return green('ACCEPTED');
    case 'rejected':
      return red('REJECTED');
    case 'in_progress':
      return cyan('IN PROGRESS');
    case 'implemented':
      return green('IMPLEMENTED');
    case 'validated':
      return bold(green('VALIDATED'));
    case 'archived':
      return dim('ARCHIVED');
  }
}

// ---------------------------------------------------------------------------
// Command Registration
// ---------------------------------------------------------------------------

interface OpportunitiesOptions {
  filter?: string;
  status?: string;
  top?: number;
  detail?: string;
  prompt?: string;
  accept?: string[];
  reject?: string[];
  reopen?: string[];
  undo?: string[];
  reason?: string;
  falsePositive?: boolean;
  json?: boolean;
}

/** The one opportunity an id names, or the 8-character prefix the list shows; why not, when it names none or several. */
export function idOf(manager: OpportunityManager, ref: string): { id: string } | { problem: string } {
  const matches = manager.get(ref) ? [ref] : manager.list().filter((o) => o.id.startsWith(ref)).map((o) => o.id);
  const [id] = matches;
  if (id === undefined) return { problem: `Opportunity not found: ${ref}` };
  return matches.length === 1 ? { id } : { problem: `ID prefix "${ref}" matches ${matches.length} opportunities; use more characters.` };
}

/** The same, for a command that says itself why there is none. */
function resolveId(manager: OpportunityManager, ref: string): string | undefined {
  const found = idOf(manager, ref);
  if ('id' in found) return found.id;
  error(found.problem);
  process.exitCode = 1;
  return undefined;
}

/** What each option that decides does to one opportunity, and how it is said. */
const DECISIONS = {
  accept: { verb: 'Accepted', apply: (m, id, o) => m.updateStatus(id, 'accepted', o.reason ?? 'Accepted via CLI') },
  reject: { verb: 'Rejected', apply: (m, id, o) => m.updateStatus(id, 'rejected', o.reason ?? 'Rejected via CLI', { falsePositive: o.falsePositive === true }) },
  reopen: { verb: 'Reopened', apply: (m, id, o) => m.updateStatus(id, 'proposed', o.reason ?? 'Reopened via CLI') },
  undo: { verb: 'Undone', apply: (m, id) => m.undo(id) },
} as const satisfies Record<string, { verb: string; apply: (manager: OpportunityManager, id: string, opts: OpportunitiesOptions) => Opportunity }>;

type Decision = keyof typeof DECISIONS;

/** The option that decides, when one was given. */
const decisionIn = (opts: OpportunitiesOptions): Decision | undefined => (Object.keys(DECISIONS) as Decision[]).find((d) => opts[d]);

/** --accept, --reject, --reopen or --undo: recorded for each opportunity named. One it cannot be done to is said, and the others are decided. */
async function decide(manager: OpportunityManager, decision: Decision, opts: OpportunitiesOptions, projectRoot: string, outputDir: string): Promise<void> {
  const { verb, apply } = DECISIONS[decision];
  const done: string[] = [];
  for (const ref of opts[decision]!) {
    const id = resolveId(manager, ref);
    if (!id) continue;
    try {
      const opp = apply(manager, id, opts);
      done.push(id.slice(0, 8));
      success(`${verb}: ${bold(opp.title)}${decision === 'undo' ? ` (${opp.status.replace('_', ' ')} again)` : ''}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      // A closed opportunity is opened again before it is decided anew: said, so the way out is not a guess
      error(/Allowed transitions: proposed$/.test(message) ? `${message}. Reopen it first: recurrsive opportunities --reopen ${ref}` : message);
      process.exitCode = 1;
    }
  }
  if (done.length === 0) return;
  await saveOpportunities(manager, projectRoot, outputDir);
  if (decision !== 'undo') info(`By mistake? ${dim(`recurrsive opportunities --undo ${done.join(' ')}`)}`);
}

/** The opportunity `ref` names, by id, id prefix or a word of its title; said when there is none. */
function named(manager: OpportunityManager, ref: string): Opportunity | undefined {
  const opp = manager.get(ref) ?? manager.list().find((o) => o.id.startsWith(ref) || o.title.toLowerCase().includes(ref.toLowerCase()));
  if (opp) return opp;
  error(`Opportunity not found: ${ref}`);
  process.exitCode = 1;
  return undefined;
}

/** --prompt: what hands an opportunity to a coding agent, alone on the output so that it can be given to one. */
async function showPrompt(manager: OpportunityManager, ref: string, outputDir: string, commit: string | null | undefined): Promise<void> {
  const opp = named(manager, ref);
  if (!opp) return;
  const prompt = fixPrompt(opp, casesOf(opp, (await readFindings(outputDir)) ?? [], { kept: await readStoredCode(outputDir) }), commit);
  if (prompt === null) {
    error(`It is ${opp.status}: there is nothing to fix. Reopen it first: recurrsive opportunities --reopen ${opp.id.slice(0, 8)}`);
    process.exitCode = 1;
    return;
  }
  console.log(prompt);
}

/** An id given: one opportunity in full. */
async function showDetail(manager: OpportunityManager, ref: string, outputDir: string): Promise<void> {
  const opp = named(manager, ref);
  if (!opp) return;
  const cases = casesOf(opp, (await readFindings(outputDir)) ?? [], { kept: await readStoredCode(outputDir) });
  printDetail(opp, cases, rankingOf(manager.list()).get(opp.id));
}

/** The list, filtered, as a table or (--json) as stored with where each ranks among the open ones. */
function listOpportunities(manager: OpportunityManager, opts: OpportunitiesOptions): void {
  if (!opts.json) header('Opportunities');
  const filters: { category?: OpportunityCategory; status?: OpportunityStatus } = {
    ...(opts.filter ? { category: opts.filter as OpportunityCategory } : {}),
    ...(opts.status ? { status: opts.status as OpportunityStatus } : {}),
  };
  const all = manager.list();
  const opportunities = manager.list(filters).slice(0, opts.top || undefined);
  if (opts.json) {
    const ranking = rankingOf(all);
    console.log(JSON.stringify({ total: manager.count, opportunities: opportunities.map((o) => ({ ...o, ranking: ranking.get(o.id) ?? null })) }, null, 2));
    return;
  }
  if (opportunities.length === 0) {
    info('No opportunities match the current filters.');
    return;
  }
  const byType = new Map<string, number>();
  for (const opp of all) byType.set(opp.type, (byType.get(opp.type) ?? 0) + 1);
  // Three kinds of opportunity, each under its own word: the whole list is the opportunities
  console.log(
    `  ${bold('Total:')} ${manager.count}  │  ` +
      `${red(`${OPPORTUNITY_KINDS.risk.many}:`)} ${byType.get('risk') ?? 0}  │  ` +
      `${yellow(`${OPPORTUNITY_KINDS.debt.many}:`)} ${byType.get('debt') ?? 0}  │  ` +
      `${magenta(`${OPPORTUNITY_KINDS.opportunity.many}:`)} ${byType.get('opportunity') ?? 0}`,
  );
  console.log('');
  const rows = opportunities.map((opp) => [
    severityBadge(opp.severity),
    opp.title.slice(0, 50) + (opp.title.length > 50 ? '…' : ''),
    opp.category,
    OPPORTUNITY_KINDS[opp.type].one,
    formatStatus(opp.status),
    `${Math.round(opp.confidence * 100)}%`,
    opp.id.slice(0, 8),
  ]);
  console.log(table(['', 'Title', 'Category', 'Kind', 'Status', 'Conf', 'ID'], rows));
  console.log('');
  console.log(dim('  Use ') + cyan(`recurrsive opportunities <id>`) + dim(' for full details.'));
  console.log(dim('  Use ') + cyan(`recurrsive opportunities --accept <id>`) + dim(' to accept an opportunity.'));
  console.log('');
}

/**
 * Register the `opportunities` command on the Commander program.
 *
 * @param program - The Commander program instance.
 */
export function registerOpportunitiesCommand(program: Command): void {
  program
    .command('opportunities')
    .alias('opps')
    .description('View and manage opportunities')
    .argument('[id]', 'Show this opportunity in full: its id, or the first characters of it that the list shows')
    .option('--filter <category>', 'Filter by category')
    .option('--status <status>', 'Filter by status')
    .option('--top <n>', 'Show top N opportunities', wholeNumber())
    .option('--detail <id>', 'The same as giving the id alone')
    .option('--prompt <id>', 'Print the prompt that hands an opportunity to a coding agent, and nothing else')
    .option('--accept <id...>', 'Accept opportunities')
    .option('--reject <id...>', 'Reject opportunities')
    .option('--reopen <id...>', 'Reopen opportunities that were rejected or archived: they are open again, and judged by the gate')
    .option('--undo <id...>', 'Undo the latest decision on opportunities: they are again as they were before it (until the next analysis)')
    .option('--reason <reason>', 'Reason for the decision')
    .option('--false-positive', 'With --reject: the finding is wrong here (lowers the rule\'s confidence for this project)')
    .option('--json', 'Output the list as JSON (with --filter, --status and --top)')
    .action(async (id: string | undefined, opts: OpportunitiesOptions) => {
      const { config, projectRoot } = await loadConfig();
      const manager = await loadOpportunities(projectRoot, config.output.directory);
      // No analysis output is a failure (as for `health` and `gate`); an analysis that found none is not
      if (!manager) {
        error(`No opportunities.json in ${join(projectRoot, config.output.directory)}. Run \`recurrsive analyze\` first.`);
        process.exitCode = 1;
        return;
      }
      if (manager.count === 0) {
        if (opts.json) console.log(JSON.stringify({ total: 0, opportunities: [] }, null, 2));
        else info('The latest analysis found no opportunities.');
        return;
      }
      if (opts.falsePositive && !opts.reject) {
        error('--false-positive goes with --reject <id>.');
        process.exitCode = 1;
        return;
      }
      const summary = await readAnalysisSummary(join(projectRoot, config.output.directory));
      if (!opts.json && !opts.prompt && summary && madeByAnotherEngine(summary)) warning(OTHER_ENGINE_NOTE);
      const decision = decisionIn(opts);
      // An id beside a decision was meant as one more to decide on: say where it goes, decide on nothing
      if (decision && id) {
        error(`To ${decision} several, name them after the option: recurrsive opportunities --${decision} ${[...opts[decision]!, id].join(' ')}`);
        process.exitCode = 1;
        return;
      }
      if (decision) await decide(manager, decision, opts, projectRoot, config.output.directory);
      else if (opts.prompt) await showPrompt(manager, opts.prompt, join(projectRoot, config.output.directory), summary?.commit);
      else if (opts.detail ?? id) await showDetail(manager, (opts.detail ?? id)!, join(projectRoot, config.output.directory));
      else listOpportunities(manager, opts);
    });
}
