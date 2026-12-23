/**
 * `recurrsive graph --neighbors` on a real graph file, through the real
 * program: what an entity is connected to a kind at a time, what is within
 * some steps of it, and options that are not numbers refused.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CommanderError } from 'commander';
import type { Entity, EntityType, Relationship, RelationType } from '@recurrsive/core';
import { createGraphClient } from '@recurrsive/graph';
import { createProgram } from '../../index.js';

const at = '2026-12-23T00:00:00.000Z';
const uuid = (n: number): string => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
let made = 0;
const entity = (type: EntityType, qualified: string): Entity => ({
  id: uuid(++made), type, name: qualified.split('/').pop()!, qualified_name: qualified, source: 'test', properties: {}, tags: [], created_at: at, updated_at: at, last_seen_at: at,
});
const rel = (type: RelationType, from: Entity, to: Entity): Relationship =>
  ({ id: uuid(100_000 + ++made), type, source_id: from.id, target_id: to.id, properties: {}, confidence: 1, source: 'test', created_at: at, updated_at: at });

const db = entity('file', 'src/db.ts');
const pg = entity('dependency', 'npm:pg');
const users = Array.from({ length: 25 }, (_, i) => entity('file', `src/user-${String(i + 1).padStart(2, '0')}.ts`));
const alone = entity('file', 'src/alone.ts');

let dir = '';
let cwd = '';
let out: string[] = [];
let written = '';

/** Run the program as typed, and give what it printed, without colors. */
async function run(...args: string[]): Promise<string> {
  out = [];
  await createProgram().parseAsync(['node', 'recurrsive', 'graph', ...args]);
  // eslint-disable-next-line no-control-regex
  return out.join('\n').replace(/\u001b\[[0-9;]*m/g, '');
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-cli-neighbors-'));
  await mkdir(join(dir, '.recurrsive'));
  await writeFile(join(dir, 'package.json'), '{"name":"app"}');
  const graph = await createGraphClient({ provider: 'sqlite', sqlitePath: join(dir, '.recurrsive', 'graph.db') });
  await graph.upsertMany([db, pg, ...users, alone], [rel('imports', db, pg), ...users.map((u) => rel('imports', u, db)), rel('imports', users[0]!, users[1]!)]);
  await graph.dispose();
  cwd = process.cwd();
  process.chdir(dir);
});

afterAll(async () => {
  process.chdir(cwd);
  await rm(dir, { recursive: true, force: true });
});

beforeEach(() => {
  written = '';
  process.exitCode = undefined;
  vi.spyOn(console, 'log').mockImplementation((...line: unknown[]) => void out.push(line.join(' ')));
  vi.spyOn(console, 'error').mockImplementation((...line: unknown[]) => void out.push(line.join(' ')));
  vi.spyOn(process.stderr, 'write').mockImplementation((text) => ((written += String(text)), true));
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

describe('graph --neighbors', () => {
  it('says what an entity is connected to a kind at a time, how many there are, and the first of them', async () => {
    const text = await run('--neighbors', db.id.slice(0, 8));
    expect(text).toContain('Connections of: db.ts');
    expect(text).toContain('  Imports (1)');
    expect(text).toContain('npm:pg');
    expect(text).toContain('  Imported by (25)');
    expect(text.match(/user-\d\d\.ts +│ file/g)).toHaveLength(20);
    expect(text).toContain('... and 5 more (list more with --limit <n>)');
    expect((await run('--neighbors', db.id, '--limit', '30')).match(/user-\d\d\.ts +│ file/g)).toHaveLength(25);
  });

  it('with a depth, lists what is within that many steps, nearest first, and which each was reached from', async () => {
    const text = await run('--neighbors', pg.id, '--depth', '2');
    expect(text).toContain('Within 2 steps of: npm:pg');
    expect(text).toMatch(/ 1 +│ db\.ts +│ file +│ npm:pg /);
    expect(text.match(/ 2 +│ user-\d\d\.ts +│ file +│ db\.ts /g)).toHaveLength(25);
    const few = await run('--neighbors', pg.id, '--depth', '2', '--limit', '3');
    expect(few).toContain('The nearest 3; more are within 2 steps (list more with --limit <n>).');
  });

  it('takes an entity by its path or its name, and asks which when it could be several', async () => {
    const byId = await run('--neighbors', db.id);
    for (const word of ['src/db.ts', 'db.ts']) expect(await run('--neighbors', word)).toBe(byId);
    // The first characters of these ids are the same but for the last ones
    const several = await run('--neighbors', '00000000'.slice(0, 7) + '1');
    expect(several).toContain('Connections of: db.ts');
    const unknown = await run('--neighbors', 'user');
    expect(unknown).toContain('Entity not found: user');
    expect(unknown).toContain('Name it by its path, its name or its ID; find it with --search or --type.');
  });

  it('says when nothing is connected, and when there is no such entity', async () => {
    expect(await run('--neighbors', alone.id)).toContain('Nothing in the graph is connected to it.');
    expect(process.exitCode).toBeUndefined();
    expect(await run('--neighbors', 'ffffffff')).toContain('Entity not found: ffffffff');
    expect(process.exitCode).toBe(1);
  });

  it('refuses a depth or a number that is not one, instead of answering another question', async () => {
    for (const [option, value] of [['--depth', 'x'], ['--limit', '0'], ['--limit', '1.5'], ['--limit', '-3']] as const) {
      const program = createProgram();
      program.commands.forEach((c) => c.exitOverride());
      written = '';
      const refused = await program.parseAsync(['node', 'recurrsive', 'graph', '--neighbors', db.id, option, value]).then(() => null, (err: CommanderError) => err);
      expect(refused?.code, `${option} ${value}`).toBe('commander.invalidArgument');
      expect(written).toContain(`argument '${value}' is invalid. It takes a whole number of at least 1.`);
    }
  });
});
