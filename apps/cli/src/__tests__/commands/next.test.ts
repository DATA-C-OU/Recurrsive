/**
 * `next`, end to end on real files: what to do now after an
 * analysis, how a decision and a verified fix move an opportunity, and the
 * same answer as JSON.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { ProjectInbox } from '#engine';
import { runCli as run } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
let root: string;
let dir: string;
const inbox = async () => JSON.parse((await run(dir, 'next', '--json')).output) as ProjectInbox;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'next-'));
  dir = join(root, 'sample-app');
  await cp(FIXTURE, dir, { recursive: true });
}, 60_000);

afterAll(async () => rm(root, { recursive: true, force: true }));

describe('next', () => {
  it('says what to run when nothing was analyzed', async () => {
    const { exitCode, output } = await run(dir, 'next');
    expect(exitCode).toBe(1);
    expect(output).toContain(`Nothing to say yet. Run \`${PRODUCT.command} analyze\` first.`);
  });

  it('opens the one thing to do next with its code and the commands that decide it, then lists the rest once', async () => {
    const analyzed = await run(dir, 'analyze', dir);
    expect(analyzed.exitCode, analyzed.output).toBe(0);
    expect(analyzed.output).toContain(`${PRODUCT.command} next`);

    const { next, sections, open, gate } = await inbox();
    const { exitCode, output } = await run(dir, 'next');
    expect(exitCode).toBe(0);
    const id = next!.id.slice(0, 8);
    expect(output.split(id)).toHaveLength(4); // its line, and the two commands that decide it: never listed again
    expect(output).toContain(`Why first: ${next!.why}`);
    expect(output).toContain(`${PRODUCT.command} opportunities --accept ${id}`);
    expect(output).toMatch(/▌ +\d+ {2}.*\S/); // the lines of its first place, the one it points at marked
    for (const section of sections) expect(output).toContain(`${section.title} (${section.items.length})`);
    expect(output).toContain(gate.summary);
    expect(open).toBe(sections.flatMap((s) => s.items).filter((i) => i.action !== null).length);
  });

  it('a fix the next analysis verified is told as fixed, asks for nothing, and says what no analysis sees of it', async () => {
    const all = (await inbox()).sections.flatMap((s) => s.items);
    const token = all.find((i) => /random/i.test(i.title))!;
    expect((await run(dir, 'opportunities', '--accept', token.id.slice(0, 8))).exitCode).toBe(0);
    const server = join(dir, 'src', 'server.ts');
    await writeFile(server, (await readFile(server, 'utf-8')).replace('Math.random().toString(36)', 'crypto.randomUUID()'));
    expect((await run(dir, 'analyze', dir)).exitCode).toBe(0);

    const fixed = (await inbox()).sections.find((s) => s.key === 'verified')!;
    expect(fixed.items).toMatchObject([{ id: token.id, status: 'validated', action: null, next: expect.stringMatching(/^Check yourself: End the tokens that were given out before/) }]);
    const { output } = await run(dir, 'next', '--all');
    expect(output).toContain('Fixed (1)');
    expect(output).toContain(fixed.items[0]!.why);
    expect(output).toContain('Check yourself: End the tokens');
  });
});
