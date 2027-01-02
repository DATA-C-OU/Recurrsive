#!/usr/bin/env node
/**
 * Which commit each service of a deployment was built from, against the one
 * it should be running.
 *
 *   node scripts/deployed.mjs --server <url> --dashboard <url> --website <url> [--ref origin/main] [--wait <seconds>]
 *
 * The server says it at /health (`commit`); the dashboard and the website in
 * the `x-<product>-commit` header of their pages. Each is the image's
 * `GIT_SHA` build argument. A service that does not say (built without the
 * argument, or by a build older than this check) is "not reported".
 *
 * A service is up to date when it runs the commit of the ref, or an earlier
 * one since which nothing it is built from has changed (a merge of documents,
 * of tests or of another service's code needs no deploy of this one). Exits 0 when
 * every service given is up to date, 1 otherwise. With --wait, asks again
 * every ten seconds until they are or the time is up: a process that
 * restarted is not yet the build that was asked for.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCT } from './lib/product.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

const ref = flag('--ref') ?? 'origin/main';
const wait = Number(flag('--wait') ?? 0);
const expected = /^[0-9a-f]{40}$/.test(ref) ? ref : execFileSync('git', ['-C', ROOT, 'rev-parse', ref]).toString().trim();
/** What every image is built with, whatever the service. */
const SHARED = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.dockerignore'];
/** What each service's image is built from (docker/Dockerfile*): a change anywhere else does not change the image. */
const BUILT_FROM = {
  // With what it hands out for a person's own computer (the command line, and the dashboard it opens there), packed by scripts/packages.mjs
  server: [...SHARED, 'apps/server', 'apps/cli', 'apps/mcp', 'apps/installed', 'apps/dashboard', 'packages', 'scripts/packages.mjs', 'scripts/lib', 'turbo.json', 'tsconfig.base.json', 'docker/Dockerfile'],
  dashboard: [...SHARED, 'apps/dashboard', 'packages/brand', 'packages/pages', 'packages/core/src/product.ts', 'packages/core/src/words.ts', 'docker/Dockerfile.dashboard'],
  website: [...SHARED, 'apps/website', 'packages/brand', 'packages/pages', 'packages/core/src/product.ts', 'packages/core/src/team-systems.ts', 'docker/Dockerfile.website'],
};
/**
 * What .dockerignore keeps out of every image (tests, documents), as git names paths to leave out. A line that brings
 * something back (`!`) is not read here: with one, nothing is left out, and a service is said to need a deploy it may not.
 */
const ignored = readFileSync(resolve(ROOT, '.dockerignore'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const NOT_BUILT_FROM = ignored.some((l) => l.startsWith('!')) ? [] : ignored.map((l) => l.replace(/\/$/, '')).flatMap((l) => [`:(exclude,glob)${l}`, `:(exclude,glob)${l}/**`]);
const services = [
  ['server', flag('--server'), async (url) => (await (await fetch(new URL('/health', url), { signal: AbortSignal.timeout(15_000) })).json()).commit ?? null],
  ['dashboard', flag('--dashboard'), async (url) => (await fetch(new URL('/login', url), { redirect: 'manual', signal: AbortSignal.timeout(15_000) })).headers.get(`x-${PRODUCT.id}-commit`)],
  ['website', flag('--website'), async (url) => (await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })).headers.get(`x-${PRODUCT.id}-commit`)],
].filter(([, url]) => url);
if (services.length === 0) {
  console.error('Give at least one of --server, --dashboard, --website with its address.');
  process.exit(2);
}

/** A commit a service reports names the expected one when one is a prefix of the other (a build may record a short id). */
const same = (reported) => typeof reported === 'string' && reported.length >= 7 && (expected.startsWith(reported) || reported.startsWith(expected));

/**
 * Whether the ref has changed nothing a service is built from since the commit it runs: the commit is an ancestor of
 * the ref, and no file its image is built from differs between the two. False when git does not know the commit.
 */
function nothingToDeploy(name, commit) {
  try {
    execFileSync('git', ['-C', ROOT, 'merge-base', '--is-ancestor', commit, expected], { stdio: 'ignore' });
    execFileSync('git', ['-C', ROOT, 'diff', '--quiet', commit, expected, '--', ...BUILT_FROM[name], ...NOT_BUILT_FROM], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** What to say of the commit a service reports. */
function read(name, commit) {
  if (typeof commit !== 'string' || commit.length < 7) return { ok: false, note: 'not reported' };
  if (same(commit)) return { ok: true, note: 'runs it' };
  return nothingToDeploy(name, commit)
    ? { ok: true, note: 'an earlier commit; nothing it is built from has changed since' }
    : { ok: false, note: 'runs another commit' };
}

async function ask() {
  return Promise.all(services.map(async ([name, url, fetchCommit]) => {
    try {
      const commit = await fetchCommit(url);
      return { name, url, commit, ...read(name, commit) };
    } catch (err) {
      return { name, url, commit: null, ok: false, note: `did not answer (${err instanceof Error ? err.message : String(err)})` };
    }
  }));
}

const deadline = Date.now() + wait * 1000;
let answers = await ask();
while (!answers.every((a) => a.ok) && Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 10_000));
  answers = await ask();
}

console.log(`expected (${ref}): ${expected.slice(0, 12)}`);
for (const a of answers) {
  console.log(`${a.name.padEnd(10)} ${(a.commit ?? '—').slice(0, 12).padEnd(13)} ${a.note}   ${a.url}`);
}
process.exit(answers.every((a) => a.ok) ? 0 : 1);
