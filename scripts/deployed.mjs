#!/usr/bin/env node
/**
 * Which commit each service of a deployment was built from, against the one
 * it should be running.
 *
 *   node scripts/deployed.mjs --server <url> --dashboard <url> --website <url> [--ref origin/main] [--wait <seconds>]
 *
 * The server says it at /health (`commit`); the dashboard and the website in
 * the `x-recurrsive-commit` header of their pages. Each is the image's
 * `GIT_SHA` build argument. A service that does not say (built without the
 * argument, or by a build older than this check) is "not reported". Exits 0
 * when every service given runs the commit of the ref, 1 otherwise. With
 * --wait, asks again every ten seconds until they do or the time is up: a
 * process that restarted is not yet the build that was asked for.
 */

import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

const ref = flag('--ref') ?? 'origin/main';
const wait = Number(flag('--wait') ?? 0);
const expected = /^[0-9a-f]{40}$/.test(ref) ? ref : execFileSync('git', ['-C', ROOT, 'rev-parse', ref]).toString().trim();
const services = [
  ['server', flag('--server'), async (url) => (await (await fetch(new URL('/health', url), { signal: AbortSignal.timeout(15_000) })).json()).commit ?? null],
  ['dashboard', flag('--dashboard'), async (url) => (await fetch(new URL('/login', url), { redirect: 'manual', signal: AbortSignal.timeout(15_000) })).headers.get('x-recurrsive-commit')],
  ['website', flag('--website'), async (url) => (await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })).headers.get('x-recurrsive-commit')],
].filter(([, url]) => url);
if (services.length === 0) {
  console.error('Give at least one of --server, --dashboard, --website with its address.');
  process.exit(2);
}

/** A commit a service reports names the expected one when one is a prefix of the other (a build may record a short id). */
const same = (reported) => typeof reported === 'string' && reported.length >= 7 && (expected.startsWith(reported) || reported.startsWith(expected));

async function ask() {
  return Promise.all(services.map(async ([name, url, read]) => {
    try {
      const commit = await read(url);
      return { name, url, commit, ok: same(commit), note: commit ? '' : 'not reported' };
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
  console.log(`${a.name.padEnd(10)} ${(a.commit ?? '—').slice(0, 12).padEnd(13)} ${a.ok ? 'runs it' : a.note || 'runs another commit'}   ${a.url}`);
}
process.exit(answers.every((a) => a.ok) ? 0 : 1);
