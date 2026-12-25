/**
 * End-to-end tests of the engine on a fixture project that seeds each rule
 * with true positives and near-misses that must not be reported.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { join } from 'node:path';
import type { Finding } from '@recurrsive/core';
import { OpportunitySchema } from '@recurrsive/core';
import { createDefaultAnalyzers } from '@recurrsive/analyzers';
import { analyzeProject, describeCoverage, healthIndex, isConclusive } from '../index.js';
import type { AnalysisRun } from '../index.js';

const FIXTURE = join(__dirname, 'fixtures', 'sample-app');
/** The access key the sample app commits (written in parts here, so this file holds none). */
const SAMPLE_KEY = ['AKIA', 'Z7TQ4M2XPLR9W3HC'].join('');
let run: AnalysisRun;

const byRule = (id: string): Finding[] => run.findings.filter((f) => f.metadata?.['rule_id'] === id);
const lines = (id: string, file: string): number[] =>
  byRule(id).flatMap((f) => f.locations).filter((l) => l.file === file).map((l) => l.start_line!).sort((a, b) => a - b);

beforeAll(async () => {
  run = await analyzeProject(FIXTURE);
});

describe('fact extraction', () => {
  it('inventories files with roles and languages', () => {
    const role = Object.fromEntries(run.facts.files.map((f) => [f.path, f.role]));
    expect(role['src/server.ts']).toBe('source');
    expect(role['app.py']).toBe('source');
    expect(role['Dockerfile']).toBe('build');
    expect(role['package.json']).toBe('config');
    expect(run.facts.languages.typescript).toBeGreaterThanOrEqual(7);
    expect(run.facts.stats.parseErrors).toEqual([]);
  });

  it('extracts symbols with complexity and endpoints with validation/body facts', () => {
    const notifyAll = run.facts.symbols.find((s) => s.name === 'notifyAll');
    expect(notifyAll).toMatchObject({ kind: 'function', exported: true, async: true });
    expect(notifyAll!.complexity).toBe(3); // three loops side by side, none nested: cognitive complexity 3
    const ep = (m: string, p: string) => run.facts.endpoints.find((e) => e.method === m && e.path === p);
    expect(ep('POST', '/users')).toMatchObject({ framework: 'fastify', hasValidation: false, readsBody: 'present' });
    expect(ep('POST', '/items')).toMatchObject({ hasValidation: true });
    expect(ep('PUT', '/items/:id')).toMatchObject({ hasValidation: true });
    expect(ep('POST', '/items/:id/archive')).toMatchObject({ readsBody: 'absent' });
    expect(ep('POST', '/run')).toMatchObject({ framework: 'flask', readsBody: 'present' });
  });

  it('resolves relative imports (NodeNext .js → .ts) and marks type-only imports', () => {
    const imp = run.facts.imports.find((i) => i.file === 'src/server.ts' && i.specifier === './db.js');
    expect(imp?.resolved).toBe('src/db.ts');
    expect(run.facts.imports.find((i) => i.file === 'src/types.ts')?.typeOnly).toBe(true);
  });

  it('extracts LLM clients and calls with their settings', () => {
    expect(run.facts.aiProviders).toContain('openai');
    expect(run.facts.llmClients).toHaveLength(1);
    expect(run.facts.llmClients[0]).toMatchObject({ provider: 'openai', timeout: 'absent', binding: 'openai' });
    const [bad, good] = [...run.facts.llmCalls].sort((a, b) => a.loc.line - b.loc.line);
    expect(bad).toMatchObject({ provider: 'openai', model: 'gpt-3.5-turbo-0301', maxTokens: 'absent', timeout: 'absent', handled: false, unvalidatedJsonParse: true });
    expect(good).toMatchObject({ model: 'gpt-4.1-mini', maxTokens: 200, timeout: 'present', handled: true, unvalidatedJsonParse: false, schemaValidated: true });
  });

  it('documents env-example keys and redacts secrets', () => {
    expect(run.facts.docs.find((d) => d.kind === 'env_example')?.keys).toEqual(['DATABASE_URL']);
    const secret = run.facts.secrets.find((s) => s.kind === 'aws_access_key');
    expect(secret?.preview).toBe('AKIA… (20 chars)');
    expect(JSON.stringify(run.facts)).not.toContain(SAMPLE_KEY);
  });

  it('reads OpenAPI operations, CI and container facts', () => {
    expect(run.facts.apiSpecs[0]?.operations).toEqual([{ method: 'POST', path: '/users' }, { method: 'GET', path: '/legacy' }]);
    expect(run.facts.ci[0]).toMatchObject({ provider: 'github_actions', runsTests: false, unpinnedActions: [{ ref: 'some-org/setup-thing@v2', line: 8 }] });
    expect(run.facts.containers[0]).toMatchObject({ nonRootUser: false, baseImages: [{ image: 'node:latest', pinned: 'latest', line: 1 }] });
  });
});

describe('rules: true positives and near-misses', () => {
  it('flags request-derived SQL but not placeholder indexes', () => {
    expect(lines('security.sql-built-from-input', 'src/server.ts')).toEqual([12]);
  });

  it('flags only unvalidated write endpoints that read a body', () => {
    const msg = byRule('api.mutating-endpoint-without-validation').map((f) => f.description).join(' ');
    expect(msg).toContain('POST /users');
    expect(msg).not.toContain('/items');
  });

  it('flags fetch without timeout but not with an abort signal', () => {
    expect(lines('reliability.http-call-without-timeout', 'src/server.ts')).toEqual([30]);
    expect(lines('reliability.http-call-without-timeout', 'app.py')).toHaveLength(1);
  });

  it('flags empty catches unless they carry a comment (TS and Python)', () => {
    expect(lines('reliability.swallowed-error', 'src/server.ts')).toEqual([42]);
    expect(lines('reliability.swallowed-error', 'app.py')).toHaveLength(1);
  });

  it('flags independent sequential awaits, and blocking work a route reaches', () => {
    expect(lines('performance.sequential-await-in-loop', 'src/server.ts')).toHaveLength(1);
    expect(lines('performance.blocking-work', 'src/server.ts')).toEqual([36]);
  });

  it('flags dynamic evaluation, insecure tokens and shell commands from input', () => {
    expect(byRule('security.dynamic-code-evaluation')).toHaveLength(1);
    expect(byRule('security.insecure-random-token')).toHaveLength(1);
    const shell = byRule('security.shell-command-from-input');
    expect(shell).toHaveLength(1);
    expect(shell[0]!.severity).toBe('critical');
  });

  it('flags committed credentials in product code', () => {
    const f = byRule('security.hardcoded-credential');
    expect(f).toHaveLength(1);
    expect(f[0]!.severity).toBe('critical');
    expect(f[0]!.description).not.toContain(SAMPLE_KEY);
  });

  it('flags AI call problems only on the unsafe call', () => {
    // the client (line 4) without a timeout, once: the call through it (line 8) inherits it and is fixed there
    expect(byRule('ai.llm-call-without-timeout').flatMap((f) => f.locations).map((l) => l.start_line).sort()).toEqual([4]);
    expect(lines('ai.llm-call-without-output-cap', 'src/llm.ts')).toEqual([8]);
    expect(lines('ai.unvalidated-structured-output', 'src/llm.ts')).toEqual([8]);
    expect(lines('ai.retired-model', 'src/llm.ts')).toEqual([8]);
    expect(byRule('ai.no-llm-observability')).toHaveLength(1);
  });

  it('finds the runtime import cycle but ignores type-only edges', () => {
    const cycles = byRule('architecture.import-cycle');
    expect(cycles).toHaveLength(1);
    expect(cycles[0]!.metadata?.['data']).toEqual({ modules: ['src/cycle-a.ts', 'src/cycle-b.ts'] });
  });

  it('flags undeclared imports, unused dependencies and undocumented env vars', () => {
    expect(byRule('dependency.undeclared-import')[0]?.metadata?.['data']).toMatchObject({ packages: expect.arrayContaining(['left-pad-alias', 'react']) });
    expect(byRule('dependency.unused-runtime-dependency')[0]?.metadata?.['data']).toEqual({ packages: ['left-pad'] });
    expect(byRule('dependency.missing-lockfile')).toHaveLength(1);
    expect(byRule('docs.undocumented-env-vars')[0]?.metadata?.['data']).toEqual({ variables: ['API_URL'] });
  });

  it('flags accessibility issues in JSX', () => {
    expect(lines('ux.image-without-alt', 'src/App.tsx')).toEqual([6]);
    expect(lines('ux.click-handler-not-keyboard-accessible', 'src/App.tsx')).toEqual([5]);
  });

  it('flags CI, container and spec-drift problems', () => {
    expect(byRule('security.unpinned-ci-actions')).toHaveLength(1);
    expect(byRule('security.container-runs-as-root')).toHaveLength(1);
    expect(byRule('security.unpinned-base-image')).toHaveLength(1);
    expect(byRule('devex.ci-skips-tests')).toHaveLength(0); // no test files in the fixture
    const drift = byRule('api.spec-drift')[0]?.metadata?.['data'] as { undocumented: string[]; stale: string[] };
    expect(drift.stale).toEqual(['GET /legacy']);
    expect(drift.undocumented).toContain('PUT /items/:id');
  });
});

describe('what an analysis checked', () => {
  it('records what ran and leaves dimensions unscored when their required evidence was unavailable', () => {
    const hasHistory = Boolean(run.facts.history);
    const incompleteHistory = !run.facts.history || run.facts.history.window.truncated;
    const expectedSkipped = [
      ...(!hasHistory ? [
        'reliability.defect-prone-file',
        'reliability.fix-missed-copy',
        'architecture.hotspot',
        'architecture.change-coupling',
        'architecture.knowledge-concentration',
      ] : []),
      ...(incompleteHistory ? ['architecture.knowledge-concentration'] : []),
    ].filter((rule, i, all) => all.indexOf(rule) === i).sort();
    expect(run.coverage.evidenceSkipped.map((skip) => skip.ruleId).sort()).toEqual(expectedSkipped);
    // the rules that read a history shorter than its window ran on it: what they did not find was not checked
    const expectedPartial = hasHistory && incompleteHistory ? ['architecture.change-coupling', 'architecture.hotspot', 'reliability.defect-prone-file', 'reliability.fix-missed-copy'] : [];
    expect((run.coverage.evidencePartial ?? []).map((p) => p.ruleId).sort()).toEqual(expectedPartial);
    expect(run.coverage.failed).toEqual([]);
    expect(run.coverage.notRun).toEqual([]);
    expect(run.coverage.disabledRules).toEqual([]);
    expect(run.coverage.rules.run).toBe(run.rulesRun.length);
    expect(run.coverage.rules.run + expectedSkipped.length).toBe(run.coverage.rules.total);
    expect(run.coverage.complete).toBe(expectedSkipped.length === 0);
    if (expectedSkipped.length === 0) {
      // every rule the analysis had ran, and the one it was not asked to run is named beside the count
      expect(describeCoverage(run.coverage)).toBe(`All ${run.rulesRun.length} rules ran. 1 more rule was no part of this analysis (the lookup of known vulnerabilities was not asked for): dependency.known-vulnerability.`);
    } else {
      expect(describeCoverage(run.coverage)).toMatch(/git history/);
    }
    const index = healthIndex(run.findings, run.coverage);
    const unmeasured = new Set(Object.entries(run.coverage.dimensions).filter(([, d]) => d.run === 0).map(([dimension]) => dimension));
    expect(index.dimensions.filter((d) => unmeasured.has(d.dimension)).every((d) => d.score === null)).toBe(true);
    expect(index.dimensions.filter((d) => !unmeasured.has(d.dimension)).every((d) => d.score !== null)).toBe(true);
  });

  it('says what each rule that ran detects, and builds every opportunity with its rule\'s words', async () => {
    expect(Object.keys(run.ruleBasis).sort()).toEqual(run.rulesRun);
    expect(Object.values(run.ruleBasis).every((basis) => basis.length > 0)).toBe(true);
    expect(run.opportunities.length).toBeGreaterThan(0);
    for (const o of run.opportunities) expect(o.rule_basis, o.title).toBe(run.ruleBasis[o.tags![0]!]);
    const partial = await analyzeProject(FIXTURE, { analyzerIds: ['docs'], disabledRules: ['docs.missing-readme'] });
    expect(Object.keys(partial.ruleBasis).sort()).toEqual(partial.rulesRun);
    expect(partial.ruleBasis).not.toHaveProperty('docs.missing-readme');
  });

  it('does not run history-dependent rules when Git history was not collected', async () => {
    const withoutHistory = await analyzeProject(FIXTURE, { gitHistory: false });
    const expected = [
      'reliability.defect-prone-file',
      'reliability.fix-missed-copy',
      'architecture.hotspot',
      'architecture.change-coupling',
      'architecture.knowledge-concentration',
    ];
    expect(withoutHistory.coverage.evidenceSkipped.map((skip) => skip.ruleId).sort()).toEqual([...expected].sort());
    expect(withoutHistory.coverage.evidenceSkipped.find((skip) => skip.ruleId === 'architecture.knowledge-concentration'))
      .toMatchObject({ needId: 'git.history.complete-window', state: 'unavailable' });
    // a rule that history only narrows still runs without it
    expect(withoutHistory.rulesRun).toContain('data.destructive-migration');
    for (const rule of expected) {
      expect(withoutHistory.rulesRun).not.toContain(rule);
      expect(withoutHistory.ruleBasis).not.toHaveProperty(rule);
    }
    expect(withoutHistory.coverage.disabledRules).toEqual([]);
    expect(withoutHistory.coverage.failed).toEqual([]);
    expect(withoutHistory.coverage.complete).toBe(false);
    expect(isConclusive(withoutHistory.coverage)).toBe(false);
    expect(describeCoverage(withoutHistory.coverage)).toBe(
      `${withoutHistory.coverage.rules.total - expected.length} of ${withoutHistory.coverage.rules.total} rules ran; no git history was read: architecture.change-coupling, architecture.hotspot, architecture.knowledge-concentration, reliability.defect-prone-file, reliability.fix-missed-copy. 1 more rule was no part of this analysis (the lookup of known vulnerabilities was not asked for): dependency.known-vulnerability.`,
    );
  });

  it('records the analyzers left out and the rules turned off, and leaves their dimensions unmeasured', async () => {
    const partial = await analyzeProject(FIXTURE, { analyzerIds: ['security', 'docs'], disabledRules: ['docs.missing-readme'] });
    expect(partial.coverage.complete).toBe(false);
    expect(partial.coverage.failed).toEqual([]);
    expect(partial.coverage.notRun).toContain('ai');
    expect(partial.coverage.notRun).not.toContain('security');
    expect(partial.coverage.disabledRules).toEqual(['docs.missing-readme']);
    expect(partial.coverage.rules.run).toBe(partial.rulesRun.length);
    const index = healthIndex(partial.findings, partial.coverage);
    const scored = index.dimensions.filter((d) => d.score !== null).map((d) => d.dimension).sort();
    expect(scored).toEqual(['documentation', 'security']);
    expect(index.complete).toBe(false);
    expect(isConclusive(partial.coverage)).toBe(true);
  });

  it('records an analyzer that failed with why, and nothing may be concluded from its silence', async () => {
    const analyzers = createDefaultAnalyzers();
    const broken = analyzers.find((a) => a.id === 'security')!;
    broken.analyze = async () => { throw new Error('parser crashed on a file'); };
    const incomplete = await analyzeProject(FIXTURE, { analyzers });
    expect(incomplete.coverage.failed).toEqual([{ id: 'security', error: 'parser crashed on a file' }]);
    expect(incomplete.coverage.complete).toBe(false);
    expect(isConclusive(incomplete.coverage)).toBe(false);
    expect(describeCoverage(incomplete.coverage)).toContain('failed: security');
    // No security finding does not mean a clean bill: the dimension was not measured
    expect(incomplete.findings.some((f) => f.category === 'security' && String(f.metadata?.['rule_id']).startsWith('security.'))).toBe(false);
    const security = healthIndex(incomplete.findings, incomplete.coverage).dimensions.find((d) => d.dimension === 'security')!;
    expect(security.rules.run).toBeLessThan(security.rules.total);
  });
});

describe('determinism and opportunities', () => {
  it('produces identical IDs on a second run', async () => {
    const again = await analyzeProject(FIXTURE);
    const ids = (x: Array<{ id: string }>) => x.map((e) => e.id).sort();
    expect(ids(again.entities)).toEqual(ids(run.entities));
    expect(ids(again.findings)).toEqual(ids(run.findings));
    expect(ids(again.opportunities)).toEqual(ids(run.opportunities));
  });

  it('builds schema-valid, ranked opportunities with stated assumptions and no invented impact', () => {
    expect(run.analyzers.failed).toEqual([]);
    expect(run.opportunities.length).toBe(new Set(run.findings.map((f) => f.metadata?.['rule_id'])).size);
    for (const o of run.opportunities) {
      expect(() => OpportunitySchema.parse(o)).not.toThrow();
      expect(o.expected_impact.quantification?.status).toBe('not_quantified');
      expect(o.assumptions?.[0]).toMatch(/^Effort = /);
      expect(o.validation.steps[0]!.description).toMatch(/reports 0 occurrences/);
    }
    // the critical credential outranks low-severity hygiene items
    expect(run.opportunities[0]!.severity).toBe('critical');
  });

  it('builds a graph whose relationships reference existing entities', () => {
    const ids = new Set(run.entities.map((e) => e.id));
    for (const r of run.relationships) {
      expect(ids.has(r.source_id)).toBe(true);
      expect(ids.has(r.target_id)).toBe(true);
    }
    expect(run.entities.some((e) => e.type === 'model' && e.name === 'gpt-3.5-turbo-0301')).toBe(true);
  });
});
