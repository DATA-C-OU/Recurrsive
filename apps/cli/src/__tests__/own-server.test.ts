/**
 * The product on one person's computer, as far as the command line has a part
 * in it: starting two programs, finding them again, and ending them. They are
 * real processes; what they answer with is the least a server does. All of it
 * together, as it is installed, is run on each system by scripts/installed.mjs.
 */

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRODUCT } from '#core';
import { NOT_MEANT, NotOpenedError, running, start, type Started } from '../local/own-server.js';

let home: string;
const programs = () => ({ server: join(home, 'server.mjs'), pages: join(home, 'pages.mjs') });
const ANSWERS = "import { createServer } from 'node:http'; createServer((_, res) => res.end(JSON.stringify(process.env))).listen(process.env.PORT, process.env.HOST);\n";
const note = () => JSON.parse(readFileSync(join(home, 'open', 'running.json'), 'utf8')) as { pids: number[]; startedBy: number };
const isThere = (pid: number): boolean => { try { return process.kill(pid, 0); } catch { return false; } };
const started: Started[] = [];
const begin = async (port = 0): Promise<Started> => {
  const it = await start(port || 20_000 + Math.floor(Math.random() * 20_000), programs());
  started.push(it);
  return it;
};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'own-server-'));
  vi.stubEnv(PRODUCT.setting('CONFIG_DIR'), home);
  for (const program of Object.values(programs())) writeFileSync(program, ANSWERS);
});

afterEach(async () => {
  for (const it of started.splice(0)) { it.close(); await it.ended; }
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

describe('the settings of a person\'s own server', () => {
  it('are none of another program\'s, whatever their shell has', () => {
    const listed = [...readFileSync(resolve(__dirname, '../../../../.env.example'), 'utf8').matchAll(/^#? ?([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]!);
    expect([...new Set(listed.filter((name) => !name.startsWith(PRODUCT.settings)))].sort()).toEqual([...NOT_MEANT].sort());
  });

  it('reach the two with what is meant for them, and with secrets nobody else reads', async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://a-project-of-theirs');
    vi.stubEnv(PRODUCT.setting('LLM_API_KEY'), 'theirs');
    const { server } = await begin();
    const env = (await (await fetch(server)).json()) as Record<string, string>;
    expect(env['DATABASE_URL']).toBeUndefined();
    expect(env).toMatchObject({ [PRODUCT.setting('LLM_API_KEY')]: 'theirs', [PRODUCT.setting('PERSONAL')]: '1', HOST: '127.0.0.1', NODE_ENV: 'production' });
    expect(env['JWT_SECRET']).toHaveLength(64);
    expect(env['JWT_SECRET']).not.toBe(env['SECRETS_ENCRYPTION_KEY']);
    if (process.platform !== 'win32') expect(statSync(join(home, 'open', 'secrets.json')).mode & 0o077).toBe(0);
  });
});

describe('what was started', () => {
  it('is found from another terminal, and ends with the one it was started from', async () => {
    const one = await begin();
    expect(await running()).toMatchObject({ dashboard: one.dashboard, server: one.server });
    one.close();
    expect(await one.ended).toBeNull();
    expect(await running()).toBeNull();
    for (const pid of one.pids) expect(isThere(pid)).toBe(false);
  });

  it('is at the next port when another program has the usual one', async () => {
    const other = createServer().listen(0, '127.0.0.1');
    await once(other, 'listening');
    const { port } = other.address() as { port: number };
    const { dashboard } = await begin(port);
    expect(Number(new URL(dashboard).port)).toBeGreaterThan(port);
    other.close();
  });

  it('is ended by the next one when its terminal was killed', async () => {
    const { pids } = await begin();
    const gone = spawn(process.execPath, ['-e', '']);
    await once(gone, 'exit');
    writeFileSync(join(home, 'open', 'running.json'), JSON.stringify({ ...note(), startedBy: gone.pid }));
    expect(await running()).toBeNull();
    for (const pid of pids) expect(isThere(pid)).toBe(false);
  });

  it('ends whole when one of the two does, with what it said last', async () => {
    writeFileSync(programs().pages, `${ANSWERS}setTimeout(() => { console.error('the pages have gone'); process.exit(3); }, 1500);\n`);
    const one = await begin();
    expect(await one.ended).toContain('the pages have gone');
    for (const pid of one.pids) expect(isThere(pid)).toBe(false);
  });
});

describe('what does not start', () => {
  it('says why, in its own words, and leaves nothing running', async () => {
    writeFileSync(programs().server, "console.error('no such thing here'); process.exit(1);\n");
    await expect(begin()).rejects.toThrow(/no such thing here/);
    expect(await running()).toBeNull();
  });

  it('says what to do when a copy has no dashboard', async () => {
    rmSync(programs().pages);
    await expect(begin()).rejects.toThrow(NotOpenedError);
  });
});
