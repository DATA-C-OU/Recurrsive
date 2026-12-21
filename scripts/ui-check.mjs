#!/usr/bin/env node
/**
 * The dashboard and the website checked in a real browser before they ship:
 * the server, the dashboard and the website started from their builds as
 * production runs them (production mode, its configuration checks, secrets
 * made for this run), set up as a person sets them up (first-run setup with
 * the setup token, an analysis of the engine's sample app), then every page
 * of both swept by scripts/ui-sweep.mjs at each width: WCAG 2.1 A and AA,
 * sideways scroll, console errors, failed requests, titles shared by two
 * pages. CI runs it on every pull request; color contrast and layout are seen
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

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const FIRST = Number(process.env.UI_CHECK_PORT ?? 3810);
const PORTS = { server: FIRST, dashboard: FIRST + 1, website: FIRST + 2 };
const at = (port) => `http://127.0.0.1:${port}`;
const OUT = process.env.UI_CHECK_OUT ?? mkdtempSync(join(tmpdir(), 'recurrsive-ui-check-'));
const WORK = mkdtempSync(join(tmpdir(), 'recurrsive-ui-stack-'));
const secret = () => randomBytes(32).toString('hex');
const ACCOUNT = { username: 'ui-check', email: 'ui-check@example.test', password: secret() };

/** What a process prints when something failed in it: Next.js's own mark, or a structured log's error and fatal levels. */
const SAYS_ERROR = /^\s*⨯|"level":(?:50|60)\b/;
const started = [];
function start(name, command, args, options) {
  const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const log = [];
  const errors = new Map();
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => { log.push(String(chunk)); if (log.length > 200) log.shift(); });
    createInterface({ input: stream }).on('line', (line) => { if (SAYS_ERROR.test(line)) errors.set(line.slice(0, 400), (errors.get(line.slice(0, 400)) ?? 0) + 1); });
  }
  started.push({ name, child, log, errors });
  return child;
}
function stopAll() {
  for (const { child } of started) {
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
  }
}

/** Wait until `url` answers (any status below 500), or say what the process printed. */
async function answering(name, url, ms = 120_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    try {
      const response = await fetch(url, { redirect: 'manual' });
      if (response.status < 500) return;
    } catch { /* not listening yet */ }
    const proc = started.find((s) => s.name === name);
    if (proc?.child.exitCode !== null && proc?.child.exitCode !== undefined) throw new Error(`${name} exited (${proc.child.exitCode}):\n${proc.log.join('').slice(-3000)}`);
    if (Date.now() > deadline) throw new Error(`${name} did not answer at ${url} within ${ms / 1000} s:\n${proc?.log.join('').slice(-3000) ?? ''}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function call(method, path, body, token) {
  const response = await fetch(`${at(PORTS.server)}${path}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

/** Run the sweep on one site; its exit code. */
function sweep(env) {
  return new Promise((resolveExit) => {
    const child = spawn(process.execPath, [join(ROOT, 'scripts/ui-sweep.mjs')], { env: { ...process.env, ...env }, stdio: 'inherit' });
    child.on('exit', (code) => resolveExit(code ?? 2));
  });
}

let exit = 0;
try {
  // The sample app, where the server may analyze it
  const app = join(WORK, 'sample-app');
  cpSync(join(ROOT, 'packages/engine/src/__tests__/fixtures/sample-app'), app, { recursive: true });
  mkdirSync(join(WORK, 'data'), { recursive: true });

  const setupToken = secret();
  start('server', process.execPath, [join(ROOT, 'apps/server/dist/bin.js')], {
    cwd: WORK,
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME,
      NODE_ENV: 'production', PORT: String(PORTS.server), HOST: '127.0.0.1',
      DATABASE_PATH: join(WORK, 'data/recurrsive.db'),
      JWT_SECRET: secret(), SECRETS_ENCRYPTION_KEY: secret(), SETUP_TOKEN: setupToken,
      CORS_ORIGIN: at(PORTS.dashboard), DASHBOARD_URL: at(PORTS.dashboard),
      RECURRSIVE_ALLOWED_PATHS: WORK, RECURRSIVE_CLONE_DIR: join(WORK, 'clones'),
    },
  });
  await answering('server', `${at(PORTS.server)}/health`);

  // As a person sets up a new server: the first admin, with the operator's setup token; then a first analysis
  const setup = await call('POST', '/api/v1/setup', { ...ACCOUNT, setupToken });
  const token = setup.data?.token ?? setup.token;
  if (!token) throw new Error('First-run setup answered without a session');
  await call('POST', '/api/v1/analyze', { path: app }, token);
  const deadline = Date.now() + 180_000;
  for (;;) {
    const status = (await call('GET', '/api/v1/analysis/status', null, token)).data;
    if (status.phase === 'complete' && !status.running) break;
    if (status.phase === 'error') throw new Error(`The sample app's analysis failed: ${status.error}`);
    if (Date.now() > deadline) throw new Error('The sample app\'s analysis did not finish in 3 minutes');
    await new Promise((r) => setTimeout(r, 1_000));
  }

  const next = (dir, port, env) => start(dir, 'pnpm', ['exec', 'next', 'start', '--port', String(port), '--hostname', '127.0.0.1'], {
    cwd: join(ROOT, 'apps', dir),
    env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', ...env },
  });
  next('dashboard', PORTS.dashboard, { INTERNAL_API_URL: at(PORTS.server), RECURRSIVE_WS_URL: `ws://127.0.0.1:${PORTS.server}/ws` });
  next('website', PORTS.website, {});
  await answering('dashboard', `${at(PORTS.dashboard)}/login`);
  await answering('website', `${at(PORTS.website)}/`);

  const passed = { SWEEP_VIEWS: process.env.SWEEP_VIEWS ?? '1440,390', ...(process.env.SWEEP_EXECUTABLE ? { SWEEP_EXECUTABLE: process.env.SWEEP_EXECUTABLE } : {}) };
  console.log(`\nThe dashboard, signed in as the admin first-run setup made:`);
  const dashboard = await sweep({ ...passed, SWEEP_URL: at(PORTS.dashboard), SWEEP_USER: ACCOUNT.username, SWEEP_PASSWORD: ACCOUNT.password, SWEEP_OUT: join(OUT, 'dashboard') });
  console.log(`\nThe website, every page its sitemap lists:`);
  const website = await sweep({ ...passed, SWEEP_URL: at(PORTS.website), SWEEP_PAGES: 'sitemap', SWEEP_OUT: join(OUT, 'website') });
  exit = Math.max(dashboard, website);
  // A page can look right while its server fails: what each process logged as an error is a problem too
  for (const { name, errors } of started) {
    for (const [line, times] of errors) {
      console.error(`\n${name} logged an error${times > 1 ? ` ${times} times` : ''}: ${line}`);
      exit = Math.max(exit, 1);
    }
  }
} catch (err) {
  console.error(`The check could not run: ${err instanceof Error ? err.message : String(err)}`);
  exit = 2;
} finally {
  stopAll();
  rmSync(WORK, { recursive: true, force: true });
}
console.log(`Reports and screenshots: ${OUT}`);
process.exit(exit);
