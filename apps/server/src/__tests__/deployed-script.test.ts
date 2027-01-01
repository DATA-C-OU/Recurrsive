/**
 * scripts/deployed.mjs against a real server: it says whether the server
 * runs the commit it should, and fails when it does not or does not say.
 */

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { PRODUCT } from '#core';

const ROOT = resolve(__dirname, '../../../..');
const HEAD = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD']).toString().trim();
let app: FastifyInstance;
let url = '';

const deployed = (...args: string[]) => deployedFrom(ROOT, ...args);

/** The script of a checkout, run there. */
function deployedFrom(root: string, ...args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((done) => {
    execFile(process.execPath, [resolve(root, 'scripts/deployed.mjs'), ...args], { cwd: root }, (err, stdout, stderr) => {
      done({ code: err && typeof err.code === 'number' ? err.code : err ? 1 : 0, output: `${stdout}${stderr}` });
    });
  });
}

describe('node scripts/deployed.mjs', () => {
  const before = process.env[PRODUCT.setting('BUILD_COMMIT')];
  beforeAll(async () => {
    app = await createServer({ logger: false, rateLimitMax: 0 });
    await app.listen({ port: 0, host: '127.0.0.1' });
    url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  });
  afterEach(() => {
    if (before === undefined) delete process.env[PRODUCT.setting('BUILD_COMMIT')];
    else process.env[PRODUCT.setting('BUILD_COMMIT')] = before;
  });
  afterAll(async () => {
    await app.close();
  });

  it('exits 0 when the server runs the commit of the ref, and says so', async () => {
    process.env[PRODUCT.setting('BUILD_COMMIT')] = HEAD;
    const { code, output } = await deployed('--server', url, '--ref', HEAD);
    expect(output).toContain(`expected (${HEAD}): ${HEAD.slice(0, 12)}`);
    expect(output).toMatch(new RegExp(`server\\s+${HEAD.slice(0, 12)}\\s+runs it`));
    expect(code).toBe(0);
  });

  it('exits 1 when the server runs a commit git does not know, or does not say which it runs', async () => {
    process.env[PRODUCT.setting('BUILD_COMMIT')] = '0123456789abcdef0123456789abcdef01234567';
    const other = await deployed('--server', url, '--ref', HEAD);
    expect(other.output).toMatch(/server\s+0123456789ab\s+runs another commit/);
    expect(other.code).toBe(1);

    delete process.env[PRODUCT.setting('BUILD_COMMIT')];
    const silent = await deployed('--server', url, '--ref', HEAD);
    expect(silent.output).toMatch(/server\s+—\s+not reported/);
    expect(silent.code).toBe(1);
  });

  it('asks for no deploy of what no image holds: tests and documents, as .dockerignore says', async () => {
    const root = mkdtempSync(join(tmpdir(), 'deployed-'));
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' }).trim();
    const commit = (path: string, text: string) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
      git('add', '-A');
      git('commit', '-q', '-m', path);
      return git('rev-parse', 'HEAD');
    };
    try {
      // The script and what it reads: the product's name, from its definition
      for (const file of ['scripts/deployed.mjs', 'scripts/lib/product.mjs', 'packages/core/src/product.ts', '.dockerignore']) cpSync(resolve(ROOT, file), join(root, file));
      git('init', '-q');
      const runs = commit('packages/core/src/a.ts', 'one');
      process.env[PRODUCT.setting('BUILD_COMMIT')] = runs;
      for (const [path, needsDeploy] of [
        ['packages/core/src/__tests__/a.test.ts', false], ['apps/server/src/b.spec.ts', false], ['docs/ROADMAP.md', false], ['apps/website/src/page.tsx', false],
        // The server hands out the dashboard, for a person's own computer
        ['apps/dashboard/src/page.tsx', true],
        ['packages/core/src/tests.ts', true],
      ] as const) {
        const { code, output } = await deployedFrom(root, '--server', url, '--ref', commit(path, path));
        expect(output, path).toContain(needsDeploy ? 'runs another commit' : 'nothing it is built from has changed since');
        expect(code, path).toBe(needsDeploy ? 1 : 0);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('exits 1 when the address does not answer, and 2 when no service is given', async () => {
    const down = await deployed('--server', 'http://127.0.0.1:9', '--ref', HEAD);
    expect(down.output).toMatch(/server\s+—\s+did not answer/);
    expect(down.code).toBe(1);
    const none = await deployed('--ref', HEAD);
    expect(none.output).toContain('Give at least one of --server, --dashboard, --website');
    expect(none.code).toBe(2);
  });
});
