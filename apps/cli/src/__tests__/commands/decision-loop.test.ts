/**
 * The decision loop on the command line, end to end on real files: a
 * decision made with `opportunities` survives the next `analyze`, a
 * false-positive rejection lowers the rule's confidence there, and fixing the
 * code of an accepted opportunity validates it at the next run.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Opportunity } from '@recurrsive/core';
import { runCli as run } from '../helpers/run-cli.js';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
let root: string;
let dir: string;
const opportunities = async () => JSON.parse(await readFile(join(dir, '.recurrsive', 'opportunities.json'), 'utf-8')) as Opportunity[];
const byRule = async (rule: string) => (await opportunities()).find((o) => o.tags.includes(rule))!;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'recurrsive-loop-'));
  dir = join(root, 'sample-app');
  await cp(FIXTURE, dir, { recursive: true });
  expect((await run(dir, 'analyze', dir)).exitCode).toBe(0);
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('decisions across analyze runs', () => {
  it('a false-positive rejection is kept and lowers the rule\'s confidence; a fixed accepted one is validated', async () => {
    const all = await opportunities();
    const rejected = all.find((o) => !o.tags.includes('security.insecure-random-token'))!;
    const rejectedRule = rejected.tags[0]!;
    const fixed = await byRule('security.insecure-random-token');
    expect(fixed).toBeDefined();

    expect((await run(dir, 'opportunities', '--reject', rejected.id.slice(0, 8), '--false-positive', '--reason', 'fixture')).exitCode).toBe(0);
    expect((await run(dir, 'opportunities', '--accept', fixed.id.slice(0, 8))).exitCode).toBe(0);

    // fix the insecure token
    const server = join(dir, 'src', 'server.ts');
    const source = await readFile(server, 'utf-8');
    await writeFile(server, source.replace('Math.random().toString(36)', "crypto.randomUUID()"));

    const second = await run(dir, 'analyze', dir);
    expect(second.exitCode).toBe(0);
    expect(second.output).toMatch(/Since last run:.*1 validated/);

    const after = await opportunities();
    const keptRejection = after.find((o) => o.id === rejected.id)!;
    expect(keptRejection).toMatchObject({ status: 'rejected', false_positive: true, decision_reason: 'fixture' });
    expect(keptRejection.confidence).toBeLessThan(rejected.confidence);
    expect(after.find((o) => o.id === fixed.id)).toMatchObject({ status: 'validated', resolution: 'verified' });
    expect(after.filter((o) => o.tags[0] === rejectedRule).length).toBeGreaterThan(0);
  });
});
