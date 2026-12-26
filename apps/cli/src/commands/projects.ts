/**
 * @module @recurrsive/cli/commands/projects
 *
 * `recurrsive projects` — projects registered on the server.
 *
 * Server endpoints:
 * - `GET /api/v1/projects`                — list
 * - `GET /api/v1/projects/{id}`           — detail
 * - `GET /api/v1/projects/compare/health` — health scores side by side
 * - `GET /api/v1/reports/{format}`        — the report of a project's latest analysis
 * - `POST /api/v1/analyze?project=…`      — analyze a project again (analyst role)
 * - `GET /api/v1/analysis/status`         — how far that analysis is
 *
 * Health scores are the server's values; a project that has never been
 * analyzed is shown as "not analyzed" rather than with a score.
 *
 * @packageDocumentation
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { plural } from '@recurrsive/core';
import type { ProjectStanding } from '@recurrsive/engine';
import { REPORT_FORMATS } from '@recurrsive/presentation';
import type { Command } from 'commander';
import { ApiError, apiGet, apiGetEnvelope, apiGetText, apiPost } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { wholeNumber } from '../options.js';
import { header, info, bold, cyan, dim, error, progressBar, red, severityBadge, success, table, warning } from '../output/terminal.js';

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
  /** Whether the server keeps it current by itself, and what it saw when it last looked. */
  staysCurrent?: boolean;
  look?: { at: string; found: string; says: string } | null;
  /** The analysis after it failed, and why; null once one completes. */
  lastFailure?: { at: string; error: string } | null;
  /** Whether it passes its gate and what it asks; null until it has been analyzed. */
  standing: ProjectStanding | null;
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

/** A project's analysis as `GET /api/v1/analysis/status` gives it. */
interface AnalysisStatus {
  phase: string;
  progress: number;
  message: string;
  startedAt: string | null;
  completedAt: string | null;
  error: string | null;
  /** Its analysis waits its turn: how many run before it. */
  waiting: { ahead: number } | null;
}

/** What `POST /api/v1/analyze` answers. */
interface Asked {
  message: string;
  project: { id: string; name: string; slug: string };
  status: AnalysisStatus;
}

/** A run as `GET /api/v1/analysis/history` records it, newest first. */
interface RecordedRun {
  status: 'success' | 'error';
  findingCount: number;
  /** Open opportunities after the run. */
  opportunityCount: number;
  healthScore?: number;
  /** The commit analyzed, when the project is a git repository. */
  commit?: string;
}

/** Whether the server keeps a project current, and what it saw when it last looked; nothing from a server that does not say. */
function keptCurrent({ staysCurrent, look }: Project): string | null {
  if (staysCurrent === undefined) return null;
  return staysCurrent ? look?.says ?? 'by itself; the server has not looked at it yet' : 'only when somebody asks for an analysis';
}

/** Whether a project passes its gate and what it asks, in the words the server says it in. */
function standingLine({ standing, lastAnalysis }: Project): string {
  if (!standing) return dim(lastAnalysis ? 'The server is reading where it stands' : 'Not analyzed yet');
  return standing.gate.verdict === 'fail' ? red(standing.summary) : standing.summary;
}

const over = (s: AnalysisStatus): boolean => !s.waiting && (s.phase === 'complete' || s.phase === 'error' || s.phase === 'idle');

/** Where an analysis is, in a line: "waits its turn (2 analyses run before it)", "parsing: Reading 120 files (40%)". */
function whereItIs(s: AnalysisStatus): string {
  if (s.waiting) return `waits its turn (${s.waiting.ahead === 0 ? 'it is next' : `${plural(s.waiting.ahead, 'analysis runs', 'analyses run')} before it`})`;
  return `${s.phase}${s.message ? `: ${s.message}` : ''} (${s.progress}%)`;
}

/**
 * Follow a project's analysis until it is over, saying each step once. From the request on, the server's
 * status of a project is that analysis's: waiting its turn, then each phase, then how it ended.
 *
 * @param path - The status to read: the project's, named as the request named it.
 * @returns The status that ended the wait, or null when `seconds` passed first.
 */
async function followed(path: string, from: AnalysisStatus, seconds: number, say: (line: string) => void): Promise<AnalysisStatus | null> {
  const deadline = Date.now() + seconds * 1000;
  let status = from;
  let said = '';
  while (!over(status)) {
    const step = status.waiting ? whereItIs(status) : status.phase;
    if (step !== said) {
      say(whereItIs(status));
      said = step;
    }
    if (Date.now() > deadline) return null;
    await sleep(1000);
    status = await apiGet<AnalysisStatus>(path);
  }
  return status;
}

/** What a word asks to analyze, as the request says it: a project by its id or slug, or a repository or directory that becomes one. */
interface Target {
  /** `?project=…` for a project; empty for the project `--project` names (or the only one), and for an address. */
  query: string;
  body: { gitUrl?: string; path?: string };
}

/** The target a word names; null for a directory relative to this machine, which means nothing to the server that would read it. */
function targetOf(word: string): Target | null {
  if (/^(https?|ssh|git):\/\/|^git@/i.test(word)) return { query: '', body: { gitUrl: word } };
  if (/^\.{1,2}([/\\]|$)/.test(word)) return null;
  if (/^([/\\]|[a-z]:[/\\])/i.test(word)) return { query: '', body: { path: word } };
  return { query: `?project=${encodeURIComponent(word)}`, body: {} };
}

/**
 * Ask the server to analyze a target. One that is being analyzed already is, for whoever
 * waits, the analysis to wait for.
 *
 * @param explain - Whether the server's model explains the open opportunities; undefined leaves it to the server's setting.
 * @returns Where its analysis is, with the project as the server named it; undefined when it was refused (said, and the exit code set).
 */
async function askedToAnalyze({ query: named, body }: Target, explain: boolean | undefined, wait: boolean, say: (line: string) => void): Promise<{ project?: Asked['project']; status: AnalysisStatus } | undefined> {
  try {
    // Whether the model is asked is said only when the command says it: otherwise the server's setting decides
    const asked = await apiPost<Asked>(`/api/v1/analyze${named}`, { ...body, ...(explain === undefined ? {} : { include_reasoning: explain }) });
    say(`${asked.project.name}: ${asked.message.replace(/^Analysis /, 'analysis ')}`);
    return { project: asked.project, status: asked.status };
  } catch (err) {
    if (!(wait && err instanceof ApiError && err.serverCode === 'ANALYSIS_RUNNING' && !body.gitUrl && !body.path)) {
      reportApiError('Could not start the analysis', err);
      return undefined;
    }
    try {
      const status = await apiGet<AnalysisStatus>(`/api/v1/analysis/status${named}`);
      say(`${err.serverMessage} Waiting for that analysis${status.startedAt ? `, started ${status.startedAt}` : ''}.`);
      return { status };
    } catch (again) {
      reportApiError('Could not read the analysis', again);
      return undefined;
    }
  }
}

/**
 * Wait for a project's analysis to end, and read the run it recorded.
 *
 * @param again - The command that waits for it again, said when the time is up.
 * @returns How it ended; undefined when it was not followed to its end (said, and the exit code set).
 */
async function waitedFor(scope: string, from: AnalysisStatus, seconds: number, again: string, say: (line: string) => void): Promise<{ status: AnalysisStatus; run?: RecordedRun } | undefined> {
  let status: AnalysisStatus | null;
  try {
    status = await followed(`/api/v1/analysis/status${scope}`, from, seconds, say);
  } catch (err) {
    reportApiError('Could not read the analysis', err);
    return undefined;
  }
  if (status === null) {
    error(`The analysis is not over after ${seconds}s. It goes on: \`${again}\` waits for it again.`);
    process.exitCode = 1;
    return undefined;
  }
  if (status.phase !== 'complete') return { status };
  // What it found: the run it recorded. An analysis that completed is not failed by this read
  const [run] = await apiGet<RecordedRun[]>(`/api/v1/analysis/history${scope}`).catch(() => []);
  return { status, ...(run ? { run } : {}) };
}

/** How an analysis that was waited for ended: what it found; or why it failed, or that it stopped, and the command fails with it. `of` names its project when it is one of several. */
function concluded({ status, run }: { status: AnalysisStatus; run?: RecordedRun }, project: string | undefined, quiet: boolean, of = ''): void {
  if (status.phase !== 'complete') {
    if (!quiet) error(`${of}${status.phase === 'error' ? `The analysis failed: ${status.error ?? status.message}` : 'The analysis stopped before it finished (the server restarted): it is asked for again when the server is back.'}`);
    process.exitCode = 1;
    return;
  }
  if (quiet) return;
  const found = run?.status === 'success'
    ? `: ${plural(run.findingCount, 'finding')}, ${plural(run.opportunityCount, 'open opportunity', 'open opportunities')}${run.healthScore === undefined ? '' : `, health ${run.healthScore}`}${run.commit ? ` (commit ${run.commit.slice(0, 7)})` : ''}`
    : '';
  success(`${of}Analysis complete${found}`);
  if (!of) info(`${dim('Read it with')} ${cyan(`recurrsive projects show ${project ?? '<id>'}`)} ${dim('or')} ${cyan(`recurrsive projects report ${project ?? '<id>'}`)}`);
}

/** One of the analyses a command asked for: the word that named it, and what the server answered. */
interface AskedOne {
  /** Undefined for the project `--project` names, or the only one. */
  word: string | undefined;
  target: Target;
  answer: { project?: Asked['project']; status: AnalysisStatus };
}

/** What a command names to analyze: its words, or every project of the server with `--all`. Undefined when that cannot be (said, and the exit code set). */
async function wordsOf(words: string[], all: boolean): Promise<string[] | undefined> {
  const here = words.filter((w) => targetOf(w) === null);
  if (here.length > 0) {
    error(`Directories are read on the server: give a project's slug, a git URL, or an absolute path under the server's RECURRSIVE_ALLOWED_PATHS (not: ${here.join(', ')}).`);
    process.exitCode = 1;
    return undefined;
  }
  if (!all) return words;
  try {
    return (await apiGet<Project[]>('/api/v1/projects')).map((p) => p.slug);
  } catch (err) {
    reportApiError('Could not list projects', err);
    return undefined;
  }
}

/** Ask for each at once: the first is answered when its repository is fetched, and none of the others waits for that to stand in line. */
async function askedForEach(named: string[], ask: (target: Target) => ReturnType<typeof askedToAnalyze>): Promise<AskedOne[]> {
  const answers = await Promise.all((named.length > 0 ? named : [undefined]).map(async (word) => {
    const target = (word === undefined ? null : targetOf(word)) ?? { query: '', body: {} };
    return { word, target, answer: await ask(target) };
  }));
  return answers.flatMap(({ word, target, answer }) => (answer ? [{ word, target, answer }] : []));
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
    .description('List the projects, first the one that needs someone most: whether each passes its gate, what it asks and what to do next')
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
      // In the server's order: first the one that needs someone most
      for (const p of data) {
        const analyzed = p.lastAnalysis ? `analyzed ${p.lastAnalysis.slice(0, 16).replace('T', ' ')}${p.engineChanged ? ' by a different version of Recurrsive' : ''}` : '';
        console.log(`  ${bold(p.name)}  ${cyan(p.slug)}  ${dim([p.healthScore === null ? '' : `health ${p.healthScore}`, analyzed].filter(Boolean).join(' · '))}`);
        console.log(`     ${standingLine(p)}`);
        if (p.lastFailure) console.log(`     ${red(`The latest analysis failed (${p.lastFailure.at.slice(0, 16).replace('T', ' ')}): ${p.lastFailure.error}`)}`);
        if (p.standing?.next) console.log(`     Next: ${severityBadge(p.standing.next.severity)} ${p.standing.next.title}  ${dim(p.standing.next.id.slice(0, 8))}`);
        console.log('');
      }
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
      info(`${bold('Stands:')}      ${standingLine(p)}`);
      if (p.standing?.next) info(`${bold('Next:')}        ${p.standing.next.title} ${dim(p.standing.next.id.slice(0, 8))}`);
      info(`${bold('Health:')}      ${health(p, 20)}`);
      info(`${bold('Last analysis:')} ${p.lastAnalysis ?? 'never'}`);
      if (p.lastFailure) warning(`The latest analysis failed (${p.lastFailure.at}): ${p.lastFailure.error}`);
      if (p.engineChanged) warning(`This project was analyzed by a different version of Recurrsive: what it shows is what that version found. ${p.staysCurrent ? 'The server analyzes it again by itself, when it has nothing else to do.' : 'Analyze it again to see what this one finds.'}`);
      const said = keptCurrent(p);
      if (said) info(`${bold('Stays current:')} ${said}`);
    });

  // ── projects analyze ─────────────────────────────────────────────────
  // After a fix was pushed: the server reads each project again, at the repository and branch it has
  projects
    .command('analyze [projects...]')
    .description('Ask the server to analyze projects, each named by its id or slug, at the repository and branch it has (the project --project names, or the only one, when none is given); a git URL, or a directory the server may read, becomes a project. They run one after another')
    .option('--all', 'Every project of the server')
    .option('--wait', 'Wait until each analysis finishes: exit code 1 when one fails')
    .option('--timeout <seconds>', 'Maximum time to wait with --wait, for each', wholeNumber(), 600)
    .option('--explain', 'Have the server\'s model explain the open opportunities (it costs; refused while the server\'s analysis setting is off, unless an admin asks)')
    .option('--no-explain', 'Analyze without the model, whatever the server\'s setting says (with neither option, that setting decides)')
    .option('--json', 'Output as JSON: one result, or a list of them when several are asked for')
    .action(async (words: string[], opts: { all?: boolean; wait?: boolean; timeout: number; explain?: boolean; json?: boolean }) => {
      const say = (line: string): void => {
        if (!opts.json) info(dim(line));
      };
      const named = await wordsOf(words, opts.all === true);
      if (!named) return;
      const several = named.length > 1;
      const asked = await askedForEach(named, (target) => askedToAnalyze(target, opts.explain, opts.wait === true, say));
      const again = `recurrsive projects analyze${opts.all ? ' --all' : named.map((w) => ` ${w}`).join('')} --wait`;
      const results: Array<{ project?: Asked['project']; status: AnalysisStatus; run?: RecordedRun }> = [];
      for (const { word, target, answer } of asked) {
        const { project } = answer;
        // The project as the server named it in its answer; before that, as the request named it
        const ended = opts.wait ? await waitedFor(project ? `?project=${encodeURIComponent(project.id)}` : target.query, answer.status, opts.timeout, again, say) : { status: answer.status };
        if (!ended) continue;
        results.push({ ...(project ? { project } : {}), ...ended });
        if (opts.wait) concluded(ended, project?.slug ?? word, opts.json === true, several ? `${project?.name ?? word}: ` : '');
      }
      if (opts.json) {
        if (several || opts.all) console.log(JSON.stringify(results, null, 2));
        else if (results[0]) console.log(JSON.stringify(results[0], null, 2));
      } else if (!opts.wait && asked.length > 0) info(`${dim('Wait for ' + (several ? 'them' : 'it') + ' with')} ${cyan(again)}`);
    });

  // ── projects report ──────────────────────────────────────────────────
  // The server's one report, as `recurrsive report` gives the local one: to standard output, or to a file
  projects
    .command('report <id>')
    .description('Print or save the report of a project\'s latest analysis on the server')
    .option('--format <format>', `Report format: ${REPORT_FORMATS.join(', ')}`, 'markdown')
    .option('--output <path>', 'Write the report to this file (default: standard output)')
    .action(async (id: string, opts: { format: string; output?: string }) => {
      const wanted = opts.format.toLowerCase() === 'md' ? 'markdown' : opts.format.toLowerCase();
      const format = REPORT_FORMATS.find((f) => f === wanted);
      if (!format) {
        error(`Invalid format: ${bold(opts.format)}. Valid formats: ${REPORT_FORMATS.map((f) => cyan(f)).join(', ')}`);
        process.exitCode = 1;
        return;
      }
      let report: string;
      try {
        report = await apiGetText(`/api/v1/reports/${format}?project=${encodeURIComponent(id)}`);
      } catch (err) {
        reportApiError(`Could not get the report of project ${id}`, err);
        return;
      }
      if (opts.output === undefined) {
        process.stdout.write(report.endsWith('\n') ? report : `${report}\n`);
        return;
      }
      const path = resolve(opts.output);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, report, 'utf-8');
      success(`Report (${format}) written to ${dim(path)}`);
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
