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
  output: { format: 'sarif' as const, directory: 'out', code: false },
};

describe('RecurrsiveConfigSchema', () => {
  it('accepts the minimal config and fills the defaults', () => {
    expect(RecurrsiveConfigSchema.parse(minimalConfig)).toEqual({
      version: '1',
      project: { name: 'test-project' },
      analyzers: { enabled: ['*'], disabled: [] },
      output: { format: 'markdown', directory: '.recurrsive', code: true },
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

  it('every part has a default: a file states only what it changes', () => {
    // An empty file is a valid one: the project is named after its package or directory by whoever loads it
    expect(RecurrsiveConfigSchema.parse({})).toEqual({
      version: '1', analyzers: { enabled: ['*'], disabled: [] }, output: { format: 'markdown', directory: '.recurrsive', code: true },
    });
    // Its gate rules alone, say: the thresholds it leaves out are the defaults
    expect(RecurrsiveConfigSchema.parse({ gate: { fail_on: 'critical' } }).gate).toEqual({ fail_on: 'critical', warn_on: 'medium', categories: {}, rules: {} });
  });

  it('the lookup of known vulnerabilities is asked for, never assumed, and a misspelled key is refused', () => {
    expect(RecurrsiveConfigSchema.parse(minimalConfig).vulnerabilities).toBeUndefined();
    expect(RecurrsiveConfigSchema.parse({ vulnerabilities: {} }).vulnerabilities).toEqual({ lookup: false });
    expect(RecurrsiveConfigSchema.parse({ vulnerabilities: { lookup: true } }).vulnerabilities).toEqual({ lookup: true });
    expect(RecurrsiveConfigSchema.safeParse({ vulnerabilities: { lookup: 'yes' } }).success).toBe(false);
    expect(RecurrsiveConfigSchema.safeParse({ vulnerabilities: { look_up: true } }).success).toBe(false);
  });

  it('refuses a project without a name, an unknown format, and a gate key or value it does not know', () => {
    expect(RecurrsiveConfigSchema.safeParse({ project: {} }).success).toBe(false);
    expect(RecurrsiveConfigSchema.safeParse({ gate: { failOn: 'high' } }).success).toBe(false);
    expect(RecurrsiveConfigSchema.safeParse({ gate: { fail_on: 'severe' } }).success).toBe(false);
    expect(RecurrsiveConfigSchema.safeParse({ gate: { categories: { style: { fail_on: 'low' } } } }).success).toBe(false);
    expect(RecurrsiveConfigSchema.safeParse({ gate: { rules: { 'security.sql-injection': { block: true } } } }).success).toBe(false);
    expect(RecurrsiveConfigSchema.safeParse({ ...minimalConfig, output: { format: 'pdf' } }).success).toBe(false);
    // Every format of the one report is a format analyze can write
    for (const format of ['markdown', 'html', 'json', 'sarif']) expect(RecurrsiveConfigSchema.safeParse({ ...minimalConfig, output: { format } }).success).toBe(true);
    expect(RecurrsiveConfigSchema.safeParse({ ...minimalConfig, analyzers: { enabled: 'all' } }).success).toBe(false);
  });
});
