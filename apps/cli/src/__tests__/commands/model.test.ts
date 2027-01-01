/**
 * `model` through the real program: a model is chosen once, proven by the
 * provider's own list before anything is kept, and asked by the commands that
 * ask one. Only the provider is replaced, by a loopback server that speaks
 * its API.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRODUCT } from '#core';
import { runCli } from '../helpers/run-cli.js';

const KEY = 'a-key-of-theirs';
let home: string;
let api: Server;
let address: string;
let keys: Array<string | undefined>;

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'cli-model-'));
  vi.stubEnv(PRODUCT.setting('CONFIG_DIR'), home);
  for (const name of ['LLM_API_KEY', 'LLM_PROVIDER', 'LLM_MODEL', 'LLM_BASE_URL']) vi.stubEnv(PRODUCT.setting(name), undefined);
  keys = [];
  api = createServer((req, res) => {
    keys.push(req.headers.authorization);
    const isTaken = req.headers.authorization === `Bearer ${KEY}`;
    res.writeHead(isTaken ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify(isTaken ? { data: [{ id: 'large' }, { id: 'small' }] } : { error: { message: 'no such key' } }));
  });
  await new Promise<void>((done) => { api.listen(0, '127.0.0.1', done); });
  address = `http://127.0.0.1:${(api.address() as AddressInfo).port}/v1`;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  api.closeAllConnections();
  await new Promise((done) => { api.close(done); });
  rmSync(home, { recursive: true, force: true });
});

/** The program, with a key given to it as a script does. */
async function withKey(key: string, ...args: string[]): ReturnType<typeof runCli> {
  const stdin = vi.spyOn(process, 'stdin', 'get').mockReturnValue(Readable.from([`${key}\n`]) as unknown as typeof process.stdin);
  try {
    return await runCli(home, 'model', ...args, '--key-stdin');
  } finally {
    stdin.mockRestore();
  }
}

const inUse = async (): Promise<unknown> => JSON.parse((await runCli(home, 'model', '--json')).output);

describe('model', () => {
  it('says what one is for and whose there are, while none is chosen', async () => {
    const { output, exitCode } = await runCli(home, 'model');
    expect(exitCode).toBe(0);
    expect(output).toContain('None is chosen. Findings, their order and the gate never need one.');
    for (const who of ['anthropic', 'openai', 'google', 'openrouter', 'ollama', 'compatible']) expect(output).toContain(who);
    expect(await inUse()).toBeNull();
  });

  it('keeps the one chosen once its list proved the key, and forgets it with its key', async () => {
    const chosen = await withKey(KEY, 'compatible', '--base-url', address, '--model', 'small');
    expect(chosen.exitCode, chosen.output).toBe(0);
    expect(chosen.output).toContain('small is asked from now on');
    expect(chosen.output).not.toContain(KEY);
    expect(keys).toEqual([`Bearer ${KEY}`]);

    expect(await inUse()).toEqual({ provider: 'compatible', model: 'small', base_url: address, from: 'saved' });
    expect((await runCli(home, 'model')).output).not.toContain(KEY);
    expect(readFileSync(join(home, 'model.json'), 'utf8')).toContain(KEY);

    expect((await runCli(home, 'model', '--forget')).output).toContain('Forgotten, and its key with it.');
    expect(existsSync(join(home, 'model.json'))).toBe(false);
    expect(await inUse()).toBeNull();
  });

  it('keeps nothing for a key that is not taken, a model that is not listed, or a name it does not know', async () => {
    const wrong = await withKey('another-key', 'compatible', '--base-url', address);
    expect(wrong.exitCode).toBe(1);
    expect(wrong.output).toContain('does not take this key');

    const unlisted = await withKey(KEY, 'compatible', '--base-url', address, '--model', 'huge');
    expect(unlisted.exitCode).toBe(1);
    expect(unlisted.output).toContain('no model "huge"');
    expect(unlisted.output).toContain('large, small');

    const unsaid = await withKey(KEY, 'compatible', '--base-url', address);
    expect(unsaid.exitCode).toBe(1);
    expect(unsaid.output).toContain('Say which of its models:  --model <id>, such as large, small');

    const unknown = await runCli(home, 'model', 'nobody');
    expect(unknown.exitCode).toBe(1);
    expect(unknown.output).toContain('Who is "nobody"? One of: anthropic, openai');

    const nowhere = await withKey(KEY, 'compatible');
    expect(nowhere.exitCode).toBe(1);
    expect(nowhere.output).toContain('Give its address');

    expect(await inUse()).toBeNull();
  });

  it('says so where this terminal names another, which comes first', async () => {
    vi.stubEnv(PRODUCT.setting('LLM_API_KEY'), 'of-this-terminal');
    vi.stubEnv(PRODUCT.setting('LLM_MODEL'), 'named-here');
    const chosen = await withKey(KEY, 'compatible', '--base-url', address, '--model', 'small');
    expect(chosen.output).toContain(`In this terminal another comes first: the one ${PRODUCT.setting('LLM_API_KEY')} names.`);
    expect(await inUse()).toMatchObject({ model: 'named-here', from: 'environment' });
  });
});
