/**
 * The example configurations load, and hold only what `analyze` reads: no
 * section that nothing uses, no analyzer that does not exist.
 */

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import yaml from 'js-yaml';
import { RecurrsiveConfigSchema } from '@recurrsive/core';
import { selectAnalyzers } from '../commands/analyze.js';

const DIR = resolve(__dirname, '../../../../examples');
const READ = new Set(['version', 'project', 'analyzers', 'output']);

describe('example configurations', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('-config.yaml') || f === 'config.yaml');

  it.each(files)('%s is valid and only sets what the analysis reads', (file) => {
    const raw = yaml.load(readFileSync(join(DIR, file), 'utf8'), { schema: yaml.CORE_SCHEMA }) as Record<string, unknown>;
    const config = RecurrsiveConfigSchema.parse(raw);
    expect(Object.keys(raw).filter((k) => !READ.has(k))).toEqual([]);
    expect(Object.keys(raw['analyzers'] as object).filter((k) => k !== 'enabled' && k !== 'disabled')).toEqual([]);
    expect(Object.keys(raw['project'] as object)).toEqual(['name']);
    expect(selectAnalyzers(undefined, config.analyzers.enabled, config.analyzers.disabled).unknown).toEqual([]);
    expect(['markdown', 'json', 'sarif']).toContain(config.output.format);
  });

  it('the CI example uses the action, not hand-built steps', () => {
    const ci = readFileSync(join(DIR, 'ci-pipeline.yaml'), 'utf8');
    expect(ci).toContain('uses: DATA-C-OU/Recurrsive@');
    expect(ci).toContain('sarif_file: recurrsive.sarif');
  });
});
