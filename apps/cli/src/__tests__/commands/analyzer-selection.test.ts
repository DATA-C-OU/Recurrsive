/**
 * Which analyzers `analyze` runs: `--analyzers`, else the config file's
 * `analyzers.enabled` minus `analyzers.disabled` (IDs or globs); names that
 * match no analyzer are reported, never silently ignored. End to end, the
 * config's selection reaches the run.
 */

import { describe, it, expect, afterAll } from 'vitest';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { selectAnalyzers } from '../../commands/analyze.js';
import { runCli as run } from '../helpers/run-cli.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, '../../../../../packages/engine/src/__tests__/fixtures/sample-app');
const roots: string[] = [];
afterAll(async () => {
  for (const r of roots) await rm(r, { recursive: true, force: true });
});

describe('selectAnalyzers', () => {
  it('runs everything by default, and the config otherwise', () => {
    expect(selectAnalyzers(undefined, ['*'], [])).toEqual({ ids: undefined, unknown: [] });
    expect(selectAnalyzers(undefined, ['*'], ['ux', 'doc*']).ids).not.toContain('ux');
    expect(selectAnalyzers(undefined, ['*'], ['ux', 'doc*']).ids).not.toContain('docs');
    expect(selectAnalyzers(undefined, ['security', 'ai'], []).ids).toEqual(['ai', 'security']);
    // the flag wins over the config
    expect(selectAnalyzers('reliability', ['security'], ['reliability']).ids).toEqual(['reliability']);
  });

  it('reports names that match no analyzer', () => {
    expect(selectAnalyzers(undefined, ['security', 'cost'], ['ux']).unknown).toEqual(['cost']);
  });
});

describe('analyze with a config file', () => {
  it('runs only the analyzers the config enables, and says which names are unknown', async () => {
    const root = await mkdtemp(join(tmpdir(), 'select-'));
    roots.push(root);
    const dir = join(root, 'app');
    await cp(FIXTURE, dir, { recursive: true });
    await mkdir(join(dir, PRODUCT.folder), { recursive: true });
    await writeFile(join(dir, PRODUCT.folder, 'config.yaml'), `version: "1"\nproject:\n  name: app\ngraph:\n  provider: sqlite\nanalyzers:\n  enabled:\n    - security\n    - cost\n  disabled: []\noutput:\n  format: json\n  directory: ${PRODUCT.folder}\n`);
    const { output, exitCode } = await run(dir, 'analyze', dir);
    expect(exitCode, output).toBe(0);
    expect(output).toContain('No analyzer is called "cost"');
    const summary = JSON.parse(await readFile(join(dir, PRODUCT.folder, 'analysis.json'), 'utf-8'));
    expect(summary.analyzers.run).toEqual(['security']);
    // output.format chose the report's format
    expect(JSON.parse(await readFile(join(dir, PRODUCT.folder, 'reports', 'analysis-report.json'), 'utf-8'))).toBeTruthy();
  });
});
