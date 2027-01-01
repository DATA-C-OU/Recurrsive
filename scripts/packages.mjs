#!/usr/bin/env node
/**
 * What the product publishes to npm: one rule for every package, checked the
 * way a person who installs it meets it.
 *
 *   node scripts/packages.mjs list                  the published packages, dependencies first
 *   node scripts/packages.mjs check                 the rule, on the manifests, the tarballs and an installed copy
 *   node scripts/packages.mjs version <x.y.z>       the one version, written everywhere it is stated
 *   node scripts/packages.mjs publish [--dry-run]   each tarball the registry does not have yet, dependencies first
 *   node scripts/packages.mjs bundle <folder>       all of it for one computer, in one archive a server hands out (below)
 *
 * A package of the workspace is published unless its manifest says `private`.
 * Nothing else decides it: there is no list to keep beside the manifests.
 *
 * The rule (`check`, and `publish` before it sends anything):
 *
 *   1. One version: every manifest of the workspace and `VERSION` in
 *      core state the same one.
 *   2. Closed: a published package depends on no private one.
 *   3. Each manifest says what the registry and a reader need (license,
 *      repository and directory, engines, public access, a README) and ships
 *      `dist` without source maps, whose sources are not shipped.
 *   4. Each tarball holds its manifest, README, LICENSE and what the build
 *      writes, and nothing else; what the manifest points at (bin, main, types, exports)
 *      is in it; no `workspace:` range is left in it.
 *   5. Installed from the tarballs outside the workspace, with npm, the CLI
 *      and the MCP server answer as this checkout's builds do: the same
 *      version, the same report and graph on the same project, the same tools.
 *      No package's install script is run, which npm, pnpm and bun do for none
 *      they were not told to: what needs one to work does not install.
 *
 * `bundle` is for a person who has no registry to ask: the command line, and
 * the server and the dashboard it opens on their computer, with every package
 * they need at the lockfile's versions, in one archive for every system the
 * native modules are built for (apps/installed). A server keeps it beside its
 * installers (apps/server/install) and gives it to whoever runs one.
 *
 * `publish` skips a version the registry already has, so a run that stopped
 * half way is run again. It signs provenance when the workflow may ask for an
 * identity token. Nothing here reads or prints a credential: npm takes it
 * from its own configuration (docs/RELEASING.md).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ROOT, CLI, answersAsBuilt, binOf, must, readJson, run, withNode, workspace } from './lib/answers.mjs';
import { PRODUCT } from './lib/product.mjs';

/** The package that has no code of its own: what a person's computer gets, as its dependencies. */
const INSTALLED = `${PRODUCT.scope}/installed`;
const VERSION_SOURCE = 'packages/core/src/constants/index.ts';
const VERSION_LINE = /export const VERSION = '([^']+)';/;
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const DEPENDENCY_FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'];
/** What a tarball may hold: the three files npm always adds, compiled code with its types, and the data the build writes beside it. */
const SHIPPED = /^package\/(package\.json|README\.md|LICENSE|dist\/.+\.(js|d\.ts|json))$/;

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
    if (!m.name?.startsWith(`${PRODUCT.scope}/`)) say(`name "${m.name}" is outside the ${PRODUCT.scope} scope`);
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

/** One package as the registry would receive it. The license is the repository's one file, carried into each tarball. */
function pack(pkg, into) {
  const license = join(ROOT, pkg.dir, 'LICENSE');
  copyFileSync(join(ROOT, 'LICENSE'), license);
  try {
    must('pnpm', ['pack', '--pack-destination', into], { cwd: join(ROOT, pkg.dir) });
  } finally {
    rmSync(license, { force: true });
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

/** Rule 5: the tarballs installed with npm outside the workspace answer as this checkout's builds do. */
async function installedProblems(packages, tarballs, work) {
  const home = join(work, 'installed');
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, 'package.json'), `${JSON.stringify({ name: 'installed', private: true }, null, 2)}\n`);
  must('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error', ...tarballs], { cwd: home });
  const installed = (pkg) => withNode(join(home, 'node_modules', pkg.name, binOf(pkg)));
  return answersAsBuilt(packages, installed, work);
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
  const work = mkdtempSync(join(tmpdir(), 'packages-'));
  return Promise.resolve(body(work)).finally(() => rmSync(work, { recursive: true, force: true }));
}

async function check() {
  await withWork(async (work) => {
    const { packages, tarballs } = packed(work);
    console.log(`  ✓ ${tarballs.length} packages at ${tarballs[0].pkg.manifest.version}: manifests and tarballs keep the rule`);
    const outcome = await installedProblems(packages, tarballs.map((t) => t.tarball), work);
    report(outcome.problems);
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

/** What Node runs, and the notices that go with it: types, maps, sources and documents of the packages stay behind. */
const RUNS = /\.(?:[cm]?js|json|node|wasm)$|^(?:licen[cs]e|notice|copying|thirdpartynotice)/i;
/** Of the product's own packages, which ship what they read beside what runs (the server's installers): all but types and maps. */
const OWN = new RegExp(`[\\\\/]node_modules[\\\\/]${PRODUCT.scope}[\\\\/]`);
const isNeeded = (dir, name) => (OWN.test(`${dir}/`) ? !/\.(?:map|d\.ts|md)$/.test(name) : RUNS.test(name));

/** Leaves of a folder what Node runs, and says where the packages in it that have a native module are. */
function onlyWhatRuns(dir, natives = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory() && entry.name === 'prebuilds') {
      builtHere(dir);
      natives.push(dir);
    } else if (entry.isDirectory() && !(entry.name === 'build' && existsSync(join(dir, 'prebuilds')))) onlyWhatRuns(path, natives);
    else if (!entry.isFile() || !isNeeded(dir, entry.name)) rmSync(path, { recursive: true, force: true });
  }
  if (readdirSync(dir).length === 0) rmSync(dir, { recursive: true });
  return natives;
}

/**
 * A native module that had to be built on this machine, its package having no build for it, goes among the builds the
 * package came with, under this machine's C library: a loader takes what stands in `build` wherever it is copied to.
 */
function builtHere(dir) {
  const release = join(dir, 'build', 'Release');
  const musl = process.platform === 'linux' && !process.report.getReport().header.glibcVersionRuntime;
  for (const file of existsSync(release) && musl ? readdirSync(release).filter((f) => f.endsWith('.node')) : []) {
    const into = join(dir, 'prebuilds', `linux-${process.arch}`);
    if (!existsSync(into)) continue;
    const [named] = readdirSync(into);
    copyFileSync(join(release, file), join(into, named.replace(/\.node$/, '.musl.node')));
  }
}

/** The systems the command line is handed out for. */
const SYSTEMS = ['linux', 'darwin', 'win32'].flatMap((system) => ['x64', 'arm64'].map((cpu) => `${system}-${cpu}`));

/** The system a native build is for, as its own first bytes say: a program of Linux (ELF), macOS (Mach-O) or Windows (PE). */
function builtFor(file) {
  const bytes = readFileSync(file);
  const named = (system, cpu, [x64, arm64]) => (cpu === x64 ? `${system}-x64` : cpu === arm64 ? `${system}-arm64` : `${system} for another machine`);
  if (bytes.readUInt32BE(0) === 0x7f454c46) return named('linux', bytes.readUInt16LE(18), [0x3e, 0xb7]);
  if (bytes.readUInt32LE(0) === 0xfeedfacf) return named('darwin', bytes.readUInt32LE(4), [0x01000007, 0x0100000c]);
  if (bytes.readUInt16LE(0) === 0x5a4d) return named('win32', bytes.readUInt16LE(bytes.readUInt32LE(0x3c) + 4), [0x8664, 0xaa64]);
  return 'no system known here';
}

/**
 * What of a package's native builds would fail on a person's computer: a system it has none for, and a build that is
 * not for the system it is kept as. The Python and Go grammars shipped an x64 program as the one for ARM Linux until
 * their version 0.25, and every test on an x64 machine passed.
 */
function buildProblems(dir) {
  const { name, version } = readJson(join(dir, 'package.json'));
  const builds = readdirSync(join(dir, 'prebuilds'), { recursive: true }).filter((file) => file.endsWith('.node'))
    .map((file) => ({ file, system: file.replace(/^linuxmusl-/, 'linux-').split(/[\\/.]/)[0] }));
  return [
    ...SYSTEMS.filter((system) => !builds.some((b) => b.system === system)).map((system) => `${name} ${version} has no build for ${system}`),
    ...builds.flatMap(({ file, system }) => {
      const is = builtFor(join(dir, 'prebuilds', file));
      return SYSTEMS.includes(system) && is !== system ? [`${name} ${version}: prebuilds/${file} is a program for ${is}`] : [];
    }),
  ];
}

/** Loads each native module once, as an analysis would: what an installer asks before it puts a new version in place. */
const checks = (natives) => `'use strict';
for (const name of ${JSON.stringify(natives)}) {
  const Module = require(name);
  if (name === 'better-sqlite3') new Module(':memory:').close();
}
`;

/** The commit this checkout is at: the image's build is told it, having no history. */
function commitHere() {
  const said = process.env.GIT_SHA || run('git', ['-C', ROOT, 'rev-parse', 'HEAD']).stdout;
  return /^[0-9a-f]{40}$/.test(said.trim()) ? said.trim() : null;
}

/**
 * The dashboard as its build leaves it to stand alone, where the command line looks for it: beside its own package, as in
 * a checkout. The packages it runs on are laid out flat: pnpm's links cannot be unpacked on Windows by whoever is not its
 * administrator. What scales pictures for a hosted site stays behind: it is a program for one system, and the dashboard's
 * pictures are drawn to their size.
 */
function addPages(whole) {
  const alone = join(ROOT, 'apps', 'dashboard', '.next', 'standalone');
  if (!existsSync(join(alone, 'apps', 'dashboard', '.next', 'static'))) throw new Error('The dashboard is not built: pnpm build');
  const into = join(whole, 'node_modules', PRODUCT.scope, 'dashboard', '.next', 'standalone');
  const notHere = (from) => !/[\\/]node_modules$|\.map$/.test(from);
  cpSync(join(alone, 'apps', 'dashboard'), join(into, 'apps', 'dashboard'), { recursive: true, filter: notHere });
  const at = new Map();
  const store = join(alone, 'node_modules', '.pnpm');
  const packagesIn = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    // Another package's copy is linked to, and its own is a folder
    if (!entry.isDirectory()) return [];
    return entry.name.startsWith('@') ? packagesIn(path) : [path];
  });
  for (const held of readdirSync(store).filter((name) => name !== 'node_modules')) {
    for (const dir of packagesIn(join(store, held, 'node_modules'))) {
      const name = relative(join(store, held, 'node_modules'), dir).replaceAll('\\', '/');
      if (name === 'sharp' || name.startsWith('@img/')) continue;
      if (at.has(name)) throw new Error(`The dashboard runs on two versions of ${name}: ${at.get(name)} and ${held}`);
      at.set(name, held);
      cpSync(dir, join(into, 'node_modules', name), { recursive: true, filter: (from) => !from.endsWith('.map') });
    }
  }
}

/** Every link in a folder: an archive of them cannot be unpacked on Windows by whoever is not its administrator. */
const linksIn = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isSymbolicLink()).map((entry) => join(entry.parentPath, entry.name));

/** All of it, in one archive named by what it holds, and a note beside it for the server that gives it. */
async function bundle(into) {
  if (!into) {
    console.error('Usage: node scripts/packages.mjs bundle <folder>');
    process.exit(1);
  }
  await withWork((work) => {
    const cli = workspace().find((pkg) => pkg.name === CLI);
    const whole = join(work, 'whole');
    must('pnpm', ['--config.node-linker=hoisted', `--filter=${INSTALLED}`, 'deploy', '--prod', whole], { cwd: ROOT });
    const withNatives = onlyWhatRuns(whole);
    report(withNatives.flatMap(buildProblems));
    const natives = withNatives.map((dir) => readJson(join(dir, 'package.json')).name);
    const commit = commitHere();
    // What npm calls the commit a package was packed from; the command line says it with its version
    const own = join('node_modules', CLI);
    const { devDependencies: _, scripts: __, ...manifest } = readJson(join(whole, own, 'package.json'));
    // Another file in its place: what pnpm puts here of the workspace is the workspace's own, by another name
    rmSync(join(whole, own, 'package.json'));
    writeFileSync(join(whole, own, 'package.json'), `${JSON.stringify({ ...manifest, ...(commit ? { gitHead: commit } : {}) }, null, 2)}\n`);
    // A person's server hands nobody an installer
    rmSync(join(whole, 'node_modules', PRODUCT.scope, 'server', 'install', 'archive'), { recursive: true, force: true });
    addPages(whole);
    report(linksIn(whole).map((link) => `${relative(whole, link)} is a link`));
    writeFileSync(join(whole, 'check.cjs'), checks(natives));
    copyFileSync(join(ROOT, 'LICENSE'), join(whole, 'LICENSE'));
    must('node', [join(whole, 'check.cjs')]);

    must('tar', ['-cf', join(work, 'whole.tar'), '-C', whole, '.']);
    const packed = gzipSync(readFileSync(join(work, 'whole.tar')), { level: 9 });
    const sha256 = createHash('sha256').update(packed).digest('hex');
    const { version } = cli.manifest;
    const file = `${PRODUCT.command}-${version}-${sha256.slice(0, 12)}.tgz`;
    rmSync(into, { recursive: true, force: true });
    mkdirSync(into, { recursive: true });
    writeFileSync(join(into, file), packed);
    const needs = /\d+\.\d+\.\d+/.exec(cli.manifest.engines.node)[0];
    const bin = join(own, binOf(cli)).replaceAll('\\', '/');
    writeFileSync(join(into, 'archive.json'), `${JSON.stringify({ file, bytes: packed.length, sha256, version, commit, needs, bin }, null, 2)}\n`);
    console.log(`  ✓ ${join(into, file)}: ${(packed.length / 1e6).toFixed(1)} MB, native modules ${natives.join(', ')}`);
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
  } else if (command === 'bundle') {
    await bundle(rest[0]);
  } else if (command === 'publish') {
    await publish(rest.includes('--dry-run'));
  } else {
    console.error('Usage: node scripts/packages.mjs list | check | version <x.y.z> | publish [--dry-run] | bundle <folder>');
    process.exit(1);
  }
} catch (error) {
  console.error(`  ✗ ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
