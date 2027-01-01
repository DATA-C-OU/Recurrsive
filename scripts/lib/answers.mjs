/**
 * What a copy of the two things people install answers, however the copy was
 * made: this checkout's builds, the npm tarballs installed outside the
 * workspace, an image. One fixture and one comparison, used by the rule of
 * each way the product is handed out (scripts/packages.mjs, scripts/images.mjs).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCT } from './product.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CLI = `${PRODUCT.scope}/cli`;
export const MCP = `${PRODUCT.scope}/mcp`;

export const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Every package of the workspace, read from the workspace's own globs. */
export function workspace() {
  const globs = [...readFileSync(join(ROOT, 'pnpm-workspace.yaml'), 'utf8').matchAll(/^\s*-\s*['"]?([\w.-]+)\/\*['"]?\s*$/gm)];
  return globs
    .flatMap(([, parent]) => readdirSync(join(ROOT, parent), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `${parent}/${e.name}`))
    .filter((dir) => existsSync(join(ROOT, dir, 'package.json')))
    .sort()
    .map((dir) => {
      const manifest = readJson(join(ROOT, dir, 'package.json'));
      return { dir, manifest, name: manifest.name, published: manifest.private !== true };
    });
}

export function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  return result;
}

export function must(command, args, options = {}) {
  const result = run(command, args, options);
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed (${result.status})\n${(result.stderr || result.stdout).trim().split('\n').slice(-20).join('\n')}`);
  }
  return result.stdout;
}

/** The file a package's executable is, as its manifest says. */
export const binOf = (pkg) => Object.values(pkg.manifest.bin)[0];

/**
 * A way to start one copy on a project: the command line that comes before
 * the tool's own arguments, and what it is spawned with. A copy run by node
 * works in the project; an image has the project mounted (scripts/images.mjs).
 */
export const withNode = (bin, ...first) => (project) => ({ command: 'node', args: [bin, ...first], options: { cwd: project } });

/** This checkout's build of a package. */
export const built = (pkg) => withNode(join(ROOT, pkg.dir, binOf(pkg)));

/** A small project with something to find in each language that is read by a parser of its own: TypeScript, Python and Go. */
export function writeFixture(dir) {
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name: 'fixture', version: '1.0.0', type: 'module' }, null, 2)}\n`);
  writeFileSync(
    join(dir, 'src', 'index.ts'),
    [
      "import { run } from './run.js';",
      'export async function main(input: string): Promise<unknown> {',
      '  try {',
      '    return await run(input);',
      '  } catch {}',
      '  return eval(input);',
      '}',
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(dir, 'src', 'run.ts'),
    [
      "import { main } from './index.js';",
      'export async function run(input: string): Promise<string> {',
      '  const parts: string[] = [];',
      "  for (const part of input.split(',')) {",
      '    parts.push(await fetch(part).then((r) => r.text()));',
      '  }',
      '  return parts.join(String(main.length));',
      '}',
      '',
    ].join('\n'),
  );
  writeFileSync(join(dir, 'src', 'tool.py'), ['import subprocess', '', '', 'def run(cmd):', '    return subprocess.call(cmd, shell=True)', ''].join('\n'));

  writeFileSync(join(dir, 'go.mod'), 'module fixture\n\ngo 1.24\n');
  writeFileSync(join(dir, 'src', 'tool.go'), ['package src', '', 'import (', '\t"net/http"', '\t"os/exec"', ')', '', 'func Run(w http.ResponseWriter, r *http.Request) {', '\tout, _ := exec.Command("sh", "-c", r.URL.Query().Get("cmd")).Output()', '\tw.Write(out)', '}', ''].join('\n'));

  // The comparison expects a complete analysis. Give each generated fixture
  // the same complete, reproducible Git history so evidence prerequisites run.
  must('git', ['init', '--quiet', '--initial-branch=main'], { cwd: dir });
  must('git', ['add', '--all'], { cwd: dir });
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: `${PRODUCT.name} Fixture`,
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: `${PRODUCT.name} Fixture`,
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    GIT_AUTHOR_DATE: '2026-12-08T00:00:00.000Z',
    GIT_COMMITTER_DATE: '2026-12-08T00:00:00.000Z',
  };
  must('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'test: seed deterministic fixture'], { cwd: dir, env: gitEnv });
}

/** What a copy of the CLI prints, to a pipe, for the tool's arguments, run on a project. The machine's own wishes about color are left out. */
export function said(start, project, args) {
  const { command, args: before, options } = start(project);
  return must(command, [...before, ...args], { ...options, env: { ...(options.env ?? process.env), NO_COLOR: undefined, FORCE_COLOR: undefined } });
}

/**
 * What one copy of the CLI answers about the fixture: the report it keeps where an analysis keeps it when nothing
 * says otherwise, without the moment it was written, and what it then reads from the graph it stored (SQLite, a
 * native module: a copy built for another machine would fail here and nowhere earlier).
 */
export function analysisOf(start, work, label) {
  const project = join(work, `project-${label}`, 'fixture');
  writeFixture(project);
  said(start, project, ['analyze', '.', '--format', 'json']);
  const report = readJson(join(project, PRODUCT.folder, 'reports', 'analysis-report.json'));
  delete report.analyzed_at;
  return { report, graph: said(start, project, ['graph']) };
}

/** The tool names one copy of the MCP server answers with over stdio. */
export function toolsOf(start, project) {
  return new Promise((resolveTools, reject) => {
    const { command, args, options } = start(project);
    const name = [command, ...args].join(' ');
    const child = spawn(command, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
    let buffer = '';
    let errors = '';
    let listed = false;
    const finish = (outcome) => {
      clearTimeout(timer);
      // An agent that is done closes what it speaks through, and the program has to end by itself: one that did not would be left on a person's computer
      child.stdin.end();
      if (child.exitCode !== null) return outcome();
      const late = setTimeout(() => { child.kill(); reject(new Error(`${name} goes on 15 s after its agent was done`)); }, 15_000);
      return child.once('exit', () => { clearTimeout(late); outcome(); });
    };
    const timer = setTimeout(() => finish(() => reject(new Error(`${name} did not list its tools within 30 s\n${errors.trim()}`))), 30_000);
    const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    child.stderr.on('data', (chunk) => (errors += chunk));
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('exit', (code) => listed || finish(() => reject(new Error(`${name} exited (${code}) before listing its tools\n${errors.trim()}`))));
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines.filter(Boolean)) {
        const message = JSON.parse(line);
        if (message.id === 1) {
          send({ method: 'notifications/initialized' });
          send({ id: 2, method: 'tools/list' });
        }
        if (message.id === 2 && (listed = true)) finish(() => resolveTools(message.result.tools.map((tool) => tool.name).sort()));
      }
    });
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'answers-check', version: '0' } } });
  });
}

/**
 * Whether a copy of the two answers as this checkout's builds do: the same
 * version, the same report and stored graph on the same project, the same
 * tools. `copy` gives
 * the way to start the copy of a package. The fixture the copy's report was
 * written in is left in `work` (`project-copy/fixture`) for what else a rule
 * asks of it.
 */
export async function answersAsBuilt(packages, copy, work) {
  const problems = [];
  const version = readJson(join(ROOT, 'package.json')).version;
  const cli = packages.find((p) => p.name === CLI);
  const mcp = packages.find((p) => p.name === MCP);
  if (!cli?.published || !mcp?.published) return { problems: [`${CLI} and ${MCP} are what people install: both must be published`], summary: '' };
  for (const pkg of [cli, mcp]) {
    if (!existsSync(join(ROOT, pkg.dir, binOf(pkg)))) return { problems: [`${pkg.dir}: not built. Build first: pnpm build`], summary: '' };
  }

  const { report: here, graph: graphHere } = analysisOf(built(cli), work, 'built');
  const { report: there, graph: graphThere } = analysisOf(copy(cli), work, 'copy');
  const fixture = join(work, 'project-built', 'fixture');

  const answered = said(copy(cli), fixture, ['--version']).trim();
  if (answered !== version) problems.push(`${CLI} says version ${answered}, not ${version}`);

  if (!(here.findings?.total > 0)) problems.push('the fixture gives no finding: the comparison below would prove nothing');
  if (here.coverage?.complete !== true) problems.push(`the built CLI's analysis is incomplete: ${here.coverage?.summary}`);
  if (JSON.stringify(here) !== JSON.stringify(there)) {
    const differing = Object.keys({ ...here, ...there }).filter((key) => JSON.stringify(here[key]) !== JSON.stringify(there[key]));
    problems.push(`${CLI} reports the fixture differently from this checkout's build (${differing.join(', ')})`);
  }

  if (graphThere.includes('\u001b[')) problems.push(`${CLI} writes color codes to a pipe`);
  if (graphHere !== graphThere) problems.push(`${CLI} reads another graph from what it stored than this checkout's build does`);

  const [toolsHere, toolsThere] = await Promise.all([toolsOf(built(mcp), fixture), toolsOf(copy(mcp), fixture)]);
  if (toolsHere.length === 0) problems.push(`${MCP} lists no tool`);
  if (JSON.stringify(toolsHere) !== JSON.stringify(toolsThere)) {
    problems.push(`${MCP} lists ${toolsThere.length} tools, this checkout's build ${toolsHere.length}`);
  }
  return { problems, summary: `${CLI} ${answered}: ${there.findings?.total} findings on the fixture, as built; ${MCP}: ${toolsThere.length} tools, as built` };
}
