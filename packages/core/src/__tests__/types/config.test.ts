import { describe, it, expect } from 'vitest';
import { ProjectConfigSchema } from '../../types/config.js';
import { PRODUCT } from '../../product.js';

/**
 * The project configuration holds what `analyze` reads (the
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

describe('ProjectConfigSchema', () => {
  it('accepts the minimal config and fills the defaults', () => {
    expect(ProjectConfigSchema.parse(minimalConfig)).toEqual({
      version: '1',
      project: { name: 'test-project' },
      analyzers: { enabled: ['*'], disabled: [] },
      output: { format: 'markdown', directory: PRODUCT.folder, code: true },
    });
  });

  it('keeps every key it names', () => {
    expect(ProjectConfigSchema.parse(fullConfig)).toEqual(fullConfig);
  });

  it('drops keys nothing reads (settings from earlier builds included)', () => {
    const parsed = ProjectConfigSchema.parse({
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
      expect(ProjectConfigSchema.parse({ ...minimalConfig, output: { format } }).output.format).toBe(format);
    }
  });

  it('every part has a default: a file states only what it changes', () => {
    // An empty file is a valid one: the project is named after its package or directory by whoever loads it
    expect(ProjectConfigSchema.parse({})).toEqual({
      version: '1', analyzers: { enabled: ['*'], disabled: [] }, output: { format: 'markdown', directory: PRODUCT.folder, code: true },
    });
    // Its gate rules alone, say: the thresholds it leaves out are the defaults
    expect(ProjectConfigSchema.parse({ gate: { fail_on: 'critical' } }).gate).toEqual({ fail_on: 'critical', fail_on_added: 'critical', warn_on: 'medium', categories: {}, rules: {} });
    // A project that states no threshold is held to anything critical, and to what the code added at high
    expect(ProjectConfigSchema.parse({ gate: {} }).gate).toEqual({ fail_on: 'critical', fail_on_added: 'high', warn_on: 'medium', categories: {}, rules: {} });
    expect(ProjectConfigSchema.parse({ gate: { fail_on_added: 'medium' } }).gate).toMatchObject({ fail_on: 'critical', fail_on_added: 'medium' });
  });

  it('the lookup of known vulnerabilities is asked for, never assumed, and a misspelled key is refused', () => {
    expect(ProjectConfigSchema.parse(minimalConfig).vulnerabilities).toBeUndefined();
    expect(ProjectConfigSchema.parse({ vulnerabilities: {} }).vulnerabilities).toEqual({ lookup: false });
    expect(ProjectConfigSchema.parse({ vulnerabilities: { lookup: true } }).vulnerabilities).toEqual({ lookup: true });
    expect(ProjectConfigSchema.safeParse({ vulnerabilities: { lookup: 'yes' } }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ vulnerabilities: { look_up: true } }).success).toBe(false);
  });

  it('refuses a project without a name, an unknown format, and a gate key or value it does not know', () => {
    expect(ProjectConfigSchema.safeParse({ project: {} }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ gate: { failOn: 'high' } }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ gate: { fail_on: 'severe' } }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ gate: { categories: { style: { fail_on: 'low' } } } }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ gate: { rules: { 'security.sql-injection': { block: true } } } }).success).toBe(false);
    expect(ProjectConfigSchema.safeParse({ ...minimalConfig, output: { format: 'pdf' } }).success).toBe(false);
    // Every format of the one report is a format analyze can write
    for (const format of ['markdown', 'html', 'json', 'sarif']) expect(ProjectConfigSchema.safeParse({ ...minimalConfig, output: { format } }).success).toBe(true);
    expect(ProjectConfigSchema.safeParse({ ...minimalConfig, analyzers: { enabled: 'all' } }).success).toBe(false);
  });
});
