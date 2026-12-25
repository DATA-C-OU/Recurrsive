/**
 * @module @recurrsive/cli/commands/batch
 *
 * `recurrsive batch`: several projects analyzed by the server, one after another.
 *
 * Server endpoints:
 * - `POST /api/v1/batch/analyze`     — submit (analyst role)
 * - `GET  /api/v1/batch/status/{id}` — one batch
 * - `GET  /api/v1/batch/history`     — recent batches
 *
 * Each entry names a project on the server (its slug or ID), a git URL, or a
 * directory on the server's own filesystem (inside its RECURRSIVE_ALLOWED_PATHS).
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import { counted } from '@recurrsive/core';
import { apiGet, apiPost } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, error, bold, cyan, green, red, yellow, dim, table } from '../output/terminal.js';
import { wholeNumber } from '../options.js';

type ProjectStatus = 'pending' | 'running' | 'completed' | 'failed';
type BatchStatus = 'pending' | 'running' | 'completed' | 'partial' | 'failed';

/** A project inside a batch. */
interface BatchProject {
  /** What was asked for: a project's slug or ID, a git URL, or a directory on the server. */
  target: string;
  /** The project it is on the server, known once its analysis has started. */
  project?: { id: string; slug: string; name: string };
  status: ProjectStatus;
  started_at?: string | null;
  completed_at?: string | null;
  error?: string;
  findings_count?: number;
  opportunities_count?: number;
}

/** A batch run as stored by the server. */
interface BatchRun {
  batch_id: string;
  status: BatchStatus;
  projects: BatchProject[];
  created_at?: string;
  completed_at?: string | null;
}

function colorStatus(status: string): string {
  switch (status) {
    case 'completed': return green(status);
    case 'failed': return red(status);
    case 'partial': return yellow(status);
    default: return dim(status);
  }
}

function printBatch(run: BatchRun): void {
  info(`${bold('Batch ID:')}  ${cyan(run.batch_id)}`);
  info(`${bold('Status:')}    ${colorStatus(run.status)}`);
  if (run.created_at) info(`${bold('Created:')}   ${run.created_at}`);
  if (run.completed_at) info(`${bold('Completed:')} ${run.completed_at}`);
  console.log('');
  console.log(table(
    ['#', 'Project', 'Status', 'Findings', 'Opportunities', 'Error'],
    run.projects.map((p, i) => [
      String(i + 1),
      p.project ? `${p.project.name} (${p.project.slug})` : p.target,
      colorStatus(p.status),
      p.findings_count === undefined ? '' : String(p.findings_count),
      p.opportunities_count === undefined ? '' : String(p.opportunities_count),
      p.error ? red(p.error) : '',
    ]),
  ));
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Register the `batch` command on the Commander program. */
export function registerBatchCommand(program: Command): void {
  const batch = program
    .command('batch')
    .description('Several projects analyzed by the server, one after another');

  // ── batch run ──────────────────────────────────────────────────────
  batch
    .command('run')
    .description('Analyze several projects on the server, one after another')
    .argument('<projects...>', 'Each a project on the server (slug or ID), a git URL, or a directory on the server under its RECURRSIVE_ALLOWED_PATHS')
    .option('--wait', 'Poll until the batch finishes')
    .option('--timeout <seconds>', 'Maximum time to wait with --wait', wholeNumber(), 600)
    .option('--json', 'Output as JSON')
    .action(async (projects: string[], opts: { wait?: boolean; timeout: number; json?: boolean }) => {
      if (projects.length > 10) {
        error(`At most 10 projects per batch (got ${projects.length}).`);
        process.exitCode = 1;
        return;
      }
      // The server reads directories: one relative to this machine's directory means nothing there
      const relative = projects.filter((p) => /^\.{1,2}([/\\]|$)/.test(p));
      if (relative.length > 0) {
        error(`Directories are read on the server: give a project's slug, a git URL, or an absolute path under the server's RECURRSIVE_ALLOWED_PATHS (not: ${relative.join(', ')}).`);
        process.exitCode = 1;
        return;
      }

      let run: BatchRun;
      try {
        run = await apiPost<BatchRun>('/api/v1/batch/analyze', { projects });
      } catch (err) {
        reportApiError('Could not start the batch', err);
        return;
      }

      if (opts.wait) {
        const deadline = Date.now() + opts.timeout * 1000;
        while (run.status === 'pending' || run.status === 'running') {
          if (Date.now() > deadline) {
            error(`Batch ${run.batch_id} still ${run.status} after ${opts.timeout}s.`);
            process.exitCode = 1;
            break;
          }
          await sleep(1000);
          try {
            run = await apiGet<BatchRun>(`/api/v1/batch/status/${encodeURIComponent(run.batch_id)}`);
          } catch (err) {
            reportApiError(`Could not poll batch ${run.batch_id}`, err);
            return;
          }
        }
      }

      if (opts.json) {
        console.log(JSON.stringify(run, null, 2));
        return;
      }
      header(opts.wait ? 'Batch Analysis' : 'Batch Analysis Submitted');
      printBatch(run);
      if (!opts.wait) {
        console.log('');
        info(`${dim('Check progress with')} ${cyan(`recurrsive batch status ${run.batch_id}`)}`);
      }
      if (run.status === 'failed' || run.status === 'partial') process.exitCode = 1;
    });

  // ── batch status ───────────────────────────────────────────────────
  batch
    .command('status <batchId>')
    .description('Show the status of a batch')
    .option('--json', 'Output as JSON')
    .action(async (batchId: string, opts: { json?: boolean }) => {
      let run: BatchRun;
      try {
        run = await apiGet<BatchRun>(`/api/v1/batch/status/${encodeURIComponent(batchId)}`);
      } catch (err) {
        reportApiError(`Could not load batch ${batchId}`, err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(run, null, 2));
        return;
      }
      header(`Batch ${batchId}`);
      printBatch(run);
    });

  // ── batch history ──────────────────────────────────────────────────
  batch
    .command('history')
    .description('List recent batches')
    .option('--limit <n>', 'Maximum entries to show', wholeNumber(), 10)
    .option('--json', 'Output as JSON')
    .action(async (opts: { limit: number; json?: boolean }) => {
      let runs: BatchRun[];
      try {
        runs = await apiGet<BatchRun[]>('/api/v1/batch/history');
      } catch (err) {
        reportApiError('Could not load batch history', err);
        return;
      }
      const shown = runs.slice(0, opts.limit);
      if (opts.json) {
        console.log(JSON.stringify(shown, null, 2));
        return;
      }
      header('Batch History');
      if (shown.length === 0) {
        info('No batches recorded.');
        return;
      }
      console.log(table(
        ['Batch ID', 'Status', 'Projects', 'Failed', 'Created'],
        shown.map((r) => [
          r.batch_id,
          colorStatus(r.status),
          String(r.projects.length),
          String(r.projects.filter((p) => p.status === 'failed').length),
          dim(r.created_at ?? ''),
        ]),
      ));
      console.log('');
      info(dim(`Showing ${counted(shown.length)} of ${counted(runs.length)} batch(es)`));
    });
}
