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
import type { OpportunityCategory, OpportunityStatus, Opportunity, PlaceWithCode } from '@recurrsive/core';
import { evidenceLines, OPPORTUNITY_KINDS, placeName, placeShown, plural } from '@recurrsive/core';
import { readStoredCode } from '@recurrsive/engine';
import { debateLine, debateRoundLines, EXPLANATION_ATTRIBUTION, problemStatements, readingLine } from '@recurrsive/presentation';
import { casesOf, OpportunityManager, priorityFormula, rankingOf, type OpportunityCases, type Ranking } from '@recurrsive/opportunities';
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

/** The head of an opportunity's detail: what it is, how sure, how much work, where it ranks. */
function printSummary(opp: Opportunity, ranking?: Ranking): void {
  console.log('');
  console.log(bold(`  ${opp.title}`));
  console.log(`  ${dim(opp.id)}`);
  console.log('');
  console.log(`  ${bold('Kind:')}       ${OPPORTUNITY_KINDS[opp.type].one}`);
  console.log(`  ${bold('Category:')}   ${opp.category}`);
  console.log(`  ${bold('Severity:')}   ${severityColor(opp.severity)}`);
  console.log(`  ${bold('Status:')}     ${formatStatus(opp.status)}`);
  const confidenceBasis = opp.reasoning?.reasoning_trace;
  console.log(
    `  ${bold('Confidence:')} ${Math.round(opp.confidence * 100)}%` +
      (confidenceBasis ? dim(` — basis: ${confidenceBasis}`) : ''),
  );
  const hours = opp.effort.estimated_hours;
  console.log(`  ${bold('Effort:')}     ${opp.effort.t_shirt.toUpperCase()}${hours !== undefined ? ` (~${hours}h)` : ''}`);
  const effortAssumption = (opp.assumptions ?? []).find((a) => a.startsWith('Effort'));
  if (effortAssumption) console.log(dim(`              ${effortAssumption}`));
  // The fix's risk, said as the fix's: the severity above is the problem's
  console.log(`  ${bold('Fix risk:')}   ${opp.risk.level}`);
  if (ranking) printRanking(ranking);
  console.log('');
}

/** Where an opportunity stands among the open ones, with the formula that put it there. */
function printRanking(ranking: Ranking): void {
  if (ranking.rank === null) {
    console.log(`  ${bold('Priority:')}   not ranked (decided)`);
    return;
  }
  console.log(`  ${bold('Priority:')}   rank ${ranking.rank} of ${ranking.of} open, score ${ranking.score.toFixed(2)}`);
  console.log(dim(`              ${priorityFormula(ranking)}`));
}

/** What fixing it is expected to change: the quantified range when there is one, or what is missing to state it. */
function printImpact(impact: Opportunity['expected_impact']): void {
  header('Expected Impact');
  console.log(`  ${impact.summary}`);
  const q = impact.quantification;
  console.log('');
  if (q?.status === 'quantified') {
    console.log(`  ${bold('Quantified:')} ${q.low}–${q.high} ${q.unit}${q.period ? ` per ${q.period}` : ''} (${q.metric})`);
    console.log(`  ${bold('Formula:')}    ${q.formula}`);
    for (const a of q.assumptions) console.log(`  ${dim('•')} ${a}`);
  } else {
    const missing = q?.status === 'not_quantified' ? q.missing_data : [];
    console.log(`  ${bold('Quantified:')} ${yellow('no')}${missing.length > 0 ? '' : ', no runtime data measures this effect'}`);
    if (missing.length > 0) console.log(`  ${bold('Missing data:')} ${missing.join('; ')}`);
  }
  if (impact.metrics.length > 0) {
    console.log('');
    for (const metric of impact.metrics) {
      const sign = metric.direction === 'decrease' ? '' : '+';
      const change = metric.change_percent ? ` (${sign}${metric.change_percent}%)` : '';
      console.log(`  • ${metric.name}: ${metric.current_value ?? '?'} → ${metric.expected_value ?? '?'}${change}`);
    }
  }
  if (impact.affected_services.length > 0) {
    console.log(`\n  ${bold('Affected services:')} ${impact.affected_services.join(', ')}`);
  }
}

/** Cases written with their code in a terminal, at most: the places of the others follow. */
const CASES_SHOWN = 5;

/** A place's code: its numbered lines, those the finding points at marked at their side. */
function printCode(place: PlaceWithCode): void {
  if (!place.code) return;
  const { lines, gap } = place.code;
  const [from, to] = [place.start_line ?? 0, Math.max(place.start_line ?? 0, place.end_line ?? 0)];
  for (const l of lines) {
    if (gap && l.n === gap.to + 1) console.log(dim(`            … lines ${gap.from}–${gap.to} not shown …`));
    console.log(`     ${l.n >= from && l.n <= to ? yellow('▌') : ' '} ${dim(String(l.n).padStart(4))}  ${l.text}`);
  }
}

/** What is wrong, case by case: the statement, the place and its code, and the commits it counted when it was made from the history. */
function printCases({ cases, case_count: count, code_note: note }: OpportunityCases): void {
  header(count > 1 ? `What Is Wrong, and Where (${count})` : 'What Is Wrong, and Where');
  if (note) console.log(dim(`  ${note}`));
  for (const [i, c] of cases.slice(0, CASES_SHOWN).entries()) {
    console.log(`${i > 0 ? '\n' : ''}  ${bold(`${i + 1}.`)} ${withCode(c.statement)}`);
    for (const place of c.locations.slice(0, 3)) {
      const { name, note } = placeShown(place);
      console.log(`     ${cyan(name)}${note ? dim(` (${note})`) : ''}`);
      printCode(place);
    }
    if (c.locations.length > 3) console.log(dim(`     and ${plural(c.locations.length - 3, 'more place')}`));
    for (const e of c.evidence) for (const [n, line] of evidenceLines(e).entries()) console.log(`     ${n > 0 ? '  ' : ''}${line}`);
  }
  const others = cases.slice(CASES_SHOWN).flatMap((c) => c.locations);
  if (count <= CASES_SHOWN) return;
  console.log(`\n  ${bold(`${count - Math.min(CASES_SHOWN, cases.length)} more:`)}`);
  for (const place of others.slice(0, 20)) console.log(`  ${dim('→')} ${placeShown(place).name}`);
  if (others.length > 20) console.log(dim(`  and ${plural(others.length - 20, 'more place')}; \`recurrsive opportunities --json\` lists them all`));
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

/** What acting on it risks, and how it is checked afterwards. */
function printRiskAndValidation(opp: Opportunity): void {
  // The fix's risk, said as the fix's: the severity above is the problem's
  header('Risk of the Fix');
  console.log(`  ${bold('Level:')} ${opp.risk.level}`);
  console.log(`  ${opp.risk.description}`);
  if (opp.risk.mitigations.length > 0) {
    console.log(`\n  ${bold('Mitigations:')}`);
    for (const m of opp.risk.mitigations) console.log(`    • ${m}`);
  }

  header('Validation Plan');
  for (const s of opp.validation.steps) console.log(`  ${dim('•')} [${s.type}] ${s.description}`);
  if (opp.validation.success_criteria.length > 0) {
    console.log(`\n  ${bold('Success criteria:')}`);
    for (const c of opp.validation.success_criteria) console.log(`    ✓ ${c}`);
  }
}

/**
 * An opportunity in full: what it is and where it ranks, the problem and the
 * recommendation, the expected impact, the evidence, the risk and how the fix
 * is checked, the decision recorded on it and the model's reading when there is one.
 */
function printDetail(opp: Opportunity, cases: OpportunityCases, ranking?: Ranking): void {
  printSummary(opp, ranking);

  if (cases.cases.length > 0) {
    printCases(cases);
  } else {
    header('Problem');
    for (const statement of problemStatements(opp.problem)) console.log(`  ${withCode(statement)}`);
  }

  header('Recommendation');
  console.log(`  ${withCode(opp.recommendation)}`);

  printImpact(opp.expected_impact);
  if (cases.cases.length === 0) printEvidence(opp);
  printRiskAndValidation(opp);

  if (opp.decision_reason) {
    header('Decision');
    console.log(`  ${opp.decision_reason}`);
  }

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
  header('Explanation');
  console.log(dim(`  ${EXPLANATION_ATTRIBUTION} (${e.model}, ${e.generated_at.slice(0, 10)})`));
  console.log('');
  console.log(`  ${e.summary}`);
  if (e.findings.length > 0) {
    console.log(`\n  ${bold(`Findings checked (${e.findings.length} of ${plural(opp.locations.length, 'location')}, those whose code the model read):`)}`);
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
  accept?: string;
  reject?: string;
  reopen?: string;
  reason?: string;
  falsePositive?: boolean;
  json?: boolean;
}

/** The one opportunity an id names, or the 8-character prefix the list shows; said why when it names none or several. */
function resolveId(manager: OpportunityManager, ref: string): string | undefined {
  const matches = manager.get(ref) ? [ref] : manager.list().filter((o) => o.id.startsWith(ref)).map((o) => o.id);
  if (matches.length === 1) return matches[0];
  error(matches.length === 0 ? `Opportunity not found: ${ref}` : `ID prefix "${ref}" matches ${matches.length} opportunities; use more characters.`);
  process.exitCode = 1;
  return undefined;
}

/** --accept, --reject or --reopen: the decision recorded, with its reason. A decision made by mistake is undone by reopening. */
async function decide(manager: OpportunityManager, opts: OpportunitiesOptions, projectRoot: string, outputDir: string): Promise<void> {
  const [ref, status, verb] = opts.accept ? [opts.accept, 'accepted', 'Accepted'] as const
    : opts.reject ? [opts.reject, 'rejected', 'Rejected'] as const
      : [opts.reopen!, 'proposed', 'Reopened'] as const;
  const id = resolveId(manager, ref);
  if (!id) return;
  try {
    const opp = manager.updateStatus(id, status, opts.reason ?? `${verb} via CLI`, status === 'rejected' ? { falsePositive: opts.falsePositive === true } : {});
    await saveOpportunities(manager, projectRoot, outputDir);
    success(`${verb}: ${bold(opp.title)}`);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    // A closed opportunity is opened again before it is decided anew: said, so the way out is not a guess
    error(/Allowed transitions: proposed$/.test(message) ? `${message}. Reopen it first: recurrsive opportunities --reopen ${ref}` : message);
    process.exitCode = 1;
  }
}

/** --detail: one opportunity, by id, id prefix or a word of its title. */
async function showDetail(manager: OpportunityManager, ref: string, outputDir: string): Promise<void> {
  const all = manager.list();
  const opp = manager.get(ref) ?? all.find((o) => o.id.startsWith(ref) || o.title.toLowerCase().includes(ref.toLowerCase()));
  if (!opp) {
    error(`Opportunity not found: ${ref}`);
    process.exitCode = 1;
    return;
  }
  const cases = casesOf(opp, (await readFindings(outputDir)) ?? [], { kept: await readStoredCode(outputDir) });
  printDetail(opp, cases, rankingOf(all).get(opp.id));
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
  console.log(dim('  Use ') + cyan(`recurrsive opportunities --detail <id>`) + dim(' for full details.'));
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
    .option('--filter <category>', 'Filter by category')
    .option('--status <status>', 'Filter by status')
    .option('--top <n>', 'Show top N opportunities', wholeNumber())
    .option('--detail <id>', 'Show full detail for an opportunity')
    .option('--accept <id>', 'Accept an opportunity')
    .option('--reject <id>', 'Reject an opportunity')
    .option('--reopen <id>', 'Reopen an opportunity that was rejected or archived: it is open again, and judged by the gate')
    .option('--reason <reason>', 'Reason for the decision')
    .option('--false-positive', 'With --reject: the finding is wrong here (lowers the rule\'s confidence for this project)')
    .option('--json', 'Output the list as JSON (with --filter, --status and --top)')
    .action(async (opts: OpportunitiesOptions) => {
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
      if (!opts.json && summary && madeByAnotherEngine(summary)) warning(OTHER_ENGINE_NOTE);
      if (opts.accept || opts.reject || opts.reopen) await decide(manager, opts, projectRoot, config.output.directory);
      else if (opts.detail) await showDetail(manager, opts.detail, join(projectRoot, config.output.directory));
      else listOpportunities(manager, opts);
    });
}
