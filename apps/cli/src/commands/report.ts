/**
 * @module @recurrsive/cli/commands/report
 *
 * `recurrsive report`: the report of the latest analysis, from what
 * `recurrsive analyze` wrote (`.recurrsive/`), in Markdown (default), HTML,
 * JSON or SARIF. It is the one report every surface renders
 * (`@recurrsive/presentation`): the server's reports and the file
 * `analyze` writes say the same things.
 *
 * Without `--output` the report goes to standard output and nothing else
 * does, so `recurrsive report --format html > report.html` gives the page.
 *
 * @packageDocumentation
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { Command } from 'commander';
import { generateReport, REPORT_FORMATS, type ReportFormat } from '@recurrsive/presentation';
import { gateOf, loadConfig } from '../config/loader.js';
import { outputDirOf, readReportInput } from '../local/analysis-output.js';
import { bold, cyan, dim, error, success } from '../output/terminal.js';

function formatOf(value: string): ReportFormat | null {
  const v = value.toLowerCase() === 'md' ? 'markdown' : value.toLowerCase();
  return REPORT_FORMATS.find((f) => f === v) ?? null;
}

export function registerReportCommand(program: Command): void {
  program
    .command('report')
    .description('Print or save the report of the latest analysis')
    .option('--format <format>', `Report format: ${REPORT_FORMATS.join(', ')}`, 'markdown')
    .option('--output <path>', 'Write the report to this file (default: standard output)')
    .option('--title <title>', 'Report title (default: "Recurrsive report: <project>")')
    .action(async (opts: { format: string; output?: string; title?: string }) => {
      const format = formatOf(opts.format);
      if (!format) {
        error(`Invalid format: ${bold(opts.format)}. Valid formats: ${REPORT_FORMATS.map((f) => cyan(f)).join(', ')}`);
        process.exit(1);
      }

      const loaded = await loadConfig();
      const outputDir = outputDirOf(loaded.config, loaded.projectRoot);
      const input = await readReportInput(outputDir, gateOf(loaded), opts.title);
      if (!input) {
        error(`No analysis output in ${dim(outputDir)}. Run ${bold(cyan('recurrsive analyze'))} first.`);
        process.exit(1);
      }

      const content = generateReport(input, format);
      if (!opts.output) {
        process.stdout.write(content);
        return;
      }
      const path = resolve(opts.output);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content, 'utf-8');
      success(`Report saved to ${dim(path)}`);
    });
}
