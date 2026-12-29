#!/usr/bin/env node
/**
 * The dashboard and the website checked in a real browser before they ship:
 * the server, the dashboard and the website started from their builds as
 * production runs them (production mode, its configuration checks, secrets
 * made for this run), set up as a person sets them up (first-run setup with
 * the setup token, an analysis of the engine's sample app, and a second
 * project that is never analyzed: what a person sees before the first
 * analysis is swept too, and on a phone and a tablet what they see before
 * there is any project), then every page
 * of both, a page of each that is not there, and the page the server describes its API on, swept by scripts/ui-sweep.mjs
 * at each width: WCAG 2.1 A and AA, sideways scroll, console errors, failed requests, titles shared by two pages, and
 * that the page says nothing on its way may rewrite it. CI runs it on every pull request; color contrast and layout are seen
 * only by a browser, and jsdom draws nothing.
 *
 *   pnpm build && node scripts/ui-check.mjs
 *
 * UI_CHECK_OUT: where the reports and screenshots go (default a temporary
 * directory, printed). SWEEP_VIEWS and SWEEP_EXECUTABLE are passed to the
 * sweep. Ports 3810 to 3812 unless UI_CHECK_PORT names the first.
 *
 * Exit code: 0 when no page of either has a problem, 1 when one has, 2 when
 * the check could not run. Everything it started is stopped, and nothing it
 * made outlives it but the reports.
 */

import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startModel } from './lib/model.mjs';
import { restartUnderneath } from './lib/restart.mjs';
import { ROOT, startStack } from './lib/stack.mjs';

const OUT = process.env.UI_CHECK_OUT ?? mkdtempSync(join(tmpdir(), 'recurrsive-ui-check-'));

/** Run the sweep on one site; its exit code. */
function sweep(env) {
  return new Promise((resolveExit) => {
    const child = spawn(process.execPath, [join(ROOT, 'scripts/ui-sweep.mjs')], { env: { ...process.env, ...env }, stdio: 'inherit' });
    child.on('exit', (code) => resolveExit(code ?? 2));
  });
}

let exit = 0;
let stack;
// What stands for the model's provider, so that asking is checked as a person meets it
const model = await startModel();
let notAnalyzed = '';
const passed = Object.fromEntries(['SWEEP_VIEWS', 'SWEEP_EXECUTABLE'].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])));
const signedIn = ({ urls, account }) => ({ ...passed, SWEEP_URL: urls.dashboard, SWEEP_USER: account.username, SWEEP_PASSWORD: account.password });
try {
  stack = await startStack({
    first: Number(process.env.UI_CHECK_PORT ?? 3810),
    settings: model.settings,
    // The sample app, where the server may analyze it, and a copy that stays as it was added
    prepare: (work) => {
      const path = join(work, 'sample-app');
      cpSync(join(ROOT, 'packages/engine/src/__tests__/fixtures/sample-app'), path, { recursive: true });
      notAnalyzed = join(work, 'not-analyzed');
      cpSync(path, notAnalyzed, { recursive: true });
      // With a commit, as a project has: what a fix is written and proven on
      const git = (...args) => execFileSync('git', ['-c', 'user.name=ui-check', '-c', 'user.email=ui-check@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd: path, stdio: 'pipe' });
      git('init', '--quiet', '--initial-branch=main');
      git('add', '--all');
      git('commit', '--quiet', '--message', 'The sample app');
      return { path };
    },
    fresh: async (started) => {
      console.log('\nThe dashboard of a new server, before anybody added a project, on a phone and a tablet:');
      exit = await sweep({ ...signedIn(started), SWEEP_VIEWS: '390,820', SWEEP_OUT: join(OUT, 'new-server') });
    },
  });
  const { urls } = stack;
  // A project before its first analysis: every page of it is what a new project's first visitor sees
  await stack.call('POST', '/api/v1/projects', { name: 'Not analyzed', repository: notAnalyzed });
  console.log(`\nThe dashboard, signed in as the admin first-run setup made:`);
  const dashboard = await sweep({ ...signedIn(stack), SWEEP_ASKS: '1', SWEEP_FAILS: '1', SWEEP_OUT: join(OUT, 'dashboard') });
  console.log(`\nThe website, every page its sitemap lists (a few of the rules' own), the report it shows and a page that is not there:`);
  const website = await sweep({ ...passed, SWEEP_URL: urls.website, SWEEP_PAGES: 'sitemap,/example/report.html,/no-page-here', SWEEP_ALIKE: '/docs/rules/', SWEEP_OUT: join(OUT, 'website') });
  console.log(`\nThe server's own page, the API's description:`);
  const server = await sweep({ ...passed, SWEEP_URL: urls.server, SWEEP_PAGES: '/api/docs', SWEEP_OUT: join(OUT, 'server') });
  console.log('\nThe server restarted under open pages, as an upgrade does:');
  const problems = await restartUnderneath(stack, { out: join(OUT, 'restart'), ...(process.env.SWEEP_EXECUTABLE ? { executablePath: process.env.SWEEP_EXECUTABLE } : {}) });
  for (const problem of problems) console.error(`  ${problem}`);
  if (problems.length === 0) console.log('  nobody lost their page or their session, and nothing was pressed');
  exit = Math.max(exit, dashboard, website, server, problems.length > 0 ? 1 : 0);
  // A page can look right while its server fails: what each process logged as an error is a problem too
  for (const { name, errors } of stack.processes) {
    for (const [line, times] of errors) {
      console.error(`\n${name} logged an error${times > 1 ? ` ${times} times` : ''}: ${line}`);
      exit = Math.max(exit, 1);
    }
  }
} catch (err) {
  console.error(`The check could not run: ${err instanceof Error ? err.message : String(err)}`);
  exit = 2;
} finally {
  stack?.stop();
  await model.stop();
}
console.log(`Reports and screenshots: ${OUT}`);
process.exit(exit);
