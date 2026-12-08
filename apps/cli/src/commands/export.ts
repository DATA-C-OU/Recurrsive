/**
 * @module @recurrsive/cli/commands/export
 *
 * `recurrsive export` — exports of the server's latest analysis.
 *
 * Server endpoints:
 * - `POST /api/v1/export`               — create (analyst role)
 * - `GET  /api/v1/export/history`       — previous exports
 * - `GET  /api/v1/export/{id}/download` — export content
 *
 * For exports of a local `recurrsive analyze` run use
 * `recurrsive opportunities --export` or `recurrsive report` instead.
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { Command } from 'commander';
import { apiGet, apiGetText, apiPost } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, error, success, dim, table, bold, cyan } from '../output/terminal.js';

const FORMATS = ['json', 'csv', 'markdown', 'sarif'] as const;
const SCOPES = ['findings', 'opportunities', 'health', 'all'] as const;

/** Export record as returned by the server. */
interface ExportRecord {
  export_id: string;
  format: string;
  scope: string;
  status: string;
  download_url: string;
  record_count: number;
  generated_at: string;
}

async function download(id: string, output?: string): Promise<boolean> {
  let content: string;
  try {
    content = await apiGetText(`/api/v1/export/${encodeURIComponent(id)}/download`);
  } catch (err) {
    reportApiError(`Could not download export ${id}`, err);
    return false;
  }
  if (output) {
    const path = resolve(output);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, 'utf-8');
    success(`Saved ${bold(id)} to ${dim(path)}`);
  } else {
    process.stdout.write(content.endsWith('\n') ? content : `${content}\n`);
  }
  return true;
}

/** Register the `export` command on the Commander program. */
export function registerExportCommand(program: Command): void {
  const exp = program
    .command('export')
    .description('Exports of the server\'s latest analysis');

  // ── export create ──────────────────────────────────────────────────
  exp
    .command('create <scope>')
    .description(`Create an export (scope: ${SCOPES.join(', ')})`)
    .option('--format <format>', `Format: ${FORMATS.join(', ')}`, 'json')
    .option('--output <file>', 'Also download the export to this file')
    .option('--json', 'Output the export record as JSON')
    .action(async (scope: string, opts: { format: string; output?: string; json?: boolean }) => {
      if (!(SCOPES as readonly string[]).includes(scope)) {
        error(`Invalid scope "${scope}". Valid scopes: ${SCOPES.join(', ')}`);
        process.exitCode = 1;
        return;
      }
      if (!(FORMATS as readonly string[]).includes(opts.format)) {
        error(`Invalid format "${opts.format}". Valid formats: ${FORMATS.join(', ')}`);
        process.exitCode = 1;
        return;
      }
      let record: ExportRecord;
      try {
        record = await apiPost<ExportRecord>('/api/v1/export', { format: opts.format, scope });
      } catch (err) {
        reportApiError('Could not create the export', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(record, null, 2));
      } else {
        header('Export Created');
        info(`${bold('Export ID:')} ${cyan(record.export_id)}`);
        info(`${bold('Format:')}    ${record.format}`);
        info(`${bold('Scope:')}     ${record.scope}`);
        info(`${bold('Records:')}   ${record.record_count}`);
        info(`${bold('Generated:')} ${dim(record.generated_at)}`);
        if (!opts.output) info(`${dim('Download with')} ${cyan(`recurrsive export download ${record.export_id} --output <file>`)}`);
      }
      if (opts.output) await download(record.export_id, opts.output);
    });

  // ── export download ────────────────────────────────────────────────
  exp
    .command('download <exportId>')
    .description('Download an export (to stdout, or --output <file>)')
    .option('--output <file>', 'Write to this file instead of stdout')
    .action(async (exportId: string, opts: { output?: string }) => {
      await download(exportId, opts.output);
    });

  // ── export history ─────────────────────────────────────────────────
  exp
    .command('history')
    .description('List previous exports')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      let items: ExportRecord[];
      try {
        items = await apiGet<ExportRecord[]>('/api/v1/export/history');
      } catch (err) {
        reportApiError('Could not load export history', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(items, null, 2));
        return;
      }
      header('Export History');
      if (items.length === 0) {
        info('No exports yet.');
        return;
      }
      console.log(table(
        ['Export ID', 'Format', 'Scope', 'Records', 'Generated'],
        items.map((i) => [i.export_id, i.format, i.scope, String(i.record_count), dim(i.generated_at)]),
      ));
      console.log('');
      info(dim(plural(items.length, 'export')));
    });
}
