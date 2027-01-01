/**
 * `open` for somebody who is signed in to a server: the project is opened
 * where it is decided, when that server has it. The server is a real one on
 * this computer that answers as the product's does; what is started here
 * otherwise is run by own-server.test.ts and scripts/installed.mjs.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRODUCT } from '#core';
import { startFakeApi, type FakeApi } from '../helpers/fake-api.js';
import { runCli } from '../helpers/run-cli.js';

let api: FakeApi;
let here: string;

beforeEach(async () => {
  api = await startFakeApi();
  api.on('GET /.well-known/oauth-authorization-server', { body: { issuer: api.url, authorization_endpoint: 'https://dashboard.example/connect' } });
  here = mkdtempSync(join(tmpdir(), 'open-'));
  execFileSync('git', ['init', '--quiet'], { cwd: here });
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/acme/shop.git'], { cwd: here });
  vi.stubEnv(PRODUCT.setting('CONFIG_DIR'), join(here, 'home'));
  vi.stubEnv(PRODUCT.setting('API_URL'), api.url);
  vi.stubEnv(PRODUCT.setting('API_KEY'), 'a-key');
});

afterEach(async () => {
  await api.close();
  vi.unstubAllEnvs();
  rmSync(here, { recursive: true, force: true });
});

describe('open, signed in to a server', () => {
  it('goes to the project there when the server has this repository, and starts nothing here', async () => {
    api.on('GET /api/v1/projects', { body: { data: [{ slug: 'shop', name: 'Shop', repository: 'https://github.com/acme/shop' }], total: 1 } });
    const { output, exitCode } = await runCli(here, 'open', '--no-browser');
    expect(exitCode).toBe(0);
    expect(output).toContain('https://dashboard.example/projects/shop');
    expect(output).toContain(`${PRODUCT.command} open --here`);
    expect(output).not.toContain('localhost');
  });

  it('says what is wrong with a folder that is not there', async () => {
    const { output, exitCode } = await runCli(here, 'open', join(here, 'nowhere'), '--no-browser');
    expect(exitCode).toBe(1);
    expect(output).toContain('Path does not exist');
  });
});
