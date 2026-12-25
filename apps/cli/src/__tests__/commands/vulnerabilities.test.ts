/**
 * `recurrsive analyze --vulnerabilities`: the lookup of known vulnerabilities
 * from the CLI, on a small project with a lockfile. Everything is real (the
 * lockfile reader, the rule, the report, the gate) except the advisory
 * database: `fetch` answers as osv.dev's API documents, the network boundary.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Finding, Opportunity } from '@recurrsive/core';
import { runCli } from '../helpers/run-cli.js';

let dir = '';
/** What the database was asked, and whether it answers. */
let asked: Array<{ name: string; version: string }> = [];
let down = false;

const ADVISORY = {
  id: 'GHSA-35jh-r3h4-6jhm',
  aliases: ['CVE-2021-23337'],
  summary: 'Command Injection in lodash',
  database_specific: { severity: 'HIGH' },
  affected: [{ package: { ecosystem: 'npm', name: 'lodash' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.21' }] }] }],
};

const osv = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (!url.startsWith('https://api.osv.dev/')) return new Response('not the advisory database', { status: 404 });
  if (down) return new Response('busy', { status: 503 });
  if (url.endsWith('/v1/querybatch')) {
    const queries = (JSON.parse(String(init?.body)) as { queries: Array<{ package: { name: string }; version: string }> }).queries;
    asked.push(...queries.map((q) => ({ name: q.package.name, version: q.version })));
    return Response.json({ results: queries.map((q) => (q.package.name === 'lodash' && q.version === '4.17.20' ? { vulns: [{ id: ADVISORY.id, modified: '2026-01-01T00:00:00Z' }] } : {})) });
  }
  return Response.json(ADVISORY);
}) as typeof fetch;

const findings = async (): Promise<Finding[]> => JSON.parse(await readFile(join(dir, '.recurrsive', 'findings.json'), 'utf8')) as Finding[];
const known = (all: Finding[]): Finding[] => all.filter((f) => f.metadata?.['rule_id'] === 'dependency.known-vulnerability');

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-cli-vulns-'));
  await mkdir(join(dir, 'src'));
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'shop', version: '1.0.0', private: true, dependencies: { lodash: '^4.17.20', '@acme/billing': '^2.0.0' } }, null, 2));
  await writeFile(join(dir, 'package-lock.json'), JSON.stringify({
    name: 'shop', lockfileVersion: 3,
    packages: { '': { name: 'shop', version: '1.0.0' }, 'node_modules/lodash': { version: '4.17.20' }, 'node_modules/@acme/billing': { version: '2.0.0' }, 'node_modules/ms': { version: '2.1.3' } },
  }, null, 2));
  await writeFile(join(dir, '.npmrc'), '@acme:registry=https://npm.acme.example/\n');
  await writeFile(join(dir, 'src', 'index.ts'), "import { template } from 'lodash';\nexport const page = (name: string): string => template('<%= name %>')({ name });\n");
  await writeFile(join(dir, '.gitignore'), '.recurrsive/\n');
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' };
  execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: dir });
  execFileSync('git', ['add', '--all'], { cwd: dir });
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'test: a shop'], { cwd: dir, env });
}, 60_000);

afterAll(async () => rm(dir, { recursive: true, force: true }));

beforeEach(() => {
  asked = [];
  down = false;
  vi.stubGlobal('fetch', osv);
});
afterEach(() => vi.unstubAllGlobals());

describe('recurrsive analyze --vulnerabilities', () => {
  it('asks nothing unless asked to', async () => {
    const run = await runCli(dir, 'analyze', dir);
    expect(run.exitCode, run.output.slice(-400)).toBe(0);
    expect(asked).toEqual([]);
    expect(run.output).not.toContain('Asked:');
    expect(run.output).not.toContain('Rules:'); // every rule of this analysis ran
    expect(known(await findings())).toEqual([]);
  });

  it('asks about what the lockfile installs, less the names the project keeps to itself, and reports what is found', async () => {
    const run = await runCli(dir, 'analyze', dir, '--vulnerabilities');
    expect(run.exitCode, run.output.slice(-400)).toBe(0);
    // what the lockfile installs, then the version about to be named as the fix
    expect(asked).toEqual([{ name: 'lodash', version: '4.17.20' }, { name: 'ms', version: '2.1.3' }, { name: 'lodash', version: '4.17.21' }]);
    expect(run.output).toMatch(/Asked: +osv\.dev was asked about 2 installed package versions: 1 has known vulnerabilities\. 1 more was not sent: its name is under a scope the project keeps on a registry of its own\./);
    const [found, ...others] = known(await findings());
    expect(others).toEqual([]);
    expect(found).toMatchObject({ severity: 'high', locations: [{ file: 'package.json', start_line: 6 }] });
    expect(found!.description).toContain('`lodash` 4.17.20 has 1 known vulnerability: GHSA-35jh-r3h4-6jhm (high): Command Injection in lodash. Version 4.17.21 is the first that fixes it. Here, the product imports it in 1 file.');
    // the report of the analysis says what was asked, with what ran
    const report = await readFile(join(dir, '.recurrsive', 'reports', 'analysis-report.md'), 'utf8');
    expect(report).toMatch(/All \d+ rules ran\. osv\.dev was asked about 2 installed package versions/);
    expect(report).toContain('Installed packages with known vulnerabilities');
    // the fix is within what the manifest asks for: the command that takes it, whole and on a line of its own, wherever the opportunity is read
    expect(report).toContain('npm update lodash');
    const opportunities = JSON.parse(await readFile(join(dir, '.recurrsive', 'opportunities.json'), 'utf8')) as Opportunity[];
    const { id } = opportunities.find((o) => o.title.startsWith('Installed packages with known vulnerabilities'))!;
    const shown = await runCli(dir, 'opportunities', id.slice(0, 8));
    expect(shown.output).toMatch(/How to Fix It[^]*Start here:[^]*Take each to its fixed version or a later one: what needs them allows it already\.\n +npm update lodash\n/);
    expect((await runCli(dir, 'opportunities', '--prompt', id.slice(0, 8))).output).toContain('Run: npm update lodash');
  });

  it('asks in every run when the project\'s configuration says so', async () => {
    await mkdir(join(dir, '.recurrsive'), { recursive: true });
    await writeFile(join(dir, '.recurrsive', 'config.json'), JSON.stringify({ version: '1', project: { name: 'shop' }, vulnerabilities: { lookup: true } }));
    try {
      const run = await runCli(dir, 'analyze', dir);
      expect(run.exitCode, run.output.slice(-400)).toBe(0);
      expect(asked.map((a) => a.name)).toEqual(['lodash', 'ms', 'lodash']);
      expect(run.output).toMatch(/Asked: +osv\.dev was asked about 2 installed package versions/);
    } finally {
      await rm(join(dir, '.recurrsive', 'config.json'));
    }
  });

  it('says the lookup did not complete, and the gate does not pass on it', async () => {
    down = true;
    const run = await runCli(dir, 'analyze', dir, '--vulnerabilities', '--fail-on', 'critical');
    expect(run.output).toMatch(/Rules: +\d+ of \d+ rules ran; the lookup of known vulnerabilities did not complete \(osv\.dev answered 503\): dependency\.known-vulnerability\./);
    expect(run.output).toContain('The analysis is incomplete (the lookup of known vulnerabilities did not complete (osv.dev answered 503)), so it cannot be said to pass.');
    expect(run.exitCode).toBe(2);
    expect(run.output).not.toContain('Asked:');
  });
});
