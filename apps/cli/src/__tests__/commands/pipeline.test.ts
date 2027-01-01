/**
 * `change` in a pipeline: the built program, run with the environment and the
 * checkout each pipeline gives it, on real repositories. Nothing is given to
 * it but the command.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CLI = resolve(__dirname, '../../../dist/bin.js');
const work = mkdtempSync(join(tmpdir(), 'pipeline-'));
const origin = join(work, 'origin');
const author = { GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' };
const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, env: { ...process.env, ...author }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (file: string, text: string): void => { mkdirSync(join(origin, file, '..'), { recursive: true }); writeFileSync(join(origin, file), text); };
const commit = (message: string): string => { git(origin, 'add', '--all'); git(origin, 'commit', '--quiet', '-m', message); return git(origin, 'rev-parse', 'HEAD'); };

/** A route of Flask's that runs what a request says. */
const SHELL = (name: string): string => `import subprocess\nfrom flask import Flask, request\n\napp = Flask(__name__)\n\n\n@app.route("/${name}")\ndef ${name}():\n    return str(subprocess.call(request.args["cmd"], shell=True))\n`;
let forked: string;
let main: string;
let feature: string;
let merged: string;

beforeAll(() => {
  mkdirSync(origin);
  git(origin, 'init', '--quiet', '--initial-branch=main');
  git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  write('web/old.py', SHELL('old'));
  forked = commit('the base');
  git(origin, 'checkout', '--quiet', '-b', 'feature');
  write('web/new.py', SHELL('new'));
  feature = commit('a route');
  git(origin, 'checkout', '--quiet', 'main');
  // Main went on after the branch was made, with a flaw of its own: nothing of the change's
  write('web/others.py', SHELL('others'));
  main = commit('somebody else');
  git(origin, 'checkout', '--quiet', '--detach');
  git(origin, 'merge', '--quiet', '--no-ff', '-m', 'the merge a pipeline makes', 'feature');
  merged = git(origin, 'rev-parse', 'HEAD');
  git(origin, 'update-ref', 'refs/pull/7/merge', merged);
  git(origin, 'checkout', '--quiet', 'main');
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

let checkouts = 0;
/** A checkout as a pipeline makes one: what it needs of one commit, and nothing of its history. */
function checkout(ref: string): string {
  const dir = join(work, `checkout-${checkouts++}`);
  mkdirSync(dir);
  git(dir, 'init', '--quiet');
  git(dir, 'remote', 'add', 'origin', `file://${origin}`);
  git(dir, 'fetch', '--quiet', '--no-tags', '--depth=1', 'origin', ref);
  git(dir, 'checkout', '--quiet', '--detach', 'FETCH_HEAD');
  return dir;
}

function change(dir: string, env: Record<string, string>, ...args: string[]) {
  const { stdout, stderr, status } = spawnSync(process.execPath, [CLI, 'change', ...args], { cwd: dir, env: { ...process.env, NO_COLOR: '1', ...env }, encoding: 'utf8' });
  return { stdout, stderr, status };
}

/** What GitHub says of the event that started a job, in the file a job is told of. */
function event(body: object): string {
  const file = join(work, `event-${checkouts}.json`);
  writeFileSync(file, JSON.stringify(body));
  return file;
}

describe('GitHub Actions', () => {
  it('judges a pull request against what its merge stands on, from a checkout of one commit, and says each finding beside its line', () => {
    const summary = join(work, 'summary.md');
    writeFileSync(summary, 'what was there\n');
    // The base the event names is older than what the merge was made on
    const { stdout, status } = change(checkout('refs/pull/7/merge'), {
      GITHUB_ACTIONS: 'true', GITHUB_SHA: merged, GITHUB_BASE_REF: 'main', GITHUB_STEP_SUMMARY: summary, GITHUB_EVENT_PATH: event({ pull_request: { base: { sha: forked } } }),
    });
    const commands = stdout.split('\n').filter((line) => line.startsWith('::'));
    expect(commands).toEqual([expect.stringMatching(/^::(?:error|warning) file=web\/new\.py,line=9,.*title=[^:]+::.+%0A%0AHow to fix it: /)]);
    expect(stdout).toContain(main.slice(0, 10));
    expect(readFileSync(summary, 'utf8')).toMatch(/^what was there\n## What this change does\n/);
    expect(status).toBe(commands[0]!.startsWith('::error') ? 2 : 0);
  }, 60_000);

  it('judges a branch checked out as it is against where it left the other, fetching as much as that takes', () => {
    const { stdout } = change(checkout('feature'), { GITHUB_ACTIONS: 'true', GITHUB_SHA: merged, GITHUB_BASE_REF: 'main', GITHUB_EVENT_PATH: event({ pull_request: { base: { sha: main } } }) });
    expect(stdout).toContain(`Judged against ${forked}`);
    expect(stdout.match(/^::/gm)).toHaveLength(1);
  }, 60_000);

  it('judges a push against what the branch was', () => {
    const { stdout } = change(checkout('main'), { GITHUB_ACTIONS: 'true', GITHUB_SHA: main, GITHUB_EVENT_PATH: event({ before: forked }) });
    expect(stdout).toContain(`Judged against ${forked}`);
    expect(stdout).toMatch(/^::\w+ file=web\/others\.py/m);
  }, 60_000);

  it('asked for a format, prints that and nothing else', () => {
    const { stdout } = change(checkout('refs/pull/7/merge'), { GITHUB_ACTIONS: 'true', GITHUB_SHA: merged, GITHUB_EVENT_PATH: event({ pull_request: { base: { sha: main } } }) }, '--json');
    expect(JSON.parse(stdout)).toMatchObject({ base: { commit: main }, introduced: [{ locations: [{ file: 'web/new.py' }] }] });
  }, 60_000);

  it('prints code that commands nothing, whoever wrote it', () => {
    const dir = checkout('refs/pull/7/merge');
    writeFileSync(join(dir, 'web/new.py'), `${SHELL('new').trimEnd()}  # ##vso[task.setvariable variable=a]b ##[command]c\n`);
    const { stdout } = change(dir, { GITHUB_ACTIONS: 'true', GITHUB_SHA: merged, GITHUB_EVENT_PATH: event({ pull_request: { base: { sha: main } } }) });
    expect(stdout).toContain('# #vso[task.setvariable variable=a]b # #[command]c');
    expect(stdout).not.toMatch(/##(?:vso)?\[/);
  }, 60_000);

  it('says what to do when the base cannot be had', () => {
    const dir = checkout('refs/pull/7/merge');
    git(dir, 'remote', 'set-url', 'origin', `file://${join(work, 'gone')}`);
    const { stderr, stdout, status } = change(dir, { GITHUB_ACTIONS: 'true', GITHUB_SHA: merged, GITHUB_EVENT_PATH: event({ pull_request: { base: { sha: main } } }) });
    expect(`${stdout}${stderr}`).toContain('is not in this checkout and could not be fetched');
    expect(status).toBe(1);
  }, 60_000);
});

describe('the others', () => {
  it('GitLab CI/CD: writes the report a merge request shows, and says which word of the job keeps it', () => {
    const dir = checkout('feature');
    const { stdout } = change(dir, { GITLAB_CI: 'true', CI_PROJECT_DIR: dir, CI_MERGE_REQUEST_DIFF_BASE_SHA: forked, CI_MERGE_REQUEST_TARGET_BRANCH_SHA: '', CI_COMMIT_BEFORE_SHA: '0'.repeat(40) });
    expect(JSON.parse(readFileSync(join(dir, 'gl-code-quality-report.json'), 'utf8'))).toEqual([expect.objectContaining({ check_name: expect.stringContaining('.'), location: { path: 'web/new.py', lines: { begin: 9 } } })]);
    expect(stdout).toContain('codequality: gl-code-quality-report.json');
  }, 60_000);

  it('Azure Pipelines: names the branch alone, and is answered from the merge it made', () => {
    const temp = mkdtempSync(join(work, 'temp-'));
    const { stdout } = change(checkout('refs/pull/7/merge'), {
      TF_BUILD: 'True', SYSTEM_PULLREQUEST_TARGETBRANCH: 'refs/heads/main', BUILD_SOURCEBRANCH: 'refs/pull/7/merge', BUILD_SOURCEVERSION: merged, AGENT_TEMPDIRECTORY: temp,
    });
    expect(stdout.match(/^##vso\[task\.logissue type=\w+;sourcepath=web\/new\.py;linenumber=9;.*$/gm)).toHaveLength(1);
    const [, file] = /^##vso\[task\.uploadsummary\](.+)$/m.exec(stdout) ?? [];
    expect(readFileSync(file!, 'utf8')).toContain('## What this change does');
  }, 60_000);

  it('Bitbucket Pipelines: judges against the branch the pull request goes to', () => {
    const { stdout } = change(checkout('feature'), { BITBUCKET_BUILD_NUMBER: '3', BITBUCKET_PR_DESTINATION_BRANCH: 'main' });
    expect(stdout).toContain(`Judged against ${forked}`);
  }, 60_000);

  it('in a directory of the repository, names a place from its root', () => {
    const dir = checkout('refs/pull/7/merge');
    const { stdout } = change(join(dir, 'web'), { GITHUB_ACTIONS: 'true', GITHUB_SHA: merged, GITHUB_EVENT_PATH: event({ pull_request: { base: { sha: main } } }) }, '.');
    expect(stdout).toMatch(/^::\w+ file=web\/new\.py,/m);
  }, 60_000);
});
