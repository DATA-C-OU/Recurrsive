/**
 * @module @recurrsive/cli/commands/projects
 *
 * `recurrsive projects` — projects registered on the server.
 *
 * Server endpoints:
 * - `GET /api/v1/projects`                — list
 * - `GET /api/v1/projects/{id}`           — detail
 * - `GET /api/v1/projects/compare/health` — health scores side by side
 *
 * Health scores are the server's values; a project that has never been
 * analysed is shown as "not analysed" rather than with a score.
 *
 * @packageDocumentation
 */

import type { Command } from 'commander';
import { apiGet, apiGetEnvelope } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, bold, cyan, dim, green, progressBar, table } from '../output/terminal.js';

/** Project as returned by the server. */
interface Project {
  id: string;
  name: string;
  slug: string;
  description: string;
  repository: string;
  language: string;
  framework: string;
  healthScore: number;
  lastAnalysis: string | null;
  createdAt: string;
  updatedAt: string;
  settings?: {
    analyzers?: string[];
    collectors?: string[];
    autoAnalyze?: boolean;
    notifyOnCritical?: boolean;
  };
}

/** Row of `GET /api/v1/projects/compare/health`. */
interface HealthRow {
  id: string;
  name: string;
  slug: string;
  healthScore: number;
  language: string;
  framework: string;
  lastAnalysis: string | null;
}

function health(p: { healthScore: number; lastAnalysis: string | null }, width = 15): string {
  return p.lastAnalysis ? progressBar(p.healthScore, 100, width) : dim('not analysed');
}

/** Register the `projects` command on the Commander program. */
export function registerProjectsCommand(program: Command): void {
  const projects = program
    .command('projects')
    .description('Projects registered on the Recurrsive server');

  // ── projects list ────────────────────────────────────────────────────
  projects
    .command('list')
    .description('List projects')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      let data: Project[];
      try {
        data = await apiGet<Project[]>('/api/v1/projects');
      } catch (err) {
        reportApiError('Could not list projects', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(data, null, 2));
        return;
      }
      header('Projects');
      if (data.length === 0) {
        info('No projects registered on the server.');
        return;
      }
      const rows = data.map((p) => [
        bold(p.name),
        dim(p.id.slice(0, 8)),
        health(p),
        cyan(p.language),
        dim(p.lastAnalysis ?? 'never'),
      ]);
      console.log(table(['Name', 'ID', 'Health', 'Language', 'Last Analysis'], rows));
      console.log('');
      info(dim(`${data.length} project(s)`));
    });

  // ── projects show ────────────────────────────────────────────────────
  projects
    .command('show <id>')
    .description('Show project details')
    .option('--json', 'Output as JSON')
    .action(async (id: string, opts: { json?: boolean }) => {
      let p: Project;
      try {
        p = await apiGet<Project>(`/api/v1/projects/${encodeURIComponent(id)}`);
      } catch (err) {
        reportApiError(`Could not load project ${id}`, err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify(p, null, 2));
        return;
      }
      header(`Project: ${p.name}`);
      info(`${bold('ID:')}          ${cyan(p.id)}`);
      if (p.description) info(`${bold('Description:')} ${p.description}`);
      info(`${bold('Repository:')}  ${dim(p.repository)}`);
      info(`${bold('Language:')}    ${p.language}`);
      info(`${bold('Framework:')}   ${p.framework}`);
      info(`${bold('Health:')}      ${health(p, 20)}`);
      info(`${bold('Last analysis:')} ${p.lastAnalysis ?? 'never'}`);
      if (p.settings) {
        if (p.settings.analyzers?.length) info(`${bold('Analyzers:')}   ${p.settings.analyzers.join(', ')}`);
        if (p.settings.collectors?.length) info(`${bold('Collectors:')}  ${p.settings.collectors.join(', ')}`);
        if (p.settings.autoAnalyze !== undefined) info(`${bold('Auto-analyze:')} ${p.settings.autoAnalyze ? green('on') : dim('off')}`);
      }
    });

  // ── projects health-compare ──────────────────────────────────────────
  projects
    .command('health-compare')
    .description('Compare health scores across projects')
    .option('--json', 'Output as JSON')
    .action(async (opts: { json?: boolean }) => {
      let rows: HealthRow[];
      let meta: Record<string, unknown>;
      try {
        ({ data: rows, meta } = await apiGetEnvelope<HealthRow[]>('/api/v1/projects/compare/health'));
      } catch (err) {
        reportApiError('Could not compare project health', err);
        return;
      }
      if (opts.json) {
        console.log(JSON.stringify({ projects: rows, ...meta }, null, 2));
        return;
      }
      header('Health Comparison');
      if (rows.length === 0) {
        info('No projects registered on the server.');
        return;
      }
      console.log(table(
        ['Project', 'Health', 'Language', 'Framework', 'Last Analysis'],
        rows.map((r) => [bold(r.name), health(r, 12), r.language, r.framework, dim(r.lastAnalysis ?? 'never')]),
      ));
      const analysed = rows.filter((r) => r.lastAnalysis);
      console.log('');
      if (analysed.length > 0) {
        const avg = Math.round(analysed.reduce((s, r) => s + r.healthScore, 0) / analysed.length);
        info(`${bold('Average health')} (${analysed.length} analysed project(s)): ${progressBar(avg, 100, 20)}`);
      } else {
        info('No project has been analysed yet, so there are no health scores to compare.');
      }
    });
}
