/**
 * What git history says about a repository, read from a real repository
 * made here with fixed commit times: how often each file changed and by how
 * many people, renames followed, files that change together, a mass edit
 * left out of coupling, the window anchored to HEAD (so the same commit
 * gives the same history), and new files not yet committed.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HistoryFact } from '#core';
import { historyOf, isAutomated, isFix, readHistory, shownSubject } from '../history.js';

let repo = '';
let history: HistoryFact | undefined;
const DAY = 86_400;
const HEAD_TIME = 1_750_000_000; // 2025-06-15

function commit(files: Record<string, string>, author: string, at: number, message: string, remove: string[] = []): void {
  for (const [path, text] of Object.entries(files)) {
    execFileSync('mkdir', ['-p', join(repo, path, '..')]);
    execFileSync('sh', ['-c', `printf '%s' "$1" > "$2"`, 'sh', text, join(repo, path)]);
  }
  for (const path of remove) execFileSync('git', ['-C', repo, 'rm', '-q', path]);
  execFileSync('git', ['-C', repo, 'add', '-A']);
  const date = `@${at} +0000`;
  execFileSync('git', ['-C', repo, 'commit', '-q', '-m', message, '--author', `${author} <${author}@example.com>`], {
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_COMMITTER_NAME: 'ci', GIT_COMMITTER_EMAIL: 'ci@example.com' },
  });
}

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'history-'));
  await mkdir(join(repo, 'src'), { recursive: true });
  execFileSync('git', ['-C', repo, 'init', '-q', '-b', 'main']);
  // Outside the window (more than a year before HEAD): not counted
  commit({ 'src/old.ts': 'old', 'src/limits.ts': 'l0', 'types/models.ts': 'm0' }, 'ana', HEAD_TIME - 400 * DAY, 'start');
  // Six changes that touch the limits and the models together; ana four times, ben twice
  for (let i = 1; i <= 6; i++) {
    commit({ 'src/limits.ts': `l${i}`, 'types/models.ts': `m${i}` }, i <= 4 ? 'ana' : 'ben', HEAD_TIME - (100 - i) * DAY, `model ${i}`);
  }
  // The models alone, twice more
  commit({ 'types/models.ts': 'm7' }, 'ben', HEAD_TIME - 50 * DAY, 'model 7');
  commit({ 'types/models.ts': 'm8' }, 'ben', HEAD_TIME - 49 * DAY, 'model 8');
  // A rename: the history of src/engine.ts carries to src/core.ts
  commit({ 'src/engine.ts': 'e1\n'.repeat(20) }, 'ana', HEAD_TIME - 40 * DAY, 'engine');
  execFileSync('git', ['-C', repo, 'mv', 'src/engine.ts', 'src/core.ts']);
  commit({}, 'ana', HEAD_TIME - 30 * DAY, 'rename');
  commit({ 'src/core.ts': `${'e1\n'.repeat(20)}e2\n` }, 'ben', HEAD_TIME - 20 * DAY, 'core');
  // A mass edit of 31 files: counted as a change of each, never as coupling
  const mass: Record<string, string> = { 'src/limits.ts': 'fmt', 'types/models.ts': 'fmt' };
  for (let i = 0; i < 29; i++) mass[`gen/f${i}.ts`] = `f${i}`;
  commit(mass, 'cy', HEAD_TIME - 10 * DAY, 'format everything');
  // A new migration added a week before HEAD
  commit({ 'db/migrations/0002_drop.sql': 'drop table old;' }, 'ana', HEAD_TIME, 'drop old');
  // Not committed yet
  await writeFile(join(repo, 'src/new.ts'), 'new');
  const present = new Set(execFileSync('git', ['-C', repo, 'ls-files', '--cached', '--others', '--exclude-standard']).toString().split('\n').filter(Boolean));
  history = await readHistory(repo, present);
}, 60_000);

afterAll(() => rm(repo, { recursive: true, force: true }));

describe('history', () => {
  it('reads the window that ends at HEAD, whatever today is', () => {
    expect(history!.window).toEqual({
      since: new Date((HEAD_TIME - 365 * DAY) * 1000).toISOString(),
      until: new Date(HEAD_TIME * 1000).toISOString(),
      first: new Date((HEAD_TIME - 365 * DAY) * 1000).toISOString(),
      commits: 13,
      truncated: false,
    });
    expect(history!.authors).toBe(3);
  });

  it('counts each file\'s commits and authors in the window, and who did most', () => {
    expect(history!.files['src/limits.ts']).toMatchObject({ commits: 7, authors: 3, mainAuthorShare: 0.57 });
    expect(history!.files['types/models.ts']).toMatchObject({ commits: 9, authors: 3 });
    expect(history!.files['src/old.ts']).toBeUndefined(); // last changed before the window
  });

  it('follows a rename back to the file\'s older name', () => {
    expect(history!.files['src/core.ts']).toMatchObject({ commits: 3, authors: 2, added: new Date((HEAD_TIME - 40 * DAY) * 1000).toISOString() });
  });

  it('finds files that change together, leaving out a mass edit', () => {
    expect(history!.coupling).toMatchObject([{ a: 'src/limits.ts', b: 'types/models.ts', together: 6, degree: 0.75 }]);
  });

  it('keeps each commit and which files it changed, so a finding can show the commits it counted', () => {
    const subjects = (indexes: number[]) => indexes.map((i) => history!.commits[i]!.subject);
    expect(history!.commits).toHaveLength(history!.window.commits);
    expect(history!.commits[0]).toEqual({ id: expect.stringMatching(/^[0-9a-f]{10}$/), at: new Date(HEAD_TIME * 1000).toISOString(), subject: 'drop old', fix: false, files: 1 });
    // How many files each commit changed: what tells a mass edit from a change of a few files
    expect(history!.commits.find((c) => c.subject === 'format everything')!.files).toBe(31);
    // A file's changes, newest first: as many as its count, the rename's older name included
    expect(subjects(history!.files['src/limits.ts']!.changes)).toEqual(['format everything', 'model 6', 'model 5', 'model 4', 'model 3', 'model 2', 'model 1']);
    expect(subjects(history!.files['src/core.ts']!.changes)).toEqual(['core', 'rename', 'engine']);
    // A pair's shared commits are the ones counted: the mass edit changed both and is not among them
    expect(subjects(history!.coupling[0]!.shared)).toEqual(['model 6', 'model 5', 'model 4', 'model 3', 'model 2', 'model 1']);
    // Nobody's name or address is in what is kept
    expect(JSON.stringify(history)).not.toMatch(/ana|ben|example\.com/);
  });

  it('keeps a subject without the credentials and addresses it may hold, cut to a line', () => {
    expect(shownSubject('fix: rotate key AKIAIOSFODNN7EXAMPLE reported by dev@example.com')).toBe('fix: rotate key AKIA… (20 chars) reported by [address]');
    expect(shownSubject(`  ${'x'.repeat(500)}`)).toHaveLength(200);
    // A first line of any length can be committed: reading one takes no time to speak of
    const started = Date.now();
    shownSubject(`${'a.b-c+d'.repeat(40_000)}@`);
    expect(Date.now() - started).toBeLessThan(200);
  });

  it('says when a file was added, and which files no commit holds yet', () => {
    expect(history!.files['db/migrations/0002_drop.sql']?.added).toBe(new Date(HEAD_TIME * 1000).toISOString());
    expect(history!.uncommitted).toEqual(['src/new.ts']);
  });

  it('says a shallow clone cuts the window short', async () => {
    const shallow = await mkdtemp(join(tmpdir(), 'shallow-'));
    try {
      execFileSync('git', ['clone', '-q', '--depth', '3', `file://${repo}`, shallow]);
      const present = new Set(execFileSync('git', ['-C', shallow, 'ls-files']).toString().split('\n').filter(Boolean));
      const cut = await readHistory(shallow, present);
      expect(cut!.window.truncated).toBe(true);
      expect(cut!.window.commits).toBe(2); // the boundary commit lists every file as added: left out
      expect(cut!.window.first).toBe(new Date((HEAD_TIME - 10 * DAY) * 1000).toISOString()); // the oldest commit read
    } finally {
      await rm(shallow, { recursive: true, force: true });
    }
  });

  it('takes a clone that begins before the window for the whole of it, as a server fetches one: by the date, and one step past it', async () => {
    const dated = await mkdtemp(join(tmpdir(), 'dated-'));
    try {
      execFileSync('git', ['clone', '-q', '--depth', '1', `file://${repo}`, dated]);
      execFileSync('git', ['-C', dated, 'fetch', '-q', `--shallow-since=${HEAD_TIME - 365 * DAY}`, 'origin']);
      const present = new Set(execFileSync('git', ['-C', dated, 'ls-files']).toString().split('\n').filter(Boolean));
      // Fetched to the window's start, it begins at the window's first commit: nothing in it says whether more came before
      expect((await readHistory(dated, present))!.window.truncated).toBe(true);
      execFileSync('git', ['-C', dated, 'fetch', '-q', '--deepen=1', 'origin']);
      // One step further it begins at a commit older than the window: the window is all there, and read as a complete clone's is
      const whole = await readHistory(dated, present);
      expect(whole!.window).toEqual((await readHistory(repo, present))!.window);
      expect(whole!.window.truncated).toBe(false);
    } finally {
      await rm(dated, { recursive: true, force: true });
    }
  });

  it('reads a subdirectory\'s own history, with paths as its analysis names them', async () => {
    const sub = await readHistory(join(repo, 'src'), new Set(['limits.ts', 'core.ts', 'old.ts', 'new.ts']));
    expect(sub!.window.commits).toBe(10); // the commits that touched src/: six model changes, engine, rename, core, the mass edit
    expect(sub!.files['limits.ts']).toMatchObject({ commits: 7 });
    expect(sub!.files['core.ts']).toMatchObject({ commits: 3 });
    expect(Object.keys(sub!.files).sort()).toEqual(['core.ts', 'limits.ts']);
    expect(sub!.uncommitted).toEqual(['new.ts']);
  });

  it('has nothing to say outside a git repository', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'plain-'));
    try {
      expect(await readHistory(plain, new Set())).toBeUndefined();
    } finally {
      await rm(plain, { recursive: true, force: true });
    }
  });
});

describe('what history says about fixes and people', () => {
  it('reads a repair from a commit subject, and nothing else from it', () => {
    for (const subject of [
      'fix: clear trailer state when removing all trailers (#6845)',
      'fix(reply): send stream trailers after the stream finishes',
      'Fix file limit (#1613)',
      'hotfix docx',
      'Revert "Add file size limit for uploads"',
      'Resolve dashboard crashes and graph entity duplication',
      'security: fix 5 critical vulnerabilities found in review',
      'net/http: fix panic on an empty header', // a prefix that names a part of the code is not a type
    ]) expect(isFix(subject), subject).toBe(true);
    for (const subject of [
      'feat: add Reply.prototype.mediaType (#6932)',
      'feat: team invites, password management, audit fixes', // its author's type says what it is: a feature
      'perf(query): fix the slow path by caching',
      'docs: fix typo in the guide',
      'chore(deps): fix lockfile',
      'test: fix flaky websocket test',
      'Fix typo',
      'Outcomes: a disappearance is not a fix; respect archive decisions',
      'Add prefix option to the router',
    ]) expect(isFix(subject), subject).toBe(false);
  });

  it('reads "fix" as a repair where the commit does it or is one, in the words people write', () => {
    for (const subject of [
      '🐛 Fix welcome page to show logged-in user (#1218)', // after an emoji, a tag, a number
      '[sniffer-agent] Fix mixed flag issue',
      '#2149 Fixed upload issue',
      'add timezone to revenue chartData. Fix min/max date for 7day value', // a later clause
      'Disable website select for saved report; fixes delete website routing',
      'This fixes the limit for uploads',
      'Change the loader to fix startup',
      'Re-fix potential focus issues and expand test coverage',
      'minor fix', 'registration form fix', 'tmp fix', 'Proper fix.', 'FULL FIX', // what the commit is
      'Minor fixes', 'Some style fixes.', 'auth fixes (#1228)', 'further fixes around project assignment in the seeds file',
      'Added Persistent Authentication, IDOR vuln & some fixes',
      'Small fix to realtime users count.',
      'backported fix from 2.x for app.all() del method',
      'A fix for the upload limit', 'Quick fix for #12',
      'Closes the gap, fixes #431', 'fix PROJ-12 in the importer',
      'Fixed headers.', 'Fixed grid lines on bar chart.', 'Fixed column name for pageviews.', // done, though the next word could be a thing that stays
      'GWEI fixed - indentation issue persists', 'DB reset script fixed to avoid pasting it in the Mongo shell',
      'The whole-product review, recorded; what it found said and not true, fixed',
      'Started fixing HTTP client',
      'Fix the "Save" button', 'Reverted "feat: new header"',
      'Reapply "Fix scripts that use the old stats filename"',
      'Fix OPTIONS responses to include the HEAD method', 'Fix buttons / dropdown values', 'Fix hint semantic on data export page', // the imperative, whatever is fixed
    ]) expect(isFix(subject), subject).toBe(true);
  });

  it('does not count what only quiets the build, the tests, the types or a linter: none of them is a fault of what the code does', () => {
    for (const subject of [
      'fix: resolve all lint errors and expand package READMEs', 'fix: final lint cleanup — eqeqeq null exception, type imports', 'fix: use optional chaining to fix lint errors (#1485)',
      '#2149 Fixed lint issue', 'Auto-fix linting issues', 'lint fix', 'Lint fix.', 'Fix linting errors and nonsense tests', 'Modernize components / fix lint', 'Fix SCSS warnings',
      'fix PageHeader type errors', 'Fix TypeScript issues', 'Fix typescript error on build', 'fix the types',
      'Fixed Docker build.', 'fix docker build error', 'github: fix the ci', 'fix(ci): run required checks for fork pull requests',
      'fix failed attribution tests', 'Exclude /api/config from the OpenAPI spec and fix unit tests', '✅ Fix sign-up test race (#2422)', 'frontend test fix',
      'Fix selector for the checkbox in login component tests', 'Fix formatting',
    ]) expect(isFix(subject), subject).toBe(false);
    for (const subject of [
      'typescript fixes, replayer close error, show page toggle fix.', // a fault of the product among them
      'fix attribution parameters bug and add tests', 'Fix excludeBounce query, simplify it for performance, add tests',
      'fix minute label formatting', 'fix revenue type', 'Fix duplicate data types using dominant logic', // the product's own
      'fix: linter panics on an empty file', 'Fix the test button', 'Fix buildings without an address', 'fix: build the labels from the local date',
    ]) expect(isFix(subject), subject).toBe(true);
  });

  it('does not read it as one where the commit speaks of a fix: a product that fixes things says the word all the time', () => {
    for (const subject of [
      'What a change introduces is shown with its code and its fix',
      'The website shows the product: a real result, its fix and its check',
      'A vulnerable package\'s finding says what is true of the fix it names',
      'A plan says how a fix made from the history is verified',
      'A fix made next to a suppression is a fix: count the two apart',
      'Fixing what an analysis showed, and analyzing again, is a fix',
      'An opportunity read top to bottom: the code, the fix, the decision',
      'Record the analysis in production after the validation fix',
      'ROADMAP: the contract\'s fixes and the history plans verified in production',
      'trigger: rebuild with collector fix (is_source + absolute_path)',
      'added secure fix feature for all standalone labs', 'Show the fix prompt beside the code', // a feature with the word in its name
      'lint: add --fix flag to the script',
      'Improve wording of Fix 1 for the challenge',
      'fixed width for github example css', 'Use fixed-size buffers', 'Keep sidenav menu scrollable with fixed user footer', // what stays as it is
      'Add the "Fix it" button to a finding', 'Add “Fix It”-part of a coding challenge', 'Reapply "feat: a quick fix menu"', // a name, between quotes
      'Support configurable session salt rotation with fixed salts and monthly defaults',
      'Make the public network a fixed default (#150)',
    ]) expect(isFix(subject), subject).toBe(false);
  });

  it('tells automated accounts from people by their address and name', () => {
    for (const email of [
      '49699333+dependabot[bot]@users.noreply.github.com', '29139614+renovate[bot]@users.noreply.github.com', 'bot@renovateapp.com', 'release-bot@example.com',
      // an address nobody reads is not a person's: what coding agents commit from
      'noreply@vendor.example', 'no-reply@example.com', 'NoReply@example.com', 'donotreply@example.com', 'do-not-reply@example.com', 'noreply+agent@example.com',
    ]) expect(isAutomated(email), email).toBe(true);
    for (const email of [
      'ana@example.com', 'abbott@example.com', 'robot.dev@example.com',
      // GitHub's privacy address: the domain says no-reply, the account is a person's
      '12345+ana@users.noreply.github.com',
      'noreplying@example.com', 'ana.noreply@example.com',
    ]) expect(isAutomated(email), email).toBe(false);
    // an app account is one by its name, whatever address it commits from
    expect(isAutomated('ops@example.com', 'release-please[bot]')).toBe(true);
    expect(isAutomated('ops@example.com', 'Ana')).toBe(false);
  });

  it('does not count a mass edit as a fix of each file it changed', () => {
    const change = (path: string) => ({ status: 'M', path });
    const everywhere = Array.from({ length: 31 }, (_, i) => change(`src/f${i}.ts`));
    const h = historyOf([
      { id: 'c3', time: 300, author: 'ana@example.com', subject: 'fix: lint everywhere', fix: true, changes: everywhere },
      { id: 'c2', time: 200, author: 'ana@example.com', subject: 'fix: f0 rounds down', fix: true, changes: [change('src/f0.ts')] },
      { id: 'c1', time: 100, author: 'ana@example.com', subject: 'add f0', fix: false, changes: [change('src/f0.ts')] },
    ], new Set(everywhere.map((c) => c.path)));
    expect(h.commits.map((c) => c.files)).toEqual([31, 1, 1]);
    // It changed each file, and repaired none of them in particular
    expect(h.files['src/f0.ts']).toMatchObject({ commits: 3, fixes: 1 });
    expect(h.files['src/f1.ts']).toMatchObject({ commits: 1, fixes: 0 });
    // The repository's count is of subjects that say "fix"
    expect(h.fixes).toBe(2);
  });

  it('counts fixes per file, people without bots, who works regularly, and when a file\'s main author was last seen', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'people-'));
    const at = (daysBefore: number) => `@${HEAD_TIME - daysBefore * DAY} +0000`;
    const write = (path: string, text: string) => {
      execFileSync('mkdir', ['-p', join(dir, path, '..')]);
      execFileSync('sh', ['-c', `printf '%s' "$1" > "$2"`, 'sh', text, join(dir, path)]);
    };
    const save = (subject: string, name: string, email: string, daysBefore: number) => {
      execFileSync('git', ['-C', dir, 'add', '-A']);
      execFileSync('git', ['-C', dir, 'commit', '-q', '-m', subject, '--author', `${name} <${email}>`], {
        env: { ...process.env, GIT_AUTHOR_DATE: at(daysBefore), GIT_COMMITTER_DATE: at(daysBefore), GIT_COMMITTER_NAME: 'ci', GIT_COMMITTER_EMAIL: 'ci@example.com' },
      });
    };
    try {
      execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main']);
      // ana: 11 commits on src/a.ts, 4 of them fixes; last seen 200 days before HEAD
      for (let i = 0; i < 11; i++) {
        write('src/a.ts', `a${i}`);
        save(i % 3 === 0 ? `fix: a case ${i}` : `feat: a step ${i}`, 'Ana', 'ana@example.com', 300 - i * 10);
      }
      // ben: 10 commits on src/b.ts, the last at HEAD; one of them also touches src/a.ts
      for (let i = 0; i < 10; i++) {
        write('src/b.ts', `b${i}`);
        if (i === 0) write('src/a.ts', 'a-ben');
        save(`feat: b step ${i}`, 'Ben', 'ben@example.com', i === 9 ? 0 : 150 - i * 10);
      }
      // a bot bumps a dependency and reformats src/a.ts, three times
      for (let i = 0; i < 3; i++) {
        write('src/a.ts', `a-bot${i}`);
        write('package.json', `{"v":${i}}`);
        save(`chore(deps): bump x to ${i}`, 'dependabot[bot]', '49699333+dependabot[bot]@users.noreply.github.com', 40 - i);
      }
      write('src/c.ts', 'c');
      save('feat: c', 'Cy', 'cy@example.com', 20);
      // a coding agent writes src/d.ts: twelve commits from an address nobody reads, two from a plain one under the same name
      for (let i = 0; i < 14; i++) {
        write('src/d.ts', `d${i}`);
        save(`feat: d step ${i}`, 'Agent', i < 12 ? 'noreply@vendor.example' : 'agent@vendor.example', 100 - i);
      }
      // HEAD is ben's last commit time: make it the newest
      write('src/b.ts', 'b-last');
      save('feat: b last', 'Ben', 'ben@example.com', 0);
      const present = new Set(execFileSync('git', ['-C', dir, 'ls-files']).toString().split('\n').filter(Boolean));
      const h = await readHistory(dir, present);
      expect(h).toMatchObject({ authors: 3, regularAuthors: 2, fixes: 4 }); // ana, ben, cy; ana and ben regular; the bot and the agent are nobody
      expect(h!.window.commits).toBe(40);
      // src/a.ts: 15 commits (11 ana, 1 ben, 3 bot); of the 12 people made, ana made 11
      expect(h!.files['src/a.ts']).toMatchObject({ commits: 15, fixes: 4, authors: 2, mainAuthorShare: 0.92, mainAuthorLastActive: new Date((HEAD_TIME - 200 * DAY) * 1000).toISOString() });
      expect(h!.files['src/b.ts']).toMatchObject({ commits: 11, fixes: 0, authors: 1, mainAuthorShare: 1, mainAuthorLastActive: new Date(HEAD_TIME * 1000).toISOString() });
      // only a bot changed it: no person knows it by its history
      expect(h!.files['package.json']).toMatchObject({ commits: 3, authors: 0, mainAuthorShare: 0 });
      // only an agent changed it, under both its addresses: fourteen changes, and no person who made one
      expect(h!.files['src/d.ts']).toMatchObject({ commits: 14, authors: 0, automatedCommits: 14, mainAuthorShare: 0 });
      expect(h!.files['src/a.ts']).toMatchObject({ commits: 15, authors: 2, automatedCommits: 3 });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
