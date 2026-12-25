#!/usr/bin/env node
/**
 * Hosting Recurrsive as its documentation says, and using it as the person
 * who does: the commands of docs/DEPLOYMENT.md ("Docker Compose"), run as
 * they are written there, then the first admin made with the token they
 * print, a first repository analyzed, and the live updates its dashboard
 * opens in the browser.
 *
 *   node scripts/self-host.mjs [--keep]
 *
 * It exits with 1 at the first step that does not do what the documentation
 * says, with what the services logged, and removes what it started (`--keep`
 * leaves it running). `.env` is not touched when there is one.
 *
 * Found on 2026-12-25: the README's own commands stopped at the first secret,
 * and the dashboard sent the browser to an address only Docker knows. No test
 * had run what the documentation says.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const [SERVER, DASHBOARD, WEBSITE] = [3000, 3100, 3200].map((port) => `http://localhost:${port}`);
const REPOSITORY = 'https://github.com/OWASP/NodeGoat';

/** The commands the documentation gives, without the clone they begin with. */
export function documentedCommands(document = readFileSync(new URL('../docs/DEPLOYMENT.md', import.meta.url), 'utf8')) {
  const [, block] = /^## Docker Compose\n[\s\S]*?^```bash\n([\s\S]*?)^```/m.exec(document) ?? [];
  if (!block) throw new Error('docs/DEPLOYMENT.md has no commands under "Docker Compose"');
  return block.split('\n').filter((line) => !line.startsWith('git clone ')).join('\n').trim();
}

function step(what) {
  console.log(`\n▸ ${what}`);
}

async function answer(what, url, init = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000), redirect: 'manual', ...init });
  const text = await response.text();
  if (response.status >= 400) throw new Error(`${what}: ${url} answered ${response.status}: ${text.slice(0, 300)}`);
  return { response, text, json: () => JSON.parse(text) };
}

const sending = (body, headers = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

/** The event stream as a browser opens it: at the address the dashboard gives, from this machine. */
function opened(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const late = setTimeout(() => reject(new Error('the live updates did not open within 20 s')), 20_000);
    socket.addEventListener('open', () => { clearTimeout(late); socket.close(); resolve(); });
    socket.addEventListener('error', () => { clearTimeout(late); reject(new Error(`the live updates did not open at ${new URL(url).origin}`)); });
  });
}

/** What the person who hosts it does next, through the dashboard's address and as its pages do. */
export async function firstUse({ server = SERVER, dashboard = DASHBOARD, website, setupToken, commit, repository = REPOSITORY }) {
  step('Each service answers, and says the commit it was built from');
  const health = (await answer('the server', `${server}/health`)).json();
  if (commit && health.commit !== commit) throw new Error(`the server says commit ${health.commit}, not ${commit}`);
  await answer('the dashboard', `${dashboard}/login`);
  if (website) await answer('the website', website);

  step('The first admin is made with the token, and is signed in');
  const account = { username: 'self-host', email: 'self-host@example.test', password: `${crypto.randomUUID()}aA1` };
  const signedIn = await answer('the setup wizard', `${dashboard}/api/auth/setup`, sending({ ...account, setupToken }, { origin: dashboard }));
  const cookie = signedIn.response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (!cookie) throw new Error('the setup wizard gave no session');
  const asThem = { cookie, origin: dashboard };

  step('Live updates open where the dashboard sends the browser');
  const { ticket, url } = (await answer('a ticket', `${dashboard}/api/auth/ws-ticket`, { method: 'POST', headers: asThem })).json().data;
  if (!url) throw new Error('the dashboard does not know where the browser finds the event stream (RECURRSIVE_WS_URL)');
  await opened(`${url}?ticket=${encodeURIComponent(ticket)}`);

  step(`A first repository is analyzed: ${repository}`);
  const { project } = (await answer('the analysis', `${dashboard}/api/v1/analyze`, sending({ gitUrl: repository }, asThem))).json();
  for (const until = Date.now() + 300_000; ;) {
    const status = (await answer('its status', `${dashboard}/api/v1/analysis/status?project=${project.id}`, { headers: asThem })).json().data;
    if (status.phase === 'error') throw new Error(`the analysis failed: ${status.error}`);
    if (status.phase === 'complete' && !status.running) break;
    if (Date.now() > until) throw new Error(`the analysis is still at "${status.message}" after 5 minutes`);
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
  }
  const { standing } = (await answer('where it stands', `${dashboard}/api/v1/projects/${project.id}`, { headers: asThem })).json().data;
  if (!standing?.open) throw new Error('the analysis found nothing in a repository made of flaws');
  console.log(`  ${standing.summary}`);
}

async function main() {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const env = { ...process.env, GIT_SHA: commit, COMPOSE_PROFILES: 'website' };
  const compose = (...args) => execFileSync('docker', ['compose', ...args], { cwd: ROOT, env, stdio: 'inherit' });
  const commands = documentedCommands();
  console.log(commands.replace(/^/gm, '  $ '));
  try {
    execFileSync('bash', ['-euo', 'pipefail', '-c', commands], { cwd: ROOT, env, stdio: ['ignore', 'inherit', 'inherit'] });
    const setupToken = [...readFileSync(new URL('../.env', import.meta.url), 'utf8').matchAll(/^SETUP_TOKEN=(.+)$/gm)].at(-1)?.[1];
    await firstUse({ website: WEBSITE, setupToken, commit });
    console.log('\n✓ Hosted as documented, and used.');
  } catch (err) {
    console.error(`\n✗ ${err instanceof Error ? err.message : String(err)}`);
    try { compose('logs', '--tail', '80'); } catch { /* nothing started */ }
    process.exitCode = 1;
  } finally {
    if (!process.argv.includes('--keep')) compose('down', '--volumes');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
