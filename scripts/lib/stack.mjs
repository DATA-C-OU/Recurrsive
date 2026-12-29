/**
 * The product started from its builds as production runs it: the server in
 * production mode with its configuration checks and secrets made for this
 * run, set up as a person sets it up (first-run setup with the setup token),
 * a first analysis, then the dashboard and, when asked for, the website.
 * What needs the product running (the browser check, the pictures on the
 * site) starts it with this. Nothing of it outlives `stop`.
 */

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCT } from './product.mjs';

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** What a process prints when something failed in it: Next.js's own mark, or a structured log's error and fatal levels. */
const SAYS_ERROR = /^\s*⨯|"level":(?:50|60)\b/;
const secret = () => randomBytes(32).toString('hex');

/**
 * Start it on three ports from `first`.
 *
 * @param prepare - Given the working directory, the repository of the first analysis: a directory (`path`), which it may make there, or an address (`gitUrl`); null for a server nobody added a project to.
 * @param fresh - What to do with it once everything runs and before that analysis: a server nobody added a project to.
 * @param settings - Settings of the server beside those it needs, by the names docs/DEPLOYMENT.md has.
 * @returns Its addresses, the admin made for this run, `call` for the API as that admin, what each process logged as an error, `restartServer`, and `stop`.
 */
export async function startStack({ first = 3810, prepare, fresh, website = true, settings = {} }) {
  const work = mkdtempSync(join(tmpdir(), 'stack-'));
  const started = [];
  const at = (port) => `http://127.0.0.1:${port}`;
  const urls = { server: at(first), dashboard: at(first + 1), website: at(first + 2) };
  const account = { username: 'ui-check', email: 'ui-check@example.test', password: secret() };

  function start(name, command, args, options) {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const known = started.findIndex((s) => s.name === name);
    const log = [];
    const errors = started[known]?.errors ?? new Map(); // of every time it ran
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) => { log.push(String(chunk)); if (log.length > 200) log.shift(); });
      createInterface({ input: stream }).on('line', (line) => { if (SAYS_ERROR.test(line)) errors.set(line.slice(0, 400), (errors.get(line.slice(0, 400)) ?? 0) + 1); });
    }
    started.splice(known < 0 ? started.length : known, known < 0 ? 0 : 1, { name, child, log, errors, again: () => start(name, command, args, options) });
  }

  /** End the server as a restart does, and start it again on the same data once `meanwhile` is over. */
  async function restartServer(meanwhile) {
    const { child, again } = started.find((s) => s.name === 'server');
    const ended = new Promise((r) => child.once('exit', r));
    process.kill(-child.pid, 'SIGTERM');
    await ended;
    try {
      return await meanwhile();
    } finally {
      again();
      await answering('server', `${urls.server}/health`);
    }
  }

  function stop() {
    for (const { child } of started) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
    }
    rmSync(work, { recursive: true, force: true });
  }
  // They are processes of their own: whoever started them and is interrupted, or ends on an error, takes them along
  process.once('exit', stop);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(1));

  // What answers there already is not this stack: its pages and its admin are somebody else's
  for (const url of Object.values(urls)) {
    const taken = await fetch(url, { redirect: 'manual' }).then(() => true, () => false);
    if (taken) throw new Error(`Something already answers at ${url}. End it, or start from another port.`);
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

  let token = null;
  async function call(method, path, body) {
    const response = await fetch(`${urls.server}${path}`, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text.slice(0, 400)}`);
    return text ? JSON.parse(text) : null;
  }

  try {
    const project = prepare(work);
    mkdirSync(join(work, 'data'), { recursive: true });
    const setupToken = secret();
    start('server', process.execPath, [join(ROOT, 'apps/server/dist/bin.js')], {
      cwd: work,
      env: {
        PATH: process.env.PATH, HOME: process.env.HOME,
        ...Object.fromEntries(['HTTPS_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS', 'GIT_SSL_CAINFO'].flatMap((n) => (process.env[n] ? [[n, process.env[n]]] : []))),
        NODE_ENV: 'production', PORT: String(first), HOST: '127.0.0.1',
        DATABASE_PATH: join(work, 'data/server.db'),
        JWT_SECRET: secret(), SECRETS_ENCRYPTION_KEY: secret(), SETUP_TOKEN: setupToken,
        CORS_ORIGIN: urls.dashboard, DASHBOARD_URL: urls.dashboard,
        [PRODUCT.setting('ALLOWED_PATHS')]: work, [PRODUCT.setting('CLONE_DIR')]: join(work, 'clones'),
        ...settings,
      },
    });
    await answering('server', `${urls.server}/health`);

    // As a person sets up a new server: the first admin, with the operator's setup token
    const setup = await call('POST', '/api/v1/setup', { ...account, setupToken });
    token = setup.data?.token ?? setup.token;
    if (!token) throw new Error('First-run setup answered without a session');
    const next = (dir, port, env) => start(dir, 'pnpm', ['exec', 'next', 'start', '--port', String(port), '--hostname', '127.0.0.1'], {
      cwd: join(ROOT, 'apps', dir),
      env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', ...env },
    });
    next('dashboard', first + 1, { INTERNAL_API_URL: urls.server, [PRODUCT.setting('WS_URL')]: `ws://127.0.0.1:${first}/ws` });
    if (website) next('website', first + 2, {});
    await answering('dashboard', `${urls.dashboard}/login`);
    if (website) await answering('website', `${urls.website}/`);
    await fresh?.({ urls, account });

    // Then a first analysis
    if (project) await call('POST', '/api/v1/analyze', project);
    const deadline = Date.now() + 180_000;
    while (project) {
      const status = (await call('GET', '/api/v1/analysis/status')).data;
      if (status.phase === 'complete' && !status.running) break;
      if (status.phase === 'error') throw new Error(`The first analysis failed: ${status.error}`);
      if (Date.now() > deadline) throw new Error('The first analysis did not finish in 3 minutes');
      await new Promise((r) => setTimeout(r, 1_000));
    }
  } catch (err) {
    stop();
    throw err;
  }
  return { urls, account, call, processes: started, restartServer, stop };
}
