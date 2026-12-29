/**
 * Project-level facts: package manifests and lockfiles, documentation,
 * CI pipelines, container images and database migrations.
 */

import { posix } from 'node:path';
import yaml from 'js-yaml';
import { parseConfigText } from './ts-parse.js';
import type { ApiSpecFact, CiFact, ContainerFact, DocFact, EnvVarFact, LockedPackageFact, MigrationFact, PackageFact } from '#core';
import type { InventoryEntry } from '../inventory.js';
import { lockedPackages, lockfileEcosystem, overridesIn, packageManagerOf, record, type LockedPackage } from './lockfiles.js';
import { addUnder, inTextOrder, appendAll, isProgrammingLanguage } from '#core';
import { Reading } from '../reading.js';

const LOCKFILES: Record<string, PackageFact['ecosystem']> = {
  'pnpm-lock.yaml': 'npm', 'package-lock.json': 'npm', 'yarn.lock': 'npm', 'bun.lockb': 'npm', 'bun.lock': 'npm',
  'npm-shrinkwrap.json': 'npm',
  'poetry.lock': 'pypi', 'uv.lock': 'pypi', 'Pipfile.lock': 'pypi', 'pdm.lock': 'pypi',
  'go.sum': 'go',
};

function dirOf(path: string): string {
  const d = posix.dirname(path);
  return d === '.' ? '' : d;
}

function ancestors(dir: string): string[] {
  const out = [dir];
  let d = dir;
  while (d !== '') {
    d = dirOf(d);
    out.push(d);
  }
  return out;
}

function lockfileFor(dir: string, ecosystem: PackageFact['ecosystem'], lockfiles: Map<string, string[]>): string | undefined {
  for (const d of ancestors(dir)) {
    const names = lockfiles.get(d) ?? [];
    const hit = names.find((n) => LOCKFILES[n] === ecosystem);
    if (hit) return d ? `${d}/${hit}` : hit;
  }
  return undefined;
}

/**
 * The line each dependency of a package.json is declared on: the keys of its
 * `dependencies`, `devDependencies` and `peerDependencies` blocks, one per
 * line as npm, pnpm and yarn write them (a key of `scripts` with the same
 * name is not a declaration). A manifest written on one line gives none.
 */
export function packageJsonDependencyLines(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  let inside = false;
  text.split('\n').forEach((line, i) => {
    if (!inside) {
      inside = /^\s*"(?:dependencies|devDependencies|peerDependencies)"\s*:\s*\{\s*$/.test(line);
    } else if (/^\s*\}/.test(line)) {
      inside = false;
    } else {
      const name = /^\s*"((?:[^"\\]|\\.)+)"\s*:/.exec(line)?.[1];
      if (name !== undefined && out[name] === undefined) out[name] = i + 1;
    }
  });
  return out;
}

/** The words a file's name says it is an example with, and the endings of files that hold something else. */
const EXAMPLE_WORD = /^(example|sample|template|tmpl|dist|defaults?)$/i;
const ENDS_OTHERWISE = /\.(?:[cm]?[jt]sx?|py|go|rb|md|mdx|json|ya?ml|toml|html?|png|svg|sh|sql|css)$/i;

/** Whether a file's name says it is an example, of whatever it is: `config.example.toml`, `settings.ini.sample`. */
const isNamedExample = (base: string): boolean => base.split(/[._-]/).some((part) => EXAMPLE_WORD.test(part));

/** Whether a file is the example of an environment, by its name, whatever stands before or between: `.env.example`, `server.env.example`, `.env.local.sample`, `example.env`. */
export function isEnvExample(base: string): boolean {
  return isNamedExample(base) && base.split(/[._-]/).some((part) => /^env$/i.test(part)) && !ENDS_OTHERWISE.test(base);
}

/** Roles whose files say nothing to who configures the project: another project's, a tool's output, a test's data. */
const NOT_THE_PROJECTS_WORD: ReadonlySet<InventoryEntry['role']> = new Set(['fixture', 'vendored', 'generated', 'test']);

/** What a line of a Python manifest or go.mod declares: the name at its start, when what follows is what a declaration puts after one. */
const DECLARED_NAME = /^\s*(?:require\s+)?["']?([^\s"'[\]:=<>!~^,]+)["']?(?:\[[^\]]*\])?\s*(?:[:=<>!~^,"']|v\d|$)/;

/**
 * The line each dependency is declared on, for the names given, in a Python
 * manifest or go.mod: the first line where the name stands as a declaration
 * (`name = …`, `"name>=…"`, `name==…`, `module vX`). A name that cannot be
 * found is left out.
 */
export function declarationLines(text: string, names: Iterable<string>): Record<string, number> {
  // Each line says which name it declares, once: looking for every name on every line was the names times the lines
  const wanted = new Map<string, string[]>();
  for (const name of names) addUnder(wanted, name.toLowerCase(), name);
  const out: Record<string, number> = {};
  if (wanted.size === 0) return out;
  text.split('\n').forEach((line, i) => {
    // The name as a whole token (case-insensitive: PyPI names are), followed by what a declaration puts after it
    const declared = DECLARED_NAME.exec(line)?.[1];
    if (declared === undefined) return;
    for (const name of wanted.get(declared.toLowerCase()) ?? []) out[name] ??= i + 1;
  });
  return out;
}

function parsePyproject(text: string): { name?: string; version?: string; deps: Record<string, string>; dev: Record<string, string> } {
  const deps: Record<string, string> = {};
  const dev: Record<string, string> = {};
  // A line's own spaces only: `\s` also takes line ends, and a pattern tried at every line then reads all the blank lines after it, each time
  const name = /^[ \t]*name[ \t]*=[ \t]*["']([^"']+)["']/m.exec(text)?.[1];
  const version = /^[ \t]*version[ \t]*=[ \t]*["']([^"']+)["']/m.exec(text)?.[1];
  const addReq = (target: Record<string, string>, req: string): void => {
    const m = /^\s*([A-Za-z0-9_.-]+)(\[[^\]]*\])?\s*(.*)$/.exec(req);
    if (m?.[1]) target[m[1].toLowerCase()] = m[3]?.trim() || '*';
  };
  // The array ends at the first `]` outside a quoted requirement ("uvicorn[standard]>=0.20" has one inside)
  const arr = /^[ \t]*dependencies[ \t]*=[ \t]*\[((?:[^\]"']|"[^"]*"|'[^']*')*)\]/m.exec(text);
  if (arr?.[1]) for (const q of arr[1].matchAll(/["']([^"']+)["']/g)) addReq(deps, q[1]!);
  const section = (header: string): string | undefined => {
    // A section runs to the next one: the text is given a `[` of its own to end the last (`\Z` is no end of text here, it is the letter Z)
    const re = new RegExp(`^\\[${header.replace(/\./g, '\\.')}\\]\\s*$([\\s\\S]*?)(?=^\\[)`, 'm');
    return re.exec(`${text}\n[`)?.[1];
  };
  for (const [hdr, target] of [['tool.poetry.dependencies', deps], ['tool.poetry.group.dev.dependencies', dev], ['tool.poetry.dev-dependencies', dev]] as const) {
    const body = section(hdr);
    if (!body) continue;
    for (const line of body.split('\n')) {
      const m = /^\s*([A-Za-z0-9_.-]+)\s*=\s*(.+)$/.exec(line);
      // `name = "^1.2"` gives ^1.2; a table (`{ version = "^1", extras = [...] }`) is kept as written
      if (m?.[1] && m[1] !== 'python') target[m[1].toLowerCase()] = m[2]!.trim().replace(/^(["'])(.*)\1$/, '$2');
    }
  }
  return { ...(name ? { name } : {}), ...(version ? { version } : {}), deps, dev };
}

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
/** Directories a build writes to, in a manifest's paths: the source is beside them under `src`, or one level up. */
const BUILD_DIRS = /^(dist|build|lib|out|esm|cjs|output)\//;

/**
 * The source file a path in a manifest names: the file itself when the
 * repository holds it, otherwise the source it is built from
 * (`dist/index.js` → `src/index.ts`).
 */
export function manifestSource(dir: string, target: string, paths: ReadonlySet<string>): string | undefined {
  const rel = target.replace(/^\.\//, '');
  if (rel === '' || rel.includes('*')) return undefined;
  const stem = rel.replace(/\.d\.[cm]?ts$/, '').replace(/\.[cm]?[jt]sx?$/, '');
  const stems = [stem, ...(BUILD_DIRS.test(stem) ? [stem.replace(BUILD_DIRS, 'src/'), stem.replace(BUILD_DIRS, '')] : [])];
  const at = (path: string): string => (dir ? `${dir}/${path}` : path);
  if (paths.has(at(rel)) && !BUILD_DIRS.test(rel)) return at(rel);
  for (const candidate of stems) {
    for (const ext of SOURCE_EXTENSIONS) {
      if (paths.has(at(candidate + ext))) return at(candidate + ext);
      if (paths.has(at(`${candidate}/index${ext}`))) return at(`${candidate}/index${ext}`);
    }
  }
  return paths.has(at(rel)) ? at(rel) : undefined;
}

/** Every file path a value of `exports` names, whatever conditions it is nested under. */
function exportTargets(value: unknown): string[] {
  // Walked with a list of what is still to read, in the order written: a manifest may nest its conditions as deep as it likes
  const targets: string[] = [];
  const pending: unknown[] = [value];
  for (let next = pending.pop(); pending.length > 0 || next !== undefined; next = pending.pop()) {
    if (typeof next === 'string') targets.push(next);
    else if (next && typeof next === 'object') {
      const inside = Array.isArray(next) ? next : Object.values(next);
      for (let at = inside.length - 1; at >= 0; at--) pending.push(inside[at] ?? null);
    }
  }
  return targets;
}

/**
 * The source files a package.json exposes: under `.` what `exports`, `main`,
 * `module` or `types` name (or an `index` file when it names nothing), under
 * `./sub` each subpath of `exports`; and the files its `bin` commands run.
 */
export function manifestEntries(dir: string, json: Record<string, unknown>, paths: ReadonlySet<string>): Pick<PackageFact, 'entries' | 'bins'> {
  const entries: Record<string, string> = {};
  const first = (targets: string[]): string | undefined => targets.map((t) => manifestSource(dir, t, paths)).find((s) => s !== undefined);
  const exported = json['exports'];
  const subpaths = exported && typeof exported === 'object' && !Array.isArray(exported) && Object.keys(exported).some((k) => k.startsWith('.'))
    ? Object.entries(exported as Record<string, unknown>)
    : exported !== undefined ? [['.', exported] as [string, unknown]] : [];
  for (const [subpath, value] of subpaths) {
    const source = first(exportTargets(value));
    if (source) entries[subpath] = source;
  }
  if (!entries['.']) {
    const named = ['main', 'module', 'types', 'typings', 'source'].flatMap((k) => (typeof json[k] === 'string' ? [json[k]] : []));
    const source = first([...named, 'index.js', 'src/index.js']);
    if (source) entries['.'] = source;
  }
  const bin = json['bin'];
  const bins = [...new Set(exportTargets(bin).flatMap((t) => manifestSource(dir, t, paths) ?? []))];
  return { ...(Object.keys(entries).length > 0 ? { entries } : {}), ...(bins.length > 0 ? { bins } : {}) };
}

/** A manifest's file, with its content read. */
type ManifestFile = InventoryEntry & { content: string };

/**
 * The package manifests of a repository, each read as its ecosystem writes
 * it: what it declares, where, and the lockfile that pins it.
 */
/** The files that can be a package's manifest, by their names. */
const MANIFEST = /^(package\.json|pyproject\.toml|go\.mod|requirements(-[a-z]+)?\.txt)$/;

class Manifests {
  private readonly byPath: Map<string, InventoryEntry>;
  private readonly paths: Set<string>;
  private readonly lockfiles = new Map<string, string[]>();
  private readonly pnpmWorkspaceDirs: Set<string>;
  private readonly lockedByLockfile = new Map<string, LockedPackage[]>();

  constructor(private readonly files: readonly InventoryEntry[]) {
    this.byPath = new Map(files.map((f) => [f.path, f]));
    this.paths = new Set(files.map((f) => f.path));
    for (const f of files) {
      const base = posix.basename(f.path);
      if (LOCKFILES[base]) addUnder(this.lockfiles, dirOf(f.path), base);
    }
    this.pnpmWorkspaceDirs = new Set(files.filter((f) => posix.basename(f.path) === 'pnpm-workspace.yaml').map((f) => dirOf(f.path)));
  }

  all(reading: Reading): PackageFact[] {
    const out: PackageFact[] = [];
    for (const f of this.files) {
      if (f.role === 'fixture' || f.role === 'vendored' || f.role === 'example' || f.content === undefined || !MANIFEST.test(posix.basename(f.path))) continue;
      const manifest = { ...f, content: f.content };
      const fact = reading.file(f, () => this.read(manifest), null);
      if (fact) out.push(fact);
    }
    return out;
  }

  /** The manifest a file is, read; null when it is none, or cannot be read. */
  private read(f: ManifestFile): PackageFact | null {
    const base = posix.basename(f.path);
    if (base === 'package.json') return this.npm(f);
    if (base === 'pyproject.toml') return this.pyproject(f);
    if (base === 'go.mod') return this.goModule(f);
    // A pyproject.toml beside it is the manifest: the requirements file then only repeats it
    if (/^requirements(-[a-z]+)?\.txt$/.test(base) && !this.byPath.has(posix.join(dirOf(f.path), 'pyproject.toml'))) return this.requirements(f);
    return null;
  }

  /** What a lockfile pins, read once. */
  private lockedIn(lockfile: string | undefined): LockedPackage[] {
    if (!lockfile) return [];
    if (!this.lockedByLockfile.has(lockfile)) {
      const content = this.byPath.get(lockfile)?.content;
      let locked: LockedPackage[] = [];
      try {
        if (content !== undefined) locked = lockedPackages(lockfile, content);
      } catch {
        // It does not parse, which is said where the lockfile itself is read: the manifest still is
      }
      this.lockedByLockfile.set(lockfile, locked);
    }
    return this.lockedByLockfile.get(lockfile)!;
  }

  /** The lockfile that governs a package, and what writes it. */
  private withLock(lockfile: string | undefined): Pick<PackageFact, 'lockfile' | 'manager'> {
    return lockfile ? { lockfile, manager: packageManagerOf(lockfile, this.byPath.get(lockfile)?.content ?? '') } : {};
  }

  /** The peers each locked package asks for. */
  private peersIn(lockfile: string | undefined): Map<string, Set<string>> {
    const peers = new Map<string, Set<string>>();
    for (const pkg of this.lockedIn(lockfile)) {
      const asked = Object.keys(pkg.peers);
      if (asked.length === 0) continue;
      const known = peers.get(pkg.name);
      if (known) for (const peer of asked) known.add(peer);
      else peers.set(pkg.name, new Set(asked));
    }
    return peers;
  }

  private npm(f: ManifestFile): PackageFact | null {
    let json: Record<string, unknown>;
    try {
      const read: unknown = JSON.parse(f.content);
      // A manifest is an object: a file that holds anything else describes no package
      if (!read || typeof read !== 'object' || Array.isArray(read)) return null;
      json = read as Record<string, unknown>;
    } catch {
      return null;
    }
    const dir = dirOf(f.path);
    const lockfile = lockfileFor(dir, 'npm', this.lockfiles);
    const dependencies = record(json['dependencies']);
    const devDependencies = record(json['devDependencies']);
    return {
      manifest: f.path, dir, ecosystem: 'npm',
      ...(typeof json['name'] === 'string' ? { name: json['name'] } : {}),
      ...(typeof json['version'] === 'string' ? { version: json['version'] } : {}),
      private: json['private'] === true,
      dependencies,
      devDependencies,
      peerDependencies: record(json['peerDependencies']),
      dependencyLines: packageJsonDependencyLines(f.content),
      scripts: record(json['scripts']),
      isWorkspaceRoot: json['workspaces'] !== undefined || this.pnpmWorkspaceDirs.has(dir),
      ...manifestEntries(dir, json, this.paths),
      ...this.withLock(lockfile),
      // pnpm's are in its lockfile
      ...withOverrides([...overridesIn(json['overrides']), ...overridesIn(json['resolutions'])]),
      ...requiredAsPeer({ ...devDependencies, ...dependencies }, this.peersIn(lockfile)),
      ...peerConstraintsOn({ ...devDependencies, ...dependencies }, this.lockedIn(lockfile)),
    };
  }

  private pyproject(f: ManifestFile): PackageFact {
    const dir = dirOf(f.path);
    const p = parsePyproject(f.content);
    return {
      manifest: f.path, dir, ecosystem: 'pypi', ...(p.name ? { name: p.name } : {}), ...(p.version ? { version: p.version } : {}),
      private: false, dependencies: p.deps, devDependencies: p.dev, peerDependencies: {}, scripts: {}, isWorkspaceRoot: false,
      dependencyLines: declarationLines(f.content, [...Object.keys(p.deps), ...Object.keys(p.dev)]),
      ...this.withLock(lockfileFor(dir, 'pypi', this.lockfiles)),
    };
  }

  private requirements(f: ManifestFile): PackageFact {
    const dir = dirOf(f.path);
    const runtime = posix.basename(f.path) === 'requirements.txt';
    const deps: Record<string, string> = {};
    for (const line of f.content.split('\n')) {
      const m = /^\s*([A-Za-z0-9_.-]+)(\[[^\]]*\])?\s*([=<>!~][^#;]*)?/.exec(line);
      if (m?.[1] && !line.trim().startsWith('#') && !line.trim().startsWith('-')) deps[m[1].toLowerCase()] = m[3]?.trim() || '*';
    }
    const pinned = Object.values(deps).length > 0 && Object.values(deps).every((v) => v.startsWith('=='));
    return {
      manifest: f.path, dir, ecosystem: 'pypi', private: false,
      dependencies: runtime ? deps : {}, devDependencies: runtime ? {} : deps,
      peerDependencies: {}, scripts: {}, isWorkspaceRoot: false,
      dependencyLines: declarationLines(f.content, Object.keys(deps)),
      // Fully pinned requirements act as their own lock.
      ...this.withLock(lockfileFor(dir, 'pypi', this.lockfiles) ?? (pinned ? f.path : undefined)),
    };
  }

  private goModule(f: ManifestFile): PackageFact {
    const dir = dirOf(f.path);
    const deps: Record<string, string> = {};
    for (const m of f.content.matchAll(/^[ \t]*(?:require[ \t]+)?([a-z0-9.-]+\.[a-z]{2,}\/[^\s]+)[ \t]+(v[^\s]+)/gm)) deps[m[1]!] = m[2]!;
    // A module replaced by one of the repository's own directories (`replace example.com/x => ../x`) comes from nowhere else: no lockfile pins it
    for (const m of f.content.matchAll(/^[ \t]*(?:replace[ \t]+)?([a-z0-9.-]+\.[a-z]{2,}\/[^\s]+)(?:[ \t]+v[^\s]+)?[ \t]+=>[ \t]+\.{1,2}\//gm)) delete deps[m[1]!];
    const name = /^module\s+(\S+)/m.exec(f.content)?.[1];
    return {
      manifest: f.path, dir, ecosystem: 'go', ...(name ? { name } : {}), private: false,
      dependencies: deps, devDependencies: {}, peerDependencies: {}, scripts: {}, isWorkspaceRoot: false,
      dependencyLines: declarationLines(f.content, Object.keys(deps)),
      ...this.withLock(lockfileFor(dir, 'go', this.lockfiles)),
    };
  }
}

/** Every package the repository's lockfiles install, each once per lockfile and version, in the order the files and their entries are read. */
export function extractLockedPackages(files: readonly InventoryEntry[]): LockedPackageFact[] {
  const out: LockedPackageFact[] = [];
  for (const f of files) {
    const ecosystem = lockfileEcosystem(f.path);
    if (!ecosystem || f.content === undefined) continue;
    const seen = new Set<string>();
    for (const pkg of lockedPackages(f.path, f.content)) {
      const key = `${pkg.name}@${pkg.version}`;
      if (pkg.version === '' || seen.has(key)) continue;
      seen.add(key);
      out.push({ ecosystem, name: pkg.name, version: pkg.version, lockfile: f.path, ...(pkg.line ? { line: pkg.line } : {}), ...(pkg.indirect ? { indirect: true } : {}) });
    }
  }
  return out;
}

export function extractPackages(files: InventoryEntry[], reading: Reading = new Reading()): PackageFact[] {
  return new Manifests(files).all(reading);
}

/** Which of a package's declared dependencies another of them needs as a peer, from its lockfile. */
function requiredAsPeer(declared: Record<string, string>, peers: Map<string, Set<string>>): { requiredAsPeerBy?: Record<string, string[]> } {
  const by: Record<string, string[]> = {};
  for (const dependent of Object.keys(declared).sort()) {
    for (const peer of peers.get(dependent) ?? []) {
      if (peer in declared && peer !== dependent) by[peer] = [...(by[peer] ?? []), dependent];
    }
  }
  return Object.keys(by).length > 0 ? { requiredAsPeerBy: by } : {};
}

/** For each declared dependency, the installed packages that name it as a peer, and the range each accepts. */
function peerConstraintsOn(declared: Record<string, string>, locked: readonly LockedPackage[]): { peerConstraints?: Record<string, Array<{ by: string; range: string }>> } {
  const out: Record<string, Array<{ by: string; range: string }>> = {};
  for (const pkg of locked) {
    for (const [peer, range] of Object.entries(pkg.peers)) {
      if (!(peer in declared)) continue;
      const by = pkg.version ? `${pkg.name}@${pkg.version}` : pkg.name;
      if (!(out[peer] ?? []).some((c) => c.by === by)) out[peer] = [...(out[peer] ?? []), { by, range }];
    }
  }
  for (const list of Object.values(out)) list.sort((a, b) => inTextOrder(a.by, b.by));
  return Object.keys(out).length > 0 ? { peerConstraints: out } : {};
}

const withOverrides = (overrides: PackageFact['overrides'] & object): Pick<PackageFact, 'overrides'> => (overrides.length > 0 ? { overrides } : {});

const ADR_PATH = /(^|\/)(adr|adrs|decisions|architecture[-_]decisions|decision-records)\/[^/]+\.(md|mdx|rst|txt)$/i;
const ADR_FILE = /(^|\/)(adr[-_ ]?\d+[^/]*|\d{3,4}-[a-z0-9-]+)\.md$/i;
const ADR_HEADING = /^(#{1,6}\s*|\*\*)ADR[-\s]?\d+\b/m;

/** A link to a security policy kept elsewhere: GitHub's policy page or private reporting, a SECURITY.md, a security.txt. */
const SECURITY_POLICY_LINK = /\/security\/policy\b|\/security\/advisories\/new\b|\bSECURITY\.md\b|\/\.well-known\/security\.txt\b/i;
const SECURITY_HEADING = /^#{1,4}\s*(security|reporting\s+(?:a\s+)?(?:security|vulnerabilit))[^\n]*$/gim;

/** Whether a README tells a researcher where to report: a link to a policy, or a security section that says how to report. */
export function pointsToSecurityPolicy(readme: string): boolean {
  if (SECURITY_POLICY_LINK.test(readme)) return true;
  for (const heading of readme.matchAll(SECURITY_HEADING)) {
    const after = readme.slice((heading.index ?? 0) + heading[0].length);
    const section = after.slice(0, after.search(/^#{1,4}\s/m) >= 0 ? after.search(/^#{1,4}\s/m) : 1200);
    if (/\b(report|disclos)/i.test(section) && /@|https?:\/\/|mailto:/i.test(section)) return true;
  }
  return false;
}

/**
 * A file people read to configure the project: a document, the example of a
 * configuration whatever it is written in (`server.env.example`,
 * `config.sample.ini`: what its comments say is read too), or a deployment's
 * configuration (not a CI workflow, which configures CI).
 */
function saysHowToConfigure(f: InventoryEntry): boolean {
  if (f.content === undefined || NOT_THE_PROJECTS_WORD.has(f.role)) return false;
  if (f.role === 'docs' || (isNamedExample(posix.basename(f.path)) && !isProgrammingLanguage(f.language))) return true;
  return f.role === 'config' && (f.language === 'yaml' || f.language === 'toml' || f.language === 'json') && !f.path.startsWith('.github/');
}

/** Any name a text holds. */
const ANY_NAME = /[A-Za-z_][A-Za-z0-9_]{2,}/g;
/**
 * What a comment of an environment's example is about: a variable written as
 * one (`$NAME`, `${NAME}`, or in backticks) or the name the comment begins
 * with. The file is the list of the variables: one it mentions in passing
 * while it explains another ("paths are served under BASE_PATH") is not on it.
 */
const EXPLAINED_IN_A_COMMENT = /(?:^|[^\w$])#+[ \t]*([A-Z][A-Z0-9_]{2,})\b|\$\{?([A-Za-z_][A-Za-z0-9_]{2,})|`([A-Za-z_][A-Za-z0-9_]{2,})`/g;

/** The names a file writes down: of an environment's example, those its comments explain (its settings are its own fact); of any other file, every one. */
function namesWrittenIn(f: InventoryEntry): string[] {
  if (!isEnvExample(posix.basename(f.path))) return f.content!.match(ANY_NAME) ?? [];
  return f.content!.split('\n').flatMap((line) => {
    const comment = line.indexOf('#');
    return comment < 0 ? [] : [...line.slice(comment).matchAll(EXPLAINED_IN_A_COMMENT)].map((m) => (m[1] ?? m[2] ?? m[3])!);
  });
}

/**
 * Where the environment variables the code reads are written down besides
 * the settings of an env example: each document or configuration that names
 * one, and each example whose comments explain one, with the names it holds.
 * A variable the project's documents name is not one that nobody was told
 * about. Only names the code reads are kept.
 */
export function extractEnvReferences(files: readonly InventoryEntry[], read: ReadonlySet<string>): DocFact[] {
  if (read.size === 0) return [];
  const out: DocFact[] = [];
  for (const f of files) {
    if (!saysHowToConfigure(f)) continue;
    const named = new Set(namesWrittenIn(f).filter((name) => read.has(name)));
    if (named.size > 0) out.push({ kind: 'env_reference', path: f.path, keys: [...named].sort() });
  }
  return out;
}

export function extractDocs(files: InventoryEntry[]): DocFact[] {
  const out: DocFact[] = [];
  for (const f of files) {
    if (f.role === 'fixture' || f.role === 'vendored' || f.role === 'generated') continue;
    const base = posix.basename(f.path);
    const lower = base.toLowerCase();
    const top = !f.path.includes('/') || /^(\.github|docs?)\/[^/]+$/i.test(f.path);
    if (/^readme(\.[a-z]+)?$/i.test(base)) out.push({ kind: 'readme', path: f.path });
    if (top && /^(license|license|copying)(\.[a-z]+)?$/i.test(base)) out.push({ kind: 'license', path: f.path });
    if (top && lower === 'security.md') out.push({ kind: 'security', path: f.path });
    else if (!f.path.includes('/') && /^readme(\.[a-z]+)?$/i.test(base) && f.content !== undefined && pointsToSecurityPolicy(f.content)) {
      out.push({ kind: 'security', path: f.path }); // the policy lives elsewhere (an organization's), and the README says where
    }
    if (top && /^contributing(\.[a-z]+)?$/i.test(base)) out.push({ kind: 'contributing', path: f.path });
    if (top && /^(changelog|history|changes)(\.[a-z]+)?$/i.test(base)) out.push({ kind: 'changelog', path: f.path });
    if (top && /^code[_-]of[_-]conduct(\.[a-z]+)?$/i.test(base)) out.push({ kind: 'code_of_conduct', path: f.path });
    if (base === 'CODEOWNERS') out.push({ kind: 'codeowners', path: f.path });
    if (isEnvExample(base)) {
      const keys = [...(f.content ?? '').matchAll(/^[ \t]*(?:#[ \t]*)?(?:export[ \t]+)?([A-Z][A-Z0-9_]*)[ \t]*=/gm)].map((m) => m[1]!);
      out.push({ kind: 'env_example', path: f.path, keys: [...new Set(keys)] });
    }
    if (/^architecture(\.[a-z]+)?$/i.test(base)) out.push({ kind: 'architecture', path: f.path });
    if (f.language === 'markdown' && (ADR_PATH.test(f.path) || ADR_FILE.test(f.path) || (f.content !== undefined && ADR_HEADING.test(f.content)))) {
      out.push({ kind: 'adr', path: f.path });
    }
  }
  return out;
}

const TEST_CMD = /\b(test|vitest|jest|mocha|ava|pytest|tox|nox|go test|cargo test|playwright|cypress)\b/i;
const LINT_CMD = /\b(lint|eslint|biome|ruff|flake8|pylint|golangci|prettier --check|stylelint)\b/i;
const TYPECHECK_CMD = /\b(typecheck|tsc|mypy|pyright|vue-tsc|check-types)\b/i;

function scriptText(scripts: Record<string, string>, cmd: string): string {
  // Expand `pnpm check`/`npm run x` one level using root scripts so CI that
  // delegates to package scripts is understood.
  let out = cmd;
  for (const m of cmd.matchAll(/\b(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?([a-z0-9:_-]+)/gi)) {
    const s = scripts[m[1]!];
    if (s) out += ` ${s}`;
  }
  return out;
}

export function extractCi(files: InventoryEntry[], rootScripts: Record<string, string>): CiFact[] {
  const out: CiFact[] = [];
  for (const f of files) {
    if (f.content === undefined) continue;
    let provider: CiFact['provider'] | undefined;
    if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(f.path)) provider = 'github_actions';
    else if (f.path === '.gitlab-ci.yml') provider = 'gitlab_ci';
    else if (f.path === '.circleci/config.yml') provider = 'circleci';
    else if (/^azure-pipelines\.ya?ml$/.test(f.path)) provider = 'azure_pipelines';
    else if (f.path === 'bitbucket-pipelines.yml') provider = 'bitbucket';
    else if (f.path === 'Jenkinsfile') provider = 'jenkins';
    if (!provider) continue;

    let doc: unknown;
    try {
      doc = provider === 'jenkins' ? undefined : yaml.load(f.content);
    } catch {
      doc = undefined;
    }
    const jobs = doc && typeof doc === 'object' ? Object.keys(((doc as Record<string, unknown>)['jobs'] as object | undefined) ?? (provider === 'gitlab_ci' ? doc : {})) : [];
    const runs = [...f.content.matchAll(/^[ \t]*(?:-[ \t]*)?(?:run|script|command)[ \t]*:[ \t]*\|?[ \t]*(?:\r?\n[ \t]*)?(.*)$/gm)].map((m) => m[1] ?? '').join('\n')
      + '\n' + [...f.content.matchAll(/^[ \t]+-(?:[ \t]+|[ \t]*\r?\n[ \t]+)(.+)$/gm)].map((m) => m[1]).join('\n');
    const expanded = scriptText(rootScripts, runs);
    const unpinnedActions: CiFact['unpinnedActions'] = [];
    const lines = f.content.split('\n');
    lines.forEach((line, i) => {
      const m = /uses:\s*["']?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_./-]+)@([^\s"'#]+)/.exec(line);
      if (m && !/^[0-9a-f]{40}$/.test(m[3]!) && m[1] !== 'actions' && m[1] !== 'github') {
        unpinnedActions.push({ ref: `${m[1]}/${m[2]}@${m[3]}`, line: i + 1 });
      }
    });
    out.push({
      path: f.path, provider, jobs,
      runsTests: TEST_CMD.test(expanded), runsLint: LINT_CMD.test(expanded), runsTypecheck: TYPECHECK_CMD.test(expanded),
      unpinnedActions,
    });
  }
  return out;
}

export function extractContainers(files: InventoryEntry[]): ContainerFact[] {
  const out: ContainerFact[] = [];
  for (const f of files) {
    if (f.language !== 'dockerfile' || f.content === undefined || f.role === 'fixture' || f.role === 'example') continue;
    const lines = f.content.split('\n');
    const baseImages: ContainerFact['baseImages'] = [];
    let lastStageStart = 0;
    const stageAliases = new Set<string>();
    lines.forEach((raw, i) => {
      const line = raw.trim();
      const m = /^FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
      if (!m) return;
      lastStageStart = i;
      const image = m[1]!;
      if (m[2]) stageAliases.add(m[2].toLowerCase());
      if (stageAliases.has(image.toLowerCase()) || image === 'scratch' || image.includes('${')) return;
      const pinned = image.includes('@sha256:') ? 'digest' : /:[^/]+$/.test(image) && !image.endsWith(':latest') ? 'tag' : 'latest';
      baseImages.push({ image, pinned, line: i + 1 });
    });
    const finalStage = lines.slice(lastStageStart);
    const users = finalStage.map((l) => /^\s*USER\s+(\S+)/i.exec(l)?.[1]).filter((u): u is string => !!u);
    const lastUser = users[users.length - 1];
    out.push({
      path: f.path, baseImages,
      nonRootUser: !!lastUser && !/^(root|0)(:|$)/.test(lastUser),
      healthcheck: /^[ \t]*HEALTHCHECK[ \t]+(?!NONE)/im.test(f.content),
    });
  }
  return out;
}

export function extractMigrations(files: InventoryEntry[]): MigrationFact[] {
  const out: MigrationFact[] = [];
  for (const f of files) {
    if (f.role !== 'migration' || f.content === undefined) continue;
    const destructive: MigrationFact['destructive'] = [];
    f.content.split('\n').forEach((line, i) => {
      // A comment runs from its two dashes to the end of the line, whatever the line ends with
      const dashes = line.indexOf('--');
      const code = dashes < 0 ? line : line.slice(0, dashes);
      const m = /\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE(\s+TABLE)?|ALTER\s+TABLE\s+\S+\s+DROP\s+(COLUMN\s+)?(?!CONSTRAINT|DEFAULT|NOT|INDEX))\b[^;]*/i.exec(code);
      if (m) destructive.push({ statement: m[0].trim().slice(0, 120), line: i + 1 });
    });
    out.push({ path: f.path, destructive });
  }
  return out;
}

const HTTP_VERBS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

/** The version a document declares at its top (`openapi: 3.1.0`, `swagger: "2.0"`, which YAML reads as the number 2 unquoted). */
const DECLARES_VERSION = /^[23](\.|$)/;

/** OpenAPI 3 / Swagger 2 documents and the operations they describe. */
export function extractApiSpecs(files: InventoryEntry[]): ApiSpecFact[] {
  const out: ApiSpecFact[] = [];
  for (const f of files) {
    if (f.content === undefined || (f.language !== 'yaml' && f.language !== 'json') || f.role === 'fixture' || f.role === 'test') continue;
    // Anywhere in the text: a generator that sorts the keys writes every component before the version
    if (!/"?(openapi|swagger)"?\s*:\s*["']?[23]\b/.test(f.content)) continue;
    let doc: { openapi?: unknown; swagger?: unknown; basePath?: unknown; paths?: Record<string, Record<string, unknown>> } | null | undefined;
    try {
      doc = (f.language === 'json' ? JSON.parse(f.content) : yaml.load(f.content)) as typeof doc;
    } catch {
      continue;
    }
    if (!doc || typeof doc !== 'object' || !DECLARES_VERSION.test(String(doc.openapi ?? doc.swagger ?? ''))) continue;
    const paths = doc.paths;
    if (!paths || typeof paths !== 'object') continue;
    const base = typeof doc.basePath === 'string' ? doc.basePath.replace(/\/$/, '') : '';
    const operations: ApiSpecFact['operations'] = [];
    for (const [p, ops] of Object.entries(paths)) {
      for (const m of Object.keys(ops ?? {})) if (HTTP_VERBS.has(m)) operations.push({ method: m.toUpperCase(), path: `${base}${p}` });
    }
    out.push({ path: f.path, operations });
  }
  return out;
}

/**
 * A name a project gives to a place in it, for its imports: in the directory
 * of what defines it, `pattern` (`@/*`, `#app/*`, `$lib/*`) names repository
 * paths (`src/*`), the first that holds a file being the one meant. Three
 * things define such names, and an import is read the same way whichever
 * did: a tsconfig or jsconfig (`paths`), a package.json (`imports`, Node's
 * own names, each starting with `#`), and a framework for every project
 * built with it (SvelteKit's `$lib`, Nuxt's `~` and `~~`).
 */
export interface PathAlias {
  /** The directory of what defines it ('' at the root). */
  dir: string;
  pattern: string;
  /** The paths of the repository it stands for. */
  targets: string[];
  /** The packages it stands for, where it is a name for another package (`"#db": "@shop/database"`), each with the path in it. */
  packages?: string[];
}

/** Every name the repository's configurations, manifests and frameworks define for places in it. */
export function extractPathAliasMappings(files: InventoryEntry[]): PathAlias[] {
  return [...configuredPaths(files), ...manifestNames(files)];
}

/**
 * The names a framework defines in every project built with it, by the
 * package that brings the framework: each as a pattern and where it leads
 * from the project's directory. Nuxt's source directory is `app` in a
 * project laid out for version 4 and the project's own directory before:
 * both are given, and the one that holds the file is the one meant.
 */
const FRAMEWORK_NAMES: Readonly<Record<string, ReadonlyArray<{ pattern: string; targets: readonly string[] }>>> = {
  '@sveltejs/kit': [
    { pattern: '$lib', targets: ['src/lib'] },
    { pattern: '$lib/*', targets: ['src/lib/*'] },
  ],
  nuxt: [
    { pattern: '~/*', targets: ['app/*', '*'] },
    { pattern: '@/*', targets: ['app/*', '*'] },
    { pattern: '~~/*', targets: ['*'] },
    { pattern: '@@/*', targets: ['*'] },
    { pattern: '#shared/*', targets: ['shared/*'] },
    { pattern: '#server/*', targets: ['server/*'] },
  ],
};

/** A manifest's `imports` and the names of the frameworks it depends on, as names for places under its directory. */
function manifestNames(files: InventoryEntry[]): PathAlias[] {
  const out: PathAlias[] = [];
  for (const f of files) {
    if (f.content === undefined || !/(^|\/)package\.json$/.test(f.path)) continue;
    let json: unknown;
    try {
      json = JSON.parse(f.content);
    } catch {
      continue; // not a manifest that can be read: it defines nothing
    }
    if (!json || typeof json !== 'object') continue;
    const manifest = json as Record<string, unknown>;
    const dir = dirOf(f.path);
    const under = (target: string): string => posix.normalize(posix.join(dir || '.', target));
    // Node's own names: each key starts with `#`, and leads to a file of the package or to another package
    const imports = manifest['imports'];
    if (imports && typeof imports === 'object' && !Array.isArray(imports)) {
      for (const [pattern, value] of Object.entries(imports)) {
        if (!pattern.startsWith('#')) continue;
        const leads = exportTargets(value);
        const inside = leads.filter((target) => target.startsWith('./')).map((target) => target.slice(2));
        const packages = leads.filter((target) => !target.startsWith('.') && !target.startsWith('/'));
        // A name that leads into what a build writes leads to the source it is built from
        const targets = inside.flatMap((target) => (BUILD_DIRS.test(target) ? [target, target.replace(BUILD_DIRS, 'src/'), target.replace(BUILD_DIRS, '')] : [target])).map(under);
        if (targets.length + packages.length > 0) out.push({ dir, pattern, targets: [...new Set(targets)], ...(packages.length > 0 ? { packages } : {}) });
      }
    }
    const depends = (name: string): boolean => ['dependencies', 'devDependencies', 'peerDependencies']
      .some((kind) => { const declared = manifest[kind]; return declared !== null && typeof declared === 'object' && Object.hasOwn(declared, name); });
    for (const [framework, names] of Object.entries(FRAMEWORK_NAMES)) {
      if (!depends(framework)) continue;
      for (const { pattern, targets } of names) out.push({ dir, pattern, targets: targets.map(under) });
    }
  }
  return out;
}

/**
 * Every `paths` mapping of every tsconfig/jsconfig, its targets resolved
 * against `baseUrl` (or the config's directory). A `baseUrl` the config
 * sets is itself a name for anything under it: `lib/helper` is then looked
 * for there before it is taken for a package, the least specific of names.
 */
function configuredPaths(files: InventoryEntry[]): PathAlias[] {
  const out: PathAlias[] = [];
  for (const f of files) {
    if (f.content === undefined || !/(^|\/)(tsconfig|jsconfig)[^/]*\.json$/.test(f.path)) continue;
    const config = parseConfigText(f.path, f.content);
    const options = config && typeof config === 'object' && 'compilerOptions' in config ? config.compilerOptions : undefined;
    if (!options || typeof options !== 'object') continue;
    const paths = 'paths' in options && options.paths && typeof options.paths === 'object' ? options.paths : {};
    const baseUrl = 'baseUrl' in options && typeof options.baseUrl === 'string' ? options.baseUrl : '.';
    const dir = dirOf(f.path);
    const base = posix.normalize(posix.join(dir || '.', baseUrl));
    if ('baseUrl' in options && typeof options.baseUrl === 'string') out.push({ dir, pattern: '*', targets: [posix.normalize(posix.join(base, '*'))] });
    for (const [pattern, values] of Object.entries(paths)) {
      const targets = Array.isArray(values) ? values.filter((v): v is string => typeof v === 'string').map((v) => posix.normalize(posix.join(base, v))) : [];
      if (targets.length > 0) out.push({ dir, pattern, targets });
    }
  }
  return out;
}

/** The package each tsconfig or jsconfig compiles JSX to (`compilerOptions.jsxImportSource`), by the config's directory. */
export function extractJsxRuntimes(files: InventoryEntry[]): Array<{ dir: string; source: string }> {
  const out: Array<{ dir: string; source: string }> = [];
  for (const f of files) {
    if (f.content === undefined || !/(^|\/)(tsconfig|jsconfig)[^/]*\.json$/.test(f.path)) continue;
    const config = parseConfigText(f.path, f.content);
    const options = config && typeof config === 'object' && 'compilerOptions' in config ? config.compilerOptions : undefined;
    const source = options && typeof options === 'object' && 'jsxImportSource' in options ? options.jsxImportSource : undefined;
    if (typeof source === 'string' && source !== '' && !out.some((r) => r.dir === dirOf(f.path))) out.push({ dir: dirOf(f.path), source });
  }
  return out.sort((a, b) => inTextOrder(a.dir, b.dir));
}

/** An environment variable's value that only passes another one on (`$NAME`, `${NAME}`): it sets nothing itself. */
const PASSES_ON = /^\$\{?[A-Za-z_][A-Za-z0-9_]*(:?[-?][^}]*)?\}?$/;

/** The `ENV` instructions of a Dockerfile's final stage and the stages it is built from: what the image it ships sets. */
function dockerfileSets(f: InventoryEntry & { content: string }): EnvVarFact[] {
  // A continued instruction is one instruction: its parts keep the line it starts on
  const instructions: Array<{ text: string; line: number }> = [];
  let open: { text: string; line: number } | undefined;
  f.content.split('\n').forEach((raw, i) => {
    const line = raw.replace(/\r$/, '');
    if (!open && /^\s*(#|$)/.test(line)) return;
    const part = line.replace(/\\\s*$/, '');
    open = open ? { text: `${open.text} ${part.trim()}`, line: open.line } : { text: part.trim(), line: i + 1 };
    if (!/\\\s*$/.test(line)) {
      instructions.push(open);
      open = undefined;
    }
  });
  const stages: Array<{ alias?: string; from: string; env: EnvVarFact[] }> = [];
  for (const { text, line } of instructions) {
    const from = /^FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i.exec(text);
    if (from) {
      stages.push({ from: from[1]!.toLowerCase(), ...(from[2] ? { alias: from[2].toLowerCase() } : {}), env: [] });
      continue;
    }
    const env = /^ENV\s+(.+)$/i.exec(text);
    const stage = stages.at(-1);
    if (!env || !stage) continue;
    const body = env[1]!.trim();
    const pairs = /^[A-Za-z_][A-Za-z0-9_]*=/.test(body)
      ? [...body.matchAll(/(?<![A-Za-z0-9_])([A-Za-z_][A-Za-z0-9_]*)=("[^"]*"|'[^']*'|\S*)/g)].map((m) => [m[1]!, m[2]!.replace(/^["']|["']$/g, '')] as const)
      : [[body.split(/\s+/)[0]!, body.split(/\s+/).slice(1).join(' ')] as const];
    for (const [name, value] of pairs) {
      if (value !== '' && !PASSES_ON.test(value)) stage.env.push({ name, hasDefault: false, sets: true, loc: { file: f.path, line, column: 1 } });
    }
  }
  const shipped: EnvVarFact[] = [];
  const seen = new Set<number>();
  for (let i = stages.length - 1; i >= 0 && !seen.has(i);) {
    seen.add(i);
    appendAll(shipped, stages[i]!.env);
    const parent = stages[i]!.from;
    i = stages.findIndex((s, j) => j < i && s.alias === parent);
  }
  return shipped;
}

/** The literal values a Compose file gives its services' environments (`${NAME}` and an empty value pass one on, and set nothing). */
function composeSets(f: InventoryEntry & { content: string }): EnvVarFact[] {
  let doc: unknown;
  try {
    doc = yaml.load(f.content);
  } catch {
    return []; // not readable YAML: it sets nothing anyone can rely on
  }
  const services = doc && typeof doc === 'object' && 'services' in doc && doc.services && typeof doc.services === 'object' ? Object.values(doc.services) : [];
  // The line each name is first written on, found in one pass: every service of a file may share one environment
  const firstLine = new Map<string, number>();
  for (const [at, line] of f.content.split('\n').entries()) {
    const name = /^[ \t]*(?:-[ \t]*)?["']?([A-Za-z_][A-Za-z0-9_]*)["']?[ \t]*[:=]/.exec(line)?.[1];
    if (name !== undefined && !firstLine.has(name)) firstLine.set(name, at + 1);
  }
  const out: EnvVarFact[] = [];
  // A name a file sets is set once, however many services are given the same environment
  const set = new Set<string>();
  for (const service of services) {
    const environment: unknown = service && typeof service === 'object' && 'environment' in service ? service.environment : undefined;
    const entries: Array<[string, unknown]> = Array.isArray(environment)
      ? environment.filter((e): e is string => typeof e === 'string').map((e) => (e.includes('=') ? [e.slice(0, e.indexOf('=')), e.slice(e.indexOf('=') + 1)] : [e, undefined]))
      : environment && typeof environment === 'object' ? Object.entries(environment) : [];
    for (const [name, value] of entries) {
      // A value is text, a number or a truth: anything else sets nothing a service can read
      const text = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
      if (set.has(name) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || text === '' || text.includes('$')) continue;
      set.add(name);
      out.push({ name, hasDefault: false, sets: true, loc: { file: f.path, line: firstLine.get(name) ?? 1, column: 1 } });
    }
  }
  return out;
}

const COMPOSE_FILE = /(^|\/)(docker-)?compose[^/]*\.ya?ml$/i;

/**
 * Environment variables the repository's container definitions set for what they run: the `ENV` of the
 * image a Dockerfile ships, and the literal values a Compose file gives a service. A deployment of that
 * image or that file does not owe them. (Where code sets them, the code extractor reads it.)
 */
export function extractEnvironmentSetByContainers(files: InventoryEntry[]): EnvVarFact[] {
  const out: EnvVarFact[] = [];
  for (const f of files) {
    if (f.content === undefined || f.role === 'fixture' || f.role === 'example' || f.role === 'test') continue;
    const file = { ...f, content: f.content };
    if (f.language === 'dockerfile') appendAll(out, dockerfileSets(file));
    else if (COMPOSE_FILE.test(f.path)) appendAll(out, composeSets(file));
  }
  return out;
}

/** How each defined name starts (`@/*` → `@/`), so that an import written with one is not taken for a package's. */
export function aliasPrefixes(names: readonly PathAlias[]): string[] {
  return [...new Set(names.map((a) => a.pattern.replace(/\*$/, '')))].sort();
}

/** What of an import's specifier a name's `*` stands for, when the name is that import's; undefined when it is not. */
function namedBy(pattern: string, specifier: string): string | undefined {
  const star = pattern.indexOf('*');
  if (star < 0) return specifier === pattern ? '' : undefined;
  const before = pattern.slice(0, star);
  const after = pattern.slice(star + 1);
  if (specifier.length < before.length + after.length || !specifier.startsWith(before) || !specifier.endsWith(after)) return undefined;
  return specifier.slice(star, specifier.length - after.length);
}

/**
 * The defined names an import could be written with, for any specifier:
 * those that begin with its first segment (`@app/x` can only be named by
 * `@app` or `@app/…`), and those whose `*` stands in the first segment and
 * so can begin with anything. In the order they were given. Holding every
 * import against every name was the imports times the names.
 */
export function namesFor(names: readonly PathAlias[]): (specifier: string) => readonly PathAlias[] {
  const firstSegment = (text: string): string => {
    const slash = text.indexOf('/');
    return slash < 0 ? text : text.slice(0, slash);
  };
  const beginningWith = new Map<string, number[]>();
  const beginningAnyhow: number[] = [];
  names.forEach((name, at) => {
    const head = firstSegment(name.pattern);
    if (head.includes('*')) beginningAnyhow.push(at);
    else addUnder(beginningWith, head, at);
  });
  const found = new Map<string, PathAlias[]>();
  return (specifier) => {
    const head = firstSegment(specifier);
    let could = found.get(head);
    if (!could) {
      could = [...(beginningWith.get(head) ?? []), ...beginningAnyhow].sort((a, b) => a - b).map((at) => names[at]!);
      found.set(head, could);
    }
    return could;
  };
}

/**
 * What an import written with a defined name points at: paths of the
 * repository, before extensions are tried (`@/lib/x` → `lib/x`), and
 * packages (`#db/users` → `@shop/database/users`). By what defines a
 * matching name nearest the importing file, and there by the name that
 * says the most of the specifier (`#app/utils/*` before `#app/*`); none
 * when no name matches. A tsconfig in a package that defines other names
 * does not hide the `#app/*` its manifest, or the root's, defines.
 */
export function aliasTarget(aliases: readonly PathAlias[], file: string, specifier: string): { paths: string[]; packages: string[] } {
  let best: { alias: PathAlias; rest: string } | undefined;
  for (const alias of aliases) {
    if (alias.dir !== '' && !file.startsWith(`${alias.dir}/`)) continue;
    const rest = namedBy(alias.pattern, specifier);
    if (rest === undefined) continue;
    if (!best || alias.dir.length > best.alias.dir.length || (alias.dir.length === best.alias.dir.length && rest.length < best.rest.length)) best = { alias, rest };
  }
  if (!best) return { paths: [], packages: [] };
  const { alias, rest } = best;
  return {
    paths: alias.targets.map((t) => posix.normalize(t.replaceAll('*', rest))).filter((t) => !t.startsWith('../')),
    packages: (alias.packages ?? []).map((t) => t.replaceAll('*', rest)),
  };
}
