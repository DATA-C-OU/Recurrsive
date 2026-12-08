import { describe, it, expect } from 'vitest';
import { RecurrsiveConfigSchema } from '../../types/config.js';

/**
 * The project configuration holds what `recurrsive analyze` reads (the
 * project's name, which analyzers run, what is written where) and nothing
 * else: a key it does not name is dropped when read, never kept as if it
 * did something.
 */

const minimalConfig = { project: { name: 'test-project' } };

const fullConfig = {
  version: '1',
  project: { name: 'my-project' },
  analyzers: { enabled: ['security', 'ai'], disabled: ['docs'] },
  output: { format: 'sarif' as const, directory: 'out' },
};

describe('RecurrsiveConfigSchema', () => {
  it('accepts the minimal config and fills the defaults', () => {
    expect(RecurrsiveConfigSchema.parse(minimalConfig)).toEqual({
      version: '1',
      project: { name: 'test-project' },
      analyzers: { enabled: ['*'], disabled: [] },
      output: { format: 'markdown', directory: '.recurrsive' },
    });
  });

  it('keeps every key it names', () => {
    expect(RecurrsiveConfigSchema.parse(fullConfig)).toEqual(fullConfig);
  });

  it('drops keys nothing reads (settings from earlier builds included)', () => {
    const parsed = RecurrsiveConfigSchema.parse({
      ...minimalConfig,
      graph: { provider: 'sqlite' },
      collectors: [{ type: 'git', enabled: true, config: {} }],
      governance: { pii_detection: true },
      policies: ['p.yaml'],
      analyzers: { enabled: ['*'], disabled: [], config: { security: { strict: true } } },
    });
    expect(Object.keys(parsed).sort()).toEqual(['analyzers', 'output', 'project', 'version']);
    expect(Object.keys(parsed.analyzers).sort()).toEqual(['disabled', 'enabled']);
  });

  it('accepts every report format analyze writes', () => {
    for (const format of ['json', 'markdown', 'sarif'] as const) {
      expect(RecurrsiveConfigSchema.parse({ ...minimalConfig, output: { format } }).output.format).toBe(format);
    }
  });

  it('refuses a config without a project name, or with an unknown format', () => {
    expect(RecurrsiveConfigSchema.safeParse({}).success).toBe(false);
    expect(RecurrsiveConfigSchema.safeParse({ project: {} }).success).toBe(false);
    expect(RecurrsiveConfigSchema.safeParse({ ...minimalConfig, output: { format: 'pdf' } }).success).toBe(false);
    // Every format of the one report is a format analyze can write
    for (const format of ['markdown', 'html', 'json', 'sarif']) expect(RecurrsiveConfigSchema.safeParse({ ...minimalConfig, output: { format } }).success).toBe(true);
    expect(RecurrsiveConfigSchema.safeParse({ ...minimalConfig, analyzers: { enabled: 'all' } }).success).toBe(false);
  });
});
