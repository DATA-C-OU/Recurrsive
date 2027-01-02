import { describe, it, expect } from 'vitest';
import type { AnalysisContext, Finding, ProjectFacts } from '#core';
import { FindingSchema, HISTORY_DEFAULTS, judgedPrecision, knownName } from '#core';
import {
  createDefaultAnalyzers,
  allRules,
  replacementOf,
  unknownRules,
  ANALYZER_DEFINITIONS,
  FactIndex,
  notAskedFor,
  isOptIn,
  needsOf,
  standingRules,
  hitToFinding,
  importCycles,
  cycleLocations,
  precisionBasis,
} from '../index.js';
import type { RuleAnalyzer } from '../index.js';

function facts(overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return {
    root: '/repo', name: 'repo', files: [], symbols: [], imports: [], exports: [], endpoints: [], outbound: [], llmClients: [], llmCalls: [],
    envVars: [], secrets: [], dangerous: [], errorHandling: [], performance: [], requestHooks: [], calls: [], handedOn: [], objects: [], routers: [], mounts: [], addressTexts: [], accessibility: [], packages: [], lockedPackages: [], docs: [], unreadSettings: [], ci: [],
    containers: [], migrations: [], apiSpecs: [], pathAliases: [], languages: {}, frameworks: [], aiProviders: [],
    stats: { files: 0, sourceFiles: 0, testFiles: 0, sourceLines: 0, parseErrors: [], durationMs: 0 },
    ...overrides,
  };
}

const file = (path: string, role: 'source' | 'test' | 'fixture' = 'source', packageDir = '') =>
  ({ path, role, language: 'typescript' as const, bytes: 1, lines: 1, hash: 'x', parsed: true as const, packageDir });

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

describe('data object reconstruction rule', () => {
  const rule = allRules().find((item) => item.id === 'data.object-reconstruction-drops-fields')!;

  it('reports a same-type copy that omits fields from a source record', () => {
    const f = facts({
      files: [file('src/project-records.ts')],
      objectReconstructions: [{
        typeName: 'ProjectRecord',
        source: 'base',
        copiedFields: ['createdAt', 'description', 'id', 'name', 'repository', 'slug'],
        omittedFields: ['lookupVulnerabilities'],
        loc: { file: 'src/project-records.ts', line: 80, column: 36, endLine: 95 },
      }],
    });
    expect(rule.check(f, new FactIndex(f))).toMatchObject([{
      key: 'src/project-records.ts:80:ProjectRecord:base',
      message: expect.stringContaining('lookupVulnerabilities'),
      locations: [{ file: 'src/project-records.ts', line: 80, column: 36 }],
      data: { type: 'ProjectRecord', source: 'base', omitted_fields: ['lookupVulnerabilities'] },
    }]);
  });

  it('does not report a reconstruction in test code or when evidence is absent', () => {
    const evidence = {
      typeName: 'ProjectRecord',
      source: 'base',
      copiedFields: ['id', 'name', 'slug'],
      omittedFields: ['lookupVulnerabilities'],
      loc: { file: 'tests/project-records.test.ts', line: 10, column: 1 },
    };
    const testOnly = facts({
      files: [file('tests/project-records.test.ts', 'test')],
      objectReconstructions: [evidence],
    });
    expect(rule.check(testOnly, new FactIndex(testOnly))).toEqual([]);
    expect(rule.check(facts(), new FactIndex(facts()))).toEqual([]);
  });
});

describe('data that a failed read would erase', () => {
  const rule = allRules().find((item) => item.id === 'data.failed-read-saved-over')!;
  const saved = (path: string): NonNullable<ProjectFacts['savedOver']>[number] => ({
    kind: 'file', place: 'settings_path', read: { file: path, line: 49, column: 18 }, readIn: 'load_config', write: { file: path, line: 65, column: 9 }, writeIn: 'save_config',
  });

  it('names the read, the write and both functions, and is one finding a read', () => {
    const f = facts({ files: [file('src/config.py')], savedOver: [saved('src/config.py')] });
    expect(rule.check(f, new FactIndex(f))).toMatchObject([{
      key: 'src/config.py:load_config:settings_path',
      message: 'src/config.py reads settings_path in load_config and, when that fails, goes on as if nothing were there; save_config then writes what it made of that over it (line 65). A read that fails once erases what was recorded.',
      locations: [{ file: 'src/config.py', line: 49 }],
      data: { place: 'settings_path', read_in: 'load_config', written_in: 'save_config', written_at: 'src/config.py:65' },
    }]);
  });

  it('reports none in test code, nor without the evidence', () => {
    const testOnly = facts({ files: [file('tests/config.py', 'test')], savedOver: [saved('tests/config.py')] });
    expect(rule.check(testOnly, new FactIndex(testOnly))).toEqual([]);
    expect(rule.check(facts(), new FactIndex(facts()))).toEqual([]);
  });
});

describe('a rule that reads evidence gathered only when asked for', () => {
  const rule = allRules().find((r) => r.id === 'dependency.known-vulnerability')!;
  const lookup = (advisories: NonNullable<ProjectFacts['vulnerabilities']>['advisories'], failed?: string) =>
    ({ source: 'stub', asked: 1, heldBack: 0, advisories, ...(failed ? { failed } : {}) });

  it('is no part of an analysis that did not ask, and of every analysis that did', () => {
    expect(isOptIn(rule)).toBe(true);
    expect(standingRules().map((r) => r.id)).not.toContain(rule.id);
    expect(standingRules()).toHaveLength(allRules().length - allRules().filter(isOptIn).length);
    // not asked for: named with what it reads and why, so the count beside it can say so
    expect(notAskedFor(rule, facts())).toEqual({ needId: 'vulnerabilities.lookup', reason: 'the lookup of known vulnerabilities was not asked for' });
    expect(notAskedFor(rule, facts({ vulnerabilities: lookup([]) }))).toBeUndefined();
    // asked for and not obtained is still asked for: its silence is a gap, not a clean result
    expect(notAskedFor(rule, facts({ vulnerabilities: lookup([], 'osv.dev answered 503') }))).toBeUndefined();
    // every other rule is part of every analysis
    for (const other of standingRules()) expect(notAskedFor(other, facts()), other.id).toBeUndefined();
  });

  it('is recorded as skipped for each of the three reasons, and as run when its evidence arrived', async () => {
    const record = async (f: ProjectFacts) => {
      const executions: Array<{ ruleId: string; status: string; evidence: Array<{ state: string }> }> = [];
      const analyzer = (createDefaultAnalyzers() as RuleAnalyzer[]).find((a) => a.rules.some((r) => r.id === rule.id))!;
      await analyzer.analyze({ ...ctx(f), recordRuleExecution: (e) => executions.push(e) });
      const e = executions.find((x) => x.ruleId === rule.id)!;
      return `${e.status}:${e.evidence.map((x) => x.state).join(',')}`;
    };
    expect(await record(facts())).toBe('skipped:not_applicable');
    expect(await record(facts({ vulnerabilities: lookup([], 'osv.dev answered 503') }))).toBe('skipped:failed');
    expect(await record(facts({ vulnerabilities: lookup([]) }))).toBe('ran:available');
  });

  it('matches a Python package by the name the index compares, and steps down what the product does not import', () => {
    const advisory = { id: 'GHSA-aaaa', aliases: [], ecosystem: 'pypi' as const, package: 'ruamel-yaml', version: '0.17.0', summary: 'Arbitrary code execution on load', severity: 'critical' as const, fixedIn: '0.17.5', ranges: [{ introduced: '0', fixed: '0.17.5' }], url: 'https://osv.dev/vulnerability/GHSA-aaaa' };
    const base = {
      vulnerabilities: { ...lookup([advisory]), remedies: { 'pypi:ruamel-yaml@0.17.0': { version: '0.17.5', clean: true } } },
      lockedPackages: [{ ecosystem: 'pypi' as const, name: 'ruamel-yaml', version: '0.17.0', lockfile: 'poetry.lock', line: 40 }],
      packages: [{
        manifest: 'pyproject.toml', dir: '', ecosystem: 'pypi' as const, private: true, dependencies: { 'ruamel.yaml': '^0.17' }, devDependencies: {}, peerDependencies: {},
        dependencyLines: { 'ruamel.yaml': 12 }, scripts: {}, isWorkspaceRoot: false,
      }],
    };
    const imported = (path: string) => ({ file: path, specifier: 'ruamel.yaml', kind: 'package' as const, packageName: 'ruamel_yaml', typeOnly: false, dynamic: false, loc: { file: path, line: 3, column: 1 } });
    const py = (path: string, role: 'source' | 'test') => ({ ...file(path, role), language: 'python' as const });

    const [declared] = rule.check(facts(base), new FactIndex(facts(base)));
    expect(declared).toMatchObject({ severity: 'high', locations: [{ file: 'pyproject.toml', line: 12 }], data: { reach: 'declared', fixed_in: '0.17.5' } });
    expect(declared!.message).toBe('`ruamel-yaml` 0.17.0 has 1 known vulnerability: GHSA-aaaa (critical): Arbitrary code execution on load. Version 0.17.5 is the first that fixes it. Here, it is declared, and no file imports it.');

    const inTests = facts({ ...base, files: [py('tests/test_load.py', 'test')], imports: [imported('tests/test_load.py')] });
    expect(rule.check(inTests, new FactIndex(inTests))[0]).toMatchObject({ severity: 'medium', data: { reach: 'development' } });

    const inProduct = facts({ ...base, files: [py('app/load.py', 'source')], imports: [imported('app/load.py')] });
    // the finding points at where the version is set, whoever imports the package, and lists the product files that do
    expect(rule.check(inProduct, new FactIndex(inProduct))[0]).toMatchObject({ severity: 'critical', locations: [{ file: 'pyproject.toml', line: 12 }], data: { reach: 'product', imported_in: ['app/load.py'] } });

    // a version that fixes these and is not free of others is said to be so; where no one version fixes all, the one that fixes the most
    const notClean = facts({ ...base, vulnerabilities: { ...lookup([advisory]), remedies: { 'pypi:ruamel-yaml@0.17.0': { version: '0.17.5', clean: false } } } });
    expect(rule.check(notClean, new FactIndex(notClean))[0]!.message).toContain('Version 0.17.5 fixes it, and has known vulnerabilities of its own: no version free of them was found.');
    const second = { ...advisory, id: 'GHSA-bbbb', summary: 'Denial of service', severity: 'low' as const, fixedIn: undefined, ranges: [{ introduced: '0' }] };
    const partly = facts({ ...base, vulnerabilities: lookup([advisory, second]) });
    expect(rule.check(partly, new FactIndex(partly))[0]!.message).toContain('Version 0.17.5 fixes 1 of them; no fix is named for the other.');
  });

  it('counts only the part of a repository whose lockfile installs the vulnerable version', () => {
    const advisory = { id: 'GHSA-cccc', aliases: [], ecosystem: 'npm' as const, package: 'lodash', version: '4.17.20', summary: 'Command injection', severity: 'high' as const, ranges: [{ introduced: '0', fixed: '4.17.21' }], url: 'https://osv.dev/vulnerability/GHSA-cccc' };
    const manifest = (dir: string) => ({
      manifest: `${dir}/package.json`, dir, ecosystem: 'npm' as const, private: true, dependencies: { lodash: '^4.17.20' }, devDependencies: {}, peerDependencies: {},
      dependencyLines: { lodash: 5 }, scripts: {}, isWorkspaceRoot: false, lockfile: `${dir}/package-lock.json`,
    });
    const imported = (path: string) => ({ file: path, specifier: 'lodash', kind: 'package' as const, packageName: 'lodash', typeOnly: false, dynamic: false, loc: { file: path, line: 1, column: 1 } });
    const f = facts({
      vulnerabilities: { ...lookup([advisory]), remedies: { 'npm:lodash@4.17.20': { version: '4.17.21', clean: true } } },
      // two workspaces, each with its own lockfile: the old one installs the vulnerable version and only a test of it imports the package
      lockedPackages: [
        { ecosystem: 'npm' as const, name: 'lodash', version: '4.17.20', lockfile: 'old/package-lock.json', line: 30 },
        { ecosystem: 'npm' as const, name: 'lodash', version: '4.17.21', lockfile: 'new/package-lock.json', line: 30 },
      ],
      packages: [manifest('old'), manifest('new')],
      files: [file('new/src/index.ts', 'source', 'new'), file('old/test/index.test.ts', 'test', 'old')],
      imports: [imported('new/src/index.ts'), imported('old/test/index.test.ts')],
    });
    const [hit, ...others] = rule.check(f, new FactIndex(f));
    expect(others).toEqual([]);
    expect(hit).toMatchObject({ severity: 'medium', locations: [{ file: 'old/package.json', line: 5 }], data: { reach: 'development' } });
    expect(hit!.data).not.toHaveProperty('imported_in');
  });

  it('of two installed versions, holds a package to the one the lockfile gives it, and the other to who brings that', () => {
    const [own, other] = [{ version: '5.0.0', fix: '5.0.9' }, { version: '3.3.0', fix: '3.3.8' }];
    const advisory = (version: string) => ({ id: `GHSA-${version}`, aliases: [], ecosystem: 'npm' as const, package: 'nanoid', version, summary: 'Predictable ids', severity: 'high' as const, url: 'x' });
    const lockfile = 'package-lock.json';
    const its = (bringing: object) => ({ development: false, dir: '', lockfile, ...bringing });
    const f = facts({
      vulnerabilities: {
        ...lookup([advisory(own!.version), advisory(other!.version)]),
        remedies: { 'npm:nanoid@5.0.0': { version: own!.fix, clean: true }, 'npm:nanoid@3.3.0': { version: other!.fix, clean: true } },
        broughtBy: { 'npm:nanoid@5.0.0': [its({ name: 'nanoid', path: ['nanoid'] }) as never], 'npm:nanoid@3.3.0': [its({ name: 'postcss', path: ['postcss', 'nanoid'] }) as never] },
        heldBy: { 'npm:nanoid@5.0.0': [{ lockfile, manager: 'npm', asked: [] }], 'npm:nanoid@3.3.0': [{ lockfile, manager: 'npm', asked: ['^3.3.0'] }] },
      },
      lockedPackages: [{ ecosystem: 'npm', name: 'nanoid', version: '5.0.0', lockfile, line: 10 }, { ecosystem: 'npm', name: 'nanoid', version: '3.3.0', lockfile, line: 20 }],
      packages: [{ manifest: 'package.json', dir: '', ecosystem: 'npm', private: true, dependencies: { nanoid: '5.0.0', postcss: '^8' }, devDependencies: {}, peerDependencies: {}, dependencyLines: { nanoid: 4 }, scripts: {}, isWorkspaceRoot: false, lockfile }],
      files: [file('src/id.ts')],
      imports: [{ file: 'src/id.ts', specifier: 'nanoid', kind: 'package', packageName: 'nanoid', typeOnly: false, dynamic: false, loc: { file: 'src/id.ts', line: 1, column: 1 } }],
    });
    const [declared, brought] = rule.check(f, new FactIndex(f));
    expect(declared).toMatchObject({ severity: 'high', locations: [{ file: 'package.json', line: 4 }], data: { reach: 'product' } });
    // The project pins its own exactly; the other moves with one command
    expect(declared!.steps!.map((s) => s.says)).toEqual(['Upgrade `nanoid` in `package.json`. The versions asked for today leave out the fixes.']);
    expect(brought).toMatchObject({ severity: 'medium', locations: [{ file: lockfile, line: 20 }], data: { reach: 'transitive', installed_for: ['postcss'] }, steps: [{ run: { command: 'npm update', with: ['nanoid'] } }] });
    expect(brought!.message).toContain('Here, it is installed for `postcss`.');
  });

  it('says that an override is what holds a version, and asks for no other change', () => {
    const f = facts({
      vulnerabilities: {
        ...lookup([{ id: 'GHSA-x', aliases: [], ecosystem: 'npm', package: 'ws', version: '8.0.0', summary: 'Denial of service', severity: 'high', url: 'x' }]),
        remedies: { 'npm:ws@8.0.0': { version: '8.1.0', clean: true } }, heldBy: { 'npm:ws@8.0.0': [{ lockfile: 'pnpm-lock.yaml', manager: 'pnpm', overrides: ['8.0.0'] }] },
      },
      lockedPackages: [{ ecosystem: 'npm', name: 'ws', version: '8.0.0', lockfile: 'pnpm-lock.yaml', line: 3 }],
    });
    const [hit] = rule.check(f, new FactIndex(f));
    expect(hit!.message).toMatch(/An override holds it at `8\.0\.0`: the fix has to be set there\.$/);
    expect(hit!.steps).toEqual([]);
  });

  describe('says who brings a package nobody imports, and judges it by that', () => {
    const advisory = { id: 'GHSA-dddd', aliases: [], ecosystem: 'npm' as const, package: 'shelljs', version: '0.8.4', summary: 'Improper privilege management', severity: 'critical' as const, url: 'https://osv.dev/vulnerability/GHSA-dddd' };
    const lockfile = 'package-lock.json';
    const by = (name: string, development: boolean, way: string[] = [], dir = '') => ({ name, development, dir, lockfile, path: [name, ...way, 'shelljs'] });
    const asked = (broughtBy: NonNullable<NonNullable<ProjectFacts['vulnerabilities']>['broughtBy']>[string], more: Partial<ProjectFacts> = {}) => {
      const f = facts({
        vulnerabilities: { ...lookup([advisory]), broughtBy: { 'npm:shelljs@0.8.4': broughtBy } },
        lockedPackages: [{ ecosystem: 'npm' as const, name: 'shelljs', version: '0.8.4', lockfile, line: 9 }], ...more,
      });
      const [hit] = rule.check(f, new FactIndex(f));
      return { severity: hit!.severity, said: /Here, (.*)$/.exec(hit!.message)![1], data: hit!.data };
    };
    const inPackage = (path: string, role: 'source' | 'test', packageDir: string) => ({ ...file(path, role), packageDir });
    const imported = (path: string, packageName: string, typeOnly = false) => ({ file: path, specifier: packageName, kind: 'package' as const, packageName, typeOnly, dynamic: false, loc: { file: path, line: 1, column: 1 } });

    it('names the dependencies of the product, the nearest first, and the way there when there is one', () => {
      expect(asked([by('release-it', false, ['a', 'b'])])).toMatchObject({ severity: 'high', said: 'it is installed for `release-it` (by way of `a`, `b`).', data: { reach: 'transitive', installed_for: ['release-it'] } });
      expect(asked([by('z', false), by('b', false, ['c']), by('a', false, ['c']), by('d', false, ['e', 'f']), by('test-tool', true)])).toMatchObject({ severity: 'high', said: 'it is installed for `z`, `a`, `b` and 1 more.' });
    });

    it('is a warning at most where development alone installs it', () => {
      expect(asked([by('jest', true, ['a'])])).toMatchObject({ severity: 'medium', said: 'it is installed for `jest` (by way of `a`), for development alone.', data: { reach: 'development' } });
    });

    it('is not for development alone when the product imports what its manifest says it develops with; a type does not run', () => {
      const its = { files: [file('src/page.ts', 'source')] };
      expect(asked([by('ui-kit', true)], { ...its, imports: [imported('src/page.ts', 'ui-kit')] })).toMatchObject({ severity: 'high', data: { reach: 'transitive' } });
      expect(asked([by('ui-kit', true)], { ...its, imports: [imported('src/page.ts', 'ui-kit', true)] })).toMatchObject({ severity: 'medium', data: { reach: 'development' } });
    });

    it('is for development alone where the package that needs it holds tests alone, whatever it calls the dependency', () => {
      const tests = [inPackage('tests/e2e/ui/login.spec.ts', 'test', 'tests/e2e/ui')];
      expect(asked([by('playwright-kit', false, [], 'tests/e2e/ui')], { files: tests })).toMatchObject({ severity: 'medium', said: 'it is installed for `playwright-kit`, in `tests/e2e/ui`, which holds tests alone.' });
      // A documentation site is a product like any other: what its directory is called says nothing
      const site = [inPackage('apps/docs/app/page.tsx', 'source', 'apps/docs'), inPackage('apps/docs/app/page.test.tsx', 'test', 'apps/docs')];
      expect(asked([by('mdx-kit', false, [], 'apps/docs')], { files: site })).toMatchObject({ severity: 'high', said: 'it is installed for `mdx-kit`.' });
    });

    it('of a Go module, judges each advisory by the part it names, and writes its versions as Go does', () => {
      const go = (id: string, severity: 'critical' | 'high', parts?: string[]) => ({ id, aliases: [], ecosystem: 'go' as const, package: 'golang.org/x/crypto', version: 'v0.1.0', summary: id, severity, ranges: [{ introduced: '0', fixed: '0.17.0' }], url: 'x', ...(parts ? { parts } : {}) });
      const module = (dependency: string) => ({ manifest: 'go.mod', dir: '', ecosystem: 'go' as const, private: false, dependencies: { [dependency]: 'v0.1.0' }, devDependencies: {}, peerDependencies: {}, dependencyLines: { [dependency]: 7 }, scripts: {}, isWorkspaceRoot: false, lockfile: 'go.sum' });
      const said = (advisories: ReturnType<typeof go>[], specifiers: string[], indirect = false) => {
        const f = facts({
          vulnerabilities: { ...lookup(advisories), remedies: { 'go:golang.org/x/crypto@v0.1.0': { version: '0.17.0', clean: true } } },
          lockedPackages: [{ ecosystem: 'go' as const, name: 'golang.org/x/crypto', version: 'v0.1.0', lockfile: 'go.mod', line: 7, ...(indirect ? { indirect } : {}) }],
          packages: [module('golang.org/x/crypto')], files: [{ ...file('auth.go', 'source'), language: 'go' as const }],
          imports: specifiers.map((specifier) => ({ file: 'auth.go', specifier, kind: 'package' as const, packageName: 'golang.org/x/crypto', typeOnly: false, dynamic: false, loc: { file: 'auth.go', line: 3, column: 1 } })),
        });
        const [hit] = rule.check(f, new FactIndex(f));
        return { severity: hit!.severity, said: hit!.message, at: hit!.locations, reach: hit!.data!['reach'] };
      };
      const ssh = go('GO-1', 'critical', ['golang.org/x/crypto/ssh', 'golang.org/x/crypto/ssh/agent']);
      const all = said([ssh], ['golang.org/x/crypto/ssh']);
      expect(all).toMatchObject({ severity: 'critical', at: [{ file: 'go.mod', line: 7 }], reach: 'product' });
      expect(all.said).toContain('Version v0.17.0 is the first that fixes it. Here, the product imports it in 1 file.');
      const none = said([ssh], ['golang.org/x/crypto/bcrypt']);
      expect(none).toMatchObject({ severity: 'high', reach: 'other-parts' });
      expect(none.said).toContain('Here, the product imports it in 1 file, and not what is at fault in it (`golang.org/x/crypto/ssh` and `golang.org/x/crypto/ssh/agent`), which another module may.');
      // An advisory that names no part is of the whole; the severity is what is left of each
      const some = said([ssh, go('GHSA-2', 'high')], ['golang.org/x/crypto/bcrypt']);
      expect(some).toMatchObject({ severity: 'high', reach: 'product' });
      expect(some.said).toMatch(/2 known vulnerabilities: GHSA-2 \(high\).*and not the parts of it that 1 of the 2 are in/);
      expect(said([ssh], [], true)).toMatchObject({ severity: 'high', reach: 'transitive', at: [{ file: 'go.mod', line: 7 }] });
      expect(said([ssh], [], true).said).toContain('`go mod why -m golang.org/x/crypto` says for which');
    });

    it('runs in the product when a dependency of it needs what only tests import', () => {
      const its = { files: [file('src/a.ts', 'source'), file('src/a.test.ts', 'test')], imports: [imported('src/a.test.ts', 'shelljs')] };
      expect(asked([{ ...by('shelljs', true), path: ['shelljs'] }, by('express', false)], its)).toMatchObject({ severity: 'high', said: 'it is installed for `express`.' });
      expect(asked([{ ...by('shelljs', true), path: ['shelljs'] }], its)).toMatchObject({ severity: 'medium', said: 'only tests and tooling import it.' });
    });
  });
});

describe('rule catalog contract', () => {
  const rules = allRules();

  it('has unique rule IDs namespaced by domain', () => {
    expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
    for (const r of rules) expect(r.id).toMatch(/^[a-z-]+\.[a-z0-9-]+$/);
  });

  it('a rule that took another\'s place names it: an id no rule has any more, claimed once', () => {
    const replaced = rules.flatMap((r) => r.replaces ?? []);
    expect(new Set(replaced).size).toBe(replaced.length);
    expect(replaced.filter((id) => rules.some((r) => r.id === id))).toEqual([]);
    expect(replacementOf('performance.blocking-io-in-async')?.id).toBe('performance.blocking-work');
    expect(replacementOf('performance.blocking-work')).toBeUndefined();
    expect(unknownRules(['no.such', 'performance.blocking-io-in-async'])).toBe('no.such, performance.blocking-io-in-async (performance.blocking-work took its place)');
  });

  it('says what the rest of the world calls it, and no catalog entry a finding cannot be led to', () => {
    // MITRE prohibits mapping findings to the first three, and discourages it for the last
    const NOT_TO_MAP = ['CWE-1047', 'CWE-1080', 'CWE-1121', 'CWE-20'];
    for (const r of rules) {
      expect(r.knownAs.length, r.id).toBeGreaterThan(0);
      expect(new Set(r.knownAs.map((n) => n.toLowerCase())).size, r.id).toBe(r.knownAs.length);
      expect(r.knownAs.filter((n) => n !== n.trim() || n === '' || n.toLowerCase() === r.title.toLowerCase() || NOT_TO_MAP.includes(n)), r.id).toEqual([]);
      // The most common name is a name, and an entry of a catalog is written so that it leads there
      expect(knownName(r.knownAs[0]).address, r.id).toBeUndefined();
      for (const name of r.knownAs) if (/cwe|wcag/i.test(name)) expect(knownName(name).address, `${r.id}: ${name}`).toMatch(/^https:/);
    }
  });

  it('says what no analysis sees of a fix as something to do, short enough for a message, and of nothing its own advice already verifies', () => {
    const said = rules.filter((r) => r.checkYourself !== undefined);
    expect(said.map((r) => r.id)).toEqual(expect.arrayContaining(['security.hardcoded-credential', 'security.insecure-random-token', 'data.destructive-migration', 'devex.ci-skips-tests']));
    for (const r of said) {
      expect(r.checkYourself, r.id).toMatch(/^[A-Z][^\n]+\.$/);
      expect(r.checkYourself!.length, r.id).toBeLessThanOrEqual(180);
      // What a rule that reads the history leaves is time: its findings say how much
      expect((r.needs ?? []).some((n) => n.startsWith('git.history')), r.id).toBe(false);
    }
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

  it('is as severe as the hit says, or else as the worst of its places; a place says its own only where it differs', () => {
    const rule = allRules().find((r) => r.id === 'security.hardcoded-credential')!; // critical
    const made = (hit: Pick<Parameters<typeof hitToFinding>[2], 'severity' | 'locations'>) => {
      const f = hitToFinding('security', rule, { key: 'src/a.ts', message: 'm', ...hit }, '2026-11-27T00:00:00.000Z');
      return [f.severity, f.locations.map((l) => l.severity)];
    };
    const at = (line: number, severity?: 'critical' | 'high' | 'medium') => ({ file: 'src/a.ts', line, column: 1, ...(severity ? { severity } : {}) });
    // The rule's severity, said once
    expect(made({ locations: [at(1), at(2)] })).toEqual(['critical', [undefined, undefined]]);
    // The hit's, when it says one: its places are as severe as it, not as the rule
    expect(made({ severity: 'high', locations: [at(1), at(2)] })).toEqual(['high', [undefined, undefined]]);
    // The worst of its places; one that says nothing is as severe as the rule
    expect(made({ locations: [at(1, 'medium'), at(2)] })).toEqual(['critical', ['medium', 'critical']]);
    expect(made({ locations: [at(1, 'medium'), at(2, 'medium')] })).toEqual(['medium', [undefined, undefined]]);
    expect(made({ severity: 'high', locations: [at(1, 'medium'), at(2)] })).toEqual(['high', ['medium', 'high']]);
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

  it('flags a blocking call where a route reaches it, and in Python where async code of a package that serves requests makes it', async () => {
    const pkg = (dir: string, dependencies: Record<string, string>) => ({
      manifest: `${dir}/package.json`, dir, ecosystem: 'npm' as const, name: dir, private: true,
      dependencies, devDependencies: {}, peerDependencies: {}, scripts: {}, isWorkspaceRoot: false,
    });
    const blocking = (f: string, runsIn: string | undefined, extra: Partial<ProjectFacts['performance'][number]> = {}) => ({
      kind: 'blocking_call' as const, detail: 'readFileSync', loc: { file: f, line: 3 }, inAsync: true, ...(runsIn ? { runsIn } : {}), ...extra,
    });
    const symbol = (f: string, name: string) => ({
      id: name, kind: 'function' as const, name, qualifiedName: `${f}#${name}`, loc: { file: f, line: 1 }, exported: false, async: true, lineCount: 5, complexity: 0, parameterCount: 0,
    });
    const f = facts({
      files: [file('apps/api/src/h.ts', 'source', 'apps/api'), file('apps/api/src/boot.ts', 'source', 'apps/api'), file('apps/api/src/once.ts', 'source', 'apps/api'), { ...file('apps/py/app.py', 'source', 'apps/py'), language: 'python' }, { ...file('apps/py/files.py', 'source', 'apps/py'), language: 'python' }],
      packages: [pkg('apps/api', { fastify: '^5' }), pkg('apps/py', { fastapi: '*' })],
      symbols: [symbol('apps/api/src/h.ts', 'load'), symbol('apps/api/src/boot.ts', 'start'), symbol('apps/api/src/once.ts', 'cached')],
      endpoints: [{ id: 'e', method: 'GET', path: '/x', framework: 'fastify', loc: { file: 'apps/api/src/h.ts', line: 1 }, hasValidation: false, readsBody: 'absent', handler: 'apps/api/src/h.ts#<module>.<anonymous@1>' }],
      calls: [
        { from: '<module>.<anonymous@1>', to: 'load', kind: 'call', loc: { file: 'apps/api/src/h.ts', line: 2 } },
        { from: '<module>.<anonymous@1>', to: 'cached', kind: 'call', loc: { file: 'apps/api/src/h.ts', line: 2 } },
      ],
      performance: [
        blocking('apps/api/src/h.ts', 'load'),
        blocking('apps/api/src/boot.ts', 'start'),
        blocking('apps/api/src/once.ts', 'cached', { once: true }),
        blocking('apps/py/app.py', 'poll', { detail: 'time.sleep' }),
        // One file opened is not worth a word where nothing says a request waits for it
        blocking('apps/py/files.py', 'keep', { detail: 'open', onDisk: true }),
      ],
    });
    const analyzer = createDefaultAnalyzers().find((a) => a.id === 'performance') as RuleAnalyzer;
    const findings = (await analyzer.analyze(ctx(f))).filter((x) => x.metadata?.['rule_id'] === 'performance.blocking-work');
    expect(findings.map((x) => x.locations[0]!.file).sort()).toEqual(['apps/api/src/h.ts', 'apps/py/app.py']);
    expect(findings.find((x) => x.locations[0]!.file === 'apps/api/src/h.ts')!.description).toContain('GET /x reaches it: GET /x → load() → readFileSync().');
    expect(findings.find((x) => x.locations[0]!.file === 'apps/py/app.py')!.description).toContain('poll() is asynchronous: everything else on its event loop waits too.');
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

  it('describes a tangle of imports by a cycle that exists: every arrow is an import', async () => {
    const imp = (from: string, to: string, line: number) => ({
      file: from, specifier: `./${to}`, kind: 'relative' as const, resolved: to, typeOnly: false, dynamic: false, loc: { file: from, line, column: 1 },
    });
    // session → outbox → toast → session is a ring of three; calls hangs on it (toast → calls → session).
    // Listed by name the four read "calls, outbox, session, toast", and calls does not import outbox.
    const imports = [
      imp('session.ts', 'outbox.ts', 3), imp('outbox.ts', 'toast.ts', 5), imp('toast.ts', 'session.ts', 8),
      imp('toast.ts', 'calls.ts', 2), imp('calls.ts', 'session.ts', 4),
      // a ring of its own, apart from the tangle
      imp('x.ts', 'y.ts', 1), imp('y.ts', 'x.ts', 6),
    ];
    const f = facts({ files: ['calls.ts', 'outbox.ts', 'session.ts', 'toast.ts', 'x.ts', 'y.ts'].map((p) => file(p)), imports });
    const findings: Finding[] = [];
    for (const a of createDefaultAnalyzers()) findings.push(...(await a.analyze(ctx(f))));
    const cycles = findings.filter((x) => x.metadata?.['rule_id'] === 'architecture.import-cycle');
    const said = cycles.map((x) => x.description.split('\n')[0]);
    expect(said).toEqual([
      '4 modules reach each other through imports. The shortest cycle among them: outbox.ts → toast.ts → session.ts → outbox.ts.',
      '2 modules import each other in a cycle: x.ts → y.ts → x.ts.',
    ]);
    // the rule: each step of a path a finding walks is an import the project makes
    const made = new Set(imports.map((i) => `${i.file} → ${i.resolved}`));
    for (const sentence of said) {
      const walked = sentence.slice(sentence.lastIndexOf(': ') + 2, -1).split(' → ');
      walked.slice(1).forEach((to, i) => expect(made.has(`${walked[i]} → ${to}`), `${walked[i]} → ${to}`).toBe(true));
    }
    // and the evidence leads with those imports, then the module that hangs on the ring
    expect(cycles[0]!.locations.map((l) => `${l.file}:${l.start_line}`)).toEqual(['outbox.ts:5', 'toast.ts:8', 'session.ts:3', 'calls.ts:4']);
  });

  it('points at the evidence: the import that joins a cycle, the line that declares a dependency, the whole of a file', async () => {
    const imp = (from: string, to: string, line: number, extra: Record<string, unknown> = {}) => ({
      file: from, specifier: `./${to}`, kind: 'relative' as const, resolved: to, typeOnly: false, dynamic: false, loc: { file: from, line, column: 1 }, ...extra,
    });
    const pkg = (dir: string, dependencies: Record<string, string>, dependencyLines?: Record<string, number>) => ({
      manifest: `${dir}/package.json`, dir, name: dir, ecosystem: 'npm' as const, private: true, isWorkspaceRoot: false, lockfile: 'pnpm-lock.yaml',
      dependencies, devDependencies: {}, peerDependencies: {}, scripts: {}, ...(dependencyLines ? { dependencyLines } : {}),
    });
    const f = facts({
      files: [
        file('a.ts', 'source', 'web'), file('b.ts', 'source', 'web'), file('c.ts', 'source', 'web'),
        { ...file('big.ts', 'source', 'web'), lines: 1812 },
      ],
      imports: [
        // a.ts imports d.ts (outside the cycle) first, a type from c.ts (not a runtime edge), then b.ts on line 9
        imp('a.ts', 'd.ts', 2), imp('a.ts', 'c.ts', 3, { typeOnly: true }), imp('a.ts', 'b.ts', 9), imp('a.ts', 'b.ts', 14),
        imp('b.ts', 'c.ts', 4), imp('c.ts', 'a.ts', 7),
        { file: 'a.ts', specifier: 'zod', kind: 'package' as const, packageName: 'zod', typeOnly: false, dynamic: false, loc: { file: 'a.ts', line: 1, column: 1 } },
      ],
      packages: [
        pkg('web', { zod: '^3.23.0', lodash: '^4.17.21', 'left-pad': '^1.3.0' }, { zod: 12, lodash: 13, 'left-pad': 14 }),
        pkg('api', { zod: '^4.0.0', web: 'workspace:*' }), // written on one line: no declaration line known
      ],
    });
    const ix = new FactIndex(f);
    expect(cycleLocations(f, ix, ['a.ts', 'b.ts', 'c.ts'])).toEqual([
      { file: 'a.ts', line: 9, column: 1 }, { file: 'b.ts', line: 4, column: 1 }, { file: 'c.ts', line: 7, column: 1 },
    ]);

    const findings: Finding[] = [];
    for (const a of createDefaultAnalyzers()) findings.push(...(await a.analyze(ctx(f))));
    const of = (rule: string) => findings.filter((x) => x.metadata?.['rule_id'] === rule);
    const at = (x: Finding) => x.locations.map((l) => `${l.file}:${l.start_line}${l.end_line ? `-${l.end_line}` : ''}`);

    expect(at(of('architecture.import-cycle')[0]!)).toEqual(['a.ts:9', 'b.ts:4', 'c.ts:7']);
    // One location per unused dependency, on its line; the finding itself is the same one (keyed by the manifest)
    const unused = of('dependency.unused-runtime-dependency');
    expect(unused).toHaveLength(1);
    expect(at(unused[0]!)).toEqual(['web/package.json:13', 'web/package.json:14']);
    expect(unused[0]!.metadata?.['occurrences']).toBe(2);
    // Each manifest on the line where it declares the dependency, or its first line when that is not known
    expect(at(of('dependency.version-drift')[0]!).sort()).toEqual(['api/package.json:1', 'web/package.json:12']);
    // A finding about a whole file spans it, so its length is in the evidence
    expect(at(of('architecture.oversized-module')[0]!)).toEqual(['big.ts:1-1812']);
  });
});

describe('api.duplicate-route', () => {
  it('is a route registered twice on the same router, not the same path on two', async () => {
    const at = (router: string, line: number) => ({ id: `${line}`, method: 'GET', path: '/', framework: 'express', router, loc: { file: 'src/app.ts', line, column: 1 }, hasValidation: true, readsBody: 'absent' });
    const run = async (endpoints: unknown[]): Promise<Finding[]> => {
      const analyzer = createDefaultAnalyzers().find((a) => a.id === 'api-contract')!;
      return (await analyzer.analyze(ctx(facts({ files: [file('src/app.ts')], endpoints: endpoints as never })))).filter((x) => x.metadata?.['rule_id'] === 'api.duplicate-route');
    };
    expect(await run([at('users@2', 4), at('teams@3', 5)])).toEqual([]);
    const [twice] = await run([at('users@2', 4), at('teams@3', 5), at('users@2', 9)]);
    expect(twice!.locations.map((l) => l.start_line)).toEqual([4, 9]);
  });
});

describe('api.spec-drift', () => {
  it('does not count the files a site serves by a fixed name as undocumented API routes', async () => {
    const endpoint = (method: string, path: string, line: number) => ({
      id: `${method} ${path}`, method, path, framework: 'fastify' as const, loc: { file: 'src/app.ts', line, column: 1 }, handler: 'src/app.ts#h',
      hasValidation: true, hasAuth: true,
    });
    const f = facts({
      files: [file('src/app.ts')],
      endpoints: [
        endpoint('GET', '/v1/items', 10), endpoint('POST', '/v1/items', 20),
        endpoint('GET', '/robots.txt', 30), endpoint('GET', '/sitemap.xml', 31), endpoint('GET', '/sitemap-pages.xml', 32),
        endpoint('GET', '/.well-known/security.txt', 33), endpoint('GET', '/favicon.ico', 34), endpoint('GET', '/manifest.webmanifest', 35),
        endpoint('GET', '/metrics', 40),
      ] as never,
      apiSpecs: [{ path: 'openapi.json', format: 'openapi', operations: [{ method: 'GET', path: '/v1/items' }] }] as never,
    });
    const findings: Finding[] = [];
    for (const a of createDefaultAnalyzers()) findings.push(...(await a.analyze(ctx(f))));
    const drift = findings.find((x) => x.metadata?.['rule_id'] === 'api.spec-drift')!;
    // What an API client would look for and not find: the write route, and the metrics endpoint (a team's choice)
    expect((drift.metadata?.['data'] as { undocumented: string[] }).undocumented).toEqual(['POST /v1/items', 'GET /metrics']);
    expect(drift.locations.map((l) => `${l.file}:${l.start_line}`)).toEqual(['src/app.ts:20', 'src/app.ts:40', 'openapi.json:1']);
  });

  const route = (framework: string, method: string, path: string, line: number) => ({
    id: `${method} ${path}`, method, path, framework, loc: { file: 'src/app.ts', line, column: 1 }, handler: 'src/app.ts#h',
    hasValidation: true, readsBody: 'unknown',
  });
  const manifest = (dependencies: Record<string, string>) => ({
    manifest: 'package.json', dir: '', ecosystem: 'npm', private: true, dependencies, devDependencies: {}, peerDependencies: {}, scripts: {}, isWorkspaceRoot: false,
  });
  const driftOf = async (overrides: Partial<ProjectFacts>): Promise<Finding | undefined> => {
    const findings: Finding[] = [];
    for (const a of createDefaultAnalyzers()) findings.push(...(await a.analyze(ctx(facts({ files: [file('src/app.ts')], ...overrides })))));
    return findings.find((x) => x.metadata?.['rule_id'] === 'api.spec-drift');
  };

  it('compares a document only when it describes this code: one none of whose operations is a route here is another API', async () => {
    const endpoints = [route('express', 'GET', '/v1/items', 10), route('express', 'POST', '/v1/items', 20)] as never;
    // A client's description of a service it calls (its operations are none of these routes) says nothing about this API
    const theirs = { path: 'clients/payments.openapi.yaml', operations: [{ method: 'POST', path: '/charges' }, { method: 'GET', path: '/charges/{id}' }] };
    expect(await driftOf({ endpoints, apiSpecs: [theirs] as never })).toBeUndefined();
    // Beside this API's own description, it is left out: its operations are not counted as documented routes that are gone
    const ours = { path: 'openapi.yaml', operations: [{ method: 'GET', path: '/v1/items' }, { method: 'DELETE', path: '/v1/items/{id}' }] };
    const drift = (await driftOf({ endpoints, apiSpecs: [ours, theirs] as never }))!;
    expect(drift.metadata?.['data']).toEqual({ undocumented: ['POST /v1/items'], stale: ['DELETE /v1/items/{id}'] });
    expect(drift.description).toMatch(/^1 of 2 routes in code is missing from openapi\.yaml, and 1 operation documented in openapi\.yaml has no route\./);
    expect(drift.locations.map((l) => l.file)).toEqual(['src/app.ts', 'openapi.yaml']);
  });

  it('reads a document the framework builds from the routes as one copy to generate again, not a page per route', async () => {
    const spec = { path: 'api/openapi.json', operations: [{ method: 'GET', path: '/models' }, { method: 'GET', path: '/ollama_logs' }] };
    const fastapi = [route('fastapi', 'GET', '/v1/models', 10), route('fastapi', 'POST', '/v1/chat/completions', 20), route('fastapi', 'POST', '/v1/embeddings', 30)];
    const drift = (await driftOf({ endpoints: fastapi as never, apiSpecs: [spec] as never }))!;
    expect(drift.description).toMatch(/^FastAPI builds this API's description from its routes, and the copy checked in at api\/openapi\.json is out of date: 2 of 3 routes in code are missing from it, and 1 operation it documents has no route\. Generate it from the app again and check it in CI, or delete it if nothing reads it\./);
    // One file to generate again: the routes are listed in the data, not counted as places to write
    expect(drift.locations.map((l) => l.file)).toEqual(['api/openapi.json']);
    expect(drift.metadata?.['occurrences']).toBe(1);
    expect(drift.metadata?.['data']).toEqual({ undocumented: ['POST /v1/chat/completions', 'POST /v1/embeddings'], stale: ['GET /ollama_logs'] });

    // A framework that does not build it alone does when the package that builds it is a dependency (by its registry's name)
    const nest = fastapi.map((r) => ({ ...r, framework: 'nestjs' }));
    expect((await driftOf({ endpoints: nest as never, apiSpecs: [spec] as never }))!.locations).toHaveLength(3);
    const built = (await driftOf({ endpoints: nest as never, apiSpecs: [spec] as never, packages: [manifest({ '@nestjs/swagger': '^11.0.0' })] as never }))!;
    expect(built.description).toMatch(/^@nestjs\/swagger builds this API's description/);
    expect(built.locations).toHaveLength(1);
    const flask = fastapi.map((r) => ({ ...r, framework: 'flask' }));
    const python = { ...manifest({ Flask_Smorest: '>=0.44' }), manifest: 'pyproject.toml', ecosystem: 'pypi' };
    expect((await driftOf({ endpoints: flask as never, apiSpecs: [spec] as never, packages: [python] as never }))!.description).toMatch(/^flask-smorest builds/);
    // Routes of which any is described by hand keep a page per route
    const mixed = [...fastapi, route('express', 'GET', '/health', 40)];
    expect((await driftOf({ endpoints: mixed as never, apiSpecs: [spec] as never }))!.locations).toHaveLength(4);
  });

  it('compares the packages a document describes, not another service of the repository', async () => {
    const spec = { path: 'open-api/specs.json', operations: [{ method: 'GET', path: '/server/ping' }, { method: 'GET', path: '/albums' }] };
    const at = (r: ReturnType<typeof route>, file_: string) => ({ ...r, loc: { ...r.loc, file: file_ } });
    const api = [at(route('nestjs', 'GET', '/server/ping', 10), 'server/app.ts'), at(route('nestjs', 'GET', '/albums', 20), 'server/app.ts')];
    // `/ping` ends as an operation does, and the server has that operation's own route: this service is not the one described
    const model = [at(route('fastapi', 'GET', '/ping', 10), 'ml/main.py'), at(route('fastapi', 'POST', '/predict', 20), 'ml/main.py')];
    const repository = {
      files: [file('server/app.ts', 'source', 'server'), file('ml/main.py', 'source', 'ml')],
      packages: [{ ...manifest({ '@nestjs/swagger': '^12.0.0' }), manifest: 'server/package.json', dir: 'server' }, { ...manifest({}), manifest: 'ml/pyproject.toml', dir: 'ml', ecosystem: 'pypi' }] as never,
    };
    expect(await driftOf({ ...repository, endpoints: [...api, ...model] as never, apiSpecs: [spec] as never })).toBeUndefined();
    // What is missing of the service described is found, with what builds that service's description
    const added = at(route('nestjs', 'POST', '/albums', 30), 'server/app.ts');
    const drift = (await driftOf({ ...repository, endpoints: [...api, added, ...model] as never, apiSpecs: [spec] as never }))!;
    expect(drift.description).toMatch(/^@nestjs\/swagger builds this API's description from its routes, and the copy checked in at open-api\/specs\.json is out of date: 1 of 3 routes in code is missing from it\. /);
  });

  it('claims neither a route the code hides from the description nor one whose path does not say where it is', async () => {
    const spec = { path: 'openapi.json', operations: [{ method: 'GET', path: '/items' }, { method: 'PATCH', path: '/assets' }] };
    const hidden = { ...route('fastapi', 'GET', '/ui/login', 20), hidden: true };
    // `/` is a mounted router's own path: it may be the documented PATCH /assets, so neither is said to lack the other
    const endpoints = [route('fastapi', 'GET', '/items', 10), hidden, route('fastapi', 'PATCH', '/', 30)];
    expect(await driftOf({ endpoints: endpoints as never, apiSpecs: [spec] as never })).toBeUndefined();
    // One such route answers one operation at most
    const two = { ...spec, operations: [...spec.operations, { method: 'PATCH', path: '/users' }] };
    expect((await driftOf({ endpoints: endpoints as never, apiSpecs: [two] as never }))!.metadata?.['data']).toEqual({ undocumented: [], stale: ['PATCH /assets', 'PATCH /users'] });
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
    // What the rule detects is kept as the rule states it, whatever the project's decisions did to its confidence:
    // two analyses compare by it, and a decision is not a change of rule
    const [plain] = await reliability().analyze(ctx(f));
    expect(finding!.metadata?.['rule_basis']).toBe(plain!.metadata?.['rule_basis']);
    expect(String(finding!.metadata?.['rule_basis'])).not.toContain('calibrated');
    // The confidence says where it comes from: what the rule detects, then what its precision rests on
    const rule = allRules().find((r) => r.id === 'reliability.swallowed-error')!;
    expect(plain!.metadata?.['confidence_basis']).toBe(`${plain!.metadata?.['rule_basis']}; ${precisionBasis(rule)}`);
  });

  it('brings a rule\'s stated precision to what reviewers judged of its findings, and says which it is', () => {
    for (const rule of allRules()) {
      if (rule.judged) {
        // the author's estimate is kept beside it, and the precision is that estimate moved by the judged findings alone
        expect(rule.stated, rule.id).toBeGreaterThan(0);
        expect(rule.precision, rule.id).toBe(judgedPrecision(rule.stated!, rule.judged));
        expect(precisionBasis(rule), rule.id).toContain(`${rule.judged.true_positive} true, ${rule.judged.false_positive} false, ${rule.judged.debatable} debatable`);
      } else {
        expect(rule.stated, rule.id).toBeUndefined();
        expect(precisionBasis(rule), rule.id).toContain('the rule author\'s estimate');
      }
    }
    // findings judged false lower it, findings judged true raise it, and debatable ones pull it towards one half
    expect(judgedPrecision(0.9, { true_positive: 0, false_positive: 5, debatable: 0 })).toBe(0.6);
    expect(judgedPrecision(0.6, { true_positive: 10, false_positive: 0, debatable: 0 })).toBe(0.8);
    expect(judgedPrecision(0.9, { true_positive: 0, false_positive: 0, debatable: 10 })).toBe(0.7);
    expect(judgedPrecision(0.9, undefined)).toBe(0.9);
  });
});

describe('dependency.version-drift', () => {
  it('flags ranges that no single version satisfies, never ranges that share versions', async () => {
    const pkg = (dir: string, dependencies: Record<string, string>) => ({
      manifest: `${dir}/package.json`, dir, name: `@shop/${dir}`, ecosystem: 'npm' as const, private: true, isWorkspaceRoot: false, lockfile: 'pnpm-lock.yaml',
      dependencies, devDependencies: {}, peerDependencies: {}, scripts: {},
    });
    const f = facts({
      packages: [
        pkg('web', { zod: '^3.23.0', eslint: '^9', '@vitejs/plugin-react': '^4', '@shop/api': 'workspace:*' }),
        pkg('api', { zod: '^3.24.0', eslint: '^10.6.0', '@vitejs/plugin-react': '^4.7.0' }),
      ],
    });
    const findings: Finding[] = [];
    for (const a of createDefaultAnalyzers()) findings.push(...(await a.analyze(ctx(f))));
    const drift = findings.filter((x) => x.metadata?.['rule_id'] === 'dependency.version-drift');
    // zod ^3.23.0 and ^3.24.0 share 3.24.x, and plugin-react ^4 and ^4.7.0 share 4.7.x: one choice each, not drift
    expect(drift.map((d) => d.metadata?.['rule_key'])).toEqual(['eslint']);
    expect(drift[0]!.description).toContain('no version satisfies both');
    expect(drift[0]!.locations.map((l) => l.file).sort()).toEqual(['api/package.json', 'web/package.json']);
  });

  it('is of packages that end up in one program, and not of two installed or shipped apart', async () => {
    const pkg = (dir: string, dependencies: Record<string, string>, more: Partial<ProjectFacts['packages'][number]> = {}) => ({
      manifest: dir ? `${dir}/package.json` : 'package.json', dir, name: dir || 'root', ecosystem: 'npm' as const, private: true, isWorkspaceRoot: false, lockfile: 'pnpm-lock.yaml',
      dependencies, devDependencies: {}, peerDependencies: {}, scripts: {}, ...more,
    });
    const drift = (packages: ProjectFacts['packages']) => {
      const f = facts({ packages });
      return allRules().find((r) => r.id === 'dependency.version-drift')!.check(f, new FactIndex(f)).map((hit) => hit.locations.map((l) => l.file).sort());
    };
    const [docs, ui] = [pkg('docs', { icons: '^2' }), pkg('ui', { icons: '^1' })];
    // A site of documents and the product: one workspace, and nothing of either in the other
    expect(drift([docs, ui, pkg('app', { ui: 'workspace:*' })])).toEqual([]);
    // One program has both: it asks for the one that asks for the other, or a third asks for both
    expect(drift([docs, ui, pkg('app', { ui: '*', docs: '*' })])).toEqual([['docs/package.json', 'ui/package.json']]);
    expect(drift([pkg('app', { icons: '^2', kit: '*' }), pkg('kit', { ui: '*' }), ui, pkg('site', { icons: '^3' })])).toEqual([['app/package.json', 'ui/package.json']]);
    // The root of a workspace installs its tools for all of it, and for nothing with an install of its own
    const root = pkg('', { icons: '^3' }, { isWorkspaceRoot: true });
    expect(drift([root, ui])).toEqual([['package.json', 'ui/package.json']]);
    expect(drift([root, { ...ui, lockfile: 'ui/pnpm-lock.yaml' }])).toEqual([]);
  });

  it('says what holds a package on the older range, and leaves it as information: there is nothing to do yet', async () => {
    const plugin = { by: 'eslint-plugin-react@7.37.5', range: '^3 || ^4 || ^5 || ^6 || ^7 || ^8 || ^9.7' };
    const pkg = (dir: string, dependencies: Record<string, string>, peerConstraints?: Record<string, Array<{ by: string; range: string }>>) => ({
      manifest: `${dir}/package.json`, dir, name: dir, ecosystem: 'npm' as const, private: true, isWorkspaceRoot: false, lockfile: 'pnpm-lock.yaml',
      dependencies, devDependencies: {}, peerDependencies: {}, scripts: {}, ...(peerConstraints ? { peerConstraints } : {}),
    });
    const run = async (constraints?: Record<string, Array<{ by: string; range: string }>>) => {
      const findings: Finding[] = [];
      const f = facts({ packages: [pkg('web', { eslint: '^9' }, constraints), pkg('root', { eslint: '^10.6.0', web: '*' }, constraints)] });
      for (const a of createDefaultAnalyzers()) findings.push(...(await a.analyze(ctx(f))));
      return findings.filter((x) => x.metadata?.['rule_id'] === 'dependency.version-drift');
    };
    const blocked = await run({ eslint: [plugin, { by: 'typescript-eslint@8.62.0', range: '^8.57.0 || ^9.0.0 || ^10.0.0' }] });
    expect(blocked[0]!.severity).toBe('info');
    expect(blocked[0]!.description).toContain('It cannot be aligned on ^10.6.0 yet: eslint-plugin-react@7.37.5 accepts eslint ^3 || ^4 || ^5 || ^6 || ^7 || ^8 || ^9.7.');
    // Nothing holds it: drift to fix
    const free = await run({ eslint: [{ by: 'typescript-eslint@8.62.0', range: '^8.57.0 || ^9.0.0 || ^10.0.0' }] });
    expect(free[0]!.severity).toBe('low');
    expect(free[0]!.description).not.toContain('cannot be aligned');
  });
});

describe('what a manifest is to be told of its packages', () => {
  const check = (id: string, f: ProjectFacts) => allRules().find((r) => r.id === id)!.check(f, new FactIndex(f));
  const manifest = (dependencies: Record<string, string>) => ({
    manifest: 'web/package.json', dir: 'web', ecosystem: 'npm' as const, private: true, isWorkspaceRoot: false, lockfile: 'pnpm-lock.yaml', manager: 'pnpm' as const, dependencies, devDependencies: {}, peerDependencies: {}, scripts: {},
  });
  const imports = (...names: string[]) => names.map((packageName, i) => ({ file: 'web/a.ts', specifier: packageName, kind: 'package' as const, packageName, typeOnly: false, dynamic: false, loc: { file: 'web/a.ts', line: i + 1, column: 1 } }));
  const files = [{ ...file('web/a.ts'), packageDir: 'web' }];
  const locked = (name: string, version: string) => ({ ecosystem: 'npm' as const, name, version, lockfile: 'pnpm-lock.yaml' });

  it('declares what the lockfile installs, at the version it runs with, and never a name that is only imported', () => {
    const f = facts({ files, packages: [manifest({})], imports: imports('ms', 'debug', 'nobodys-yet'), lockedPackages: [locked('ms', '2.1.3'), locked('debug', '3.2.7'), locked('debug', '4.4.0')] });
    const [hit] = check('dependency.undeclared-import', f);
    expect(hit!.steps).toEqual([{ key: 'declare:web/package.json', says: 'Declare those the lockfile installs already in `web/package.json`, at the version that is installed today.', about: ['ms'], run: { command: 'pnpm add', with: ['ms@2.1.3'], dir: 'web' } }]);
    const none = facts({ files, packages: [manifest({})], imports: imports('nobodys-yet') });
    expect(check('dependency.undeclared-import', none)[0]!.steps).toEqual([]);
  });

  it('takes out what nothing imports, with one command', () => {
    const f = facts({ files, packages: [manifest({ ms: '^2', kleur: '^4', 'left-pad': '^1' })], imports: imports('ms') });
    expect(check('dependency.unused-runtime-dependency', f)[0]!.steps).toMatchObject([{ run: { command: 'pnpm remove', with: ['kleur', 'left-pad'], dir: 'web' } }]);
    // Without a lockfile nothing says which package manager it is
    const { manager: _manager, lockfile: _lockfile, ...unlocked } = manifest({ ms: '^2', kleur: '^4' });
    expect(check('dependency.unused-runtime-dependency', facts({ files, packages: [unlocked], imports: imports('ms') }))[0]).not.toHaveProperty('steps');
  });
});

describe('dependency.unused-runtime-dependency', () => {
  it('counts a dependency an imported package needs as a peer as used', async () => {
    const f = facts({
      files: [file('src/csv.ts')],
      packages: [{
        manifest: 'package.json', dir: '', ecosystem: 'npm', private: true, isWorkspaceRoot: false, lockfile: 'package-lock.json',
        dependencies: { langchain: '^0.1.0', 'd3-dsv': '^2.0.0', 'left-pad': '^1.0.0' }, devDependencies: {}, peerDependencies: {}, scripts: {},
        requiredAsPeerBy: { 'd3-dsv': ['langchain'] },
      }],
      imports: [{ file: 'src/csv.ts', specifier: 'langchain/document_loaders/fs/csv', kind: 'package', packageName: 'langchain', typeOnly: false, dynamic: false, loc: { file: 'src/csv.ts', line: 1, column: 1 } }],
    });
    const findings: Finding[] = [];
    for (const a of createDefaultAnalyzers()) findings.push(...(await a.analyze(ctx(f))));
    const unused = findings.filter((x) => x.metadata?.['rule_id'] === 'dependency.unused-runtime-dependency');
    expect(unused.map((u) => u.metadata?.['data'])).toEqual([{ packages: ['left-pad'] }]);
  });

  it('counts a package named otherwise than by an import as used, in the package that names it', async () => {
    const manifest = (dir: string) => ({
      manifest: `${dir}/package.json`, dir, ecosystem: 'npm' as const, private: true, isWorkspaceRoot: false, lockfile: 'package-lock.json',
      dependencies: { zod: '^4.0.0', 'tailwind-scrollbar': '^4.0.0' }, devDependencies: {}, peerDependencies: {}, scripts: {},
    });
    const uses = (path: string) => ({ file: path, specifier: 'zod', kind: 'package' as const, packageName: 'zod', typeOnly: false, dynamic: false, loc: { file: path, line: 1, column: 1 } });
    const f = facts({
      files: [{ ...file('web/a.ts'), packageDir: 'web' }, { ...file('web/main.css'), packageDir: 'web' }, { ...file('api/a.ts'), packageDir: 'api' }],
      packages: [manifest('web'), manifest('api')],
      imports: [uses('web/a.ts'), uses('api/a.ts')],
      packagesNamed: [{ file: 'web/main.css', name: 'tailwind-scrollbar' }],
    });
    const findings: Finding[] = [];
    for (const a of createDefaultAnalyzers()) findings.push(...(await a.analyze(ctx(f))));
    expect(findings.filter((x) => x.metadata?.['rule_id'] === 'dependency.unused-runtime-dependency').map((u) => u.locations[0]?.file)).toEqual(['api/package.json']);
  });
});

/**
 * A history whose commit list agrees with each file's counts, as the engine
 * reads it: every file gets commits of its own, its first `fixes` of them
 * read as fixes.
 */
type Counts = Omit<NonNullable<ProjectFacts['history']>['files'][string], 'changes'> & { /** When its commits were made: a month before the windows these tests end, unless said. */ at?: string };
function historyWith(
  window: NonNullable<ProjectFacts['history']>['window'],
  files: Record<string, Counts>,
  more: Partial<Omit<NonNullable<ProjectFacts['history']>, 'window' | 'files' | 'commits'>> = {},
): NonNullable<ProjectFacts['history']> {
  const commits: NonNullable<ProjectFacts['history']>['commits'] = [];
  const out: NonNullable<ProjectFacts['history']>['files'] = {};
  for (const [path, { at = '2025-12-01T00:00:00.000Z', ...counts }] of Object.entries(files)) {
    const changes = Array.from({ length: counts.commits }, (_, i) => {
      const fix = i < counts.fixes;
      commits.push({ id: String(commits.length).padStart(10, '0'), at, subject: fix ? `fix: ${path} breaks (${i + 1})` : `change ${path} (${i + 1})`, fix, files: 1 });
      return commits.length - 1;
    });
    out[path] = { ...counts, changes };
  }
  return { window, authors: 3, regularAuthors: 3, fixes: 0, uncommitted: [], coupling: [], ...more, commits, files: out };
}

/** Half a year before the windows these tests end: nothing recent. */
const LONG_AGO = '2025-07-01T00:00:00.000Z';

const historical = (f: Finding) => f.evidence.filter((e) => e.type === 'historical').map((e) => ({ description: e.description, ...(e.data as { file: string; commits: Array<{ id: string; subject: string; fix: boolean }>; total: number }) }));

describe('rules that read git history', () => {
  const window = { since: '2025-01-01T00:00:00.000Z', until: '2026-01-01T00:00:00.000Z', first: '2025-01-01T00:00:00.000Z', commits: 120, truncated: false };
  const fn = (path: string, name: string, complexity: number, lineCount: number, line = 10) => ({
    id: `${path}#${name}`, kind: 'function' as const, name, qualifiedName: `${path}#${name}`, loc: { file: path, line, column: 1 },
    exported: true, async: false, lineCount, complexity, parameterCount: 1,
  });
  const changed = (commits: number, added?: string, more: { fixes?: number; mainAuthorShare?: number; mainAuthorLastActive?: string; at?: string } = {}) =>
    ({ commits, authors: 2, automatedCommits: 0, mainAuthorShare: 0.6, mainAuthorLastActive: window.until, fixes: 0, lastChanged: window.until, ...(added ? { added } : {}), ...more });
  const run = async (f: ProjectFacts) => {
    const out: Finding[] = [];
    for (const a of createDefaultAnalyzers()) out.push(...(await a.analyze(ctx(f))));
    return (rule: string) => out.filter((x) => x.metadata?.['rule_id'] === rule);
  };

  it('finds hotspots: complex functions in the files that change most, not complex code nobody touches', async () => {
    const paths = ['src/chat.ts', 'src/quiet.ts', 'src/busy.ts', 'src/settled.ts', ...Array.from({ length: 30 }, (_, i) => `src/f${i}.ts`)]; // most files change rarely
    const of = await run(facts({
      files: paths.map((p) => file(p)),
      symbols: [fn('src/chat.ts', 'handleSend', 32, 200), fn('src/chat.ts', 'render', 28, 60, 300), fn('src/quiet.ts', 'legacy', 60, 400), fn('src/busy.ts', 'small', 3, 10), fn('src/settled.ts', 'once', 45, 150)],
      // settled.ts is complex and changed more than any, half a year ago and not since: it changed often, it does not
      history: historyWith(window, { 'src/chat.ts': changed(21), 'src/quiet.ts': changed(1), 'src/busy.ts': changed(30), 'src/settled.ts': changed(40, undefined, { at: LONG_AGO }), ...Object.fromEntries(paths.slice(4).map((p) => [p, changed(2)])) }, { authors: 6, regularAuthors: 4 }),
    }));
    const hotspots = of('architecture.hotspot');
    expect(hotspots.map((h) => h.locations[0]?.file)).toEqual(['src/chat.ts']); // quiet.ts is complex but unchanged, busy.ts changes but is simple
    expect(hotspots[0]!.severity).toBe('high');
    expect(hotspots[0]!.description).toContain('src/chat.ts changed in 21 commits in the year before the analyzed commit, 21 of them in the last 90 days, by 2 authors; handleSend has cognitive complexity 32 over 200 lines, and 1 other function in it is complex too.');
    // The commits it counted are its evidence: the newest listed, with how many there were
    const [history] = historical(hotspots[0]!);
    expect(history).toMatchObject({ file: 'src/chat.ts', total: 21, description: 'src/chat.ts: the latest 12 of the 21 commits that changed it in the year before the analyzed commit' });
    expect(history!.commits.map((c) => c.subject)).toEqual(Array.from({ length: 12 }, (_, i) => `change src/chat.ts (${i + 1})`));
  });

  it('says the same of a file after a commit elsewhere: its words change only when what it is about changes', async () => {
    const paths = ['src/chat.ts', ...Array.from({ length: 20 }, (_, i) => `src/f${i}.ts`)];
    const files = paths.map((p) => file(p));
    const symbols = [fn('src/chat.ts', 'handleSend', 32, 200)];
    const counts = { 'src/chat.ts': changed(21, undefined, { fixes: 6 }), ...Object.fromEntries(paths.slice(1).map((p) => [p, changed(2, undefined, { fixes: 1 })])) };
    const said = async (history: NonNullable<ProjectFacts['history']>) => {
      const of = await run(facts({ files, symbols, history }));
      return [...of('architecture.hotspot'), ...of('reliability.defect-prone-file')]
        .filter((f) => f.locations[0]?.file === 'src/chat.ts')
        .map((f) => [f.description, ...historical(f).map((h) => [h.description, h.commits])]);
    };
    const before = await said(historyWith(window, counts));
    // A day later, one more commit, to another file: the window has moved and the repository's count has grown
    const later = { ...window, since: '2025-01-02T00:00:00.000Z', until: '2026-01-02T00:00:00.000Z', commits: window.commits + 1 };
    const after = await said(historyWith(later, { ...counts, 'src/f0.ts': changed(3, undefined, { fixes: 1 }) }));
    expect(before).toHaveLength(2); // a hotspot and a file that keeps needing fixes
    expect(after).toEqual(before);
    // A window of another length says its length
    const short = (await run(facts({ files, symbols, history: historyWith({ ...window, since: '2025-10-03T00:00:00.000Z' }, counts) })))('architecture.hotspot');
    expect(short[0]!.description).toContain('changed in 21 commits in the 90 days before the analyzed commit');
  });

  it('says how far back a cut-short history reaches', async () => {
    const quiet = Array.from({ length: 20 }, (_, i) => `src/q${i}.ts`);
    const of = await run(facts({
      files: [file('src/chat.ts'), ...quiet.map((p) => file(p))],
      symbols: [fn('src/chat.ts', 'handleSend', 32, 200)],
      history: historyWith({ ...window, truncated: true, first: '2025-11-02T00:00:00.000Z', commits: 50 }, { 'src/chat.ts': changed(9), ...Object.fromEntries(quiet.map((p) => [p, changed(1)])) }),
    }));
    expect(of('architecture.hotspot')[0]!.description).toContain('changed in 9 commits since 2025-11-02 (the oldest commit the clone holds)');
  });

  it('says nothing about hotspots or coupling without history', async () => {
    const of = await run(facts({ files: [file('src/a.ts')], symbols: [fn('src/a.ts', 'big', 60, 400)] }));
    expect(of('architecture.hotspot')).toEqual([]);
    expect(of('architecture.change-coupling')).toEqual([]);
  });

  it('finds files in different directories that change together, not neighbours, tests or weak pairs', async () => {
    const of = await run(facts({
      files: [file('lib/limits.ts'), file('types/models.ts'), file('src/a.ts'), file('src/b.ts'), file('test/a.test.ts', 'test'), file('lib/x.ts'), file('types/y.ts'), file('lib/was.ts'), file('types/were.ts')],
      history: {
        ...historyWith(window, { 'lib/limits.ts': changed(20), 'types/models.ts': changed(20), 'lib/was.ts': changed(10, undefined, { at: LONG_AGO }) }),
        coupling: [
          { a: 'lib/limits.ts', b: 'types/models.ts', together: 17, degree: 0.85, shared: Array.from({ length: 17 }, (_, i) => i) },
          { a: 'lib/was.ts', b: 'types/were.ts', together: 10, degree: 0.9, shared: Array.from({ length: 10 }, (_, i) => 40 + i) }, // changed together half a year ago, and not since
          { a: 'src/a.ts', b: 'src/b.ts', together: 9, degree: 0.9, shared: [] }, // same directory: cohesion, not hidden coupling
          { a: 'src/a.ts', b: 'test/a.test.ts', together: 9, degree: 0.9, shared: [] }, // a test changes with its code
          { a: 'lib/x.ts', b: 'types/y.ts', together: 5, degree: 0.35, shared: [] }, // weak
          { a: 'lib/x.ts', b: 'src/a.ts', together: 8, degree: 0.8, shared: [] }, // src/a.ts imports lib/x.ts: the code says so
        ],
      },
      imports: [{ file: 'src/a.ts', specifier: '../lib/x', kind: 'relative', resolved: 'lib/x.ts', typeOnly: false, dynamic: false, loc: { file: 'src/a.ts', line: 1, column: 1 } }],
    }));
    const coupled = of('architecture.change-coupling');
    expect(coupled).toHaveLength(1);
    expect(coupled[0]!.description).toContain('lib/limits.ts and types/models.ts changed together in 17 commits in the year before the analyzed commit, 17 of them in the last 90 days, 85% of their changes, and neither imports the other directly.');
    expect(coupled[0]!.metadata?.['problems']).toBe(1);
    expect(coupled[0]!.metadata?.['verification']).toBe('lib/limits.ts and types/models.ts: the rule reads the commits of the 365 days before each analysis, so a fix shows in the commits that follow it: it stops reporting the pair once fewer than 50% of their changes in that window change both (85% now), once 90 days have passed without a commit that changes both, or one imports the other.');
    expect(historical(coupled[0]!)).toMatchObject([{ file: 'lib/limits.ts', total: 17, description: 'lib/limits.ts and types/models.ts: the latest 12 of the 17 commits that changed both in the year before the analyzed commit' }]);
  });

  it('flags a destructive migration only while it is new, when history can say', async () => {
    const migration = (path: string) => ({ path, tool: 'sql' as const, destructive: [{ statement: 'DROP TABLE old', line: 1 }] });
    const migrations = ['db/0001_old.sql', 'db/0009_recent.sql', 'db/0010_new.sql'].map(migration);
    const history = historyWith(window, { 'db/0009_recent.sql': changed(1, '2025-12-20T00:00:00.000Z') }, { uncommitted: ['db/0010_new.sql'] }); // 0001 is older than the window
    const flagged = async (h?: typeof history) => (await run(facts({ migrations, ...(h ? { history: h } : {}) })))('data.destructive-migration').map((f) => f.locations[0]?.file).sort();
    expect(await flagged(history)).toEqual(['db/0009_recent.sql', 'db/0010_new.sql']);
    // History narrows this rule, it does not make it: without the whole window, when a migration was added is not
    // known, so every destructive one is reported. A shallow checkout (what CI gives by default) must not hide them.
    expect(await flagged()).toEqual(['db/0001_old.sql', 'db/0009_recent.sql', 'db/0010_new.sql']);
    expect(await flagged({ ...history, window: { ...window, truncated: true } })).toEqual(['db/0001_old.sql', 'db/0009_recent.sql', 'db/0010_new.sql']);
  });
});

describe('request data reaching a sensitive sink', () => {
  const run = async (f: ProjectFacts) => {
    const out: Finding[] = [];
    for (const a of createDefaultAnalyzers()) out.push(...(await a.analyze(ctx(f))));
    return (rule: string) => out.filter((x) => x.metadata?.['rule_id'] === rule);
  };
  const at = (file: string, line: number) => ({ file, line, column: 1 });

  it('flags a server request to a URL the request chose, not one whose host is checked', async () => {
    const of = await run(facts({
      files: [file('app/api/tools/route.ts'), file('app/api/proxy/route.ts')],
      outbound: [
        { id: 'o1', api: 'fetch', timeout: 'present', handled: true, targetFromInput: true, loc: at('app/api/tools/route.ts', 12), enclosingSymbol: 'POST' },
        { id: 'o2', api: 'fetch', timeout: 'present', handled: true, targetFromInput: true, targetGuarded: true, loc: at('app/api/proxy/route.ts', 8) },
        { id: 'o3', api: 'fetch', timeout: 'present', handled: true, loc: at('app/api/proxy/route.ts', 20) },
      ],
    }));
    const ssrf = of('security.request-chooses-server-url');
    expect(ssrf.map((f) => f.locations.map((l) => `${l.file}:${l.start_line}`))).toEqual([['app/api/tools/route.ts:12']]);
    expect(ssrf[0]!.description).toContain('1 server-side request in app/api/tools/route.ts goes to a URL built from the request, with no check of its host (in POST).');
  });

  it('flags request data in a privileged query not tied to the signed-in user, critical without a sign-in check', async () => {
    const q = (line: number, fields: { inputDerived: boolean; signedIn: boolean; scopedToUser: boolean; ownershipChecked?: boolean }, file = 'app/api/files/route.ts') =>
      ({ kind: 'privileged_query' as const, dynamic: false, snippet: `admin.from('files') #${line}`, loc: at(file, line), ...fields });
    const of = await run(facts({
      files: [file('app/api/files/route.ts'), file('app/api/names/route.ts')],
      dangerous: [
        q(10, { inputDerived: true, signedIn: true, scopedToUser: false }),
        q(20, { inputDerived: true, signedIn: true, scopedToUser: true }), // tied to the signed-in user
        q(30, { inputDerived: false, signedIn: true, scopedToUser: false }), // nothing from the request
        q(40, { inputDerived: true, signedIn: true, scopedToUser: false, ownershipChecked: true }), // its function compares the row's owner with the user
        q(5, { inputDerived: true, signedIn: false, scopedToUser: false }, 'app/api/names/route.ts'),
      ],
    }));
    const found = of('security.privileged-query-from-request');
    expect(found.map((f) => [f.locations.map((l) => l.start_line), f.severity])).toEqual([[[10], 'high'], [[5], 'critical']]);
    expect(found[0]!.description).toContain('and nothing ties the rows to the signed-in user');
    expect(found[1]!.description).toContain('in code that checks no sign-in');
    // Places as severe as their finding do not say it again
    expect(found.flatMap((f) => f.locations.map((l) => l.severity))).toEqual([undefined, undefined]);
  });

  it('a finding is as severe as the worst of its places, and each says its own where they differ', async () => {
    const q = (line: number, signedIn: boolean) => ({ kind: 'privileged_query' as const, dynamic: false, snippet: `admin.from('files') #${line}`, loc: at('app/api/files/route.ts', line), inputDerived: true, signedIn, scopedToUser: false });
    const of = await run(facts({ files: [file('app/api/files/route.ts')], dangerous: [q(10, true), q(20, false), q(30, true)] }));
    const [found] = of('security.privileged-query-from-request');
    expect(found!.severity).toBe('critical');
    expect(found!.locations.map((l) => [l.start_line, l.severity])).toEqual([[10, 'high'], [20, 'critical'], [30, 'high']]);
  });
});

describe('what history says about defects, tests and people', () => {
  const window = { since: '2025-01-01T00:00:00.000Z', until: '2026-01-01T00:00:00.000Z', first: '2025-01-01T00:00:00.000Z', commits: 300, truncated: false };
  const fn = (path: string, name: string, complexity: number, lineCount: number) => ({
    id: `${path}#${name}`, kind: 'function' as const, name, qualifiedName: `${path}#${name}`, loc: { file: path, line: 10, column: 1 },
    exported: true, async: false, lineCount, complexity, parameterCount: 1,
  });
  const changed = (commits: number, more: { fixes?: number; authors?: number; automatedCommits?: number; mainAuthorShare?: number; mainAuthorLastActive?: string; at?: string } = {}) =>
    ({ commits, authors: 3, automatedCommits: 0, mainAuthorShare: 0.5, mainAuthorLastActive: window.until, fixes: 0, lastChanged: window.until, ...more });
  const quiet = Array.from({ length: 20 }, (_, i) => `src/q${i}.ts`);
  const imp = (from: string, to: string) => ({ file: from, specifier: `./${to}`, kind: 'relative' as const, resolved: to, typeOnly: false, dynamic: false, loc: { file: from, line: 1, column: 1 } });
  const run = async (f: ProjectFacts) => {
    const out: Finding[] = [];
    for (const a of createDefaultAnalyzers()) out.push(...(await a.analyze(ctx(f))));
    return (rule: string) => out.filter((x) => x.metadata?.['rule_id'] === rule);
  };

  it('finds the files fixes concentrate in, and says when no test reaches one', async () => {
    const of = await run(facts({
      files: [file('src/reply.ts'), file('src/router.ts'), file('src/util.ts'), file('test/router.test.ts', 'test'), ...quiet.map((p) => file(p))],
      // The test imports the router, which imports util: both are reached; reply is not
      imports: [imp('test/router.test.ts', 'src/router.ts'), imp('src/router.ts', 'src/util.ts')],
      history: historyWith(window, {
        'src/reply.ts': changed(24, { fixes: 15 }),
        'src/router.ts': changed(30, { fixes: 9 }),
        'src/util.ts': changed(12, { fixes: 2 }),
        // fixed more than any, half a year ago and not since: it needed fixes, it does not keep needing them
        'src/settled.ts': changed(22, { fixes: 20, at: LONG_AGO }),
        ...Object.fromEntries(quiet.map((p) => [p, changed(3, { fixes: 1 })])),
      }, { authors: 9, regularAuthors: 5, fixes: 80 }),
    }));
    const prone = of('reliability.defect-prone-file');
    expect(prone.map((f) => f.locations[0]?.file).sort()).toEqual(['src/reply.ts', 'src/router.ts']); // util's 2 fixes are ordinary
    expect(prone.find((f) => f.locations[0]?.file === 'src/reply.ts')!.description).toContain('src/reply.ts was changed by 15 fix commits among its 24 commits in the year before the analyzed commit, 15 of them in the last 90 days; no test reaches it through imports.');
    expect(prone.find((f) => f.locations[0]?.file === 'src/router.ts')!.description).toContain('src/router.ts was changed by 9 fix commits among its 30 commits in the year before the analyzed commit, 9 of them in the last 90 days.');
    expect(prone[0]!.metadata?.['data']).toMatchObject({ reached_by_tests: expect.any(Boolean) });
    // Its evidence is the commits the rule read as fixes, and only those: what a reader checks the finding against
    const [fixes] = historical(prone.find((f) => f.locations[0]?.file === 'src/router.ts')!);
    expect(fixes).toMatchObject({ file: 'src/router.ts', total: 9, description: 'src/router.ts: the 9 commits the rule read as fixes in the year before the analyzed commit' });
    expect(fixes!.commits).toHaveLength(9);
    expect(fixes!.commits.every((c) => c.fix && c.subject.startsWith('fix: src/router.ts'))).toBe(true);
    // Fix commits leave only with time: the plan says when, not "re-run the analysis"
    const leaves = new Date(Date.parse(fixes!.commits[0]!.at) + 90 * 86_400_000).toISOString().slice(0, 10);
    expect(prone.find((f) => f.locations[0]?.file === 'src/router.ts')!.metadata?.['verification']).toBe(
      `src/router.ts: the rule reads the fix commits of the 365 days before each analysis, so a guard on their cause shows as no new fix commits, not at the next analysis: it stops reporting the file once they come at less than half the pace they had, with no new one by ${leaves} at the latest.`,
    );
    expect(historical(prone.find((f) => f.locations[0]?.file === 'src/reply.ts')!)[0]).toMatchObject({ total: 15, description: 'src/reply.ts: the latest 12 of the 15 commits the rule read as fixes in the year before the analyzed commit' });
  });

  it.each([
    // [fixes in the year, of them in its last 90 days, whether they go on]: the year's own pace makes a quarter of them recent
    ['often, and as often lately', 20, 5, true],
    ['often, and half as often lately', 20, 3, true],
    ['often, and seldom lately', 20, 2, false],
    ['often, and once lately', 10, 1, false],
    ['now and then in a slow project, and still so', 8, 1, true],
    ['often, and not lately', 20, 0, false],
  ])('takes a habit to go on by its own pace: fixed %s', async (_said, fixes, lately, goesOn) => {
    const path = 'src/reply.ts';
    const history = historyWith(window, { [path]: changed(24, { fixes }), ...Object.fromEntries(quiet.map((p) => [p, changed(3, { fixes: 1 })])) }, { fixes: 80 });
    // The first `fixes` commits of the fixture are its fixes, the first `lately` of them recent
    history.files[path]!.changes.forEach((at, i) => { if (i >= lately) history.commits[at] = { ...history.commits[at]!, at: LONG_AGO }; });
    const of = await run(facts({ files: [file(path), ...quiet.map((p) => file(p))], history }));
    const found = of('reliability.defect-prone-file').filter((f) => f.locations[0]?.file === path);
    expect(found.map((f) => f.description.includes(`changed by ${fixes} fix commits among its 24 commits in the year before the analyzed commit, ${lately} of them in the last 90 days`))).toEqual(goesOn ? [true] : []);
  });

  it('takes a history shorter than the days called recent for recent as a whole', async () => {
    const short = { since: '2025-01-01T00:00:00.000Z', until: '2026-01-01T00:00:00.000Z', first: '2025-11-20T00:00:00.000Z', commits: 60, truncated: true };
    const history = historyWith(short, { 'src/reply.ts': changed(24, { fixes: 9 }), ...Object.fromEntries(quiet.map((p) => [p, changed(3, { fixes: 1 })])) }, { fixes: 30 });
    const of = await run(facts({ files: [file('src/reply.ts'), ...quiet.map((p) => file(p))], history }));
    expect(of('reliability.defect-prone-file').map((f) => f.locations[0]?.file)).toEqual(['src/reply.ts']);
  });

  it('lists a mass edit whose subject says "fix" as a change, never as a fix: the mark on a line means what the count means', async () => {
    const history = historyWith(window, { 'src/chat.ts': changed(21, { fixes: 5, authors: 5 }), ...Object.fromEntries(quiet.map((p) => [p, changed(2)])) }, { authors: 6, regularAuthors: 4, fixes: 30 });
    // The newest commit of src/chat.ts: "fix: lint everywhere", over more files than a commit says anything about
    const newest = history.files['src/chat.ts']!.changes[0]!;
    history.commits[newest] = { ...history.commits[newest]!, subject: 'fix: lint everywhere', fix: true, files: HISTORY_DEFAULTS.maxChangeset + 1 };
    const of = await run(facts({ files: [file('src/chat.ts'), ...quiet.map((p) => file(p))], symbols: [fn('src/chat.ts', 'handleSend', 32, 200)], history }));
    const [listed] = historical(of('architecture.hotspot')[0]!);
    expect(listed!.commits[0]).toMatchObject({ subject: 'fix: lint everywhere', fix: false });
    expect(listed!.commits.filter((c) => c.fix)).toHaveLength(4); // the fixes among the 12 listed (the fixture's first 5 commits, less the mass edit)
    // The same commit under the limit is a fix of the file
    history.commits[newest] = { ...history.commits[newest]!, files: HISTORY_DEFAULTS.maxChangeset };
    const again = await run(facts({ files: [file('src/chat.ts'), ...quiet.map((p) => file(p))], symbols: [fn('src/chat.ts', 'handleSend', 32, 200)], history }));
    expect(historical(again('architecture.hotspot')[0]!)[0]!.commits[0]).toMatchObject({ subject: 'fix: lint everywhere', fix: true });
  });

  it('says of a hotspot how many of its changes were fixes and whether a test reaches it', async () => {
    const of = await run(facts({
      files: [file('src/chat.ts'), file('src/api.ts'), file('test/api.test.ts', 'test'), ...quiet.map((p) => file(p))],
      symbols: [fn('src/chat.ts', 'handleSend', 32, 200), fn('src/api.ts', 'route', 40, 120)],
      imports: [imp('test/api.test.ts', 'src/api.ts')],
      history: historyWith(window, { 'src/chat.ts': changed(21, { fixes: 5, authors: 5 }), 'src/api.ts': changed(18, { fixes: 1, authors: 2 }), ...Object.fromEntries(quiet.map((p) => [p, changed(2)])) }, { authors: 6, regularAuthors: 4, fixes: 30 }),
    }));
    const text = (path: string) => of('architecture.hotspot').find((f) => f.locations[0]?.file === path)!.description;
    expect(text('src/chat.ts')).toContain('src/chat.ts changed in 21 commits in the year before the analyzed commit, 21 of them in the last 90 days and 5 of them fixes, by 5 authors; handleSend has cognitive complexity 32 over 200 lines; no test reaches it through imports.');
    expect(text('src/api.ts')).toContain('src/api.ts changed in 18 commits in the year before the analyzed commit, 18 of them in the last 90 days and 1 of them a fix, by 2 authors; route has cognitive complexity 40 over 120 lines.');
  });

  it('says who made a hotspot\'s changes: people, automated accounts, or both', async () => {
    const of = await run(facts({
      files: [file('src/chat.ts'), file('src/api.ts'), ...quiet.map((p) => file(p))],
      symbols: [fn('src/chat.ts', 'handleSend', 32, 200), fn('src/api.ts', 'route', 40, 120)],
      history: historyWith(window, {
        // an agent made every change to one, and most of the changes to the other
        'src/chat.ts': changed(21, { authors: 0, automatedCommits: 21, mainAuthorShare: 0 }),
        'src/api.ts': changed(18, { authors: 1, automatedCommits: 15, mainAuthorShare: 1 }),
        ...Object.fromEntries(quiet.map((p) => [p, changed(2)])),
      }, { authors: 1, regularAuthors: 0, fixes: 0 }),
    }));
    const text = (path: string) => of('architecture.hotspot').find((f) => f.locations[0]?.file === path)!.description;
    expect(text('src/chat.ts')).toContain('src/chat.ts changed in 21 commits in the year before the analyzed commit, 21 of them in the last 90 days, all made by automated accounts; handleSend');
    expect(text('src/api.ts')).toContain('src/api.ts changed in 18 commits in the year before the analyzed commit, 18 of them in the last 90 days, by 1 author and, for 15 of them, automated accounts; route');
    // and where only an agent works, nothing is "code only one person changes"
    expect(of('architecture.knowledge-concentration')).toEqual([]);
  });

  it('finds code only one person changes, in a team, and says when that person has gone quiet', async () => {
    const history = (regularAuthors: number) => historyWith(window, {
      'src/billing.ts': changed(20, { authors: 2, mainAuthorShare: 0.95, mainAuthorLastActive: '2025-08-01T00:00:00.000Z' }), // gone five months; holds a complex function
      'src/search.ts': changed(22, { authors: 1, mainAuthorShare: 1 }), // still here; among the most changed
      'src/shared.ts': changed(25, { authors: 6, mainAuthorShare: 0.4 }), // many hands
      'src/small.ts': changed(4, { authors: 1, mainAuthorShare: 1 }), // too little history to say
      'src/rare.ts': changed(11, { authors: 1, mainAuthorShare: 1 }), // one person's, but neither changed often nor complex: it can wait
      ...Object.fromEntries(quiet.map((p) => [p, changed(2)])),
    }, { authors: 12, regularAuthors, fixes: 10 });
    const files = ['src/billing.ts', 'src/search.ts', 'src/shared.ts', 'src/small.ts', 'src/rare.ts', ...quiet].map((p) => file(p));
    const symbols = [fn('src/billing.ts', 'charge', 30, 80)];
    const team = (await run(facts({ files, symbols, history: history(4) })))('architecture.knowledge-concentration');
    expect(team.map((f) => [f.locations[0]?.file, f.severity]).sort()).toEqual([['src/billing.ts', 'medium'], ['src/search.ts', 'low']]);
    expect(team.find((f) => f.severity === 'medium')!.description).toContain('src/billing.ts: one author made 95% of its 20 changes in the year before the analyzed commit, and last committed to the repository on 2025-08-01.');
    expect(team.find((f) => f.severity === 'low')!.description).toContain('src/search.ts: one author made 100% of its 22 changes in the year before the analyzed commit.');
    expect(team.find((f) => f.severity === 'medium')!.metadata?.['verification']).toBe('src/billing.ts: the rule reads the commits of the 365 days before each analysis, so a fix shows as other people\'s changes to it: it stops reporting the file once one author has made less than 90% of its changes in that window (95% now).');
    // One maintainer with drive-by contributors is not a team: concentration is its normal state
    expect((await run(facts({ files, symbols, history: history(1) })))('architecture.knowledge-concentration')).toEqual([]);
    // A history cut short cannot say who made a file's changes
    expect((await run(facts({ files, symbols, history: { ...history(4), window: { ...window, truncated: true } } })))('architecture.knowledge-concentration')).toEqual([]);
  });
});

describe('exported code nothing uses', () => {
  const RULE = 'architecture.unused-export';
  const loc = (f: string, line = 1) => ({ file: f, line, column: 1 });
  const exp = (f: string, name: string, kind: 'function' | 'class' | 'value' | 'type' = 'function', usedLocally = false, line = 1) => ({ file: f, name, kind, loc: loc(f, line), usedLocally });
  /** `from` imports `names` from the module `to` (a re-export when `reexport` says under which names). */
  const use = (from: string, to: string, names: string[], reexport?: Record<string, string>) =>
    ({ file: from, specifier: './x', kind: 'relative' as const, resolved: to, typeOnly: false, dynamic: false, names, loc: loc(from), ...(reexport ? { reexport } : {}) });
  const workspace = (from: string, packageName: string, names: string[], specifier = packageName) =>
    ({ file: from, specifier, kind: 'workspace' as const, packageName, typeOnly: false, dynamic: false, names, loc: loc(from) });
  const pkg = (dir: string, name: string, more: Partial<ProjectFacts['packages'][number]> = {}) => ({
    manifest: `${dir}/package.json`, dir, ecosystem: 'npm' as const, name, private: true, dependencies: {}, devDependencies: {}, peerDependencies: {}, scripts: {}, isWorkspaceRoot: false, ...more,
  });
  const found = async (f: Partial<ProjectFacts>): Promise<Finding[]> => {
    const all = await Promise.all(createDefaultAnalyzers().map((a) => a.analyze(ctx(facts(f)))));
    return all.flat().filter((x) => x.tags[0] === RULE);
  };

  it('says nothing of a file a file-based router loads: every file of its directory is a route, in the package that depends on the router', async () => {
    // Found on a product built on Expo Router: 74 of its routes were reported, each for the default export the router renders
    const files = [file('apps/app/src/app/_layout.tsx', 'source', 'apps/app'), file('apps/app/src/app/(app)/m/[code].tsx', 'source', 'apps/app'), file('apps/app/src/lib/util.ts', 'source', 'apps/app'),
      file('apps/site/src/app/widget.tsx', 'source', 'apps/site'), file('apps/site/src/main.ts', 'source', 'apps/site')];
    const exports = [exp('apps/app/src/app/_layout.tsx', 'default'), exp('apps/app/src/app/_layout.tsx', 'unstable_settings', 'value'), exp('apps/app/src/app/(app)/m/[code].tsx', 'default'),
      exp('apps/app/src/lib/util.ts', 'used'), exp('apps/app/src/lib/util.ts', 'unused'),
      exp('apps/site/src/app/widget.tsx', 'Widget'), exp('apps/site/src/app/widget.tsx', 'Unused'), exp('apps/site/src/main.ts', 'start')];
    const hits = await found({
      files, exports,
      packages: [pkg('apps/app', '@x/app', { dependencies: { 'expo-router': '~57.0.0' } }), pkg('apps/site', '@x/site', { entries: { '.': 'apps/site/src/main.ts' } })],
      imports: [use('apps/app/src/app/_layout.tsx', 'apps/app/src/lib/util.ts', ['used']), use('apps/site/src/main.ts', 'apps/site/src/app/widget.tsx', ['Widget'])],
    });
    // The router's files are silent; the rule still works beside them, and a directory called app/ means nothing without the router
    expect(hits.map((h) => h.locations[0]!.file).sort()).toEqual(['apps/app/src/lib/util.ts', 'apps/site/src/app/widget.tsx']);
  });

  it('takes one thing exported under two names as one thing: used under either, it is used', async () => {
    // Found on a repository the rules had never run on: `export function AppSidebar` beside `export default AppSidebar`, imported as the default
    const files = [file('src/main.ts'), file('src/nav.tsx'), file('src/other.tsx')];
    const exports = [exp('src/main.ts', 'start'),
      { ...exp('src/nav.tsx', 'AppSidebar'), local: 'AppSidebar' }, { ...exp('src/nav.tsx', 'default'), local: 'AppSidebar' }, { ...exp('src/nav.tsx', 'Unrelated'), local: 'Unrelated' },
      // two anonymous exports share no name of their own: each stands for itself
      exp('src/other.tsx', 'default'), exp('src/other.tsx', 'alsoUnused')];
    const hits = await found({
      files, exports, packages: [pkg('', 'app', { entries: { '.': 'src/main.ts' } })],
      imports: [use('src/main.ts', 'src/nav.tsx', ['default']), use('src/main.ts', 'src/other.tsx', ['default'])],
    });
    const said = Object.fromEntries(hits.map((h) => [h.locations[0]!.file, h.description.split('. ')[0]]));
    expect(Object.keys(said).sort()).toEqual(['src/nav.tsx', 'src/other.tsx']);
    expect(said['src/nav.tsx']).toContain('Unrelated');
    expect(said['src/nav.tsx']).not.toContain('AppSidebar');
    expect(said['src/other.tsx']).toContain('alsoUnused');
  });

  it('takes the variants of a module written per platform as one module: whoever imports it uses each of them', async () => {
    // Found on the same product: 43 files such as player.web.tsx and player.native.tsx, imported as './player'
    const files = [file('src/main.ts'), file('src/player.web.tsx'), file('src/player.native.tsx'), file('src/only.ios.ts'), file('src/only.android.ts'), file('src/lonely.web.ts')];
    const exports = [exp('src/main.ts', 'start'), exp('src/player.web.tsx', 'Player'), exp('src/player.web.tsx', 'Extra'), exp('src/player.native.tsx', 'Player'),
      exp('src/only.ios.ts', 'haptics'), exp('src/only.android.ts', 'haptics'), exp('src/lonely.web.ts', 'nobody')];
    const hits = await found({
      files, exports, packages: [pkg('', 'app', { entries: { '.': 'src/main.ts' } })],
      // The resolver gives the first variant; the others are imported with it
      imports: [use('src/main.ts', 'src/player.web.tsx', ['Player']), use('src/main.ts', 'src/only.ios.ts', ['haptics'])],
    });
    const said = hits.map((h) => `${h.locations[0]!.file}: ${h.description.split('. ')[0]}`).sort();
    expect(said).toHaveLength(2);
    // An export only one variant has, which nothing takes, is still said; so is a variant of a module nothing imports
    expect(said[0]).toContain('src/lonely.web.ts');
    expect(said[1]).toContain('`Extra` is exported from src/player.web.tsx');
  });

  it('reports a function or class a module exports that no product code uses, in a module that is in use, and says when only tests use it', async () => {
    const hits = await found({
      files: [file('src/app.ts'), file('src/util.ts'), file('test/util.test.ts', 'test'), file('test/more.test.ts', 'test')],
      exports: [exp('src/util.ts', 'parse'), exp('src/util.ts', 'retry', 'function', false, 12), exp('src/util.ts', 'Cache', 'class', false, 30), exp('src/util.ts', 'format', 'function', false, 50)],
      imports: [use('src/app.ts', 'src/util.ts', ['parse']), use('test/util.test.ts', 'src/util.ts', ['retry', 'Cache']), use('test/more.test.ts', 'src/util.ts', ['retry'])],
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]!.description).toContain('`retry`, `Cache` and `format` are exported from src/util.ts, and no product code uses them: only 2 test files do.');
    expect(hits[0]!.locations.map((l) => l.start_line)).toEqual([12, 30, 50]);
    expect(hits[0]!.severity).toBe('low');
    expect(hits[0]!.metadata?.['data']).toEqual({ exports: [
      { name: 'retry', kind: 'function', tests: ['test/more.test.ts', 'test/util.test.ts'] },
      { name: 'Cache', kind: 'class', tests: ['test/util.test.ts'] },
      { name: 'format', kind: 'function', tests: [] },
    ] });
    // A default export is named as what it is
    const byDefault = await found({ files: [file('src/app.ts'), file('src/util.ts')], exports: [exp('src/util.ts', 'parse'), exp('src/util.ts', 'default', 'class')], imports: [use('src/app.ts', 'src/util.ts', ['parse'])] });
    expect(byDefault[0]!.description).toContain('The default export is exported from src/util.ts, and no product code uses it.');
    // One export, no test: said plainly
    const one = await found({ files: [file('src/app.ts'), file('src/util.ts')], exports: [exp('src/util.ts', 'parse'), exp('src/util.ts', 'retry')], imports: [use('src/app.ts', 'src/util.ts', ['parse'])] });
    expect(one[0]!.description).toContain('`retry` is exported from src/util.ts, and no product code uses it.');
  });

  it('follows a name through re-exports to the module that declares it: by name, under another name, by star, as a namespace', async () => {
    const files = [file('src/app.ts'), file('src/index.ts'), file('src/a.ts'), file('src/b.ts'), file('src/c.ts'), file('src/d.ts')];
    const exports = [exp('src/a.ts', 'one'), exp('src/a.ts', 'unusedA'), exp('src/b.ts', 'two'), exp('src/b.ts', 'unusedB'), exp('src/c.ts', 'three'), exp('src/c.ts', 'alsoUsed'), exp('src/d.ts', 'four'), exp('src/d.ts', 'five')];
    const barrel = [
      use('src/index.ts', 'src/a.ts', ['one', 'unusedA'], { one: 'one', unusedA: 'unusedA' }), // export { one, unusedA } from './a'
      use('src/index.ts', 'src/b.ts', ['two'], { deux: 'two' }),                                // export { two as deux } from './b'
      use('src/index.ts', 'src/c.ts', ['*'], { '*': '*' }),                                     // export * from './c'
      use('src/index.ts', 'src/d.ts', ['*'], { tools: '*' }),                                   // export * as tools from './d'
    ];
    const hits = await found({ files, exports, imports: [...barrel, use('src/app.ts', 'src/index.ts', ['one', 'deux', 'three', 'alsoUsed', 'tools'])] });
    // unusedA is passed on by the barrel and taken by nobody; unusedB is not even passed on; all of d is used through the namespace
    expect(hits.map((h) => h.description.split('\n')[0])).toEqual([
      '`unusedA` is exported from src/a.ts, and no product code uses it.',
      '`unusedB` is exported from src/b.ts, and no product code uses it.',
    ]);
    // Taking the barrel whole uses everything it passes on
    const whole = await found({ files, exports, imports: [...barrel, use('src/app.ts', 'src/index.ts', ['*'])] });
    expect(whole.map((h) => h.locations[0]?.file)).toEqual(['src/b.ts']);
  });

  it('follows a workspace package\'s name to the source its manifest exposes; a published package\'s exports are in use', async () => {
    const files = [file('apps/web/src/main.ts', 'source', 'apps/web'), file('packages/lib/src/index.ts', 'source', 'packages/lib'), file('packages/lib/src/runner.ts', 'source', 'packages/lib'), file('packages/lib/src/__tests__/runner.test.ts', 'test', 'packages/lib')];
    const exports = [exp('packages/lib/src/runner.ts', 'Runner', 'class'), exp('packages/lib/src/runner.ts', 'Registry', 'class')];
    const imports = [
      use('packages/lib/src/index.ts', 'packages/lib/src/runner.ts', ['Runner', 'Registry'], { Runner: 'Runner', Registry: 'Registry' }),
      workspace('apps/web/src/main.ts', '@acme/lib', ['Registry']),
      use('packages/lib/src/__tests__/runner.test.ts', 'packages/lib/src/runner.ts', ['Runner']),
    ];
    const lib = (more: Partial<ProjectFacts['packages'][number]> = {}) => pkg('packages/lib', '@acme/lib', { entries: { '.': 'packages/lib/src/index.ts' }, ...more });
    // A private package: only what the workspace imports from it is used
    const hits = await found({ files, exports, imports, packages: [lib(), pkg('apps/web', 'web')] });
    expect(hits.map((h) => h.description.split('\n')[0])).toEqual(['`Runner` is exported from packages/lib/src/runner.ts, and no product code uses it: only 1 test file does.']);
    // The same package published: what its entry exports is for whoever installs it
    expect(await found({ files, exports, imports, packages: [lib({ private: false }), pkg('apps/web', 'web')] })).toEqual([]);
    // Imported under a path the manifest does not explain: anything in the package may be what is meant
    const deep = [...imports.slice(0, 1), workspace('apps/web/src/main.ts', '@acme/lib', ['x'], '@acme/lib/internal/x'), imports[2]!];
    expect(await found({ files, exports, imports: deep, packages: [lib(), pkg('apps/web', 'web')] })).toEqual([]);
    // A command the package runs uses its own file
    const cli = await found({
      files: [...files, file('packages/lib/src/bin.ts', 'source', 'packages/lib')], exports: [...exports, exp('packages/lib/src/bin.ts', 'main')],
      imports: [...imports, use('packages/lib/src/index.ts', 'packages/lib/src/bin.ts', ['main'], { main: 'main' })],
      packages: [lib({ bins: ['packages/lib/src/bin.ts'] }), pkg('apps/web', 'web')],
    });
    expect(cli.flatMap((h) => h.locations.map((l) => l.file))).toEqual(['packages/lib/src/runner.ts']);
  });

  it('says nothing where it cannot know', async () => {
    const base = { files: [file('src/app.ts'), file('src/util.ts')], imports: [use('src/app.ts', 'src/util.ts', ['parse'])] };
    const silent = async (f: Partial<ProjectFacts>, why: string) => expect(await found(f), why).toEqual([]);
    // the module's own code uses it
    await silent({ ...base, exports: [exp('src/util.ts', 'parse'), exp('src/util.ts', 'helper', 'function', true)] }, 'used locally');
    // a type costs nothing at run time; a constant is not code
    await silent({ ...base, exports: [exp('src/util.ts', 'parse'), exp('src/util.ts', 'Shape', 'type'), exp('src/util.ts', 'LIMIT', 'value')] }, 'types and values');
    // the module is taken whole (a namespace import, require, a dynamic import)
    await silent({ files: base.files, imports: [use('src/app.ts', 'src/util.ts', ['*'])], exports: [exp('src/util.ts', 'parse'), exp('src/util.ts', 'other')] }, 'taken whole');
    // files a framework reads by the names they export, even when something imports them
    for (const page of ['src/app/projects/[id]/page.tsx', 'app/api/items/route.ts', 'pages/index.tsx', 'src/routes/items.ts', 'src/proxy.ts', 'vitest.config.ts', 'src/Button.stories.tsx', 'db/migrations/0001_init.ts']) {
      await silent({ files: [file('src/app.ts'), file(page)], imports: [use('src/app.ts', page, ['x'])], exports: [exp(page, 'x'), exp(page, 'generateMetadata')] }, page);
    }
    // not product code
    await silent({ files: [file('src/app.ts'), file('test/helpers.ts', 'test')], imports: [use('src/app.ts', 'test/helpers.ts', ['a'])], exports: [exp('test/helpers.ts', 'a'), exp('test/helpers.ts', 'b')] }, 'a test file');
    // a package whose imports are not all written where they are read: MDX or Marko files, or a tool that imports names by itself
    const web = { files: [file('web/src/app.ts', 'source', 'web'), file('web/src/util.ts', 'source', 'web')], imports: [use('web/src/app.ts', 'web/src/util.ts', ['parse'])], exports: [exp('web/src/util.ts', 'parse'), exp('web/src/util.ts', 'other')] };
    await silent({ ...web, files: [...web.files, { ...file('web/src/intro.mdx', 'source', 'web'), language: 'other' as never }], packages: [pkg('web', 'web')] }, 'MDX files');
    await silent({ ...web, packages: [pkg('web', 'web', { dependencies: { nuxt: '4.0.0' } })] }, 'Nuxt imports names by itself');
    await silent({ ...web, packages: [pkg('web', 'web', { devDependencies: { 'unplugin-auto-import': '20.0.0' } })] }, 'unplugin-auto-import');
    // a published package that does not say what it exposes: every file of it can be imported from outside
    await silent({
      files: [file('lib/src/app.ts', 'source', 'lib'), file('lib/src/util.ts', 'source', 'lib')], imports: [use('lib/src/app.ts', 'lib/src/util.ts', ['parse'])],
      exports: [exp('lib/src/util.ts', 'parse'), exp('lib/src/util.ts', 'other')], packages: [pkg('lib', 'lib', { private: false })],
    }, 'published, no entries');
  });

  it('counts what a component imports, and says what it could not know of', async () => {
    const component = { ...file('web/src/App.vue', 'source', 'web'), language: 'vue' as const, codeLines: [{ first: 1, last: 4, side: 'client' as const }] };
    const files = [file('web/src/main.ts', 'source', 'web'), file('web/src/util.ts', 'source', 'web'), component];
    const exports = [exp('web/src/util.ts', 'parse'), exp('web/src/util.ts', 'other')];
    const imports = [use('web/src/main.ts', 'web/src/App.vue', ['default']), use('web/src/App.vue', 'web/src/util.ts', ['parse'])];
    // What the component takes is in use; what nothing takes is not, in a package that holds components
    expect((await found({ files, imports, exports, packages: [pkg('web', 'web')] })).map((h) => h.description.split('\n')[0])).toEqual([
      '`other` is exported from web/src/util.ts, and no product code uses it.',
    ]);
    // Where a tool imports names by itself, the rule names the files it could not judge
    const nuxt = facts({ files, imports, exports, packages: [pkg('web', 'web', { dependencies: { nuxt: '4.0.0' } })] });
    const rule = allRules().find((r) => r.id === RULE)!;
    expect(rule.notAssessed?.(nuxt, new FactIndex(nuxt))).toEqual({
      files: ['web/src/main.ts', 'web/src/util.ts'],
      reason: 'their package is built with a tool that imports names by itself (Nuxt, unplugin-auto-import), so an export that no import names may be in use',
    });
  });

  it('reports a module no product code imports, with what it exports, and says when only tests import it', async () => {
    const first = (hits: Finding[]): string[] => hits.map((h) => h.description.split('\n')[0]!);
    const files = [file('src/app.ts'), file('src/old.ts'), file('src/util.ts')];
    const live = [use('src/app.ts', 'src/util.ts', ['parse'])];
    const hits = await found({ files, imports: live, exports: [exp('src/util.ts', 'parse'), exp('src/old.ts', 'Legacy', 'class'), exp('src/old.ts', 'LIMIT', 'value'), exp('src/old.ts', 'Shape', 'type')] });
    // Everything the module exports is named, whatever its kind: none of it is used. src/app.ts exports nothing: it is run, not imported.
    expect(first(hits)).toEqual(['No product code imports src/old.ts, which exports `Legacy`, `LIMIT` and `Shape`.']);
    expect(hits[0]!.locations).toEqual([expect.objectContaining({ file: 'src/old.ts', start_line: 1 })]);
    expect(hits[0]!.metadata?.['data']).toEqual({ module: true, exports: [{ name: 'Legacy', kind: 'class' }, { name: 'LIMIT', kind: 'value' }, { name: 'Shape', kind: 'type' }], tests: [] });
    // Only tests import it
    const tested = await found({
      files: [...files, file('test/old.test.ts', 'test'), file('test/more.test.ts', 'test')], exports: [exp('src/util.ts', 'parse'), exp('src/old.ts', 'default', 'function')],
      imports: [...live, use('test/old.test.ts', 'src/old.ts', ['default']), use('test/more.test.ts', 'src/old.ts', ['*'])],
    });
    expect(first(tested)).toEqual(['No product code imports src/old.ts, which exports the default export: only 2 test files do.']);
    // Many exports: the first six by name, the rest counted
    const many = await found({ files, imports: live, exports: [exp('src/util.ts', 'parse'), ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((n) => exp('src/old.ts', n))] });
    expect(first(many)).toEqual(['No product code imports src/old.ts, which exports `a`, `b`, `c`, `d`, `e`, `f` and 2 more.']);
    // A barrel nothing imports: it passes names on and nobody takes them from it
    const barrel = await found({
      files: [...files, file('src/tools/index.ts')], exports: [exp('src/util.ts', 'parse'), exp('src/util.ts', 'format')],
      imports: [...live, use('src/tools/index.ts', 'src/util.ts', ['parse', 'format'], { parse: 'parse', format: 'format' })],
    });
    expect(first(barrel)).toEqual([
      'No product code imports src/tools/index.ts, which only passes on what other modules export.',
      // …and what only the dead barrel passed on is used by no one
      '`format` is exported from src/util.ts, and no product code uses it.',
    ]);
  });

  it('says nothing of a module that something runs or loads without importing it', async () => {
    const lone = (path: string, more: Partial<ProjectFacts> = {}, changed: Partial<ReturnType<typeof file>> = {}) =>
      found({ files: [file('src/app.ts'), { ...file(path), ...changed }], imports: [], exports: [exp(path, 'run')], ...more });
    expect(await lone('src/old.ts')).toHaveLength(1);
    const silent = async (hits: Promise<Finding[]>, why: string) => expect(await hits, why).toEqual([]);
    // It exports nothing: a script, started by something no import shows
    await silent(found({ files: [file('src/app.ts'), file('src/job.ts')], imports: [], exports: [] }), 'exports nothing');
    // A manifest exposes it or runs it, in a package that is not published too
    await silent(lone('lib/src/index.ts', { packages: [pkg('lib', 'lib', { entries: { '.': 'lib/src/index.ts' } })] }, { packageDir: 'lib' }), 'a package entry');
    await silent(lone('lib/src/cli.ts', { packages: [pkg('lib', 'lib', { bins: ['lib/src/cli.ts'] })] }, { packageDir: 'lib' }), 'a command');
    // Something names it by its path: a manifest script, a CI command, a configuration entry, a path in code
    await silent(lone('src/worker.ts', {}, { namedBy: 'src/app.ts' }), 'named by path');
    // A framework loads it by its place
    for (const page of ['src/app/projects/[id]/page.tsx', 'app/api/items/route.ts', 'pages/index.tsx', 'src/routes/items.ts', 'src/Button.stories.tsx', 'db/migrations/0001_init.ts']) await silent(lone(page), page);
    // Its package is open: components whose imports are not read, or a published package that does not say what it exposes
    await silent(found({ files: [file('web/src/old.ts', 'source', 'web'), { ...file('web/src/App.vue', 'source', 'web'), language: 'other' as never }], imports: [], exports: [exp('web/src/old.ts', 'run')], packages: [pkg('web', 'web')] }), 'single-file components');
    await silent(lone('lib/src/old.ts', { packages: [pkg('lib', 'lib', { private: false })] }, { packageDir: 'lib' }), 'published, no entries');
    // A package in which nothing is known to start (no entry, no script, no file a framework loads): how its files are used is not known
    await silent(found({ files: [file('src/token.ts'), file('src/llm.ts')], imports: [], exports: [exp('src/token.ts', 'token', 'value'), exp('src/llm.ts', 'summarize')] }), 'nothing is known to start');
    await silent(found({
      files: [file('apps/api/src/main.ts', 'source', 'apps/api'), file('libs/x/src/a.ts', 'source', 'libs/x')], imports: [],
      exports: [exp('libs/x/src/a.ts', 'run')], packages: [pkg('apps/api', 'api'), pkg('libs/x', 'x')],
    }), 'another package starts; this one is not known to');
    // Not product code, and a declaration file
    await silent(lone('scripts/old.ts', {}, { role: 'script' }), 'a script');
    await silent(lone('src/types.d.ts'), 'a declaration file');
    // Imported by product code that is itself never imported: said of that module, and of this one once that one is gone
    const chain = await found({ files: [file('src/app.ts'), file('src/old.ts'), file('src/older.ts')], imports: [use('src/old.ts', 'src/older.ts', ['helper'])], exports: [exp('src/old.ts', 'run'), exp('src/older.ts', 'helper')] });
    expect(chain.map((h) => h.locations[0]?.file)).toEqual(['src/old.ts']);
  });

  it('a cycle of re-exports ends', async () => {
    const hits = await found({
      files: [file('src/app.ts'), file('src/a.ts'), file('src/b.ts')],
      exports: [exp('src/a.ts', 'real'), exp('src/a.ts', 'unused')],
      imports: [use('src/a.ts', 'src/b.ts', ['*'], { '*': '*' }), use('src/b.ts', 'src/a.ts', ['*'], { '*': '*' }), use('src/app.ts', 'src/b.ts', ['real', 'missing'])],
    });
    expect(hits.map((h) => h.description.split('\n')[0])).toEqual(['`unused` is exported from src/a.ts, and no product code uses it.']);
  });
});

/**
 * What the first repositories the rules had never run on showed to be wrong
 * (three public projects, a reviewer's labels recorded before any correction):
 * each case here is one the reviewer judged false, at the rule.
 */
describe('corrected on first contact with code the rules had never run on', () => {
  const at = (f: string, line = 1) => ({ file: f, line, column: 1 });
  const found = async (f: Partial<ProjectFacts>, rule: string): Promise<Finding[]> => {
    const all = await Promise.all(createDefaultAnalyzers().map((a) => a.analyze(ctx(facts(f)))));
    return all.flat().filter((x) => x.tags[0] === rule);
  };
  const npm = (dir: string, dependencies: Record<string, string>) => ({
    manifest: `${dir ? `${dir}/` : ''}package.json`, dir, ecosystem: 'npm' as const, name: dir || 'root', private: true, dependencies, devDependencies: {}, peerDependencies: {}, scripts: {}, isWorkspaceRoot: false,
  });
  const call = (f: string, more: Partial<ProjectFacts['llmCalls'][number]> = {}) => ({
    id: `call-${f}`, provider: 'openai' as const, api: 'streamText', modelDynamic: true, maxTokens: 256, stream: true, usesTools: false, timeout: 'present' as const,
    handled: true, unvalidatedJsonParse: false, schemaValidated: false, readsUsage: false, loc: at(f), ...more,
  });

  it('does not call a variable undocumented when the repository sets it itself', async () => {
    const RULE = 'docs.undocumented-env-vars';
    const read = (name: string, f = 'src/app.ts') => ({ name, hasDefault: false, loc: at(f) });
    const base = {
      files: [file('src/app.ts'), { ...file('next.config.ts'), role: 'config' as const }],
      docs: [{ kind: 'env_example' as const, path: '.env.example', keys: ['DATABASE_URL'] }],
    };
    // read in product code, set by the build configuration: nobody deploying it provides it
    const set = { name: 'NEXT_PUBLIC_BASE_PATH', hasDefault: false, sets: true as const, loc: at('next.config.ts') };
    expect(await found({ ...base, envVars: [read('DATABASE_URL'), read('NEXT_PUBLIC_BASE_PATH'), set] }, RULE)).toEqual([]);
    // the same read with nothing setting it is still said, and so is another variable beside one that is set
    const alone = await found({ ...base, envVars: [read('NEXT_PUBLIC_BASE_PATH')] }, RULE);
    expect(alone[0]!.description).toContain('NEXT_PUBLIC_BASE_PATH');
    const beside = await found({ ...base, envVars: [read('NEXT_PUBLIC_BASE_PATH'), set, read('SMTP_URL')] }, RULE);
    expect(beside[0]!.description).toContain('SMTP_URL');
    expect(beside[0]!.description).not.toContain('NEXT_PUBLIC_BASE_PATH');
    // a test that sets a variable to exercise the code provides it to no deployment: the read is still undocumented
    const inTest = await found({
      files: [...base.files, file('src/app.test.ts', 'test')], docs: base.docs,
      envVars: [read('IGNORE_IP'), { name: 'IGNORE_IP', hasDefault: false, sets: true as const, loc: at('src/app.test.ts') }],
    }, RULE);
    expect(inTest[0]!.description).toContain('IGNORE_IP');
  });

  it('reports a variable once, where it is first read, and not one the project\'s documents or deployment files name', async () => {
    const RULE = 'docs.undocumented-env-vars';
    const read = (name: string, f: string, line: number) => ({ name, hasDefault: false, loc: { file: f, line } });
    const base = {
      files: [file('src/a.ts'), file('src/b.ts')],
      docs: [{ kind: 'env_example' as const, path: '.env.example', keys: ['DATABASE_URL'] }],
    };
    // read in five places: one entry, at the first
    const many = await found({ ...base, envVars: [read('SMTP_URL', 'src/b.ts', 9), read('SMTP_URL', 'src/a.ts', 40), read('SMTP_URL', 'src/a.ts', 12), read('SMTP_URL', 'src/b.ts', 3), read('DATABASE_URL', 'src/a.ts', 2)] }, RULE);
    expect(many).toHaveLength(1);
    expect(many[0]!.description).toContain('1 variable read in code is in no document and not in .env.example: SMTP_URL.');
    expect(many[0]!.locations).toEqual([expect.objectContaining({ file: 'src/a.ts', start_line: 12 })]);
    // named in a document, or in a deployment's configuration: written down
    const documented = { ...base, docs: [...base.docs, { kind: 'env_reference' as const, path: 'docs/configuration.md', keys: ['SMTP_URL'] }, { kind: 'env_reference' as const, path: 'deploy/compose.yaml', keys: ['QUEUE_URL'] }] };
    expect(await found({ ...documented, envVars: [read('SMTP_URL', 'src/a.ts', 12), read('QUEUE_URL', 'src/b.ts', 3)] }, RULE)).toEqual([]);
    // with no example at all, a document that names them is their account; unnamed, three are a configuration nobody wrote down
    const noExample = { files: base.files, docs: [{ kind: 'env_reference' as const, path: 'README.md', keys: ['A_URL'] }] };
    expect(await found({ ...noExample, envVars: [read('A_URL', 'src/a.ts', 1), read('B_URL', 'src/a.ts', 2), read('C_URL', 'src/a.ts', 3)] }, RULE)).toEqual([]);
    const unnamed = await found({ ...noExample, envVars: [read('A_URL', 'src/a.ts', 1), read('B_URL', 'src/a.ts', 2), read('C_URL', 'src/a.ts', 3), read('D_URL', 'src/b.ts', 4)] }, RULE);
    expect(unnamed[0]!.description).toContain('3 environment variables read are written down nowhere (no .env example, no document that names them): B_URL, C_URL, D_URL.');
    expect(unnamed[0]!.locations).toHaveLength(3);
  });

  it('holds an env example to the package it is in, and to those under it', async () => {
    const RULE = 'docs.undocumented-env-vars';
    const read = (name: string, f: string) => ({ name, hasDefault: false, loc: at(f) });
    const pkg = (dir: string, name: string) => ({
      name, dir, manifest: dir ? `${dir}/package.json` : 'package.json', ecosystem: 'npm' as const, isWorkspaceRoot: dir === '', private: true,
      dependencies: {}, devDependencies: {}, peerDependencies: {}, scripts: {},
    });
    const repo = {
      files: [file('apps/web/src/page.ts', 'source', 'apps/web'), file('apps/api/src/server.ts', 'source', 'apps/api')],
      packages: [pkg('', 'root'), pkg('apps/web', 'web'), pkg('apps/api', 'api')],
      envVars: [read('WEB_URL', 'apps/web/src/page.ts'), read('WEB_KEY', 'apps/web/src/page.ts'), read('API_ONE', 'apps/api/src/server.ts'), read('API_TWO', 'apps/api/src/server.ts'), read('API_THREE', 'apps/api/src/server.ts')],
    };
    // the web app's example says nothing of the api's variables: they are said of the api, which has none
    const own = await found({ ...repo, docs: [{ kind: 'env_example' as const, path: 'apps/web/.env.example', keys: ['WEB_URL'] }] }, RULE);
    expect(own.map((f) => f.description.split('\n')[0])).toEqual([
      '3 environment variables read in apps/api are written down nowhere (no .env example, no document that names them): API_ONE, API_THREE, API_TWO.',
      '1 variable read in apps/web is in no document and not in apps/web/.env.example: WEB_KEY.',
    ]);
    // an example at the root speaks for every package
    const root = await found({ ...repo, docs: [{ kind: 'env_example' as const, path: '.env.example', keys: ['WEB_URL', 'WEB_KEY', 'API_ONE', 'API_TWO'] }] }, RULE);
    expect(root.map((f) => f.description.split('\n')[0])).toEqual(['1 variable read in apps/api is in no document and not in .env.example: API_THREE.']);
  });

  it('knows a model call is observed when OpenTelemetry instruments it, or the call turns the SDK\'s telemetry on', async () => {
    const RULE = 'ai.no-llm-observability';
    const files = [file('src/ask.ts')];
    expect(await found({ files, llmCalls: [call('src/ask.ts')], packages: [npm('', { ai: '^6.0.0' })] }, RULE)).toHaveLength(1);
    expect(await found({ files, llmCalls: [call('src/ask.ts')], packages: [npm('', { ai: '^6.0.0', '@ai-sdk/otel': '^1.0.0' })] }, RULE)).toEqual([]);
    expect(await found({ files, llmCalls: [call('src/ask.ts', { telemetry: true })], packages: [npm('', { ai: '^6.0.0' })] }, RULE)).toEqual([]);
  });

  it('takes react as used by a package that has JSX files, and only by that package', async () => {
    const RULE = 'dependency.unused-runtime-dependency';
    const imp = (f: string, packageName: string) => ({ file: f, specifier: packageName, kind: 'external' as const, packageName, typeOnly: false, dynamic: false, names: ['x'], loc: at(f) });
    const hits = await found({
      files: [file('emails/src/welcome.tsx', 'source', 'emails'), file('api/src/main.ts', 'source', 'api')],
      packages: [npm('emails', { react: '^19.0.0', '@react-email/components': '^1.0.0', 'left-pad': '^1.0.0' }), npm('api', { react: '^19.0.0', fastify: '^5.0.0' })],
      imports: [imp('emails/src/welcome.tsx', '@react-email/components'), imp('api/src/main.ts', 'fastify')],
    }, RULE);
    const said = Object.fromEntries(hits.map((h) => [h.locations[0]!.file, h.description.split('. ')[0]]));
    // JSX compiles to calls into react's runtime, which no file names: only left-pad is unused there
    expect(said['emails/package.json']).toContain('`left-pad`');
    expect(said['emails/package.json']).not.toContain('`react`');
    // a package with no JSX that declares react and never imports it is still told
    expect(said['api/package.json']).toContain('`react`');
  });

  it('takes the runtime the nearest tsconfig names for JSX as used, react when none names one', async () => {
    const RULE = 'dependency.unused-runtime-dependency';
    const imp = (f: string, packageName: string) => ({ file: f, specifier: packageName, kind: 'external' as const, packageName, typeOnly: false, dynamic: false, names: ['x'], loc: at(f) });
    const hits = await found({
      files: [file('widget/src/app.tsx', 'source', 'widget'), file('site/src/page.tsx', 'source', 'site')],
      packages: [npm('widget', { preact: '^10.0.0', react: '^19.0.0', zod: '^4.0.0' }), npm('site', { react: '^19.0.0', zod: '^4.0.0' })],
      imports: [imp('widget/src/app.tsx', 'zod'), imp('site/src/page.tsx', 'zod')],
      jsxRuntimes: [{ dir: 'widget', source: 'preact' }],
    }, RULE);
    const said = Object.fromEntries(hits.map((h) => [h.locations[0]!.file, h.description.split('. ')[0]]));
    // the widget compiles JSX to preact: preact is used there, and react, which nothing there uses, is told
    expect(said['widget/package.json']).toContain('`react`');
    expect(said['widget/package.json']).not.toContain('`preact`');
    // under no config that names one, JSX compiles to react
    expect(said['site/package.json']).toBeUndefined();
  });

  it('reports HTML put into a page only when it is not text written in the file', async () => {
    const RULE = 'security.html-injection';
    const html = (dynamic: boolean, line: number) => ({ kind: 'dangerously_set_inner_html' as const, dynamic, inputDerived: false, snippet: '<script />', loc: at('src/layout.tsx', line) });
    expect(await found({ files: [file('src/layout.tsx')], dangerous: [html(false, 3)] }, RULE)).toEqual([]);
    const hits = await found({ files: [file('src/layout.tsx')], dangerous: [html(false, 3), html(true, 9)] }, RULE);
    expect(hits[0]!.locations.map((l) => l.start_line)).toEqual([9]);
  });
});

describe('a rule that concludes from the routes a project registers says so', () => {
  // These read the routes as one way among others to know what a server runs (its hooks, its async functions, the
  // framework a package depends on): where routes are not read they still find what the other ways show
  const ROUTES_AMONG_OTHER_EVIDENCE = new Set(['performance.blocking-work']);

  it('every rule that reads the routes declares the need, so that a project whose routes are not read is not told it is clean', () => {
    const route = { id: 'e1', method: 'POST', path: '/x', framework: 'express' as const, loc: { file: 'src/a.ts', line: 1, column: 1 }, hasValidation: false, readsBody: 'present' as const };
    const readsRoutes: string[] = [];
    for (const rule of allRules()) {
      let touched = false;
      const watched = new Proxy(facts({ files: [file('src/a.ts')], endpoints: [route], performance: [{ kind: 'blocking_call', detail: 'readFileSync', inAsync: true, loc: { file: 'src/a.ts', line: 2, column: 1 } }] }), {
        get: (target, key, receiver) => { if (key === 'endpoints') touched = true; return Reflect.get(target, key, receiver) as unknown; },
      });
      try {
        rule.check(watched, new FactIndex(watched));
      } catch {
        // a rule that needs more than these facts hold has still shown what it reads first
      }
      if (touched) readsRoutes.push(rule.id);
    }
    expect(readsRoutes.sort()).toEqual(['api.duplicate-route', 'api.mutating-endpoint-without-validation', 'api.spec-drift', 'performance.blocking-work']);
    const undeclared = allRules().filter((rule) => readsRoutes.includes(rule.id) && !needsOf(rule).includes('code.routes') && !ROUTES_AMONG_OTHER_EVIDENCE.has(rule.id));
    expect(undeclared.map((rule) => rule.id)).toEqual([]);
  });
});

