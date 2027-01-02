/**
 * The whole product on one person's computer: its server and its dashboard,
 * as a company hosts them, started for the person who sits there and closed
 * with the terminal they were started from. They answer on this computer
 * alone, and keep what they know in the person's own folder, readable by
 * nobody else; what they find in a project is in the project's folder, where
 * the commands read it (`engine`'s project-folder).
 */

import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PRODUCT, VERSION } from '#core';
import { userConfigDir } from '#engine';
import { packedFrom } from '../version.js';

/** Only this computer is answered. */
const HERE = '127.0.0.1';
/** Where the dashboard is unless told otherwise: the same address each time, so a page kept in the browser opens again. */
export const USUAL_PORT = 4800;
/** How many ports after it are tried, when another program has it. */
const PORTS_TRIED = 20;
/** The two start in two seconds; a computer that is busy takes longer. */
const STARTS_WITHIN_MS = 60_000;
const ASKED_EVERY_MS = 50;
/** A server that is told to stop closes what it has open first. */
const ENDS_WITHIN_MS = 15_000;
const later = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Settings of a server that carry no name of the product: another program's,
 * where a person's shell has them (a database's address above all). None is
 * passed on.
 */
export const NOT_MEANT: readonly string[] = [
  'AUDIT_MAX_EVENTS', 'AUDIT_MAX_READS', 'BACKUP_DIR', 'BACKUP_EVERY_HOURS', 'BACKUP_KEEP', 'CORS_ORIGIN', 'DASHBOARD_URL', 'DATABASE_PATH', 'DATABASE_URL', 'GIT_SHA',
  'GRAPH_DB_PATH', 'HOST', 'INTERNAL_API_URL', 'JWT_SECRET', 'LOG_LEVEL', 'NEXT_PUBLIC_API_URL', 'NODE_ENV', 'OUTBOUND_ALLOWED_HOSTS', 'OUTBOUND_ALLOW_HTTP',
  'OUTBOUND_ALLOW_PRIVATE', 'PORT', 'POSTGRES_PASSWORD', 'PUBLIC_URL', 'RATE_LIMIT_MAX', 'RATE_LIMIT_USER_MAX', 'SECRETS_ENCRYPTION_KEY', 'SESSION_MAX_AGE_HOURS',
  'SETUP_TOKEN', 'TEST_DATABASE_URL', 'TRUST_PROXY',
];

/** What a terminal is told when it cannot be opened. */
export class NotOpenedError extends Error {}

/** The programs: beside this one, where it was installed whole and in a checkout that was built. */
const partOf = (path: string): string => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
interface Programs { server: string; pages: string }
const PROGRAMS: Programs = { server: partOf('server/dist/bin.js'), pages: partOf('dashboard/.next/standalone/apps/dashboard/server.js') };

/** What runs: where it answers, its processes, and the one that started them and ends them. */
export interface Running { dashboard: string; server: string; pids: number[]; startedBy: number; version: string }

/** Started here: until it is closed, or ends by itself. */
export interface Started extends Running {
  close: () => void;
  /** Once both have ended; with what was said last, when nobody closed them. */
  ended: Promise<string | null>;
}

const folder = (): string => join(userConfigDir(), 'open');
const noteOfRunning = (): string => join(folder(), 'running.json');
const log = (): string => join(folder(), 'log');

function readNote<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** What signs its sessions and seals what it is given to keep: made once, and told to nobody. */
function secrets(): { sessions: string; kept: string } {
  const path = join(folder(), 'secrets.json');
  const known = readNote<{ sessions: string; kept: string }>(path);
  if (known) return known;
  const made = { sessions: randomBytes(32).toString('hex'), kept: randomBytes(32).toString('hex') };
  writeFileSync(path, JSON.stringify(made), { mode: 0o600 });
  return made;
}

/** The settings the two are started with, over what the person's shell has that is meant for them (a language model's key, a proxy). */
function settings(dashboard: string, server: string): NodeJS.ProcessEnv {
  const { sessions, kept } = secrets();
  const commit = packedFrom();
  const mine = Object.fromEntries(Object.entries(process.env).filter(([name]) => !NOT_MEANT.includes(name)));
  return {
    ...mine,
    NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', LOG_LEVEL: 'warn',
    [PRODUCT.setting('PERSONAL')]: '1',
    ...(commit ? { [PRODUCT.setting('BUILD_COMMIT')]: commit } : {}),
    JWT_SECRET: sessions, SECRETS_ENCRYPTION_KEY: kept,
    DATABASE_PATH: join(folder(), 'data', 'store.db'), [PRODUCT.setting('CLONE_DIR')]: join(folder(), 'repositories'),
    // What was decided is in each project's folder; what is here is made again from them
    BACKUP_EVERY_HOURS: '0',
    DASHBOARD_URL: dashboard, CORS_ORIGIN: dashboard, PUBLIC_URL: server,
    INTERNAL_API_URL: server, [PRODUCT.setting('WS_URL')]: `${server.replace('http', 'ws')}/ws`,
  };
}

/** A port nobody has: the one asked for, else one the system gives. */
const isFree = (port: number): Promise<number | null> => new Promise((resolve) => {
  const asking = createServer().once('error', () => resolve(null));
  asking.listen(port, HERE, () => {
    const at = asking.address();
    asking.close(() => resolve(at && typeof at === 'object' ? at.port : null));
  });
});

async function portFor(wanted: number): Promise<number> {
  for (let port = wanted; port < wanted + PORTS_TRIED; port++) if (await isFree(port)) return port;
  throw new NotOpenedError(`Ports ${wanted} to ${wanted + PORTS_TRIED - 1} are all taken: give another with --port.`);
}

const answers = (address: string): Promise<boolean> => fetch(address, { signal: AbortSignal.timeout(2_000) }).then((answer) => answer.ok, () => false);
const serverAnswers = (server: string): Promise<boolean> => answers(`${server}/health`);
const pagesAnswer = (dashboard: string): Promise<boolean> => answers(`${dashboard.replace('localhost', HERE)}/login`);

const isThere = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/**
 * What runs on this computer already, started from another terminal; null
 * when nothing does. Where that terminal was killed, what it started is left
 * with nobody to end it, and is ended here.
 */
export async function running(): Promise<Running | null> {
  const known = readNote<Running>(noteOfRunning());
  if (!known || !(await serverAnswers(known.server))) return null;
  if (isThere(known.startedBy)) return (await pagesAnswer(known.dashboard)) ? known : null;
  for (const pid of known.pids.filter(isThere)) process.kill(pid);
  for (const until = Date.now() + ENDS_WITHIN_MS; known.pids.some(isThere) && Date.now() < until;) await later(ASKED_EVERY_MS);
  return null;
}

/** The last lines the two wrote: what they say when they do not start. */
function lastSaid(): string {
  try {
    return readFileSync(log(), 'utf8').trimEnd().split('\n').slice(-8).join('\n');
  } catch {
    return '';
  }
}

/** Starts the server and the dashboard, and waits until both answer. */
export async function start(wanted: number, programs: Programs = PROGRAMS): Promise<Started> {
  if (!existsSync(programs.server) || !existsSync(programs.pages)) {
    throw new NotOpenedError(existsSync(partOf('dashboard/package.json')) ? 'Build this checkout first: pnpm build' : `This copy of ${PRODUCT.command} came without the dashboard. Install it whole:  curl -fsSL ${PRODUCT.server}/install.sh | sh`);
  }
  mkdirSync(folder(), { recursive: true, mode: 0o700 });
  mkdirSync(join(folder(), 'data'), { recursive: true, mode: 0o700 });
  const dashboard = `http://localhost:${await portFor(wanted)}`;
  const server = `http://${HERE}:${await isFree(0)}`;
  const env = settings(dashboard, server);

  const writes = openSync(log(), 'w', 0o600);
  const run = (program: string, address: string): ChildProcess => spawn(process.execPath, [program], { env: { ...env, HOST: HERE, HOSTNAME: HERE, PORT: new URL(address).port }, stdio: ['ignore', writes, writes], windowsHide: true });
  const parts = [run(programs.server, server), run(programs.pages, dashboard)];
  closeSync(writes);

  let closing = false;
  const close = (): void => {
    closing = true;
    for (const part of parts) part.kill();
  };
  // One without the other is nothing to look at
  const ends = parts.map((part) => new Promise<void>((resolve) => { part.once('exit', () => { for (const other of parts) other.kill(); resolve(); }); }));
  const ended = Promise.all(ends).then(() => {
    rmSync(noteOfRunning(), { force: true });
    return closing ? null : lastSaid();
  });

  const until = Date.now() + STARTS_WITHIN_MS;
  const open = async (): Promise<boolean> => {
    while (Date.now() < until && parts.every((part) => part.exitCode === null)) {
      if ((await serverAnswers(server)) && (await pagesAnswer(dashboard))) return true;
      await later(ASKED_EVERY_MS);
    }
    return false;
  };
  if (!(await open())) {
    close();
    await ended;
    throw new NotOpenedError(`It did not start. What it said last, in ${log()}:\n${lastSaid()}`);
  }
  const now: Running = { dashboard, server, pids: parts.flatMap(({ pid }) => pid ?? []), startedBy: process.pid, version: VERSION };
  writeFileSync(noteOfRunning(), JSON.stringify(now), { mode: 0o600 });
  return { ...now, close, ended };
}

/** What lets in whoever sits at this computer, once each. */
export async function waysIn(howMany: number, { dashboard, server }: Running): Promise<string[]> {
  const { stdout } = await promisify(execFile)(process.execPath, [PROGRAMS.server, 'let-in', String(howMany)], { env: settings(dashboard, server), windowsHide: true });
  return stdout.trim().split('\n');
}
