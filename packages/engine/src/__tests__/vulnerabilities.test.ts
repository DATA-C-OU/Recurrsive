/**
 * The lookup of known vulnerabilities. Only the network is replaced: the
 * requests an advisory database would answer are answered here, with the
 * shapes osv.dev documents (`/v1/querybatch`, `/v1/vulns/{id}`).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { casesOf } from '@recurrsive/opportunities';
import type { AdvisoryFact, LockedPackageFact } from '@recurrsive/core';
import { allRules, isOptIn } from '@recurrsive/analyzers';
import {
  analyzeProject, coverageReport, describeCoverage, describeNotAsked, evaluateGate, fullCoverage, isConclusive, lookupVulnerabilities, osvSource, privateModules, privateScopes, withoutDuplicates,
} from '../index.js';
import type { AdvisorySource } from '../index.js';
import { asksForVulnerabilities, decideVulnerabilityLookup, vulnerabilityChoice } from '../project-config.js';

const locked = (name: string, version: string, ecosystem: 'npm' | 'pypi' = 'npm', line?: number): LockedPackageFact =>
  ({ ecosystem, name, version, lockfile: ecosystem === 'npm' ? 'package-lock.json' : 'poetry.lock', ...(line ? { line } : {}) });

const advisory = (over: Partial<AdvisoryFact> & { id: string; package: string; version: string }): AdvisoryFact =>
  ({ aliases: [], ecosystem: 'npm', summary: 'Something is wrong', url: `https://osv.dev/vulnerability/${over.id}`, ...over });

/** osv.dev as its documentation describes it, over the advisories given: which name each package version, and what each says. */
function osv(vulns: Record<string, Record<string, unknown>>, names: (name: string, version: string, token?: string) => { ids: string[]; next?: string }) {
  const requests: Array<{ url: string; body?: { queries: Array<{ package: { name: string; ecosystem: string }; version: string; page_token?: string }> } }> = [];
  const request = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    requests.push({ url, ...(body ? { body } : {}) });
    if (url.endsWith('/v1/querybatch')) {
      return Response.json({
        results: body.queries.map((q: { package: { name: string }; version: string; page_token?: string }) => {
          const { ids, next } = names(q.package.name, q.version, q.page_token);
          return { ...(ids.length > 0 ? { vulns: ids.map((id) => ({ id, modified: '2026-01-01T00:00:00Z' })) } : {}), ...(next ? { next_page_token: next } : {}) };
        }),
      });
    }
    const id = decodeURIComponent(url.slice(url.lastIndexOf('/') + 1));
    return vulns[id] ? Response.json(vulns[id]) : new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { request, requests };
}

const LODASH = {
  id: 'GHSA-35jh-r3h4-6jhm',
  aliases: ['CVE-2021-23337'],
  summary: 'Command Injection in lodash.',
  database_specific: { severity: 'HIGH' },
  affected: [{
    package: { ecosystem: 'npm', name: 'lodash' },
    ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.21' }] }],
  }],
};

describe('asking osv.dev', () => {
  it('asks about each package by name, ecosystem and version, and reads each advisory once', async () => {
    const { request, requests } = osv({ [LODASH.id]: LODASH }, (name) => ({ ids: name === 'lodash' ? [LODASH.id] : [] }));
    const found = await osvSource(request).lookup([locked('lodash', '4.17.20'), locked('left-pad', '1.3.0'), locked('lodash', '4.17.19'), locked('requests', '2.31.0', 'pypi')]);
    expect(requests[0]!.body!.queries).toEqual([
      { package: { name: 'lodash', ecosystem: 'npm' }, version: '4.17.20' },
      { package: { name: 'left-pad', ecosystem: 'npm' }, version: '1.3.0' },
      { package: { name: 'lodash', ecosystem: 'npm' }, version: '4.17.19' },
      { package: { name: 'requests', ecosystem: 'PyPI' }, version: '2.31.0' },
    ]);
    // two installed versions name the same advisory: it is read once
    expect(requests.filter((r) => r.url.includes('/v1/vulns/')).map((r) => r.url)).toEqual([`https://api.osv.dev/v1/vulns/${LODASH.id}`]);
    const ranges = [{ introduced: '0', fixed: '4.17.21' }];
    expect(found).toEqual([
      { id: LODASH.id, aliases: ['CVE-2021-23337'], ecosystem: 'npm', package: 'lodash', version: '4.17.20', summary: 'Command Injection in lodash', severity: 'high', fixedIn: '4.17.21', ranges, url: `https://osv.dev/vulnerability/${LODASH.id}` },
      { id: LODASH.id, aliases: ['CVE-2021-23337'], ecosystem: 'npm', package: 'lodash', version: '4.17.19', summary: 'Command Injection in lodash', severity: 'high', fixedIn: '4.17.21', ranges, url: `https://osv.dev/vulnerability/${LODASH.id}` },
    ]);
  });

  it('names the fix of the line of releases the installed version is on', async () => {
    const twoLines = {
      id: 'GHSA-aaaa-bbbb-cccc',
      details: 'A crafted request reads memory. More follows in a second sentence.',
      affected: [
        { package: { ecosystem: 'npm', name: 'other' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '9.9.9' }] }] },
        {
          package: { ecosystem: 'npm', name: 'web' },
          ranges: [
            { type: 'GIT', events: [{ introduced: '0' }, { fixed: 'abc123' }] },
            { type: 'SEMVER', events: [{ introduced: '2.0.0' }, { fixed: '2.4.1' }, { introduced: '3.0.0' }, { fixed: '3.2.5' }, { introduced: '4.0.0' }] },
          ],
        },
      ],
    };
    const { request } = osv({ [twoLines.id]: twoLines }, () => ({ ids: [twoLines.id] }));
    const found = await osvSource(request).lookup([locked('web', '2.3.0'), locked('web', '3.1.0'), locked('web', '4.2.0')]);
    expect(found.map((a) => a.fixedIn)).toEqual(['2.4.1', '3.2.5', undefined]);
    // what it says is affected, as spans: the commit range is not versions, and the last line of releases is still open
    expect(found[0]!.ranges).toEqual([{ introduced: '2.0.0', fixed: '2.4.1' }, { introduced: '3.0.0', fixed: '3.2.5' }, { introduced: '4.0.0' }]);
    // no severity stated, no summary: the first sentence of the details stands in, and no severity is made up
    expect(found[0]).toMatchObject({ summary: 'A crafted request reads memory' });
    expect(found[0]).not.toHaveProperty('severity');
  });

  it('asks again, from where the answer stopped, for the packages it was cut short for', async () => {
    const vulns = Object.fromEntries(['A-1', 'A-2', 'A-3'].map((id) => [id, { id, summary: id }]));
    const { request, requests } = osv(vulns, (name, _version, token) => (name !== 'big' ? { ids: [] }
      : token === undefined ? { ids: ['A-1'], next: 'p2' }
        : token === 'p2' ? { ids: ['A-2'], next: 'p3' } : { ids: ['A-3'] }));
    const found = await osvSource(request).lookup([locked('small', '1.0.0'), locked('big', '1.0.0')]);
    expect(found.map((a) => a.id)).toEqual(['A-1', 'A-2', 'A-3']);
    const batches = requests.filter((r) => r.url.endsWith('/v1/querybatch')).map((r) => r.body!.queries.map((q) => `${q.package.name}${q.page_token ? `#${q.page_token}` : ''}`));
    expect(batches).toEqual([['small', 'big'], ['big#p2'], ['big#p3']]);
  });

  it('says so when the database does not answer, or answers for fewer packages than asked', async () => {
    const down = (async () => new Response('busy', { status: 503 })) as typeof fetch;
    await expect(osvSource(down).lookup([locked('lodash', '4.17.20')])).rejects.toThrow('osv.dev answered 503');
    const short = (async () => Response.json({ results: [] })) as typeof fetch;
    await expect(osvSource(short).lookup([locked('lodash', '4.17.20')])).rejects.toThrow(/fewer packages/);
  });
});

describe('one advisory for each vulnerability', () => {
  it('merges the names two databases give one vulnerability, keeping the one that states a severity', () => {
    const merged = withoutDuplicates([
      advisory({ id: 'PYSEC-2021-9', aliases: ['CVE-2021-1', 'GHSA-xxxx'], ecosystem: 'pypi', package: 'django', version: '3.2.0', fixedIn: '3.2.1' }),
      advisory({ id: 'GHSA-xxxx', aliases: ['CVE-2021-1'], ecosystem: 'pypi', package: 'django', version: '3.2.0', severity: 'high' }),
      advisory({ id: 'GHSA-yyyy', aliases: ['CVE-2021-2'], ecosystem: 'pypi', package: 'django', version: '3.2.0' }),
      // the same advisory of another installed version is another finding's
      advisory({ id: 'GHSA-xxxx', aliases: ['CVE-2021-1'], ecosystem: 'pypi', package: 'django', version: '2.2.0', severity: 'high' }),
    ]);
    expect(merged.map((a) => `${a.id}@${a.version}`)).toEqual(['GHSA-xxxx@3.2.0', 'GHSA-yyyy@3.2.0', 'GHSA-xxxx@2.2.0']);
    expect(merged[0]).toMatchObject({ severity: 'high', fixedIn: '3.2.1', aliases: ['CVE-2021-1', 'PYSEC-2021-9'] });
  });
});

describe('what is sent', () => {
  it('reads the scopes an .npmrc sends to a registry of its own', () => {
    expect([...privateScopes([
      '@acme:registry=https://npm.acme.example/\n//npm.acme.example/:_authToken=${NPM_TOKEN}\n@public:registry=https://registry.npmjs.org/',
      '  @Inner:registry = https://nexus.example/repository/npm/\nregistry=https://registry.npmjs.org/',
    ])].sort()).toEqual(['@acme', '@inner']);
  });

  it('asks about each published version once, and never about a name the project keeps to itself', async () => {
    const asked: string[] = [];
    const source: AdvisorySource = { name: 'stub', lookup: async (packages) => { asked.push(...packages.map((p) => `${p.name}@${p.version}`)); return []; } };
    const lookup = await lookupVulnerabilities([
      locked('lodash', '4.17.20'), { ...locked('lodash', '4.17.20'), lockfile: 'apps/web/package-lock.json' },
      locked('@acme/billing', '2.0.0'), locked('@acme/ui', '1.0.0'), locked('@types/node', '22.0.0'),
      // not versions an index publishes: a linked workspace package, a git dependency
      locked('@repo/core', ''), locked('forked', 'https://codeload.github.com/someone/forked/tar.gz/abc123'),
      locked('requests', '2.31.0', 'pypi'),
    ], source, { scopes: new Set(['@acme']) });
    expect(asked).toEqual(['lodash@4.17.20', '@types/node@22.0.0', 'requests@2.31.0']);
    expect(lookup).toEqual({ source: 'stub', asked: 3, heldBack: 2, advisories: [] });
  });

  it('reads which Go modules a repository\'s builds take as private, however they set it', () => {
    expect([...privateModules([
      'env:\n  GOPRIVATE: github.com/acme/*,go.acme.example\n', 'ENV GOPRIVATE=git.acme.example/platform/\n', 'ENV GONOSUMDB "corp.example/*/lib"\n',
      'export GONOPROXY := "github.com/acme/*"\n', 'env:\n  GOPRIVATE: ${{ vars.PRIVATE }}\n  GOFLAGS: -mod=mod\n', 'go env -w GOPRIVATE=*.other.example\n',
    ])].sort()).toEqual(['*.other.example', 'corp.example/*/lib', 'git.acme.example/platform', 'github.com/acme/*', 'go.acme.example']);
  });

  it('never asks about a private Go module, by Go\'s own rule, nor about one of a network of its own', async () => {
    const asked: string[] = [];
    const source: AdvisorySource = { name: 'stub', lookup: async (packages) => { asked.push(...packages.map((p) => p.name)); return []; } };
    const go = (name: string): LockedPackageFact => ({ ecosystem: 'go', name, version: 'v1.0.0', lockfile: 'go.mod' });
    const lookup = await lookupVulnerabilities(
      [go('github.com/acme/billing'), go('github.com/acme/billing/v2/sdk'), go('github.com/acmecorp/x'), go('go.acme.dev/x'), go('acme.dev/x'), go('git.shop.internal/x'), go('golang.org/x/net')],
      source, { modules: new Set(['github.com/acme/*', 'go.acme.dev']), scopes: new Set(['@acme']) },
    );
    expect(asked).toEqual(['github.com/acmecorp/x', 'acme.dev/x', 'golang.org/x/net']);
    expect(lookup).toMatchObject({ asked: 3, heldBack: 4 });
  });

  it('keeps the parts of a Go module an advisory says are at fault, from whichever database says it', async () => {
    const affected = (imports?: string[]) => [{ package: { name: 'golang.org/x/net', ecosystem: 'Go' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '0.17.0' }] }], ...(imports ? { ecosystem_specific: { imports: imports.map((path) => ({ path, symbols: ['F'] })) } } : {}) }];
    const vulns = {
      'GO-2023-1': { id: 'GO-2023-1', aliases: ['CVE-2023-1', 'GHSA-1'], summary: 'Rapid reset', affected: affected(['golang.org/x/net/http2']) },
      'GHSA-1': { id: 'GHSA-1', aliases: ['CVE-2023-1'], summary: 'Rapid reset', database_specific: { severity: 'HIGH' }, affected: affected() },
      'GHSA-2': { id: 'GHSA-2', aliases: [], summary: 'Another', affected: affected() },
    };
    const { request, requests } = osv(vulns, () => ({ ids: Object.keys(vulns) }));
    const found = withoutDuplicates(await osvSource(request).lookup([{ ecosystem: 'go', name: 'golang.org/x/net', version: 'v0.7.0', lockfile: 'go.mod' }]));
    expect(requests[0]!.body!.queries).toEqual([{ package: { name: 'golang.org/x/net', ecosystem: 'Go' }, version: 'v0.7.0' }]);
    expect(found.map((a) => [a.id, a.severity, a.fixedIn, a.parts])).toEqual([['GHSA-1', 'high', '0.17.0', ['golang.org/x/net/http2']], ['GHSA-2', undefined, '0.17.0', undefined]]);
  });

  it('asks nothing when nothing can be asked about', async () => {
    const source: AdvisorySource = { name: 'stub', lookup: async () => { throw new Error('asked'); } };
    expect(await lookupVulnerabilities([locked('@acme/billing', '2.0.0')], source, { scopes: new Set(['@acme']) })).toEqual({ source: 'stub', asked: 0, heldBack: 1, advisories: [] });
  });

  it('keeps why a lookup did not complete, never an empty answer in its place', async () => {
    const source: AdvisorySource = { name: 'stub', lookup: async () => { throw new Error('osv.dev answered 503'); } };
    expect(await lookupVulnerabilities([locked('lodash', '4.17.20')], source)).toEqual({ source: 'stub', asked: 1, heldBack: 0, failed: 'osv.dev answered 503', advisories: [] });
  });
});

describe('the version to go to', () => {
  /** A source that knows these advisories, and answers for a version only what affects it, as the database does. */
  const knowing = (known: AdvisoryFact[]): AdvisorySource & { asked: string[] } => {
    const asked: string[] = [];
    return {
      name: 'stub', asked,
      lookup: async (packages) => {
        asked.push(...packages.map((p) => `${p.name}@${p.version}`));
        return packages.flatMap((p) => known
          .filter((a) => a.package === p.name && (a.ranges ?? []).some((r) => !before(p.version, r.introduced) && (r.fixed === undefined || before(p.version, r.fixed))))
          .map((a) => ({ ...a, version: p.version })));
      },
    };
  };
  const before = (a: string, b: string): boolean => a.localeCompare(b, 'en', { numeric: true }) < 0;

  it('is the first outside what every advisory says is affected, not the newest any of them names', async () => {
    const source = knowing([
      advisory({ id: 'A-1', package: 'web', version: '', ranges: [{ introduced: '0', fixed: '2.4.1' }] }),
      advisory({ id: 'A-2', package: 'web', version: '', ranges: [{ introduced: '2.0.0', fixed: '2.4.3' }, { introduced: '3.0.0', fixed: '3.2.5' }] }),
    ]);
    const lookup = await lookupVulnerabilities([locked('web', '2.3.0')], source);
    expect(lookup.advisories.map((a) => a.id)).toEqual(['A-1', 'A-2']);
    expect(lookup.remedies).toEqual({ 'npm:web@2.3.0': { version: '2.4.3', clean: true } });
    // the version found is asked about too
    expect(source.asked).toEqual(['web@2.3.0', 'web@2.4.3']);
  });

  it('moves on when the version that fixes these has a vulnerability of its own', async () => {
    const source = knowing([
      advisory({ id: 'A-1', package: 'web', version: '', ranges: [{ introduced: '0', fixed: '2.4.1' }] }),
      // came in with the fix of the first: the installed version never had it
      advisory({ id: 'A-9', package: 'web', version: '', ranges: [{ introduced: '2.4.1', fixed: '2.5.0' }] }),
    ]);
    const lookup = await lookupVulnerabilities([locked('web', '2.3.0')], source);
    expect(lookup.advisories.map((a) => a.id)).toEqual(['A-1']);
    expect(lookup.remedies).toEqual({ 'npm:web@2.3.0': { version: '2.5.0', clean: true } });
    expect(source.asked).toEqual(['web@2.3.0', 'web@2.4.1', 'web@2.5.0']);
  });

  it('says a version is not free of others when none free of them is found, and names none where no advisory names a fix', async () => {
    // every fix brings the next fault: after a few versions the search stops and says so
    const chain = Array.from({ length: 8 }, (_, n) => advisory({ id: `A-${n}`, package: 'web', version: '', ranges: [{ introduced: n === 0 ? '0' : `1.${n}.0`, fixed: `1.${n + 1}.0` }] }));
    const source = knowing([...chain, advisory({ id: 'B-1', package: 'old', version: '', ranges: [{ introduced: '0' }] })]);
    const lookup = await lookupVulnerabilities([locked('web', '1.0.5'), locked('old', '0.9.0')], source);
    expect(lookup.remedies).toEqual({ 'npm:web@1.0.5': { version: '1.4.0', clean: false } });
    expect(source.asked.filter((a) => a.startsWith('old@'))).toEqual(['old@0.9.0']);
  });

  it('names no version for an advisory that lists its versions one by one: nothing can be said of the others', async () => {
    const source: AdvisorySource = { name: 'stub', lookup: async (packages) => packages.filter((p) => p.version === '1.0.0').map((p) => advisory({ id: 'A-1', package: p.name, version: p.version, fixedIn: '1.0.1' })) };
    expect((await lookupVulnerabilities([locked('web', '1.0.0')], source)).remedies).toBeUndefined();
  });
});

describe('in an analysis', () => {
  let root: string;
  const optIn = allRules().filter(isOptIn).length;
  const every = allRules().length;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'recurrsive-vulns-'));
    await mkdir(join(root, 'src'));
    await writeFile(join(root, 'package.json'), JSON.stringify({
      name: 'shop', version: '1.0.0', private: true,
      dependencies: { lodash: '^4.17.20', '@acme/billing': '^2.0.0' },
      devDependencies: { vitest: '^1.0.0' },
    }, null, 2));
    await writeFile(join(root, 'package-lock.json'), JSON.stringify({
      name: 'shop', lockfileVersion: 3,
      packages: {
        '': { name: 'shop', version: '1.0.0', dependencies: { lodash: '^4.17.20', '@acme/billing': '^2.0.0' }, devDependencies: { vitest: '^1.0.0' } },
        'node_modules/lodash': { version: '4.17.20' },
        'node_modules/@acme/billing': { version: '2.0.0', dependencies: { tar: '^6.0.0' } },
        'node_modules/vitest': { version: '1.0.0' },
        'node_modules/tar': { version: '6.1.0' },
      },
    }, null, 2));
    await writeFile(join(root, '.npmrc'), '@acme:registry=https://npm.acme.example/\n');
    await writeFile(join(root, 'src', 'index.ts'), "import { template } from 'lodash';\nimport { charge } from '@acme/billing';\nexport const page = (name: string): string => template('<%= name %>')({ name }) + String(charge);\n");
    await writeFile(join(root, 'src', 'index.test.ts'), "import { expect, it } from 'vitest';\nimport { page } from './index';\nit('renders', () => expect(page('a')).toBe('a'));\n");
    // A repository with one commit: the rules that read the git history then have one to read
    const env = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' };
    execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: root });
    execFileSync('git', ['add', '--all'], { cwd: root });
    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'test: a shop'], { cwd: root, env });
  });
  afterAll(async () => rm(root, { recursive: true, force: true }));

  it('asks nothing unless asked to, and is then a complete analysis of the rules it has', async () => {
    const run = await analyzeProject(root);
    expect(run.facts.vulnerabilities).toBeUndefined();
    expect(optIn).toBeGreaterThan(0);
    expect(run.coverage).toMatchObject({ rules: { run: every - optIn, total: every - optIn }, complete: true, evidenceSkipped: [], disabledRules: [] });
    // Every rule it had, the size it measured (the health index's scale), and the rule it was not asked to run, named with why
    const notAsked = [{ ruleId: 'dependency.known-vulnerability', needId: 'vulnerabilities.lookup', reason: 'the lookup of known vulnerabilities was not asked for' }];
    expect(run.coverage).toEqual({ ...fullCoverage(), code: { files: 1, read: 1, unread: {} }, productLines: expect.any(Number), notAsked });
    expect(run.coverage.productLines).toBeGreaterThan(0);
    // The count is of the rules the analysis had: the one more the product has is said, never passed over
    expect(describeCoverage(run.coverage)).toBe(`All ${every - optIn} rules ran. 1 more rule was no part of this analysis (the lookup of known vulnerabilities was not asked for): dependency.known-vulnerability.`);
    expect(describeNotAsked(run.coverage)).toEqual(['1 more rule was no part of this analysis (the lookup of known vulnerabilities was not asked for): dependency.known-vulnerability.']);
    expect(coverageReport(run.coverage).not_asked).toEqual([{ rule_id: 'dependency.known-vulnerability', need_id: 'vulnerabilities.lookup', reason: 'the lookup of known vulnerabilities was not asked for' }]);
    expect(isConclusive(run.coverage)).toBe(true);
    expect(run.rulesRun).not.toContain('dependency.known-vulnerability');
  });

  it('reports each vulnerable version where the project reaches it, without the names it keeps to itself', async () => {
    const asked: string[] = [];
    const known = [
      advisory({ id: 'GHSA-35jh-r3h4-6jhm', aliases: ['CVE-2021-23337'], package: 'lodash', version: '4.17.20', severity: 'high', fixedIn: '4.17.21', ranges: [{ introduced: '0', fixed: '4.17.21' }], summary: 'Command Injection in lodash' }),
      advisory({ id: 'GHSA-29mw-wpgm-hmr9', package: 'lodash', version: '4.17.20', severity: 'medium', fixedIn: '4.17.21', ranges: [{ introduced: '4.0.0', fixed: '4.17.21' }], summary: 'Regular Expression Denial of Service' }),
      advisory({ id: 'GHSA-r628-mhmh-qjhw', package: 'tar', version: '6.1.0', severity: 'high', fixedIn: '6.1.2', ranges: [{ introduced: '6.0.0', fixed: '6.1.2' }], summary: 'Arbitrary file creation' }),
      advisory({ id: 'GHSA-vvvv-tttt-eeee', package: 'vitest', version: '1.0.0', severity: 'critical', ranges: [{ introduced: '0' }], summary: 'Remote code execution when the API server is listening' }),
    ];
    // answers for a version what affects that version, as the database does
    const source: AdvisorySource = {
      name: 'stub',
      lookup: async (packages) => {
        asked.push(...packages.map((p) => `${p.name}@${p.version}`));
        return packages.flatMap((p) => known.filter((a) => a.package === p.name && a.version === p.version));
      },
    };
    const run = await analyzeProject(root, { vulnerabilities: source });
    // the three it may ask about, then the versions it is about to name as fixes
    expect(asked).toEqual(['lodash@4.17.20', 'vitest@1.0.0', 'tar@6.1.0', 'lodash@4.17.21', 'tar@6.1.2']);
    expect(run.facts.vulnerabilities).toMatchObject({
      source: 'stub', asked: 3, heldBack: 1,
      remedies: { 'npm:lodash@4.17.20': { version: '4.17.21', clean: true }, 'npm:tar@6.1.0': { version: '6.1.2', clean: true } },
    });
    expect(run.coverage).toMatchObject({ rules: { run: every, total: every }, complete: true });
    const found = run.findings.filter((f) => f.metadata?.['rule_id'] === 'dependency.known-vulnerability');
    const of = (name: string) => found.find((f) => f.description.includes(`\`${name}\``))!;
    expect(found).toHaveLength(3);
    // the product imports it: the advisory's own severity, at the line of the manifest that sets its version
    expect(of('lodash').severity).toBe('high');
    expect(of('lodash').description).toContain('`lodash` 4.17.20 has 2 known vulnerabilities: GHSA-29mw-wpgm-hmr9 (medium): Regular Expression Denial of Service; GHSA-35jh-r3h4-6jhm (high): Command Injection in lodash. Version 4.17.21 is the first that fixes all of them. Here, the product imports it in 1 file.');
    expect(of('lodash').locations.map((l) => `${l.file}:${l.start_line}`)).toEqual(['package.json:6']);
    expect(of('lodash').metadata?.['data']).toMatchObject({ reach: 'product', fixed_in: '4.17.21', imported_in: ['src/index.ts'] });
    // only a test imports it: a warning at most, however severe the advisory
    expect(of('vitest').severity).toBe('medium');
    expect(of('vitest').description).toContain('No version that fixes it is named. Here, only tests and tooling import it.');
    expect(of('vitest').locations.map((l) => `${l.file}:${l.start_line}`)).toEqual(['package.json:10']);
    // nothing declares or imports it: one step lower, at its entry in the lockfile, with whose it is
    expect(of('tar').severity).toBe('medium');
    expect(of('tar').description).toContain('Version 6.1.2 is the first that fixes it. Here, it is installed for `@acme/billing`.');
    expect(of('tar').metadata?.['data']).toMatchObject({ reach: 'transitive', installed_for: ['@acme/billing'] });
    expect(of('tar').locations.map((l) => l.file)).toEqual(['package-lock.json']);
    // both have a fix that what needs them takes: one command, said once for both
    const opportunity = run.opportunities.find((o) => o.title.startsWith('Installed packages with known vulnerabilities'))!;
    expect(casesOf(opportunity, run.findings, {}).steps).toEqual([{
      says: 'Take each to its fixed version or a later one: what needs them allows it already.', run: { command: 'npm update lodash tar', dir: '' }, about: ['lodash', 'tar'], finding_count: 2, severity: 'high',
    }]);
    // one opportunity, counted in packages: one occurrence for each place a version is set
    expect(run.opportunities.filter((o) => o.title.startsWith('Installed packages with known vulnerabilities')).map((o) => o.title)).toEqual(['Installed packages with known vulnerabilities (3 in 2 files)']);
  });

  it('says the lookup did not complete, and lets no verdict read its silence as a clean result', async () => {
    const source: AdvisorySource = { name: 'stub', lookup: async () => { throw new Error('osv.dev answered 503'); } };
    const run = await analyzeProject(root, { vulnerabilities: source });
    expect(run.coverage.rules).toEqual({ run: every - 1, total: every });
    expect(run.coverage.evidenceSkipped).toEqual([
      { ruleId: 'dependency.known-vulnerability', needId: 'vulnerabilities.lookup', state: 'failed', reason: 'the lookup of known vulnerabilities did not complete (osv.dev answered 503)' },
    ]);
    expect(describeCoverage(run.coverage)).toBe(`${every - 1} of ${every} rules ran; the lookup of known vulnerabilities did not complete (osv.dev answered 503): dependency.known-vulnerability.`);
    expect(isConclusive(run.coverage)).toBe(false);
    expect(coverageReport(run.coverage).evidence_skipped).toEqual([
      { rule_id: 'dependency.known-vulnerability', need_id: 'vulnerabilities.lookup', state: 'failed', reason: 'the lookup of known vulnerabilities did not complete (osv.dev answered 503)' },
    ]);
    // asked for and not obtained: the analysis did not finish what it set out to do, so no gate passes on it
    expect(evaluateGate({ opportunities: [], coverage: run.coverage })).toMatchObject({
      verdict: 'fail', notes: [],
      reasons: ['The analysis is incomplete (the lookup of known vulnerabilities did not complete (osv.dev answered 503)), so it cannot be said to pass.'],
    });
  });

  it('a rule turned off is said to be turned off, asked for or not', async () => {
    const source: AdvisorySource = { name: 'stub', lookup: async () => [] };
    const asked = await analyzeProject(root, { vulnerabilities: source, disabledRules: ['dependency.known-vulnerability'] });
    expect(asked.coverage).toMatchObject({ rules: { run: every - 1, total: every }, disabledRules: ['dependency.known-vulnerability'] });
    const not = await analyzeProject(root, { vulnerabilities: false, disabledRules: ['dependency.known-vulnerability'] });
    expect(not.coverage).toMatchObject({ rules: { run: every - optIn, total: every - optIn }, complete: true, disabledRules: [] });
  });

  it('is asked for by the project itself, in its configuration', async () => {
    expect(await asksForVulnerabilities(root)).toBe(false);
    const configured = await mkdtemp(join(tmpdir(), 'recurrsive-vulns-config-'));
    try {
      await mkdir(join(configured, '.recurrsive'));
      await writeFile(join(configured, '.recurrsive', 'config.yaml'), 'vulnerabilities:\n  lookup: true\n');
      expect(await asksForVulnerabilities(configured)).toBe(true);
      await writeFile(join(configured, '.recurrsive', 'config.yaml'), 'vulnerabilities:\n  lookup: "yes please"\n');
      expect(await asksForVulnerabilities(configured)).toBe(false);
      // What the repository says, as a choice: true, false, or nothing said
      expect(await vulnerabilityChoice(root)).toBeUndefined();
      await writeFile(join(configured, '.recurrsive', 'config.yaml'), 'vulnerabilities:\n  lookup: false\n');
      expect(await vulnerabilityChoice(configured)).toBe(false);
      await writeFile(join(configured, '.recurrsive', 'config.yaml'), 'version: "1"\n');
      expect(await vulnerabilityChoice(configured)).toBeUndefined();
    } finally {
      await rm(configured, { recursive: true, force: true });
    }
  });

  it('is decided by the most specific choice made: this run or project, then the repository, then the workspace', () => {
    expect(decideVulnerabilityLookup({})).toBe(false);
    expect(decideVulnerabilityLookup({ byDefault: true })).toBe(true);
    // A repository that says no is not asked about because a workspace's default says yes
    expect(decideVulnerabilityLookup({ repository: false, byDefault: true })).toBe(false);
    expect(decideVulnerabilityLookup({ repository: true, byDefault: false })).toBe(true);
    // A project's own choice on the server wins over both
    expect(decideVulnerabilityLookup({ chosen: false, repository: true, byDefault: true })).toBe(false);
    expect(decideVulnerabilityLookup({ chosen: true, repository: false, byDefault: false })).toBe(true);
  });

  it('is not asked when the repository says no, whatever the workspace\'s default', async () => {
    const declined = await mkdtemp(join(tmpdir(), 'recurrsive-vulns-declined-'));
    try {
      await mkdir(join(declined, '.recurrsive'));
      await writeFile(join(declined, '.recurrsive', 'config.yaml'), 'vulnerabilities:\n  lookup: false\n');
      await writeFile(join(declined, 'package.json'), JSON.stringify({ name: 'declined', version: '1.0.0', dependencies: { 'left-pad': '1.3.0' } }));
      const run = await analyzeProject(declined, { vulnerabilitiesByDefault: true });
      expect(run.coverage.asked ?? []).toEqual([]);
    } finally {
      await rm(declined, { recursive: true, force: true });
    }
  });
});
