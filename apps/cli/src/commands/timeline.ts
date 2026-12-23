/**
 * @module @recurrsive/cli/commands/timeline
 *
 * `recurrsive timeline` — how findings changed across `recurrsive analyze` runs.
 *
 * Every analyze run appends one record to `<output dir>/history.jsonl`
 * (counts by severity and by rule). Projects analyzed before history was
 * recorded show only their latest run, taken from `analysis.json` and
 * `findings.json`.
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import type { Command } from 'commander';
import { loadConfig } from '../config/loader.js';
import {
  outputDirOf,
  readRunHistory,
  readAnalysisSummary,
  readFindings,
  loadOpportunityManager,
  buildRunRecord,
  SEVERITY_ORDER,
  type RunRecord,
} from '../local/analysis-output.js';
import { header, info, error, bold, cyan, dim, green, red, table } from '../output/terminal.js';
import { wholeNumber } from '../options.js';

function signed(n: number): string {
  if (n > 0) return red(`+${n}`);
  if (n < 0) return green(String(n));
  return dim('±0');
}

/** Register the `timeline` command on the Commander program. */
export function registerTimelineCommand(program: Command): void {
  program
    .command('timeline')
    .description('Show how findings changed across analyze runs')
    .option('--limit <n>', 'Number of most recent runs to show', wholeNumber(), 10)
    .option('--compare <runs>', 'Compare two run numbers, e.g. "1,3" (per-rule changes)')
    .option('--json', 'Output as JSON')
    .action(async (opts: { limit: number; compare?: string; json?: boolean }) => {
      const { config, projectRoot } = await loadConfig();
      const outputDir = outputDirOf(config, projectRoot);

      let runs: RunRecord[] = await readRunHistory(outputDir);
      let fromHistory = true;
      if (runs.length === 0) {
        const summary = await readAnalysisSummary(outputDir);
        const findings = await readFindings(outputDir);
        const manager = await loadOpportunityManager(outputDir);
        if (summary && findings) {
          runs = [buildRunRecord(summary, findings, manager?.list() ?? [])];
          fromHistory = false;
        }
      }
      if (runs.length === 0) {
        error(`No analysis results in ${outputDir}. Run \`recurrsive analyze\` first.`);
        process.exitCode = 1;
        return;
      }

      // ── Compare two runs ─────────────────────────────────────────────
      if (opts.compare) {
        const nums = opts.compare.split(',').map((s) => parseInt(s.trim(), 10));
        const [a, b] = nums.map((n) => runs[n - 1]);
        if (nums.length !== 2 || !a || !b) {
          error(`--compare needs two run numbers between 1 and ${runs.length}, e.g. --compare 1,${runs.length}`);
          process.exitCode = 1;
          return;
        }
        const rules = [...new Set([...Object.keys(a.by_rule), ...Object.keys(b.by_rule)])]
          .map((rule) => ({ rule, before: a.by_rule[rule] ?? 0, after: b.by_rule[rule] ?? 0 }))
          .filter((r) => r.before !== r.after)
          .sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before));
        if (opts.json) {
          console.log(JSON.stringify({ baseline: a, target: b, changed_rules: rules }, null, 2));
          return;
        }
        header(`Run ${nums[0]} → Run ${nums[1]}`);
        info(`${dim(a.analyzed_at)} → ${dim(b.analyzed_at)}`);
        console.log('');
        console.log(table(
          ['', `Run ${nums[0]}`, `Run ${nums[1]}`, 'Change'],
          [
            ['Findings', String(a.findings), String(b.findings), signed(b.findings - a.findings)],
            ...SEVERITY_ORDER.map((s) => [`  ${s}`, String(a.by_severity[s] ?? 0), String(b.by_severity[s] ?? 0), signed((b.by_severity[s] ?? 0) - (a.by_severity[s] ?? 0))]),
            ['Opportunities', String(a.opportunities), String(b.opportunities), signed(b.opportunities - a.opportunities)],
          ],
        ));
        console.log('');
        if (rules.length === 0) {
          info('Every rule reported the same number of findings in both runs.');
        } else {
          header('Rules with Changed Finding Counts');
          console.log(table(['Rule', 'Before', 'After', 'Change'], rules.map((r) => [r.rule, String(r.before), String(r.after), signed(r.after - r.before)])));
        }
        return;
      }

      // ── List runs ────────────────────────────────────────────────────
      const { limit } = opts;
      const firstShown = Math.max(0, runs.length - limit);
      const shown = runs.slice(firstShown);
      if (opts.json) {
        console.log(JSON.stringify({ source: fromHistory ? 'history.jsonl' : 'analysis.json', runs: shown }, null, 2));
        return;
      }
      header('Analysis Timeline');
      console.log(table(
        ['Run', 'Analyzed at', 'Commit', 'Files', 'Findings', 'Δ', 'Crit', 'High', 'Med', 'Low', 'Opps'],
        shown.map((r, i) => {
          const idx = firstShown + i;
          const prev = idx > 0 ? runs[idx - 1] : undefined;
          return [
            String(idx + 1),
            dim(r.analyzed_at),
            r.commit ? r.commit.slice(0, 8) : dim('—'),
            String(r.files),
            bold(String(r.findings)),
            prev ? signed(r.findings - prev.findings) : dim('—'),
            String(r.by_severity.critical ?? 0),
            String(r.by_severity.high ?? 0),
            String(r.by_severity.medium ?? 0),
            String(r.by_severity.low ?? 0),
            String(r.opportunities),
          ];
        }),
      ));
      console.log('');
      if (!fromHistory) {
        info('Only the latest run is available: run history is recorded from the next `recurrsive analyze` on.');
      } else {
        info(dim(`${plural(runs.length, 'run')} recorded · per-rule changes: ${cyan(`recurrsive timeline --compare 1,${runs.length}`)}`));
      }
    });
}
