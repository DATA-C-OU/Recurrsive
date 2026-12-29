/**
 * `fix` through the real program on a real repository: the change
 * a model writes is proven by the rules, printed as `git apply` takes it, and
 * made in the working tree when it is asked for and proven. Only the model's
 * provider is replaced, by a loopback server that speaks its API.
 */

import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Opportunity } from '#core';
import { runCli } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const ENV = [PRODUCT.setting('LLM_API_KEY'), PRODUCT.setting('LLM_PROVIDER'), PRODUCT.setting('LLM_MODEL'), PRODUCT.setting('LLM_BASE_URL')];
const SOURCE = [
  "import express from 'express';",
  "import { Pool } from 'pg';",
  'const app = express();',
  'const db = new Pool();',
  "app.get('/orders', async (req, res) => {",
  '  const found = await db.query(`SELECT * FROM orders WHERE name = \'${req.query.name}\'`);',
  '  res.json(found.rows);',
  '});',
  'app.listen(3000);',
  '',
].join('\n');
const BOUND = "  const found = await db.query('SELECT * FROM orders WHERE name = $1', [req.query.name]);";
let dir = '';
let api: Server;
let id = '';
let writes = '';
let calls = 0;
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cli-fix-'));
  await mkdir(join(dir, 'src'));
  await writeFile(join(dir, 'src/index.ts'), SOURCE);
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'shop', private: true, main: 'src/index.ts', dependencies: { express: '^5.1.0', pg: '^8.16.0' } }));
  await writeFile(join(dir, '.gitignore'), `${PRODUCT.folder}/\n`);
  git('init', '-q', '-b', 'main');
  git('add', '--all');
  git('commit', '-q', '-m', 'base');
  api = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      calls++;
      const text = JSON.stringify({ look: [], says: 'Binds the name as a parameter.', leaves: ['Try the search with a quote in it.'], edits: [{ file: 'src/index.ts', from: 6, to: 6, text: writes }] });
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        id: 'msg', type: 'message', role: 'assistant', model: 'claude-test', content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 },
      }));
    });
  });
  await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
  for (const k of ENV) delete process.env[k];
  expect((await runCli(dir, 'analyze', dir)).exitCode).toBe(0);
  const { opportunities } = JSON.parse((await runCli(dir, 'opportunities', '--json')).output) as { opportunities: Opportunity[] };
  id = opportunities.find((o) => o.tags[0] === 'security.sql-built-from-input')!.id;
}, 60_000);

afterAll(async () => {
  for (const k of ENV) delete process.env[k];
  api.closeAllConnections();
  await new Promise<void>((r) => api.close(() => r()));
  await rm(dir, { recursive: true, force: true });
});

const model = () => Object.assign(process.env, { [PRODUCT.setting('LLM_PROVIDER')]: 'anthropic', [PRODUCT.setting('LLM_API_KEY')]: 'test-key', [PRODUCT.setting('LLM_BASE_URL')]: `http://127.0.0.1:${(api.address() as AddressInfo).port}` });

describe('fix', () => {
  it('says what it needs, before anything is asked of a model', async () => {
    const without = await runCli(dir, 'fix', id.slice(0, 8));
    expect(without.exitCode).toBe(1);
    expect(without.output).toContain(`none is configured: set ${PRODUCT.setting('LLM_API_KEY')}`);
    model();
    expect((await runCli(dir, 'fix', 'nothing')).output).toContain('Opportunity not found: nothing');
    expect((await runCli(dir, 'fix', id, '--case', '9')).output).toContain('It has 1 case: there is no case 9.');
    expect(calls).toBe(0);
  }, 60_000);

  it('does not make a change that was not proven, and says what the rules say of it', async () => {
    writes = '  const found = await db.query(`SELECT * FROM orders WHERE id = ${req.query.id}`);';
    const { output, exitCode } = await runCli(dir, 'fix', id, '--apply');
    expect(exitCode).toBe(2);
    expect(output).toContain('A Change, Not Proven');
    expect(output).toContain('The rule still finds it');
    expect(output).toContain('It was not made: only a change the rules proved is.');
    expect(calls).toBe(3);
    expect(git('status', '--porcelain')).toBe('');
  }, 90_000);

  it('prints one that was, with what is left to a person, and makes it when asked', async () => {
    writes = BOUND;
    const json = await runCli(dir, 'fix', id, '--json');
    expect(json.exitCode).toBe(0);
    expect(JSON.parse(json.output)).toMatchObject({ proven: true, applied: false, model: 'claude-test', answers: 1 });
    expect(git('status', '--porcelain')).toBe('');
    const { output, exitCode } = await runCli(dir, 'fix', id, '--apply');
    expect(exitCode, output).toBe(0);
    expect(output).toContain('A Fix, Proven by the Rules');
    expect(output).toContain(`+${BOUND}`);
    expect(output).toContain('Left to you: Try the search with a quote in it.');
    expect(output).toContain('Nothing of the project was run');
    expect(await readFile(join(dir, 'src/index.ts'), 'utf8')).toContain(BOUND);
    expect(git('worktree', 'list').trim().split('\n')).toHaveLength(1);

    // Made once: asked again, the working tree is no longer as it was, and it is said
    const again = await runCli(dir, 'fix', id, '--apply');
    expect(again.output).toContain('so it was not made.');
  }, 90_000);
});
