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
 * analyzed is shown as "not analyzed" rather than with a score.
 *
 * @packageDocumentation
 */

import { plural } from '@recurrsive/core';
import type { Command } from 'commander';
import { apiGet, apiGetEnvelope } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { header, info, bold, cyan, dim, progressBar, table, yellow, warning } from '../output/terminal.js';

/** Project as returned by the server. */
interface Project {
  id: string;
  name: string;
  slug: string;
  description: string;
  repository: string;
  /** The branch analyzed; null = the repository's default. */
  branch?: string | null;
  language: string | null;
  frameworks?: string[];
  healthScore: number | null;
  lastAnalysis: string | null;
  /** Another version of the engine than the server runs made the latest analysis: the project shows what that version found. */
  engineChanged?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Row of `GET /api/v1/projects/compare/health`. */
interface HealthRow {
  id: string;
  name: string;
  slug: string;
  healthScore: number | null;
  language: string | null;
  frameworks?: string[];
  lastAnalysis: string | null;
}

function health(p: { healthScore: number | null }, width = 15): string {
  return p.healthScore === null ? dim('not analyzed') : progressBar(p.healthScore, 100, width);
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
        cyan(p.language ?? '–'),
        dim(p.lastAnalysis ?? 'never') + (p.engineChanged ? yellow(' (by a different version)') : ''),
      ]);
      console.log(table(['Name', 'ID', 'Health', 'Language', 'Last Analysis'], rows));
      console.log('');
      info(dim(plural(data.length, 'project')));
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
      info(`${bold('Repository:')}  ${dim(p.repository)}${p.branch ? dim(` (branch ${p.branch})`) : ''}`);
      info(`${bold('Language:')}    ${p.language ?? dim('detected on first analysis')}`);
      if (p.frameworks?.length) info(`${bold('Frameworks:')}  ${p.frameworks.join(', ')}`);
      info(`${bold('Health:')}      ${health(p, 20)}`);
      info(`${bold('Last analysis:')} ${p.lastAnalysis ?? 'never'}`);
      if (p.engineChanged) warning('This project was analyzed by a different version of Recurrsive: what it shows is what that version found. Analyze it again to see what this one finds.');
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
        ['Project', 'Health', 'Language', 'Frameworks', 'Last Analysis'],
        rows.map((r) => [bold(r.name), health(r, 12), r.language ?? '–', (r.frameworks ?? []).join(', ') || '–', dim(r.lastAnalysis ?? 'never')]),
      ));
      const analyzed = rows.filter((r): r is HealthRow & { healthScore: number } => r.healthScore !== null);
      console.log('');
      if (analyzed.length > 0) {
        const avg = Math.round(analyzed.reduce((s, r) => s + r.healthScore, 0) / analyzed.length);
        info(`${bold('Average health')} (${plural(analyzed.length, 'analyzed project')}): ${progressBar(avg, 100, 20)}`);
      } else {
        info('No project has been analyzed yet, so there are no health scores to compare.');
      }
    });
}
