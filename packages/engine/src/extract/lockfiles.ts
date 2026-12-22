/**
 * What a lockfile installs: one reader for each format, chosen by the file's
 * name. A lockfile is what says which version of a package is actually
 * installed; a manifest only says which versions would do.
 *
 * Read: npm's `package-lock.json` and `npm-shrinkwrap.json` (v2, v3), pnpm's
 * `pnpm-lock.yaml` (v6, v9), yarn's `yarn.lock` (classic and berry), and for
 * Python `poetry.lock`, `uv.lock`, `pdm.lock`, `Pipfile.lock` and a
 * `requirements*.txt` whose lines pin a version (`name==1.2.3`). A lockfile
 * of another format (bun's, Go's) installs packages this does not list, and a
 * lockfile that does not parse lists none: the rules that read manifests
 * still run.
 */

import { posix } from 'node:path';
import yaml from 'js-yaml';

/** A package a lockfile installs: its name, version and the peer ranges its manifest declares. */
export interface LockedPackage {
  name: string;
  version: string;
  /** The peer ranges the package declares, where the format records them (npm, pnpm). */
  peers: Record<string, string>;
  /** The line of its entry in the lockfile, where the format is read line by line. */
  line?: number;
}

/** The string-valued entries of what may be a table (`dependencies`, `peerDependencies`); nothing for anything else. */
export function record(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) if (typeof val === 'string') out[k] = val;
  return out;
}

/** The first line each key of a document appears on, for formats parsed whole (JSON, YAML): one pass, by the pattern a key is written with. */
function linesOf(content: string, key: RegExp): Map<string, number> {
  const lines = new Map<string, number>();
  content.split('\n').forEach((line, i) => {
    const found = key.exec(line)?.[1];
    if (found !== undefined && !lines.has(found)) lines.set(found, i + 1);
  });
  return lines;
}

/** The name of `name@range` or `@scope/name@range`: what precedes the last `@` that is not the scope's. */
function nameOfSpec(spec: string): string {
  const at = spec.lastIndexOf('@');
  return at > 0 ? spec.slice(0, at) : spec;
}

/** A Python package name as the index compares names (PEP 503): lower case, runs of `-`, `_` and `.` as one `-`. */
export function pythonPackageName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

function npmLock(content: string): LockedPackage[] {
  const out: LockedPackage[] = [];
  const lock: unknown = JSON.parse(content);
  const packages = lock && typeof lock === 'object' && 'packages' in lock ? lock.packages : undefined;
  if (!packages || typeof packages !== 'object') return out;
  // Every key that opens an object, the packages' among them: asked for by a package's own key below
  const lines = linesOf(content, /^\s*"([^"]+)":\s*\{/);
  for (const [key, entry] of Object.entries(packages)) {
    const at = key.lastIndexOf('node_modules/');
    if (at < 0 || !entry || typeof entry !== 'object') continue;
    const version = 'version' in entry && typeof entry.version === 'string' ? entry.version : '';
    out.push({ name: key.slice(at + 'node_modules/'.length), version, peers: record('peerDependencies' in entry ? entry.peerDependencies : undefined), ...(lines.has(key) ? { line: lines.get(key)! } : {}) });
  }
  return out;
}

function pnpmLock(content: string): LockedPackage[] {
  const out: LockedPackage[] = [];
  const doc = yaml.load(content);
  const packages = doc && typeof doc === 'object' && 'packages' in doc ? doc.packages : undefined;
  if (!packages || typeof packages !== 'object') return out;
  const lines = linesOf(content, /^ {2}['"]?\/?([^'":\s][^'":]*)['"]?:\s*$/);
  for (const [key, entry] of Object.entries(packages)) {
    // `langchain@0.1.0`, `/langchain@0.1.0(peer@1)`, `'@scope/pkg@1.0.0'`: the name ends at the @ that starts the version
    const id = key.replace(/^\//, '');
    const at = id.indexOf('@', 1);
    if (at <= 0 || !entry || typeof entry !== 'object') continue;
    out.push({ name: id.slice(0, at), version: id.slice(at + 1).replace(/\(.*$/, ''), peers: record('peerDependencies' in entry ? entry.peerDependencies : undefined), ...(lines.has(id) ? { line: lines.get(id)! } : {}) });
  }
  return out;
}

/** yarn berry: a YAML document whose keys are the ranges that resolved to each entry (`"lodash@npm:^4.17.20, lodash@npm:^4.17.21"`). */
function yarnBerry(content: string): LockedPackage[] {
  const out: LockedPackage[] = [];
  const doc = yaml.load(content);
  if (!doc || typeof doc !== 'object') return out;
  const lines = linesOf(content, /^"?([^\s"][^"]*?)"?:\s*$/);
  for (const [key, entry] of Object.entries(doc)) {
    if (key === '__metadata' || !entry || typeof entry !== 'object') continue;
    const version = 'version' in entry ? String(entry.version) : '';
    const resolution = 'resolution' in entry ? String(entry.resolution) : '';
    // the project's own packages and what is linked or patched in place are not installed from a registry
    if (!version || /@(workspace|link|portal|patch|file):/.test(resolution)) continue;
    out.push({ name: nameOfSpec(key.split(',')[0]!.trim()), version, peers: {}, ...(lines.has(key) ? { line: lines.get(key)! } : {}) });
  }
  return out;
}

/** yarn classic: `name@range, name@range:` then an indented `version "x"`. */
function yarnClassic(content: string): LockedPackage[] {
  const out: LockedPackage[] = [];
  let entry: { name: string; line: number } | undefined;
  content.split('\n').forEach((raw, i) => {
    if (raw.startsWith('#') || raw.trim() === '') return;
    if (!/^\s/.test(raw)) {
      const first = raw.replace(/:\s*$/, '').split(',')[0]!.trim().replace(/^"|"$/g, '');
      entry = { name: nameOfSpec(first), line: i + 1 };
      return;
    }
    const version = /^\s+version:?\s+"?([^"\s]+)"?\s*$/.exec(raw)?.[1];
    if (version && entry) {
      out.push({ name: entry.name, version, peers: {}, line: entry.line });
      entry = undefined;
    }
  });
  return out;
}

function yarnLock(content: string): LockedPackage[] {
  return /^__metadata:/m.test(content) ? yarnBerry(content) : yarnClassic(content);
}

/**
 * poetry, uv and pdm: a TOML file with one `[[package]]` table per package,
 * each with its `name` and `version`. Read as those tables, without the rest
 * of TOML; a package that is the project itself or a path beside it (uv's
 * `source = { editable = … }`, `{ virtual = … }`, `{ path = … }`) is not
 * installed from an index.
 */
function tomlPackages(content: string): LockedPackage[] {
  const out: LockedPackage[] = [];
  let entry: { name?: string; version?: string; line: number; local: boolean } | undefined;
  const close = (): void => {
    if (entry?.name && entry.version && !entry.local) out.push({ name: pythonPackageName(entry.name), version: entry.version, peers: {}, line: entry.line });
    entry = undefined;
  };
  content.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (line.startsWith('[')) {
      close();
      if (line === '[[package]]') entry = { line: i + 1, local: false };
      return;
    }
    if (!entry) return;
    const pair = /^(name|version)\s*=\s*"([^"]*)"/.exec(line);
    if (pair) entry[pair[1] as 'name' | 'version'] = pair[2]!;
    if (/^source\s*=\s*\{\s*(editable|virtual|path|directory)\b/.test(line)) entry.local = true;
  });
  close();
  return out;
}

/** pipenv: JSON with a `default` and a `develop` table of `name: { version: "==1.2.3" }`. */
function pipfileLock(content: string): LockedPackage[] {
  const out: LockedPackage[] = [];
  const lock: unknown = JSON.parse(content);
  if (!lock || typeof lock !== 'object') return out;
  for (const section of ['default', 'develop'] as const) {
    const table = section in lock ? (lock as Record<string, unknown>)[section] : undefined;
    if (!table || typeof table !== 'object') continue;
    for (const [name, entry] of Object.entries(table)) {
      const version = entry && typeof entry === 'object' && 'version' in entry && typeof entry.version === 'string' ? /^==\s*(.+)$/.exec(entry.version)?.[1] : undefined;
      if (version) out.push({ name: pythonPackageName(name), version, peers: {} });
    }
  }
  return out;
}

/** A requirements file's pinned lines: `name==1.2.3`, with or without extras, markers, hashes and comments. A line that only bounds a version pins nothing. */
function pinnedRequirements(content: string): LockedPackage[] {
  const out: LockedPackage[] = [];
  content.split('\n').forEach((raw, i) => {
    // the version runs to a space, a marker, a comment or the end: `1.*` is a pattern, not a version
    const pin = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\]\s*)?==\s*([A-Za-z0-9][A-Za-z0-9.!+_-]*)(?=\s|;|#|\\|$)/.exec(raw);
    if (pin) out.push({ name: pythonPackageName(pin[1]!), version: pin[2]!, peers: {}, line: i + 1 });
  });
  return out;
}

type Reader = (content: string) => LockedPackage[];

/** Each format that is read, with the ecosystem its packages are installed from. */
const READERS: ReadonlyArray<{ file: RegExp; ecosystem: 'npm' | 'pypi'; read: Reader }> = [
  { file: /^(package-lock|npm-shrinkwrap)\.json$/, ecosystem: 'npm', read: npmLock },
  { file: /^pnpm-lock\.yaml$/, ecosystem: 'npm', read: pnpmLock },
  { file: /^yarn\.lock$/, ecosystem: 'npm', read: yarnLock },
  { file: /^(poetry|uv|pdm)\.lock$/, ecosystem: 'pypi', read: tomlPackages },
  { file: /^Pipfile\.lock$/, ecosystem: 'pypi', read: pipfileLock },
  { file: /^requirements[\w.-]*\.txt$/, ecosystem: 'pypi', read: pinnedRequirements },
];

const readerOf = (path: string): (typeof READERS)[number] | undefined => READERS.find((r) => r.file.test(posix.basename(path)));

/** The ecosystem a file's packages are installed from, when it is a lockfile this reads. */
export function lockfileEcosystem(path: string): 'npm' | 'pypi' | undefined {
  return readerOf(path)?.ecosystem;
}

/** Every package a lockfile installs, at the version it pins; none for a format that is not read or a file that does not parse. */
export function lockedPackages(path: string, content: string): LockedPackage[] {
  const reader = readerOf(path);
  if (!reader) return [];
  try {
    return reader.read(content).filter((pkg) => pkg.name !== '');
  } catch {
    return []; // a lockfile that does not parse records nothing; the manifest rules still run
  }
}
