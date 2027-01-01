#!/usr/bin/env node
/**
 * The line a person installs the command line with, run on the system it is
 * for: Linux (Alpine too), macOS and Windows, with the Node.js that is there
 * and with none.
 *
 *   node scripts/installed.mjs prepare <folder>   on one machine, after `pnpm build`: the archive, the two installers,
 *                                                 and what this checkout's builds answer
 *   node scripts/installed.mjs check <folder>     on each system, from that folder and with nothing built: installed
 *                                                 as a person does it, what it answers is what the builds did
 *
 * What it opens is opened too: the server and the dashboard start on this
 * system from what was installed, the address that is printed lets in whoever
 * follows it, and the project it was opened in is there, analyzed.
 *
 * `check` needs Node.js, git, and what the line itself needs. It installs in
 * a home of its own and takes it away again (on Windows, from the person's
 * PATH too).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI, MCP, ROOT, analysisOf, built, must, readJson, said, toolsOf, workspace } from './lib/answers.mjs';
import { PRODUCT } from './lib/product.mjs';

/** Where `check` serves the folder: the installers have it written in them. */
const PORT = 4870;
const ADDRESS = `http://127.0.0.1:${PORT}`;
const ON_WINDOWS = process.platform === 'win32';
/** Two seconds on a computer that does nothing else; a pipeline's does. */
const OPENS_WITHIN_MS = 120_000;

async function prepare(folder) {
  rmSync(folder, { recursive: true, force: true });
  must('node', [join(ROOT, 'scripts', 'packages.mjs'), 'bundle', join(folder, 'archive')]);
  const { archiveIn, installer } = await import(`file://${join(ROOT, 'apps/server/dist/command-line.js')}`);
  const archive = archiveIn(folder);
  for (const which of ['install.sh', 'install.ps1']) writeFileSync(join(folder, which), installer(which, ADDRESS, archive));

  const work = mkdtempSync(join(tmpdir(), 'prepare-'));
  const [cli, mcp] = [CLI, MCP].map((name) => workspace().find((pkg) => pkg.name === name));
  const answers = { ...analysisOf(built(cli), work, 'built'), tools: await toolsOf(built(mcp), join(work, 'project-built', 'fixture')) };
  writeFileSync(join(folder, 'answers.json'), JSON.stringify({ ...answers, release: `${archive.version}${archive.commit ? ` (${archive.commit.slice(0, 7)})` : ''}` }));
  rmSync(work, { recursive: true, force: true });
  console.log(`  ✓ ${folder}: ${archive.file}, ${answers.report.findings.total} findings and ${answers.tools.length} tools to compare with`);
}

/** The folder, as a server hands it out. */
async function serving(folder) {
  const server = createServer((request, response) => {
    const path = request.url.replace(/^\/install\//, '/archive/');
    const file = /^\/(?:archive\/)?[\w.-]+$/.test(path) ? join(folder, path) : '';
    if (!existsSync(file)) return response.writeHead(404).end();
    return response.end(readFileSync(file));
  });
  await new Promise((done) => { server.listen(PORT, '127.0.0.1', done); });
  return server;
}

/** What a computer that never had Node.js has on its PATH. */
function withoutNode(work) {
  if (ON_WINDOWS) {
    const git = dirname(must('where.exe', ['git']).split(/\r?\n/)[0]);
    return [git, ...['', '\\System32\\WindowsPowerShell\\v1.0', '\\System32'].map((dir) => `${process.env.SystemRoot}${dir}`)].join(';');
  }
  const tools = join(work, 'tools');
  mkdirSync(tools, { recursive: true });
  for (const tool of ['sh', 'uname', 'curl', 'tar', 'gzip', 'sha256sum', 'shasum', 'perl', 'grep', 'cut', 'mkdir', 'mktemp', 'rm', 'mv', 'cat', 'chmod', 'find', 'ls', 'dirname', 'sysctl', 'git']) {
    const at = ['/usr/bin', '/bin', '/usr/sbin', '/sbin'].map((dir) => join(dir, tool)).find(existsSync);
    if (at && !existsSync(join(tools, tool))) symlinkSync(at, join(tools, tool));
  }
  return tools;
}

/** The home of somebody of this check's own: where the line installs, and what it is taken away from. */
function personIn(work, name, path) {
  const home = join(work, name);
  mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: join(home, 'AppData'), ...(path ? { PATH: path, Path: path } : {}) };
  for (const own of ['XDG_DATA_HOME', 'XDG_BIN_HOME', 'GITHUB_PATH', 'CI', 'NODE_OPTIONS']) delete env[own];
  // Windows comes with one PowerShell, and a person may have put the newer one beside it: the line is run in each, one a home
  const newer = join(process.env.ProgramFiles ?? '', 'PowerShell', '7', 'pwsh.exe');
  const powerShell = path && existsSync(newer) ? newer : join(process.env.SystemRoot ?? '', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const line = (remove) => {
    const result = ON_WINDOWS
      ? spawnSync(powerShell, ['-NoProfile', '-Command', remove ? `& ([scriptblock]::Create((irm ${ADDRESS}/install.ps1))) -Remove` : `irm ${ADDRESS}/install.ps1 | iex`], { env, encoding: 'utf8' })
      : spawnSync('/bin/sh', ['-c', `curl -fsSL ${ADDRESS}/install.sh | sh${remove ? ' -s -- --remove' : ''}`], { env, encoding: 'utf8' });
    return { ok: result.status === 0, says: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error ?? ''}` };
  };
  const typed = ON_WINDOWS ? join(env.LOCALAPPDATA, PRODUCT.command, 'bin', `${PRODUCT.command}.cmd`) : join(home, '.local', 'bin', PRODUCT.command);
  const start = (...first) => (project) => ON_WINDOWS
    ? { command: 'cmd.exe', args: ['/d', '/c', typed, ...first], options: { cwd: project, env } }
    : { command: typed, args: first, options: { cwd: project, env } };
  return { line, typed, start };
}

/** All that a program started is ended with it: on Windows it is another's child, and would stay. */
function end(child) {
  if (ON_WINDOWS) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
  else child.kill('SIGINT');
}

/** Opens a project as a person does, and goes where their browser would. What is wrong with it, or nothing. */
async function opened(start, project) {
  const { command, args, options } = start('open', '--no-browser', '--here')(project);
  const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  const gone = new Promise((resolve) => { child.once('exit', resolve); });
  let says = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { says += data; });
  const began = Date.now();
  try {
    let link;
    while (!(link = /http:\/\/localhost:\d+\/link\?\S+/.exec(says)?.[0])) {
      if (child.exitCode !== null || Date.now() - began > OPENS_WITHIN_MS) return { problem: `does not open:\n${says}` };
      await new Promise((later) => { setTimeout(later, 50); });
    }
    const took = ((Date.now() - began) / 1000).toFixed(1);
    const { origin, hash, searchParams } = new URL(link);
    const here = origin.replace('localhost', '127.0.0.1');
    const headers = { 'content-type': 'application/json', origin: here, 'sec-fetch-site': 'same-origin' };
    const entered = await fetch(`${here}/api/auth/link`, { method: 'POST', headers, body: JSON.stringify({ token: hash.slice(1) }) });
    if (!entered.ok) return { problem: `its address lets nobody in: ${entered.status} ${await entered.text()}` };
    const cookie = entered.headers.getSetCookie().map((set) => set.split(';')[0]).join('; ');
    const page = await fetch(`${here}${searchParams.get('to')}`, { headers: { cookie } });
    const [listed] = (await (await fetch(`${here}/api/v1/projects`, { headers: { cookie } })).json()).data;
    if (!page.ok || !listed?.lastAnalysis) return { problem: `opens without the project: ${page.status} ${JSON.stringify(listed)}` };
    const stylesheet = /href="(\/_next\/static\/[^"]+\.css[^"]*)"/.exec(await page.text())?.[1];
    if (!stylesheet || !(await fetch(`${here}${stylesheet}`)).ok) return { problem: `its page has no style: ${stylesheet}` };
    return { took };
  } finally {
    end(child);
    await gone;
  }
}

async function check(folder) {
  const expected = readJson(join(folder, 'answers.json'));
  const work = mkdtempSync(join(tmpdir(), 'installed-'));
  const problems = [];
  const server = await besides(folder);
  try {
    for (const [name, path] of [['with the Node.js that is here', ''], ['with no Node.js here', withoutNode(work)]]) {
      const say = (what) => problems.push(`${name}: ${what}`);
      // nodejs.org has none for Alpine: it is told so, which is all there is to check
      const alpine = Boolean(path) && existsSync('/etc/alpine-release');
      const person = personIn(work, path ? 'without' : 'with', path);
      const began = Date.now();
      const installed = person.line(false);
      const took = ((Date.now() - began) / 1000).toFixed(1);
      if (alpine) {
        if (installed.ok || !installed.says.includes('apk add nodejs')) say(`does not say what to do:\n${installed.says}`);
        console.log(`  ✓ ${name}: says what to install first`);
        continue;
      }
      if (!installed.ok) { say(`does not install:\n${installed.says}`); continue; }
      if (!installed.says.includes(`${PRODUCT.command} ${expected.release} is installed.`)) say(`says something else:\n${installed.says}`);
      const release = said(person.start(), work, ['--version']).trim();
      if (release !== expected.release) say(`is version ${release}, not ${expected.release}`);
      const { report, graph } = analysisOf(person.start(), work, path ? 'without' : 'with');
      for (const key of Object.keys({ ...expected.report, ...report })) {
        const [there, here] = [expected.report[key], report[key]].map((value) => JSON.stringify(value));
        if (there !== here) say(`reports the fixture differently (${key}):\n    built: ${there?.slice(0, 1500)}\n    here:  ${here?.slice(0, 1500)}`);
      }
      if (graph !== expected.graph) say(`reads another graph:\n${graph}\n  and not\n${expected.graph}`);
      const tools = await toolsOf(person.start('mcp'), work);
      if (JSON.stringify(tools) !== JSON.stringify(expected.tools)) say(`gives an agent ${tools.length} tools, not ${expected.tools.length}`);
      const open = await opened(person.start, join(work, path ? 'project-without' : 'project-with', 'fixture'));
      if (open.problem) say(open.problem);
      const removed = person.line(true);
      if (!removed.ok || existsSync(person.typed)) say(`is not taken away:\n${removed.says}`);
      console.log(`  ✓ ${name}: ${release} installed in ${took} s; ${report.findings.total} findings, ${tools.length} tools, open in ${open.took} s, taken away again`);
    }
  } finally {
    server.kill();
    clear(work);
  }
  for (const problem of problems) console.error(`  ✗ ${problem}`);
  if (problems.length > 0) process.exit(1);
}

/** Takes the folder of the check away. What still runs in it is a problem, and is named: a person's computer would keep it too. */
function clear(work) {
  try {
    // Windows lets go of a program's folder a moment after the program ended
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    const running = ON_WINDOWS
      ? spawnSync('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Sort-Object CreationDate | Select-Object -Last 25 | ForEach-Object { "$($_.ProcessId) of $($_.ParentProcessId): $($_.CommandLine)" }'], { encoding: 'utf8' }).stdout
      : spawnSync('ps', ['-eo', 'pid,ppid,args'], { encoding: 'utf8' }).stdout;
    throw new Error(`${error.message}\nStill running:\n${running}`);
  }
}

/** {@link serving} in a process of its own, once it answers: the line is waited for in this one. */
async function besides(folder) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve', folder], { stdio: 'inherit' });
  for (let tried = 0; tried < 50; tried++) {
    if (await fetch(`${ADDRESS}/install.sh`).then((answer) => answer.ok, () => false)) return child;
    await new Promise((later) => { setTimeout(later, 100); });
  }
  child.kill();
  throw new Error(`Nothing answers at ${ADDRESS}`);
}

const [command, folder] = process.argv.slice(2);
try {
  if (command === 'prepare' && folder) await prepare(folder);
  else if (command === 'check' && folder) await check(folder);
  else if (command === 'serve' && folder) await serving(folder);
  else {
    console.error('Usage: node scripts/installed.mjs prepare <folder> | check <folder>');
    process.exit(1);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
