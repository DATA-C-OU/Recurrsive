/**
 * @module cli/commands/open
 *
 * `open`: the project a person is in, in the dashboard. Where their server
 * has it, there; else here, with the whole product started on this computer
 * for them alone: nothing to host, no account, nothing that leaves it.
 *
 * @packageDocumentation
 */

import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Command } from 'commander';
import { PRODUCT, VERSION } from '#core';
import { outputDirectoryOf, projectConfigFileAt, repositoryHere, stampOf } from '#engine';
import { ApiError, apiGet, apiPost, projectHere, resolveAuth, resolveServerUrl } from '../config.js';
import { loadConfig } from '../config/loader.js';
import { NotOpenedError, running, start, USUAL_PORT, waysIn, type Running, type Started } from '../local/own-server.js';
import { projectDirProblem } from '../local/project-dir.js';
import { wholeNumber } from '../options.js';
import { bold, cyan, dim, error, info, Spinner, success } from '../output/terminal.js';
import { dashboardOf, openInBrowser } from '../sign-in.js';

interface OpenFlags { here?: boolean; port: number; browser: boolean }

/** The page of this repository's project on the server the person is signed in to; null when they are not, or it has none. */
async function onTheirServer(): Promise<{ page: string; server: string } | null> {
  const server = resolveServerUrl();
  if (resolveAuth(server).source === 'none') return null;
  const slug = await projectHere(server).catch(() => undefined);
  const dashboard = slug ? await dashboardOf(server) : null;
  return dashboard ? { page: `${dashboard}/projects/${slug}`, server } : null;
}

/** The project meant: the folder that was named, or the one the person is in when it is a project at all (a home folder is none). */
async function projectMeant(path: string | undefined): Promise<{ root: string; name: string } | null> {
  const from = resolve(path ?? '.');
  const problem = projectDirProblem(from);
  if (problem) throw new NotOpenedError(problem);
  const { projectRoot, config } = await loadConfig({ cwd: from });
  const isOne = path !== undefined || (await projectConfigFileAt(projectRoot)) !== null || existsSync(resolve(projectRoot, 'package.json')) || (await repositoryHere(projectRoot)) !== null;
  return isOne ? { root: realpathSync(projectRoot), name: config.project.name } : null;
}

/** Has the project on it, analyzed or being analyzed. @returns The page to open. */
async function projectOn(server: string, token: string, { root, name }: { root: string; name: string }): Promise<string> {
  const as = { server, token };
  const known = (await apiGet<Array<{ slug: string; repository: string }>>('/api/v1/projects', as)).find((p) => p.repository === root);
  const { slug } = known ?? await apiPost<{ slug: string }>('/api/v1/projects', { name, repository: root }, as);
  if ((await stampOf(await outputDirectoryOf(root))) === null) {
    await apiPost('/api/v1/analyze', { path: root }, as).catch((err: unknown) => {
      // It is being analyzed already, from a page that is open
      if (!(err instanceof ApiError && err.status === 409)) throw err;
    });
  }
  return `/projects/${slug}`;
}

/** Brings the person's browser in, at their project. */
async function bringIn(opened: Running, project: { root: string; name: string } | null, browser: boolean): Promise<void> {
  const [mine = '', theirs = ''] = await waysIn(2, opened);
  const { token } = await apiPost<{ token: string }>('/api/v1/links/use', { token: mine }, { server: opened.server, token: null });
  const page = project ? await projectOn(opened.server, token, project) : '/';
  await apiPost('/api/v1/auth/logout', undefined, { server: opened.server, token });
  const address = `${opened.dashboard}/link?to=${encodeURIComponent(page)}#${theirs}`;
  if (browser) openInBrowser(address);
  console.log('');
  success(`${bold(project?.name ?? PRODUCT.name)} is open at ${cyan(`${opened.dashboard}${page}`)}`);
  info(browser ? `No browser opened? This address lets you in, once:  ${address}` : `This address lets you in, once:  ${address}`);
}

/** Waits until the person ends it, or it ends by itself. */
async function untilClosed({ close, ended }: Started): Promise<void> {
  info(dim('It runs on this computer alone, until you press Ctrl+C here.'));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, close);
  const said = await ended;
  if (said === null) return;
  error(`It ended by itself. What it said last:\n${said}`);
  process.exitCode = 1;
}

/** Register the `open` command on the Commander program. */
export function registerOpenCommand(program: Command): void {
  program
    .command('open')
    .description('Open the project in the dashboard: on your server when it has it, else here, with the whole of it started on this computer for you alone (no account, nothing to host)')
    .argument('[path]', 'The project (default: the one you are in)')
    .option('--here', 'On this computer, whatever your server has')
    .option('--port <number>', 'The port to open it at on this computer', wholeNumber({ min: 1024, max: 65_000 }), USUAL_PORT)
    .option('--no-browser', 'Print the address, and open no browser')
    .action(async (path: string | undefined, flags: OpenFlags) => {
      try {
        const there = flags.here || path !== undefined ? null : await onTheirServer();
        if (there) {
          if (flags.browser) openInBrowser(there.page);
          success(`${there.page}`);
          info(`To have it on this computer instead: ${dim(`${PRODUCT.command} open --here`)}`);
          return;
        }
        const project = await projectMeant(path);
        const already = await running();
        if (already) {
          await bringIn(already, project, flags.browser);
          if (already.version !== VERSION) info(`The one that runs is version ${already.version}: end it in its terminal and open again for ${VERSION}.`);
          return;
        }
        const starting = new Spinner(`Starting ${PRODUCT.name} on this computer`).start();
        const started = await start(flags.port).finally(() => starting.stop());
        await bringIn(started, project, flags.browser).catch((err: unknown) => { started.close(); throw err; });
        await untilClosed(started);
      } catch (err) {
        error(err instanceof Error ? err.message : String(err));
        process.exitCode = 1;
      }
    });
}
