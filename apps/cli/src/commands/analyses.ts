/**
 * @module @recurrsive/cli/commands/analyses
 *
 * `recurrsive analyses`: every analysis of a project the server has on
 * record, once: its health, findings and open opportunities, how long it
 * took, and why where it failed; and the latest beside an earlier one. What
 * the dashboard lists under History, Analyses.
 */

import { counted, formatRunTime, plural } from '@recurrsive/core';
import type { Command } from 'commander';
import { apiGet } from '../config.js';
import { wholeNumber } from '../options.js';
import { reportApiError } from '../api-errors.js';
import { dim, error, green, header, info, red, table } from '../output/terminal.js';

/** `GET /api/v1/analysis/history` item. */
interface AnalysisRun {
  id: string;
  startedAt: string;
  completedAt: string | null;
  durationMs: number;
  /** What the model's part of it did, with how long it took. */
  explanations?: { duration_ms?: number };
  findingCount: number;
  opportunityCount: number;
  status: 'success' | 'error' | string;
  error: string | null;
}

/** `GET /api/v1/timeline/snapshots` item: what one that completed recorded. */
interface Recorded {
  id: string;
  overall_health: number;
  /** False where it was scored before the size of the code was counted: its health says nothing beside the latest one's. */
  same_scale?: boolean;
}

/** An analysis as it is listed: by its number, the oldest 1, so one keeps its number as others follow. */
interface Listed { number: number; run: AnalysisRun; recorded: Recorded | undefined }

/** Analyses shown at a time; `--all` and `--json` give every one. */
const SHOWN = 20;

/** `66 → 72 (+6)`, colored by whether the move is a good one. */
function moved(from: number, to: number, better: 'more' | 'less'): string {
  const by = to - from;
  if (by === 0) return `${counted(to)} ${dim('(as before)')}`;
  const color = by > 0 === (better === 'more') ? green : red;
  return `${counted(from)} → ${counted(to)} ${color(`(${by > 0 ? '+' : ''}${counted(by)})`)}`;
}

const health = (r: Recorded | undefined): string => (r === undefined ? '' : r.same_scale === false ? dim(`${r.overall_health} (earlier scale)`) : String(r.overall_health));

/** The latest that completed beside an earlier one: the one before it, or the one asked for by its number. */
function against(completed: readonly Listed[], all: readonly Listed[], asked: number | undefined): string[] | { refused: string } {
  const [latest, before] = completed;
  let other = before;
  if (asked !== undefined) {
    const named = all.find((a) => a.number === asked);
    if (!named) return { refused: `--against takes the number of an analysis on the list (1, the oldest, to ${all.length}).` };
    if (named.run.status !== 'success') return { refused: `Analysis ${named.number} failed, so there is nothing to compare with.` };
    if (named === latest) return { refused: `Analysis ${named.number} is the latest itself. Name an earlier one.` };
    other = named;
  }
  if (!latest || !other) return [];
  const comparable = latest.recorded && other.recorded && other.recorded.same_scale !== false;
  return [
    `Analysis ${latest.number} against ${other.number}:`,
    ...(comparable ? [`  Health              ${moved(other.recorded!.overall_health, latest.recorded!.overall_health, 'more')}`] : []),
    `  Findings            ${moved(other.run.findingCount, latest.run.findingCount, 'less')}`,
    `  Open opportunities  ${moved(other.run.opportunityCount, latest.run.opportunityCount, 'less')}`,
  ];
}

/** Register the `analyses` command on the Commander program. */
export function registerAnalysesCommand(program: Command): void {
  program
    .command('analyses')
    .description('Every analysis the server has on record, newest first, and how the latest compares with an earlier one')
    .option('--against <number>', 'Compare the latest with the analysis of this number (default: the one before it)', wholeNumber())
    .option('--all', `List every one (default: the newest ${SHOWN})`)
    .option('--json', 'Output as JSON')
    .action(async (opts: { against?: number; all?: boolean; json?: boolean }) => {
      let listed: Listed[];
      try {
        const runs = await apiGet<AnalysisRun[]>('/api/v1/analysis/history');
        const recorded = runs.some((r) => r.status === 'success') ? new Map((await apiGet<Recorded[]>('/api/v1/timeline/snapshots')).map((s) => [s.id, s])) : new Map<string, Recorded>();
        listed = runs.map((run, i) => ({ number: runs.length - i, run, recorded: recorded.get(run.id) }));
      } catch (err) {
        reportApiError('Could not list the analyses', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(listed.map(({ number, run, recorded }) => ({ number, ...run, health: recorded?.overall_health ?? null })), null, 2));
        return;
      }
      if (listed.length === 0) {
        info('The server has not analyzed this project yet.');
        return;
      }
      const compared = against(listed.filter((a) => a.run.status === 'success'), listed, opts.against);
      if ('refused' in compared) {
        error(compared.refused);
        process.exitCode = 1;
        return;
      }
      header('Analyses');
      const shown = opts.all ? listed : listed.slice(0, SHOWN);
      console.log(table(['', 'Started', 'Health', 'Findings', 'Open', 'Took'], shown.map(({ number, run, recorded }) => (
        run.status === 'success'
          ? [String(number), dim(run.startedAt), health(recorded), counted(run.findingCount), counted(run.opportunityCount), formatRunTime(run)]
          : [String(number), dim(run.startedAt), red('failed'), '', '', run.error ?? '']
      ))));
      if (compared.length > 0) console.log(`\n${compared.join('\n')}`);
      console.log('');
      info(dim(shown.length < listed.length ? `The newest ${counted(shown.length)} of ${counted(listed.length)}; --all lists every one` : plural(listed.length, 'analysis', 'analyses')));
    });
}
