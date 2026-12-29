/**
 * A saved analysis says which rules made it. Read by rules that have changed
 * since, every command that shows it says so first; read by the same rules,
 * none does. The real CLI on real files.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { engineVersion } from '#engine';
import { OTHER_ENGINE_NOTE } from '../../local/analysis-output.js';
import { runCli as run } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
const SHOWING = ['health', 'gate', 'opportunities'] as const;
let root: string;
let dir: string;
const summaryFile = () => join(dir, PRODUCT.folder, 'analysis.json');

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'earlier-rules-'));
  dir = join(root, 'sample-app');
  await cp(FIXTURE, dir, { recursive: true });
  expect((await run(dir, 'analyze', dir)).exitCode).toBe(0);
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('a saved analysis and the rules that made it', () => {
  it('records them, and says nothing while they are the rules installed', async () => {
    expect(JSON.parse(await readFile(summaryFile(), 'utf-8'))).toMatchObject({ engine_version: engineVersion() });
    for (const command of SHOWING) expect((await run(dir, command)).output, command).not.toContain(`a different version of ${PRODUCT.name}`);
  });

  it('says so before showing what another version found, and not in output a program reads', async () => {
    const summary = JSON.parse(await readFile(summaryFile(), 'utf-8')) as Record<string, unknown>;
    for (const earlier of [{ ...summary, engine_version: 'made-by-earlier-rules' }, { ...summary, engine_version: undefined }]) {
      await writeFile(summaryFile(), JSON.stringify(earlier));
      for (const command of SHOWING) expect((await run(dir, command)).output, command).toContain(OTHER_ENGINE_NOTE);
      for (const command of SHOWING) {
        const { output } = await run(dir, command, '--json');
        expect(() => JSON.parse(output) as unknown, command).not.toThrow();
      }
    }
  });
});
