/**
 * What a change does, on a real git repository: the sample app committed as
 * the base, then edited in the working tree, and judged against its base.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { analyzeChange, leadsNowhereLine, headDescription, notJudgedLine, toCheckYourself, type SideAnalysis } from '../change.js';
import { DEFAULT_GATE, withFailOn } from '../gate.js';
import { analyzeProject } from '../pipeline.js';
import { coverageReport } from '../coverage.js';
import { PRODUCT } from '#core';

const FIXTURE = resolve(__dirname, 'fixtures/sample-app');
const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: `${PRODUCT.name} Fixture`, GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: `${PRODUCT.name} Fixture`, GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};
let root: string;
let dir: string;
const git = (...args: string[]): string => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: dir, env: ENV, encoding: 'utf8' }).trim();

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'change-'));
  dir = join(root, 'sample-app');
  await cp(FIXTURE, dir, { recursive: true });
  git('init', '--quiet', '--initial-branch=main');
  git('add', '--all');
  git('commit', '--quiet', '-m', 'base');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('what a change does', () => {
  it('says what it introduces, fixes and suppresses, judges what it introduces by the gate, and leaves no worktree behind', async () => {
    // Fix: the container's two findings go with its Dockerfile, which was also the only thing that started the
    // package: its unused modules can no longer be judged, and are not counted as fixed
    await rm(join(dir, 'Dockerfile'));
    // Introduce: a second handler written like the first
    await cp(join(dir, 'src/server.ts'), join(dir, 'src/server-copy.ts'));
    // Suppress: a decision written in the code, not a fix
    const config = join(dir, 'src/config.ts');
    const key = `'${['AKIA', 'Z7TQ4M2XPLR9W3HC'].join('')}';`;
    await writeFile(config, (await readFile(config, 'utf8')).replace(key, `${key} // ${PRODUCT.ignoreMarker} security.hardcoded-credential -- a key written for the tests, of no account`));

    const report = await analyzeChange(dir, { base: 'HEAD' });

    expect(report.base).toEqual({ ref: 'HEAD', commit: git('rev-parse', 'HEAD') });
    expect(report.head.uncommitted).toEqual(['Dockerfile', 'src/config.ts', 'src/server-copy.ts']);
    expect(headDescription(report.head)).toBe(`${report.head.commit!.slice(0, 10)} with 3 uncommitted files (Dockerfile, src/config.ts, src/server-copy.ts)`);
    expect(report.fixed.map((c) => c.rule).sort()).toEqual(['security.container-runs-as-root', 'security.unpinned-base-image']);
    expect(report.fixed.every((c) => c.after === 0 && c.before === 1)).toBe(true);
    // Of what is fixed, what no analysis sees is said, once
    expect(toCheckYourself([...report.fixed, ...report.fixed])).toEqual([expect.stringMatching(/^Give the volumes the container has already written to its new user/)]);
    expect(report.suppressed.every((c) => c.check_yourself === undefined)).toBe(true);
    expect(report.noLongerAssessed.map((c) => c.locations[0]!.file).sort()).toEqual(['src/App.tsx', 'src/config.ts', 'src/llm.ts']);
    expect(report.noLongerAssessed.every((c) => c.rule === 'architecture.unused-export')).toBe(true);
    expect(report.suppressed.map((c) => c.rule)).toEqual(['security.hardcoded-credential']);

    // What it introduces is in the copy (a finding that grew counts its new occurrences), or is the project's: past 10
    // source files, a project is expected to say how to report a vulnerability. The copy's high findings fail the gate
    expect(report.introduced.length).toBeGreaterThan(3);
    for (const c of report.introduced) {
      if (c.rule === 'docs.missing-security-policy') expect(c).toMatchObject({ before: 0, after: 1 });
      else expect(c.locations.map((l) => l.file), c.rule).toContain('src/server-copy.ts');
    }
    expect(report.introduced.find((c) => c.rule === 'api.spec-drift')).toMatchObject({ before: 5, after: 8 });
    const sql = report.introduced.find((c) => c.rule === 'security.sql-built-from-input')!;
    expect(sql).toMatchObject({ severity: 'high', before: 0, after: 1, gate: 'fail' });
    expect(report.introduced.find((c) => c.rule === 'performance.sequential-await-in-loop')?.gate).toBeUndefined();
    expect(report.verdict).toBe('fail');
    expect(report.summary).toMatch(/^This change introduces \d+ findings \(\d+ the gate fails on, \d+ it warns on\), fixes 2 findings and suppresses 1 finding\. 3 findings can no longer be judged \(not counted as fixed\)\. It does not pass: It introduces \d+ findings the gate fails on\.$/);
    expect(report.rules).toContain('Fails on what the code added to an open opportunity at "high" or above');

    // Rules that read the history are named as not judged, with why
    expect(report.notJudged.rules).toEqual(expect.arrayContaining(['reliability.defect-prone-file']));
    expect(report.notJudged.reason).toContain('history');
    // In a sentence a person reads at every run: how many and why, their names being in the data
    expect(notJudgedLine(report)).toBe(`${report.notJudged.rules.length} rules that read the git history are not asked of a change: they judge the branch.`);
    expect(notJudgedLine({ notJudged: { ...report.notJudged, rules: [] } })).toBe('');

    // The base's worktree is gone
    expect(git('worktree', 'list').split('\n')).toHaveLength(1);
  }, 120_000);

  it('passes a change that only fixes, and answers an unchanged tree without analyzing a base', async () => {
    const unchanged = await analyzeChange(dir, { base: 'HEAD' });
    expect(unchanged).toMatchObject({ introduced: [], fixed: [], suppressed: [], verdict: 'pass', summary: 'This change introduces no finding. It passes.' });

    await rm(join(dir, 'app.py'));
    const fixes = await analyzeChange(dir, { base: 'HEAD' });
    expect(fixes.introduced).toEqual([]);
    expect(fixes.fixed.length).toBeGreaterThan(0);
    expect(fixes.verdict).toBe('pass');
    expect(fixes.summary).toMatch(/^This change introduces no finding and fixes \d+ findings\. It passes\.$/);
  }, 120_000);

  it('judges a branch against where it leaves the default branch, and analyzes a base commit once', async () => {
    git('checkout', '--quiet', '-b', 'feature');
    await rm(join(dir, 'Dockerfile'));
    git('commit', '--quiet', '-am', 'remove the container');
    const kept = new Map<string, SideAnalysis>();
    let analyses = 0;
    const cache = {
      read: async (key: string) => kept.get(key),
      write: async (key: string, value: SideAnalysis) => { analyses++; kept.set(key, value); },
    };
    const first = await analyzeChange(dir, { cache });
    expect(first.base).toEqual({ ref: 'where HEAD leaves main', commit: git('rev-parse', 'main') });
    expect(first.head.uncommitted).toEqual([]);
    expect(first.fixed.map((c) => c.rule).sort()).toEqual(['security.container-runs-as-root', 'security.unpinned-base-image']);
    expect(first.noLongerAssessed).toHaveLength(3);
    await analyzeChange(dir, { cache });
    expect(analyses).toBe(1);

    await expect(analyzeChange(dir, { base: 'no-such-branch' })).rejects.toThrow('No commit "no-such-branch" in this repository.');
  }, 120_000);

  it('says what it introduces in full: what is wrong, the code on the lines the change wrote, and the fix', async () => {
    const lines = (await readFile(join(dir, 'src/server.ts'), 'utf8')).split('\n');
    const wrote = ["app.post('/cats', async (req, res) => {", "  const rows = await db.query(`SELECT * FROM cats WHERE name = '${req.body.name}'`);", '  res.json({ rows });', '});'];
    await writeFile(join(dir, 'src/server.ts'), [...lines, ...wrote].join('\n'));
    const at = lines.length + 2;
    const sqlOf = async (options: Parameters<typeof analyzeChange>[1]) => (await analyzeChange(dir, options)).introduced.find((c) => c.rule === 'security.sql-built-from-input')!;

    // The file held one such query before: the place shown is the one the change wrote
    const sql = await sqlOf({ base: 'HEAD' });
    expect(sql).toMatchObject({ before: 1, after: 2, detail: { on_written_lines: true, code_note: null, known_as: expect.arrayContaining([expect.objectContaining({ name: 'CWE-89' })]) } });
    expect(sql.detail!.fix).toContain('bound parameters');
    expect(sql.detail!.locations.map((l) => l.start_line)).toEqual([at]);
    expect(sql.detail!.locations[0]!.code!.lines.find((l) => l.n === at)!.text).toBe(wrote[1]);

    // On its host only where the commit is there, and never for a file the working tree changes on top of it
    git('remote', 'add', 'origin', 'https://github.com/acme/cats.git');
    git('commit', '--quiet', '-am', 'cats');
    const head = git('rev-parse', 'HEAD');
    expect((await sqlOf({ base: 'HEAD~1' })).detail!.locations[0]!.url).toBeUndefined();
    git('update-ref', 'refs/remotes/origin/cats', head);
    expect((await sqlOf({ base: 'HEAD~1' })).detail!.locations[0]!.url).toBe(`https://github.com/acme/cats/blob/${head}/src/server.ts#L${at}`);
    await writeFile(join(dir, 'src/server.ts'), [...lines, ...wrote, '// more'].join('\n'));
    expect((await sqlOf({ base: 'HEAD~1' })).detail!.locations[0]!.url).toBeUndefined();

    // A repository that keeps no code with its results shows none here either, and says so
    await mkdir(join(dir, PRODUCT.folder), { recursive: true });
    await writeFile(join(dir, `${PRODUCT.folder}/config.json`), JSON.stringify({ output: { code: false } }));
    const without = (await sqlOf({ base: 'HEAD~1' })).detail!;
    expect(without.locations.every((l) => l.code === undefined)).toBe(true);
    expect(without.code_note).toContain('output.code');
  }, 240_000);

  it('says which imports it leaves leading to no file, and not those that led nowhere before it', async () => {
    const server = join(dir, 'src/server.ts');
    const before = await readFile(server, 'utf8');
    await writeFile(server, `import { gone } from './gone.js';\n${before}`);
    git('commit', '--quiet', '-am', 'one that led nowhere already');
    // What a build makes is not written: a path the repository ignores is there when the code runs
    await writeFile(join(dir, '.gitignore'), 'build-output/\n');
    await writeFile(server, `import { gone } from './gone.js';\nimport { made } from './made-up.js';\nimport { built } from '../build-output/index.js';\nimport './styles.css';\n${before}`);
    await writeFile(join(dir, 'src/styles.css'), 'a {}\n');
    const report = await analyzeChange(dir, { base: 'HEAD' });
    expect(report.leadsNowhere).toEqual([{ file: 'src/server.ts', specifier: './made-up.js' }]);
    expect(leadsNowhereLine(report)).toBe('1 import leads to no file: src/server.ts imports `./made-up.js`.');
  }, 120_000);

  it('runs no program a repository names for its diffs', async () => {
    const ran = join(root, 'ran');
    git('config', 'diff.external', `sh -c 'touch ${ran}'`);
    git('config', 'diff.evil.textconv', `sh -c 'touch ${ran}; cat "$0"'`);
    await writeFile(join(dir, '.gitattributes'), '*.ts diff=evil\n');
    await cp(join(dir, 'src/server.ts'), join(dir, 'src/server-copy.ts'));
    await writeFile(join(dir, 'src/config.ts'), `${await readFile(join(dir, 'src/config.ts'), 'utf8')}\nexport const more = eval(process.argv[2]!);\n`);
    const report = await analyzeChange(dir, { base: 'HEAD' });
    // A file git does not track yet is written whole
    expect(report.introduced.find((c) => c.rule === 'security.sql-built-from-input')!.detail!.on_written_lines).toBe(true);
    await expect(readFile(ran)).rejects.toThrow('ENOENT');
  }, 120_000);

  it('judges what it introduces by the rules in force: a project that fails on critical only warns on high', async () => {
    await cp(join(dir, 'src/server.ts'), join(dir, 'src/server-copy.ts'));
    const rules = withFailOn(DEFAULT_GATE, 'critical');
    const report = await analyzeChange(dir, { base: 'HEAD', analyze: { gate: rules } });
    expect(report.introduced.find((c) => c.rule === 'security.sql-built-from-input')?.gate).toBe('warn');
    expect(report.verdict).toBe('pass');
  }, 120_000);

  it('an analysis says which files a rule ran over and could not judge, and why, wherever its coverage is said', async () => {
    await rm(join(dir, 'Dockerfile'));
    const run = await analyzeProject(dir, { gitHistory: false, vulnerabilities: false });
    const report = coverageReport(run.coverage);
    expect(report.not_assessed).toEqual([{
      rule_id: 'architecture.unused-export',
      files: expect.arrayContaining(['src/App.tsx', 'src/config.ts', 'src/llm.ts']),
      reason: expect.stringContaining('nothing in their package is known to start'),
    }]);
    expect(report.summary).toMatch(/architecture\.unused-export could not judge \d+ files: nothing in their package is known to start/);
    // with its container command, the package starts somewhere: every file is judged, and the sentence says only that all rules ran
    git('checkout', '--', 'Dockerfile');
    const whole = coverageReport((await analyzeProject(dir, { gitHistory: false, vulnerabilities: false })).coverage);
    expect(whole.not_assessed).toEqual([]);
  }, 120_000);
});

