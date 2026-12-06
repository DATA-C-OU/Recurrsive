import { describe, it, expect } from 'vitest';
import type { AnalysisContext, Finding, ProjectFacts } from '@recurrsive/core';
import { FindingSchema } from '@recurrsive/core';
import {
  createDefaultAnalyzers,
  allRules,
  ANALYZER_DEFINITIONS,
  FactIndex,
  hitToFinding,
  importCycles,
} from '../index.js';
import type { RuleAnalyzer } from '../index.js';

function facts(overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return {
    root: '/repo', name: 'repo', files: [], symbols: [], imports: [], endpoints: [], outbound: [], llmClients: [], llmCalls: [],
    envVars: [], secrets: [], dangerous: [], errorHandling: [], performance: [], accessibility: [], packages: [], docs: [], ci: [],
    containers: [], migrations: [], apiSpecs: [], pathAliases: [], languages: {}, frameworks: [], aiProviders: [],
    stats: { files: 0, sourceFiles: 0, testFiles: 0, sourceLines: 0, parseErrors: [], durationMs: 0 },
    ...overrides,
  };
}

const file = (path: string, role: 'source' | 'test' | 'fixture' = 'source', packageDir = '') =>
  ({ path, role, language: 'typescript' as const, bytes: 1, lines: 1, hash: 'x', packageDir });

function ctx(f: ProjectFacts): AnalysisContext {
  return {
    facts: f,
    graph: undefined as never,
    history: undefined as never,
    config: { enabled: true, severity_threshold: 'info', custom: {} },
    project: { name: 'repo', root_path: '/repo', languages: [], frameworks: [], ai_providers: [] },
    emit: () => {},
  };
}

describe('rule catalogue contract', () => {
  const rules = allRules();

  it('has unique rule IDs namespaced by domain', () => {
    expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
    for (const r of rules) expect(r.id).toMatch(/^[a-z-]+\.[a-z0-9-]+$/);
  });

  it('states precision, its basis, rationale, fix and effort for every rule', () => {
    for (const r of rules) {
      expect(r.precision, r.id).toBeGreaterThan(0);
      expect(r.precision, r.id).toBeLessThanOrEqual(1);
      expect(r.basis.length, r.id).toBeGreaterThan(20);
      expect(r.rationale.length, r.id).toBeGreaterThan(40);
      expect(r.fix.length, r.id).toBeGreaterThan(20);
      expect(r.effort.baseHours + r.effort.perOccurrenceHours, r.id).toBeGreaterThan(0);
    }
  });

  it('creates one analyzer per domain', () => {
    const analyzers = createDefaultAnalyzers();
    expect(analyzers.map((a) => a.id)).toEqual(ANALYZER_DEFINITIONS.map((d) => d.id));
    for (const a of analyzers) expect(a.categories.length).toBeGreaterThan(0);
  });

  it('produces nothing on an empty project (no false positives from absence of data)', async () => {
    const empty = facts();
    for (const a of createDefaultAnalyzers()) {
      const out = await a.analyze(ctx(empty));
      expect(out.filter((f) => f.metadata?.['rule_id'] !== 'docs.missing-readme'), a.id).toEqual([]);
    }
  });
});

describe('RuleAnalyzer', () => {
  it('fails loudly when facts are missing', async () => {
    const a = createDefaultAnalyzers()[0]!;
    await expect(a.analyze({ ...ctx(facts()), facts: undefined })).rejects.toThrow(/requires extracted project facts/);
  });

  it('emits schema-valid findings with deterministic IDs', async () => {
    const f = facts({
      files: [file('src/a.ts')],
      errorHandling: [{ kind: 'empty_catch', loc: { file: 'src/a.ts', line: 3, column: 5 } }],
    });
    const emitted: Finding[] = [];
    const reliability = createDefaultAnalyzers().find((a) => a.id === 'reliability') as RuleAnalyzer;
    const first = await reliability.analyze({ ...ctx(f), emit: (x) => void emitted.push(x) });
    const second = await reliability.analyze(ctx(f));
    expect(first).toHaveLength(1);
    expect(emitted).toEqual(first);
    expect(() => FindingSchema.parse(first[0])).not.toThrow();
    expect(first[0]!.id).toBe(second[0]!.id);
    expect(first[0]!.metadata).toMatchObject({ rule_id: 'reliability.swallowed-error', occurrences: 1 });
  });

  it('ignores tests and fixtures for product-code rules', async () => {
    const f = facts({
      files: [file('src/a.test.ts', 'test'), file('fixtures/b.ts', 'fixture')],
      errorHandling: [
        { kind: 'empty_catch', loc: { file: 'src/a.test.ts', line: 1, column: 1 } },
        { kind: 'empty_catch', loc: { file: 'fixtures/b.ts', line: 1, column: 1 } },
      ],
    });
    const reliability = createDefaultAnalyzers().find((a) => a.id === 'reliability')!;
    expect(await reliability.analyze(ctx(f))).toEqual([]);
  });
});

describe('hitToFinding', () => {
  it('uses the hit confidence override and caps evidence', () => {
    const rule = allRules().find((r) => r.id === 'architecture.complex-function')!;
    const locs = Array.from({ length: 40 }, (_, i) => ({ file: 'src/a.ts', line: i + 1, column: 1 }));
    const f = hitToFinding('architecture', rule, { key: 'src/a.ts', message: 'm', locations: locs, confidence: 0.42 }, '2026-11-27T00:00:00.000Z');
    expect(f.confidence).toBe(0.42);
    expect(f.evidence).toHaveLength(25);
    expect(f.locations).toHaveLength(40);
  });
});

describe('FactIndex', () => {
  it('walks the manifest chain to the workspace root', () => {
    const pkg = (dir: string, name: string) => ({
      manifest: dir ? `${dir}/package.json` : 'package.json', dir, ecosystem: 'npm' as const, name, private: true,
      dependencies: {}, devDependencies: {}, peerDependencies: {}, scripts: {}, isWorkspaceRoot: dir === '',
    });
    const ix = new FactIndex(facts({
      files: [file('apps/web/src/x.ts', 'source', 'apps/web')],
      packages: [pkg('', 'root'), pkg('apps/web', 'web')],
    }));
    expect(ix.manifestChain('apps/web/src/x.ts').map((p) => p.name)).toEqual(['web', 'root']);
  });

  it('reports retired Claude models by their retirement, and not current ones', async () => {
    const call = (model: string, line: number) => ({
      id: `c${line}`, provider: 'anthropic' as const, api: 'messages.create', model, modelDynamic: false, maxTokens: 1024, stream: false,
      usesTools: false, timeout: 'present' as const, handled: true, unvalidatedJsonParse: false, schemaValidated: false, readsUsage: false,
      loc: { file: 'src/llm.ts', line },
    });
    const f = facts({
      files: [file('src/llm.ts')],
      llmCalls: [call('claude-3-5-sonnet-20241022', 1), call('claude-3-opus-20240229', 2), call('claude-3-sonnet-20240229', 3), call('claude-opus-5-5', 4), call('claude-3-5-haiku-20241022', 5)],
    });
    const findings: Finding[] = [];
    for (const a of createDefaultAnalyzers()) findings.push(...(await a.analyze(ctx(f))));
    const retired = findings.filter((x) => x.metadata?.['rule_id'] === 'ai.retired-model').flatMap((x) => x.locations.map((l) => l.start_line));
    expect(retired.sort()).toEqual([1, 2, 3]); // not claude-opus-5-5, and not Haiku 3.5 (no retirement listed)
  });

  it('flags blocking I/O only in packages that serve requests', async () => {
    const pkg = (dir: string, dependencies: Record<string, string>) => ({
      manifest: `${dir}/package.json`, dir, ecosystem: 'npm' as const, name: dir, private: true,
      dependencies, devDependencies: {}, peerDependencies: {}, scripts: {}, isWorkspaceRoot: false,
    });
    const sync = (f: string) => ({ kind: 'sync_io_in_async' as const, detail: 'readFileSync', loc: { file: f, line: 3 } });
    const f = facts({
      files: [file('apps/api/src/h.ts', 'source', 'apps/api'), file('apps/cli/src/c.ts', 'source', 'apps/cli'), file('apps/svc/src/s.ts', 'source', 'apps/svc')],
      packages: [pkg('apps/api', { fastify: '^5' }), pkg('apps/cli', { commander: '^12' }), pkg('apps/svc', {})],
      endpoints: [{ id: 'e', method: 'GET', path: '/x', framework: 'node-http' as never, loc: { file: 'apps/svc/src/s.ts', line: 1 }, hasValidation: false, readsBody: 'absent' as never }],
      performance: [sync('apps/api/src/h.ts'), sync('apps/cli/src/c.ts'), sync('apps/svc/src/s.ts')],
    });
    const analyzer = createDefaultAnalyzers().find((a) => a.id === 'performance') as RuleAnalyzer;
    const findings = (await analyzer.analyze(ctx(f))).filter((x) => x.metadata?.['rule_id'] === 'performance.blocking-io-in-async');
    expect(findings.map((x) => x.locations[0]!.file).sort()).toEqual(['apps/api/src/h.ts', 'apps/svc/src/s.ts']);
  });

  it('exempts published libraries from the lockfile rule but not applications', async () => {
    const pkg = (dir: string, extra: Record<string, unknown>) => ({
      manifest: `${dir}/package.json`, dir, ecosystem: 'npm' as const, private: false, isWorkspaceRoot: false,
      dependencies: { debug: '^4' }, devDependencies: {}, peerDependencies: {}, scripts: {}, ...extra,
    });
    const run = async (packages: ReturnType<typeof pkg>[], containers: ProjectFacts['containers'] = []) => {
      const analyzer = createDefaultAnalyzers().find((a) => a.id === 'dependency') as RuleAnalyzer;
      return (await analyzer.analyze(ctx(facts({ packages, containers })))).filter((x) => x.metadata?.['rule_id'] === 'dependency.missing-lockfile').length;
    };
    expect(await run([pkg('lib', { name: 'lib', version: '1.0.0' })])).toBe(0);
    expect(await run([pkg('app', { name: 'app', version: '1.0.0', private: true })])).toBe(1);
    expect(await run([pkg('svc', { name: 'svc', version: '1.0.0', dependencies: { fastify: '^5' } })])).toBe(1);
    expect(await run([pkg('cli', { name: 'cli', version: '1.0.0', scripts: { start: 'node .' } })])).toBe(1);
    expect(await run([pkg('unnamed', {})])).toBe(1);
    expect(await run([pkg('lib', { name: 'lib', version: '1.0.0' })], [{ file: 'Dockerfile' } as never])).toBe(1);
  });

  it('finds import cycles but not acyclic chains', () => {
    const imp = (from: string, to: string) => ({
      file: from, specifier: `./${to}`, kind: 'relative' as const, resolved: to, typeOnly: false, dynamic: false, loc: { file: from, line: 1, column: 1 },
    });
    const f = facts({
      files: ['a.ts', 'b.ts', 'c.ts', 'd.ts'].map((p) => file(p)),
      imports: [imp('a.ts', 'b.ts'), imp('b.ts', 'c.ts'), imp('c.ts', 'a.ts'), imp('c.ts', 'd.ts')],
    });
    expect(importCycles(f, new FactIndex(f))).toEqual([['a.ts', 'b.ts', 'c.ts']]);
  });
});

describe('project configuration and calibration', () => {
  const f = facts({
    files: [file('src/a.ts')],
    errorHandling: [{ kind: 'empty_catch', loc: { file: 'src/a.ts', line: 3, column: 5 } }],
  });
  const reliability = () => createDefaultAnalyzers().find((a) => a.id === 'reliability')!;

  it('skips disabled rules', async () => {
    const c = ctx(f);
    c.config.custom = { disabledRules: ['reliability.swallowed-error'] };
    expect(await reliability().analyze(c)).toEqual([]);
  });

  it('calibrates confidence with the project\'s decisions and says so', async () => {
    const c = ctx(f);
    c.config.custom = { ruleFeedback: { 'reliability.swallowed-error': { confirmed: 0, falsePositive: 10 } } };
    const [finding] = await reliability().analyze(c);
    expect(finding!.confidence).toBeLessThan(0.85);
    expect(String(finding!.metadata?.['confidence_basis'])).toMatch(/calibrated with this project's decisions \(0 confirmed, 10 false positive\)/);
  });
});
