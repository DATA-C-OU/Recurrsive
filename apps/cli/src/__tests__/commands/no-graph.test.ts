/** What the commands that ask the knowledge graph say where there is none: run in a real directory. */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PRODUCT } from '#core';
import { runCli } from '../helpers/run-cli.js';

const dir = mkdtempSync(join(tmpdir(), 'no-graph-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('where there is no graph', () => {
  it('tells a project nobody analyzed from one whose latest analysis could not keep its graph', async () => {
    for (const asked of [['graph'], ['search', 'x']]) expect(await runCli(dir, ...asked)).toMatchObject({ exitCode: 1, output: expect.stringContaining('No knowledge graph found') });
    mkdirSync(join(dir, PRODUCT.folder));
    writeFileSync(join(dir, PRODUCT.folder, 'analysis.json'), '{}');
    for (const asked of [['graph'], ['search', 'x']]) expect(await runCli(dir, ...asked)).toMatchObject({ exitCode: 1, output: expect.stringContaining('could not keep its knowledge graph') });
  });
});
