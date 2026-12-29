/**
 * A server told to stop exits, whatever became of its log. The built server
 * is started as an operator starts it, its log piped to a reader; the reader
 * goes away at the moment the server is told to stop, as a formatter it is
 * piped to does on the same Ctrl-C (`server | pino-pretty`). The
 * logger's own flush at exit retries a write it cannot make for ever: found
 * on 2026-12-22, when a server that had closed everything stayed running
 * until it was killed.
 */

import { describe, it, expect, afterAll } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { eventually } from './helpers/eventually.js';
import { PRODUCT } from '#core';

const BIN = resolve(__dirname, '../../dist/bin.js');
const secret = (): string => randomBytes(32).toString('hex');
const started: ChildProcess[] = [];
const dirs: string[] = [];

afterAll(async () => {
  for (const child of started) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

/** A port nothing listens on. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((r) => probe.close(() => r()));
  return port;
}

/** The built server, running and answering, its log piped to this process. */
async function serverAsAnOperatorStartsIt(): Promise<ChildProcess> {
  const work = await mkdtemp(join(tmpdir(), 'stops-'));
  dirs.push(work);
  const port = await freePort();
  const child = spawn(process.execPath, [BIN], {
    cwd: work,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      PATH: process.env['PATH'], HOME: process.env['HOME'], NODE_ENV: 'production', PORT: String(port), HOST: '127.0.0.1',
      DATABASE_PATH: join(work, 'server.db'), JWT_SECRET: secret(), SECRETS_ENCRYPTION_KEY: secret(), SETUP_TOKEN: secret(),
      CORS_ORIGIN: 'http://127.0.0.1:1', DASHBOARD_URL: 'http://127.0.0.1:1', [PRODUCT.setting('CLONE_DIR')]: join(work, 'clones'),
    },
  });
  started.push(child);
  child.stdout?.resume();
  child.stderr?.resume();
  await eventually(async () => {
    if (child.exitCode !== null) throw new Error(`The server exited (${child.exitCode}) before it answered`);
    return (await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false)) ? true : undefined;
  }, 'the server to answer');
  return child;
}

/** How the server ended once told to stop, or that it had not after `ms`. */
function toldToStop(child: ChildProcess, signal: NodeJS.Signals, ms: number): Promise<{ code: number | null; signal: string | null } | 'still running'> {
  const exited = new Promise<{ code: number | null; signal: string | null }>((r) => child.once('exit', (code, by) => r({ code, signal: by })));
  child.kill(signal);
  return Promise.race([exited, new Promise<'still running'>((r) => setTimeout(() => r('still running'), ms))]);
}

describe('a server told to stop', () => {
  it.each(['SIGTERM', 'SIGINT'] as const)('exits on %s when what read its log has gone', async (signal) => {
    const child = await serverAsAnOperatorStartsIt();
    child.stdout?.destroy();
    child.stderr?.destroy();
    expect(await toldToStop(child, signal, 15_000)).toEqual({ code: 0, signal: null });
  }, 60_000);

  it('exits, its log written to the end, when its log is read', async () => {
    const child = await serverAsAnOperatorStartsIt();
    let log = '';
    child.stdout?.on('data', (chunk) => { log += String(chunk); });
    expect(await toldToStop(child, 'SIGTERM', 15_000)).toEqual({ code: 0, signal: null });
    const said = await eventually(() => {
      const lines = log.trim().split('\n').flatMap((line) => { try { return [(JSON.parse(line) as { msg?: string }).msg]; } catch { return []; } });
      return lines.at(-1) === 'Server closed' ? lines : undefined;
    }, 'the last line of the log');
    expect(said).toContain('Received SIGTERM, shutting down gracefully…');
  }, 60_000);
});
