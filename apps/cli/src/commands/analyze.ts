/**
 * @module @recurrsive/cli/commands/analyze
 *
 * `recurrsive analyze [path]` — run the shared analysis pipeline
 * (`@recurrsive/engine`): AST fact extraction → knowledge graph → rule-based
 * analyzers → ranked opportunities. Deterministic and offline; no LLM.
 *
 * Results are written to the project's output directory (default
 * `.recurrsive/`): `findings.json`, `opportunities.json`, `analysis.json`,
 * the knowledge graph, and a report in the requested format.
 *
 * `--fail-on <severity>` exits with code 2 when any finding is at or above
 * that severity, for use as a CI gate.
 */

import { existsSync } from 'node:fs';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import type { Command } from 'commander';
import type { Severity } from '@recurrsive/core';
import { formatDuration } from '@recurrsive/core';
import { analyzeProject } from '@recurrsive/engine';
import type { PipelineStage } from '@recurrsive/engine';
import { OpportunityManager, computeScore } from '@recurrsive/opportunities';
import type { ExportFormat } from '@recurrsive/opportunities';
import { loadConfig } from '../config/loader.js';
import { appendRunHistory, buildRunRecord, createProjectGraph, type AnalysisSummaryFile } from '../local/analysis-output.js';
import {
  banner, Spinner, success, error, warning, info, header, bold, cyan, dim, table, severityColor, severityBadge,
} from '../output/terminal.js';

const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
const STAGE_LABEL: Record<PipelineStage, string> = {
  extract: 'Extracting facts',
  graph: 'Building knowledge graph',
  analyze: 'Running analyzers',
  opportunities: 'Ranking opportunities',
};

export function registerAnalyzeCommand(program: Command): void {
  program
    .command('analyze')
    .description('Analyze a project: facts → knowledge graph → findings → ranked opportunities')
    .argument('[path]', 'Path to analyze', '.')
    .option('--format <format>', 'Report format: markdown, json, sarif', 'markdown')
    .option('--analyzers <list>', 'Comma-separated analyzer IDs to run (default: all)')
    .option('--output <path>', 'Report file path (default: <output dir>/reports/analysis-report.<ext>)')
    .option('--fail-on <severity>', 'Exit with code 2 if any finding is at or above this severity')
    .option('--no-graph', 'Do not persist the knowledge graph')
    .option('--verbose', 'Show parse errors and every opportunity')
    .action(async (pathArg: string, opts: {
      format: string; analyzers?: string; output?: string; failOn?: string; graph: boolean; verbose?: boolean;
    }) => {
      const projectPath = resolve(pathArg);
      banner();
      if (!existsSync(projectPath)) {
        error(`Path does not exist: ${projectPath}`);
        process.exit(1);
      }
      const format = opts.format as ExportFormat;
      if (!['markdown', 'json', 'sarif'].includes(format)) {
        error(`Unknown format "${opts.format}". Use markdown, json or sarif.`);
        process.exit(1);
      }
      if (opts.failOn && !SEVERITIES.includes(opts.failOn as Severity)) {
        error(`--fail-on must be one of ${SEVERITIES.join(', ')}`);
        process.exit(1);
      }

      const { config, projectRoot } = await loadConfig({ cwd: projectPath });
      const spinner = new Spinner('Extracting facts...').start();
      let run;
      try {
        run = await analyzeProject(projectPath, {
          name: config.project.name,
          ...(opts.analyzers ? { analyzerIds: opts.analyzers.split(',').map((s) => s.trim()).filter(Boolean) } : {}),
          onStage: (stage, detail) => spinner.update(`${STAGE_LABEL[stage]}: ${detail}`),
        });
      } catch (err) {
        spinner.fail('Analysis failed');
        error(err instanceof Error ? err.message : String(err));
        process.exit(1);
      }
      const { facts, findings, opportunities } = run;
      spinner.succeed(
        `Analyzed ${bold(String(facts.stats.files))} files (${facts.stats.sourceFiles} source, ${facts.stats.testFiles} test) in ${formatDuration(run.durationMs)}`,
      );

      if (facts.stats.parseErrors.length > 0) {
        warning(`${facts.stats.parseErrors.length} file(s) could not be parsed and were skipped.`);
        if (opts.verbose) for (const p of facts.stats.parseErrors) console.log(dim(`  ${p.file}: ${p.error}`));
      }
      for (const f of run.analyzers.failed) warning(`Analyzer ${f.id} failed: ${f.error}`);

      // ── Persist ────────────────────────────────────────────────────────
      const outputDir = resolve(projectRoot, config.output.directory);
      await mkdir(join(outputDir, 'reports'), { recursive: true });

      if (opts.graph) {
        try {
          const graph = await createProjectGraph(config, outputDir);
          try {
            if (graph.syncSnapshot) {
              const r = await graph.syncSnapshot(`engine:${facts.name}`, run.entities, run.relationships);
              if (opts.verbose) info(`Graph synced: ${r.upserted} upserted, ${r.removed} stale removed`);
            } else {
              for (const e of run.entities) await graph.upsertEntity(e);
              for (const r of run.relationships) await graph.upsertRelationship(r);
            }
          } finally {
            await graph.dispose();
          }
        } catch (err) {
          warning(`Knowledge graph not saved: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      const manager = new OpportunityManager(opportunities);
      await writeFile(join(outputDir, 'findings.json'), JSON.stringify(findings, null, 2), 'utf-8');
      await manager.save(join(outputDir, 'opportunities.json'));
      const summary: AnalysisSummaryFile = {
        project: facts.name,
        commit: facts.commit,
        analyzed_at: run.startedAt,
        duration_ms: run.durationMs,
        stats: facts.stats,
        languages: facts.languages,
        frameworks: facts.frameworks,
        ai_providers: facts.aiProviders,
        graph: { entities: run.entities.length, relationships: run.relationships.length },
        analyzers: run.analyzers,
        counts: { findings: findings.length, opportunities: opportunities.length },
      };
      await writeFile(join(outputDir, 'analysis.json'), JSON.stringify(summary, null, 2), 'utf-8');
      // One line per run, read by `recurrsive timeline`.
      await appendRunHistory(outputDir, buildRunRecord(summary, findings, opportunities));

      const ext = format === 'json' ? 'json' : format === 'sarif' ? 'sarif.json' : 'md';
      const reportPath = opts.output ? resolve(opts.output) : join(outputDir, 'reports', `analysis-report.${ext}`);
      await writeFile(reportPath, manager.export(format), 'utf-8');
      success(`Report saved to ${dim(reportPath)}`);

      // ── Summary ───────────────────────────────────────────────────────
      header('Analysis Summary');
      console.log(`  ${bold('Project:')}        ${cyan(facts.name)}${facts.commit ? dim(` @ ${facts.commit.slice(0, 10)}`) : ''}`);
      console.log(`  ${bold('Languages:')}      ${Object.entries(facts.languages).map(([l, n]) => `${l} (${n})`).join(', ') || '—'}`);
      if (facts.frameworks.length) console.log(`  ${bold('Frameworks:')}     ${facts.frameworks.join(', ')}`);
      if (facts.aiProviders.length) console.log(`  ${bold('AI providers:')}   ${facts.aiProviders.join(', ')} ${dim(`(${facts.llmCalls.length} model call sites)`)}`);
      console.log(`  ${bold('Knowledge graph:')} ${run.entities.length} entities, ${run.relationships.length} relationships`);
      console.log(`  ${bold('Findings:')}       ${findings.length}`);
      console.log(`  ${bold('Opportunities:')}  ${opportunities.length}`);
      console.log('');

      const bySeverity = SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length] as const).filter(([, n]) => n > 0);
      if (bySeverity.length) {
        console.log(table(['Severity', 'Findings'], bySeverity.map(([s, n]) => [severityColor(s), String(n)])));
        console.log('');
      }

      if (opportunities.length) {
        header('Top Opportunities');
        for (const o of opportunities.slice(0, opts.verbose ? opportunities.length : 10)) {
          const q = o.expected_impact.quantification;
          const impact = q?.status === 'quantified' ? `${q.low}–${q.high} ${q.unit}` : 'impact not quantified';
          console.log(`  ${severityBadge(o.severity)} ${bold(o.title)}`);
          console.log(dim(`     priority ${computeScore(o).toFixed(2)} · ${Math.round(o.confidence * 100)}% confidence · ~${o.effort.estimated_hours}h (${o.effort.t_shirt}) · ${impact}`));
        }
        console.log('');
        info(`Details: ${dim(join(outputDir, 'opportunities.json'))}  ·  ${cyan('recurrsive opportunities')}`);
      } else {
        success('No issues found by the enabled rules.');
      }

      if (opts.failOn) {
        const threshold = SEVERITIES.indexOf(opts.failOn as Severity);
        const failing = findings.filter((f) => SEVERITIES.indexOf(f.severity) <= threshold);
        if (failing.length > 0) {
          error(`${failing.length} finding(s) at or above "${opts.failOn}".`);
          process.exit(2);
        }
      }
    });
}
