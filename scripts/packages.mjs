#!/usr/bin/env node
/**
 * What Recurrsive publishes to npm: one rule for every package, checked the
 * way a person who installs it meets it.
 *
 *   node scripts/packages.mjs list                  the published packages, dependencies first
 *   node scripts/packages.mjs check                 the rule, on the manifests, the tarballs and an installed copy
 *   node scripts/packages.mjs version <x.y.z>       the one version, written everywhere it is stated
 *   node scripts/packages.mjs publish [--dry-run]   each tarball the registry does not have yet, dependencies first
 *
 * A package of the workspace is published unless its manifest says `private`.
 * Nothing else decides it: there is no list to keep beside the manifests.
 *
 * The rule (`check`, and `publish` before it sends anything):
 *
 *   1. One version: every manifest of the workspace and `VERSION` in
 *      @recurrsive/core state the same one.
 *   2. Closed: a published package depends on no private one.
 *   3. Each manifest says what the registry and a reader need (licence,
 *      repository and directory, engines, public access, a README) and ships
 *      `dist` without source maps, whose sources are not shipped.
 *   4. Each tarball holds its manifest, README, LICENSE and compiled files and
 *      nothing else; what the manifest points at (bin, main, types, exports)
 *      is in it; no `workspace:` range is left in it.
 *   5. Installed from the tarballs outside the workspace, with npm, the CLI
 *      and the MCP server answer as this checkout's builds do: the same
 *      version, the same report on the same project, the same tools.
 *
 * `publish` skips a version the registry already has, so a run that stopped
 * half way is run again. It signs provenance when the workflow may ask for an
 * identity token. Nothing here reads or prints a credential: npm takes it
 * from its own configuration (docs/RELEASING.md).
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION_SOURCE = 'packages/core/src/constants/index.ts';
const VERSION_LINE = /export const VERSION = '([^']+)';/;
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];
/** What a tarball may hold: the three files npm always adds, and compiled code with its types. */
const SHIPPED = /^package\/(package\.json|README\.md|LICENSE|dist\/.+\.(js|d\.ts))$/;
const CLI = '@recurrsive/cli';
const MCP = '@recurrsive/mcp';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Every package of the workspace, read from the workspace's own globs. */
function workspace() {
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

/** The workspace packages a manifest needs at run time. */
function workspaceDependencies(manifest) {
  return DEPENDENCY_FIELDS.flatMap((field) => Object.entries(manifest[field] ?? {}))
    .filter(([, range]) => String(range).startsWith('workspace:'))
    .map(([name]) => name);
}

/** The published packages, each after the ones it depends on. */
function ordered(packages) {
  const byName = new Map(packages.map((p) => [p.name, p]));
  const done = [];
  const visit = (pkg, path) => {
    if (done.includes(pkg)) return;
    if (path.includes(pkg.name)) throw new Error(`Packages depend on each other in a cycle: ${[...path, pkg.name].join(' → ')}`);
    for (const name of workspaceDependencies(pkg.manifest)) {
      const dependency = byName.get(name);
      if (dependency?.published) visit(dependency, [...path, pkg.name]);
    }
    done.push(pkg);
  };
  for (const pkg of packages.filter((p) => p.published)) visit(pkg, []);
  return done;
}

/** Rules 1 to 3: what the manifests alone can break. */
function manifestProblems(packages) {
  const problems = [];
  const root = readJson(join(ROOT, 'package.json'));
  const version = root.version;
  if (!SEMVER.test(version ?? '')) problems.push(`package.json: "${version}" is not a version`);
  for (const pkg of packages) {
    if (pkg.manifest.version !== version) problems.push(`${pkg.dir}: version ${pkg.manifest.version}, the workspace's is ${version}`);
  }
  const stated = VERSION_LINE.exec(readFileSync(join(ROOT, VERSION_SOURCE), 'utf8'))?.[1];
  if (stated !== version) problems.push(`${VERSION_SOURCE}: VERSION is ${stated}, the workspace's is ${version}`);

  const byName = new Map(packages.map((p) => [p.name, p]));
  for (const pkg of packages.filter((p) => p.published)) {
    const m = pkg.manifest;
    const say = (what) => problems.push(`${pkg.dir}: ${what}`);
    for (const name of workspaceDependencies(m)) {
      if (!byName.get(name)?.published) say(`depends on ${name}, which is not published`);
    }
    if (!m.name?.startsWith('@recurrsive/')) say(`name "${m.name}" is outside the @recurrsive scope`);
    if (!m.description) say('no description');
    if (m.license !== root.license) say(`license "${m.license}", the repository's is "${root.license}"`);
    if (m.type !== 'module') say('"type" is not "module"');
    if (m.repository?.url !== root.repository?.url) say(`repository.url is not the repository's (${root.repository?.url})`);
    if (m.repository?.directory !== pkg.dir) say(`repository.directory is "${m.repository?.directory}", not "${pkg.dir}"`);
    if (m.homepage !== root.homepage) say(`homepage is not the product's (${root.homepage})`);
    if (m.engines?.node !== root.engines?.node) say(`engines.node is "${m.engines?.node}", the repository's is "${root.engines?.node}"`);
    if (m.publishConfig?.access !== 'public') say('publishConfig.access is not "public": a scoped package is published private without it');
    if (JSON.stringify(m.files) !== JSON.stringify(['dist', '!dist/**/*.map'])) say('"files" is not ["dist", "!dist/**/*.map"]');
    if (!existsSync(join(ROOT, pkg.dir, 'README.md'))) say('no README.md: it is the package\'s page on the registry');
  }
  return problems;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  return result;
}

function must(command, args, options = {}) {
  const result = run(command, args, options);
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed (${result.status})\n${(result.stderr || result.stdout).trim().split('\n').slice(-20).join('\n')}`);
  }
  return result.stdout;
}

/** One package as the registry would receive it. The licence is the repository's one file, carried into each tarball. */
function pack(pkg, into) {
  const licence = join(ROOT, pkg.dir, 'LICENSE');
  copyFileSync(join(ROOT, 'LICENSE'), licence);
  try {
    must('pnpm', ['pack', '--pack-destination', into], { cwd: join(ROOT, pkg.dir) });
  } finally {
    rmSync(licence, { force: true });
  }
  const tarball = join(into, `${pkg.name.replace('@', '').replace('/', '-')}-${pkg.manifest.version}.tgz`);
  if (!existsSync(tarball)) throw new Error(`${pkg.dir}: pnpm pack did not write ${tarball}`);
  return tarball;
}

/** Every file path a manifest names: its executables, its entry points, its types. */
function pointedAt(manifest) {
  const targets = [];
  const collect = (value) => {
    if (typeof value === 'string') targets.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  };
  collect(typeof manifest.bin === 'string' ? [manifest.bin] : manifest.bin);
  collect([manifest.main, manifest.types]);
  collect(manifest.exports);
  return [...new Set(targets)].map((target) => target.replace(/^\.\//, ''));
}

/** Rule 4: what the tarball holds. */
function tarballProblems(pkg, tarball) {
  const problems = [];
  const say = (what) => problems.push(`${pkg.name}: ${what}`);
  const files = must('tar', ['-tzf', tarball]).split('\n').filter(Boolean);
  for (const file of files.filter((f) => !SHIPPED.test(f))) say(`ships ${file.replace(/^package\//, '')}`);
  for (const needed of ['package.json', 'README.md', 'LICENSE']) {
    if (!files.includes(`package/${needed}`)) say(`ships no ${needed}`);
  }
  const packed = JSON.parse(must('tar', ['-xzOf', tarball, 'package/package.json']));
  for (const target of pointedAt(packed)) {
    if (!files.includes(`package/${target}`)) say(`its manifest points at ${target}, which is not in the tarball`);
  }
  for (const target of Object.values(typeof packed.bin === 'string' ? { bin: packed.bin } : (packed.bin ?? {}))) {
    const path = `package/${target.replace(/^\.\//, '')}`;
    if (files.includes(path) && !must('tar', ['-xzOf', tarball, path]).startsWith('#!/usr/bin/env node')) {
      say(`${target} does not start with "#!/usr/bin/env node"`);
    }
  }
  for (const field of [...DEPENDENCY_FIELDS, 'devDependencies']) {
    for (const [name, range] of Object.entries(packed[field] ?? {})) {
      if (String(range).startsWith('workspace:')) say(`${field}.${name} is still "${range}"`);
    }
  }
  if (packed.private) say('is packed as private');
  return problems;
}

/** A small project with something for a TypeScript rule and a Python rule to find. */
function writeFixture(dir) {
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

  // The package check expects a complete analysis. Give each generated fixture
  // the same complete, reproducible Git history so evidence prerequisites run.
  must('git', ['init', '--quiet', '--initial-branch=main'], { cwd: dir });
  must('git', ['add', '--all'], { cwd: dir });
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Recurrsive Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Recurrsive Fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    GIT_AUTHOR_DATE: '2026-12-08T00:00:00.000Z',
    GIT_COMMITTER_DATE: '2026-12-08T00:00:00.000Z',
  };
  must('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'test: seed deterministic fixture'], { cwd: dir, env: gitEnv });
}

/** The report one build of the CLI writes for the fixture, without the moment it was written. */
function reportOf(bin, work, label) {
  const project = join(work, `project-${label}`, 'fixture');
  writeFixture(project);
  const output = join(work, `report-${label}.json`);
  must('node', [bin, 'analyze', '.', '--format', 'json', '--output', output, '--no-graph'], { cwd: project, env: { ...process.env, NO_COLOR: '1' } });
  const report = readJson(output);
  delete report.analyzed_at;
  return report;
}

/** The tool names an MCP server answers with over stdio. */
function toolsOf(bin, cwd) {
  return new Promise((resolveTools, reject) => {
    const child = spawn('node', [bin], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let buffer = '';
    let errors = '';
    const finish = (outcome) => {
      clearTimeout(timer);
      child.kill();
      outcome();
    };
    const timer = setTimeout(() => finish(() => reject(new Error(`${bin} did not list its tools within 30 s\n${errors.trim()}`))), 30_000);
    const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    child.stderr.on('data', (chunk) => (errors += chunk));
    child.on('error', (error) => finish(() => reject(error)));
    child.on('exit', (code) => finish(() => reject(new Error(`${bin} exited (${code}) before listing its tools\n${errors.trim()}`))));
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
        if (message.id === 2) finish(() => resolveTools(message.result.tools.map((tool) => tool.name).sort()));
      }
    });
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'packages-check', version: '0' } } });
  });
}

/** Rule 5: the tarballs installed with npm outside the workspace answer as this checkout's builds do. */
async function installedProblems(packages, tarballs, work) {
  const problems = [];
  const version = readJson(join(ROOT, 'package.json')).version;
  const cli = packages.find((p) => p.name === CLI);
  const mcp = packages.find((p) => p.name === MCP);
  if (!cli?.published || !mcp?.published) return [`${CLI} and ${MCP} are what people install: both must be published`];

  const home = join(work, 'installed');
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, 'package.json'), `${JSON.stringify({ name: 'installed', private: true }, null, 2)}\n`);
  must('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error', ...tarballs], { cwd: home });

  const installed = (pkg, bin) => join(home, 'node_modules', pkg.name, Object.values(pkg.manifest.bin)[0] ?? bin);
  const built = (pkg) => join(ROOT, pkg.dir, Object.values(pkg.manifest.bin)[0]);

  const said = must('node', [installed(cli), '--version']).trim();
  if (said !== version) problems.push(`installed ${CLI} says version ${said}, not ${version}`);

  const here = reportOf(built(cli), work, 'built');
  const there = reportOf(installed(cli), work, 'installed');
  if (!(here.findings?.total > 0)) problems.push('the fixture gives no finding: the comparison below would prove nothing');
  if (here.coverage?.complete !== true) problems.push(`the built CLI's analysis is incomplete: ${here.coverage?.summary}`);
  if (JSON.stringify(here) !== JSON.stringify(there)) {
    const differing = Object.keys({ ...here, ...there }).filter((key) => JSON.stringify(here[key]) !== JSON.stringify(there[key]));
    problems.push(`installed ${CLI} reports the fixture differently from this checkout's build (${differing.join(', ')})`);
  }

  const fixture = join(work, 'project-built', 'fixture');
  const [toolsHere, toolsThere] = await Promise.all([toolsOf(built(mcp), fixture), toolsOf(installed(mcp), fixture)]);
  if (toolsHere.length === 0) problems.push(`${MCP} lists no tool`);
  if (JSON.stringify(toolsHere) !== JSON.stringify(toolsThere)) {
    problems.push(`installed ${MCP} lists ${toolsThere.length} tools, this checkout's build ${toolsHere.length}`);
  }
  return { problems, summary: `${CLI} ${said}: ${there.findings?.total} findings on the fixture, as built; ${MCP}: ${toolsThere.length} tools, as built` };
}

function report(problems) {
  if (problems.length === 0) return;
  for (const problem of problems) console.error(`  ✗ ${problem}`);
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'}.`);
  process.exit(1);
}

/** Rules 1 to 4, leaving the tarballs in `work`. */
function packed(work) {
  const packages = workspace();
  report(manifestProblems(packages));
  const publish = ordered(packages);
  for (const pkg of publish) {
    if (!existsSync(join(ROOT, pkg.dir, 'dist'))) report([`${pkg.dir}: no dist. Build first: pnpm build`]);
  }
  const into = join(work, 'tarballs');
  mkdirSync(into, { recursive: true });
  const tarballs = publish.map((pkg) => ({ pkg, tarball: pack(pkg, into) }));
  report(tarballs.flatMap(({ pkg, tarball }) => tarballProblems(pkg, tarball)));
  return { packages, tarballs };
}

function withWork(body) {
  const work = mkdtempSync(join(tmpdir(), 'recurrsive-packages-'));
  return Promise.resolve(body(work)).finally(() => rmSync(work, { recursive: true, force: true }));
}

async function check() {
  await withWork(async (work) => {
    const { packages, tarballs } = packed(work);
    console.log(`  ✓ ${tarballs.length} packages at ${tarballs[0].pkg.manifest.version}: manifests and tarballs keep the rule`);
    const outcome = await installedProblems(packages, tarballs.map((t) => t.tarball), work);
    report(Array.isArray(outcome) ? outcome : outcome.problems);
    console.log(`  ✓ installed with npm outside the workspace: ${outcome.summary}`);
  });
}

/** Whether the registry has this version: yes, no, or an error that is neither. */
function onRegistry(name, version) {
  const result = run('npm', ['view', `${name}@${version}`, 'version', '--json']);
  if (result.status === 0) return result.stdout.includes(version);
  if (`${result.stdout}${result.stderr}`.includes('E404')) return false;
  throw new Error(`npm view ${name}@${version} failed: ${(result.stderr || result.stdout).trim().split('\n')[0]}`);
}

async function publish(dryRun) {
  await withWork((work) => {
    const { tarballs } = packed(work);
    const provenance = Boolean(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
    for (const { pkg, tarball } of tarballs) {
      const { version } = pkg.manifest;
      if (onRegistry(pkg.name, version)) {
        console.log(`  = ${pkg.name}@${version} is on the registry`);
        continue;
      }
      const args = ['publish', tarball, '--access', 'public', ...(provenance ? ['--provenance'] : []), ...(dryRun ? ['--dry-run'] : [])];
      must('npm', args, { cwd: work });
      console.log(`  ${dryRun ? '~ would publish' : '✓ published'} ${pkg.name}@${version}${provenance ? ' with provenance' : ''}`);
    }
  });
}

function setVersion(version) {
  if (!SEMVER.test(version ?? '')) {
    console.error('Usage: node scripts/packages.mjs version <x.y.z>');
    process.exit(1);
  }
  const files = ['package.json', ...workspace().map((pkg) => `${pkg.dir}/package.json`)];
  for (const file of files) {
    const path = join(ROOT, file);
    writeFileSync(path, readFileSync(path, 'utf8').replace(/^(\s*"version":\s*")[^"]+(")/m, `$1${version}$2`));
  }
  const source = join(ROOT, VERSION_SOURCE);
  writeFileSync(source, readFileSync(source, 'utf8').replace(VERSION_LINE, `export const VERSION = '${version}';`));
  report(manifestProblems(workspace()));
  console.log(`  ✓ ${version} in ${files.length} manifests and ${VERSION_SOURCE}`);
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === 'list') {
    for (const pkg of ordered(workspace())) console.log(`${pkg.name}@${pkg.manifest.version}  ${relative(ROOT, join(ROOT, pkg.dir))}`);
  } else if (command === 'check') {
    await check();
  } else if (command === 'version') {
    setVersion(rest[0]);
  } else if (command === 'publish') {
    await publish(rest.includes('--dry-run'));
  } else {
    console.error('Usage: node scripts/packages.mjs list | check | version <x.y.z> | publish [--dry-run]');
    process.exit(1);
  }
} catch (error) {
  console.error(`  ✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
