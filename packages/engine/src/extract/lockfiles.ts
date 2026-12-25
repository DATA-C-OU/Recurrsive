/**
 * What a lockfile installs: one reader for each format, chosen by the file's
 * name. A lockfile is what says which version of a package is actually
 * installed; a manifest only says which versions would do.
 *
 * Read: npm's `package-lock.json` and `npm-shrinkwrap.json` (v1 to v3), pnpm's
 * `pnpm-lock.yaml` (v6, v9), yarn's `yarn.lock` (classic and berry), and for
 * Python `poetry.lock`, `uv.lock`, `pdm.lock`, `Pipfile.lock` and a
 * `requirements*.txt` whose lines pin a version (`name==1.2.3`), bun's
 * `bun.lock`, and Go's `go.mod`, which lists every module a build takes at
 * the version it takes (since Go 1.17; `go.sum` holds the checksums of
 * versions that are not taken too). A lockfile of another format installs
 * packages this does not list; one that does not parse is an error, so that
 * nobody takes it for one that installs nothing.
 *
 * A lockfile also says what needs what, so that of an installed package can
 * be said which of the project's own dependencies brings it, and what keeps
 * it at its version (`whyInstalled`).
 */

import { posix } from 'node:path';
import { addUnder, appendAll, inTextOrder } from '@recurrsive/core';
import type { Ecosystem, PackageManager } from '@recurrsive/core';
import yaml from 'js-yaml';
import ts from 'typescript';

/** A package a lockfile installs: its name, version and the peer ranges its manifest declares. */
export interface LockedPackage {
  name: string;
  version: string;
  /** The peer ranges the package declares, where the format records them (npm, pnpm). */
  peers: Record<string, string>;
  /** The line of its entry in the lockfile, where the format is read line by line. */
  line?: number;
  /** The lockfile says itself that it is there for another package. */
  indirect?: boolean;
}

/** An entry of a lockfile, with the entries it needs where the format says which: asked only when somebody wants to know. */
interface Installed extends LockedPackage {
  needs?: () => readonly Needed[];
  /** Another package stands in for the one that is asked for (Go's `replace`): asking for another version does not move it. */
  standsIn?: boolean;
}

/** An entry another one needs, and in which versions, as that one writes it, where the lockfile keeps it. */
interface Needed { it: Installed; range?: string }

/** A need met by an entry; none when the lockfile has none for it (an optional one that was left out). */
const met = (it: Installed | undefined, range?: unknown): Needed[] => (it ? [{ it, ...(typeof range === 'string' ? { range } : {}) }] : []);

/** A dependency of the project's own: what it is called, the entry that is, and what it is for. */
export interface OwnDependency {
  name: string;
  /** For development alone: tests, building, checking. */
  development: boolean;
  /** The directory of the package that declares it, from the lockfile's own ('' for that one). */
  dir: string;
}
type Own = OwnDependency & { entry: Installed };

/** What a manifest says it needs. */
export interface Declared extends OwnDependency { range: string }

/** What a lockfile says. */
interface Lock {
  installed: Installed[];
  /** What is asked for beside a package and is none itself: an extra of it, by its name (`pydantic[email]`), with what that needs. */
  extras?: () => readonly Installed[];
  /** What the project's own packages need, where the lockfile says it itself. */
  own?: () => readonly Own[];
  /** The entry a manifest's dependency was resolved to, where only the manifest says what the project needs. */
  resolved?: (name: string, range: string) => Installed | undefined;
  /** The versions the project sets for packages whoever asks for them, where the lockfile repeats them. */
  overrides?: Override[];
}

/** A version the project sets for a package, over what the packages that need it ask for. */
export interface Override { name: string; range: string }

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

/** The line each of some keys is on, for keys that repeat: they are given in the order they are written in. */
function linesInOrder(content: string, key: RegExp, names: readonly string[]): number[] {
  const written = content.split('\n').map((line) => key.exec(line)?.[1]);
  let from = 0;
  return names.map((name) => {
    const at = written.indexOf(name, from);
    if (at >= 0) from = at + 1;
    return at + 1;
  });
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

/** The entries of what may be a table, and nothing for anything else. */
const table = (v: unknown): Array<[string, unknown]> => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : []);
const field = (v: unknown, name: string): unknown => (v && typeof v === 'object' && name in v ? Reflect.get(v, name) : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const found = <T>(items: ReadonlyArray<T | undefined>): T[] => items.filter((i): i is T => i !== undefined);

/**
 * What a table of overrides sets, each by the package it is for: npm writes
 * them inside one another (`{ a: { ".": "1", b: "2" } }`), pnpm and yarn by
 * the way there (`a@1>b`, `a/b`, `**` + `/b`), each perhaps with the versions
 * it is for (`b@<1.2.3`).
 */
export function overridesIn(value: unknown): Override[] {
  return table(value).flatMap(([key, to]) => {
    // pnpm's own rule: a `>` that belongs to a range follows its `@`, a space or a `|`
    const last = key.split(/(?<=[^ |@])>/).at(-1)!;
    const name = key === '.' ? key : /((?:@[^/@]+\/)?[^/@]+)(?:@[^/@]*)?$/.exec(last)?.[1] ?? '';
    if (typeof to === 'string') return name === '' ? [] : [{ name, range: to }];
    return overridesIn(to).map((o) => (o.name === '.' ? { ...o, name } : o));
  });
}

/** The tables of a package that name what it needs to run. */
const RUNS_WITH = ['dependencies', 'optionalDependencies'] as const;

/** The first version of npm's lockfile, its packages inside those they are installed under, as the later ones have them: by directory. */
function byDirectory(nested: unknown, under = ''): Array<[string, unknown]> {
  return table(nested).flatMap(([name, entry]) => {
    const key = `${under}node_modules/${name}`;
    return [[key, { version: field(entry, 'version'), dependencies: field(entry, 'requires') }], ...byDirectory(field(entry, 'dependencies'), `${key}/`)] as Array<[string, unknown]>;
  });
}

/** npm: an entry for each directory of `node_modules`, and one for each package of the project's own. */
function npmLock(content: string): Lock {
  const lock: unknown = JSON.parse(content);
  const first = field(lock, 'packages') === undefined;
  const packages = first ? byDirectory(field(lock, 'dependencies')) : table(field(lock, 'packages'));
  // Every key that opens an object, the packages' among them: asked for by a package's own key below, which in the first version is its name alone and repeats
  const opens = /^\s*"([^"]+)":\s*\{/;
  const nameIn = (key: string): string => key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
  const lines = first
    ? new Map(linesInOrder(content, opens, packages.map(([key]) => nameIn(key))).flatMap((line, i) => (line > 0 ? [[packages[i]![0], line] as const] : [])))
    : linesOf(content, opens);
  const at = new Map<string, Installed>();
  const own: Array<{ dir: string; entry: unknown }> = [];
  /** The one a package gets when it asks for a name: the nearest `node_modules` above it, as Node finds it. */
  const nearest = (from: string, name: string): Installed | undefined => {
    for (let dir = from; ; dir = dir.includes('node_modules/') ? dir.slice(0, dir.lastIndexOf('node_modules/')).replace(/\/$/, '') : '') {
      const it = at.get(`${dir === '' ? '' : `${dir}/`}node_modules/${name}`);
      if (it || dir === '') return it;
    }
  };
  for (const [key, entry] of packages) {
    const start = key.lastIndexOf('node_modules/');
    if (!entry || typeof entry !== 'object') continue;
    if (start < 0) { own.push({ dir: key, entry }); continue; }
    const [version, line] = [field(entry, 'version'), lines.get(key)];
    at.set(key, {
      name: nameIn(key), version: typeof version === 'string' ? version : '', peers: record(field(entry, 'peerDependencies')), ...(line === undefined ? {} : { line }),
      // An optional peer is used where it is, and is there for somebody else
      needs: () => [...RUNS_WITH, 'peerDependencies'].flatMap((kind) => table(field(entry, kind)).filter(([name]) => kind !== 'peerDependencies' || field(field(field(entry, 'peerDependenciesMeta'), name), 'optional') !== true).flatMap(([name, range]) => met(nearest(key, name), range))),
    });
  }
  return {
    installed: [...at.values()],
    // The first version leaves what the project needs to the manifest
    resolved: (name) => nearest('', name),
    ...(first ? {} : { own: () => own.flatMap(({ dir, entry }) => [...RUNS_WITH, 'devDependencies'].flatMap((kind) => table(field(entry, kind)).flatMap(([name]) => {
      const its = nearest(dir, name);
      return its ? [{ name, dir, development: kind === 'devDependencies', entry: its }] : [];
    }))) }),
  };
}

/** What a package of the project's own needs for development alone, by pnpm's names: pnpm itself and what configures it among them. */
const PNPM_DEVELOPS = ['devDependencies', 'configDependencies', 'packageManagerDependencies'];

/** pnpm: since version 11 a document for pnpm itself before that of the project, each written the same way. */
function pnpmLock(content: string): Lock {
  const lines = linesOf(content, /^ {2}['"]?\/?([^'":\s][^'":]*)['"]?:\s*$/);
  const parts = yaml.loadAll(content).map((doc) => pnpmDocument(doc, lines));
  return { installed: parts.flatMap((p) => p.installed), own: () => parts.flatMap((p) => p.own?.() ?? []), overrides: parts.flatMap((p) => p.overrides ?? []) };
}

/** The packages, what each needs (`snapshots`, once with each set of peers; in older files beside the package), and what each package of the project's own needs (`importers`). */
function pnpmDocument(doc: unknown, lines: ReadonlyMap<string, number>): Lock {
  /** `langchain@0.1.0`, `/langchain@0.1.0(peer@1)`, `'@scope/pkg@1.0.0'`: without what tells its peers apart. */
  const idOf = (key: string): string => key.replace(/^\//, '').replace(/\(.*$/, '');
  const at = new Map<string, Installed>();
  const snapshots = new Map<string, unknown[]>();
  for (const [key, entry] of [...table(field(doc, 'packages')), ...table(field(doc, 'snapshots'))]) addUnder(snapshots, idOf(key), entry);
  /** The entry a name and what it was resolved to stand for: a version, or for an alias the whole of another's. */
  const resolved = (name: string, to: unknown): Installed | undefined => {
    const version = typeof to === 'string' ? to : field(to, 'version');
    return typeof version === 'string' ? at.get(idOf(`${name}@${version}`)) ?? at.get(idOf(version)) : undefined;
  };
  for (const [key, entry] of table(field(doc, 'packages'))) {
    // The name ends at the @ that starts the version
    const id = key.replace(/^\//, '');
    const end = id.indexOf('@', 1);
    if (end <= 0 || !entry || typeof entry !== 'object') continue;
    at.set(idOf(key), {
      name: id.slice(0, end), version: idOf(id).slice(end + 1), peers: record(field(entry, 'peerDependencies')), ...(lines.has(id) ? { line: lines.get(id)! } : {}),
      // It keeps what each need was resolved to, and not what was asked
      needs: () => (snapshots.get(idOf(key)) ?? []).flatMap((s) => RUNS_WITH.flatMap((kind) => table(field(s, kind)).flatMap(([name, to]) => met(resolved(name, to))))),
    });
  }
  const importers = table(field(doc, 'importers'));
  return {
    installed: [...at.values()],
    overrides: overridesIn(field(doc, 'overrides')),
    // A file of one package has what it needs at its top
    own: () => (importers.length > 0 ? importers : [['.', doc] as const]).flatMap(([dir, importer]) => [...RUNS_WITH, ...PNPM_DEVELOPS].flatMap((kind) => table(field(importer, kind)).flatMap(([name, to]) => {
      const entry = resolved(name, to);
      return entry ? [{ name, dir: dir === '.' ? '' : dir, development: PNPM_DEVELOPS.includes(kind), entry }] : [];
    }))),
  };
}

/** Yarn's entries go by every range that was resolved to them, and only the manifests say what the project needs. */
function yarnOf(entries: ReadonlyArray<{ ranges: readonly string[]; needs: ReadonlyArray<readonly [name: string, range: string]>; it: Installed }>): Lock {
  const byRange = new Map(entries.flatMap(({ ranges, it }) => ranges.map((range) => [range, it] as const)));
  const resolved = (name: string, range: string): Installed | undefined => byRange.get(`${name}@${range}`) ?? byRange.get(`${name}@npm:${range}`);
  for (const { needs, it } of entries) it.needs = () => needs.flatMap(([name, range]) => met(resolved(name, range), range.replace(/^npm:(?=[^@]*$)/, '')));
  return { installed: entries.map((e) => e.it), resolved };
}

/** yarn berry: a YAML document whose keys are the ranges that resolved to each entry (`"lodash@npm:^4.17.20, lodash@npm:^4.17.21"`). */
function yarnBerry(content: string): Lock {
  const lines = linesOf(content, /^"?([^\s"][^"]*?)"?:\s*$/);
  return yarnOf(table(yaml.load(content)).flatMap(([key, entry]) => {
    if (key === '__metadata' || !entry || typeof entry !== 'object') return [];
    const version = 'version' in entry ? String(entry.version) : '';
    const resolution = 'resolution' in entry ? String(entry.resolution) : '';
    // the project's own packages and what is linked or patched in place are not installed from a registry
    if (!version || /@(workspace|link|portal|patch|file):/.test(resolution)) return [];
    const ranges = key.split(',').map((range) => range.trim());
    return [{ ranges, needs: Object.entries(record(field(entry, 'dependencies'))), it: { name: nameOfSpec(ranges[0]!), version, peers: {}, ...(lines.has(key) ? { line: lines.get(key)! } : {}) } }];
  }));
}

/** yarn classic: `name@range, name@range:`, then indented a `version "x"` and, one step further in, what it needs as `name "range"`. */
function yarnClassic(content: string): Lock {
  const out: Array<{ ranges: string[]; needs: Array<[string, string]>; it: Installed }> = [];
  let entry: (typeof out)[number] | undefined;
  let needing = false;
  content.split('\n').forEach((raw, i) => {
    if (raw.startsWith('#') || raw.trim() === '') return;
    if (!/^\s/.test(raw)) {
      const ranges = raw.replace(/:\s*$/, '').split(',').map((range) => range.trim().replace(/^"|"$/g, ''));
      entry = { ranges, needs: [], it: { name: nameOfSpec(ranges[0]!), version: '', peers: {}, line: i + 1 } };
      needing = false;
      return;
    }
    if (!entry) return;
    const need = needing ? /^ {4,}"?([^\s"]+)"?\s+"?([^"]+?)"?\s*$/.exec(raw) : null;
    if (need) { entry.needs.push([need[1]!, need[2]!]); return; }
    needing = /^\s+"?(?:optionalD|d)ependencies"?:\s*$/.test(raw);
    const version = /^\s+"?version"?:?\s+"?([^"\s]+)"?\s*$/.exec(raw)?.[1];
    if (version && entry.it.version === '') {
      entry.it.version = version;
      out.push(entry);
    }
  });
  return yarnOf(out);
}

/** Whether a `yarn.lock` is of yarn 2 or later. */
const isBerry = (content: string): boolean => /^__metadata:/m.test(content);
const yarnLock = (content: string): Lock => (isBerry(content) ? yarnBerry(content) : yarnClassic(content));

/** What a package of a TOML lockfile asks for: by name, where two versions are there by version, with which of its extras, and in which versions (poetry's and pdm's say). */
interface Need { name: string; version?: string; extras: string[]; range?: string }

/** One `[[package]]` table of a TOML lockfile. */
interface TomlPackage {
  name: string;
  version: string;
  line: number;
  /** Where the project itself or a path beside it is, for a package that is not installed from an index. */
  local?: string;
  /** What it needs to run; for development (uv says it of the project's own); and for each of its extras. */
  runs: Need[];
  develops: Need[];
  extras: Map<string, Need[]>;
}

/** What names another package in an array: uv's `{ name = "idna", version = "3.7", source = { registry = "…" }, extra = ["x"] }`, and `"idna[x]>=3.4; python_version < '3.9'"` of pdm and of poetry's extras. */
const NAMED_IN_ARRAY = /\{\s*name\s*=\s*"([^"]+)"((?:[^{}]|\{[^{}]*\})*)\}|"([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[([^\]]*)\])?\s*\(?([^";)]*)/g;
/** The names between the quotes of a list. */
const quoted = (list: string | undefined): string[] => [...(list ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]!);

function needsIn(line: string): Need[] {
  return [...line.matchAll(NAMED_IN_ARRAY)].map(([, name, rest = '', bare, extras, range]) => {
    const version = /\bversion\s*=\s*"([^"]+)"/.exec(rest)?.[1];
    return { name: pythonPackageName((name ?? bare)!), ...(version ? { version } : {}), ...(range === undefined ? {} : { range: range.trim() || '*' }), extras: name ? quoted(/\bextra\s*=\s*\[([^\]]*)\]/.exec(rest)?.[1]) : (extras ?? '').split(',').map((e) => e.trim()).filter(Boolean) };
  });
}

/**
 * poetry, uv and pdm: a TOML file with one `[[package]]` table per package,
 * each with its `name` and `version`, and what it needs: an array (uv, pdm)
 * or a table (poetry's `[package.dependencies]`, where what only an extra
 * needs is `optional`). Read as those tables, without the rest of TOML.
 */
function tomlPackages(content: string): TomlPackage[] {
  const out: TomlPackage[] = [];
  let entry: TomlPackage | undefined;
  /** The array that is open, and where what it names belongs. */
  let array: Need[] | undefined;
  let inTable = '';
  content.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (array) {
      if (line.startsWith(']')) array = undefined;
      else if (!line.startsWith('#')) appendAll(array, needsIn(line));
      return;
    }
    if (line.startsWith('[')) {
      inTable = line.replace(/\s*#.*$/, '');
      if (inTable === '[[package]]') out.push(entry = { name: '', version: '', line: i + 1, runs: [], develops: [], extras: new Map() });
      else if (!inTable.startsWith('[package.')) entry = undefined;
      return;
    }
    if (!entry) return;
    const [, key = '', value = ''] = /^"?([\w.-]+)"?\s*=\s*(.*)$/.exec(line) ?? [];
    if (inTable === '[[package]]') {
      const text = /^"([^"]*)"/.exec(value)?.[1];
      if (text !== undefined && (key === 'name' || key === 'version')) entry[key] = text;
      const source = key === 'source' ? /^\{\s*(?:editable|virtual|path|directory)\s*=\s*"([^"]*)"/.exec(value)?.[1] : undefined;
      if (source !== undefined) entry.local = source;
    }
    if (inTable === '[package.dependencies]') {
      // As text, or in a table with what else is said of it; several tables ask for different versions in different places
      const range = /^"([^"]*)"/.exec(value)?.[1] ?? /^\{[^{]*?\bversion\s*=\s*"([^"]*)"/.exec(value)?.[1];
      if (key && !/\boptional\s*=\s*true\b/.test(value)) entry.runs.push({ name: pythonPackageName(key), extras: quoted(/\bextras\s*=\s*\[([^\]]*)\]/.exec(value)?.[1]), ...(range === undefined ? {} : { range }) });
      return;
    }
    if (!value.startsWith('[')) return;
    let into: Need[] | undefined;
    if (inTable === '[package.dev-dependencies]') into = entry.develops;
    else if (inTable === '[[package]]' && key === 'dependencies') into = entry.runs;
    // uv's name for them, and poetry's
    else if (inTable === '[package.optional-dependencies]' || inTable === '[package.extras]') entry.extras.set(key.toLowerCase(), into = []);
    if (!into) return;
    appendAll(into, needsIn(value.slice(1)));
    if (!/\]\s*$/.test(value)) array = into;
  });
  return out.filter((p) => p.name !== '');
}

function tomlLock(content: string): Lock {
  const read = tomlPackages(content);
  const its = read.filter((p) => p.local === undefined && p.version !== '').map((p): { p: TomlPackage; it: Installed } => ({ p, it: { name: pythonPackageName(p.name), version: p.version, peers: {}, line: p.line } }));
  const byName = new Map<string, Installed[]>();
  for (const { it } of its) addUnder(byName, it.name, it);
  const extras = new Map<string, Installed>();
  const idOf = (it: Installed, extra: string): string => `${it.name}@${it.version}[${extra.toLowerCase()}]`;
  /** The entries a need is met by: with an extra, that extra of the package, and the package by way of it. */
  const entriesOf = ({ name, version, extras: asked }: Need): Installed[] => (byName.get(name) ?? []).filter((it) => version === undefined || it.version === version)
    .flatMap((it) => [it, ...found(asked.map((extra) => extras.get(idOf(it, extra))))]);
  for (const { p, it } of its) {
    const needed = (needs: readonly Need[]) => (): Needed[] => needs.flatMap((need) => entriesOf(need).flatMap((entry) => met(entry, need.range)));
    it.needs = needed(p.runs);
    for (const [extra, needs] of p.extras) extras.set(idOf(it, extra), { name: `${it.name}[${extra}]`, version: it.version, peers: {}, needs: needed(needs) });
  }
  const own = read.filter((p) => p.local !== undefined);
  return {
    installed: its.map((e) => e.it),
    extras: () => [...extras.values()],
    // uv says what the project's own packages need, their extras too, which are the product's; for poetry and pdm the manifest does
    ...(own.length > 0
      ? {
        own: () => own.flatMap((p) => {
          const dir = p.local === '.' ? '' : p.local!;
          return ([[[...p.runs, ...[...p.extras.values()].flat()], false], [p.develops, true]] as const).flatMap(([needs, development]) =>
            needs.flatMap((need) => entriesOf(need).map((entry) => ({ name: entry.name, dir, development, entry }))));
        }),
      }
      : { resolved: (name: string) => byName.get(pythonPackageName(name))?.[0] }),
  };
}

/** pipenv: JSON with a `default` and a `develop` table of `name: { version: "==1.2.3" }`. It does not say what needs what: a package is there for whichever table it is in. */
function pipfileLock(content: string): Lock {
  const lock: unknown = JSON.parse(content);
  const own: Own[] = [];
  for (const section of ['default', 'develop'] as const) {
    for (const [key, entry] of table(field(lock, section))) {
      const version = /^==\s*(.+)$/.exec(String(field(entry, 'version') ?? ''))?.[1];
      if (version) own.push({ name: pythonPackageName(key), dir: '', development: section === 'develop', entry: { name: pythonPackageName(key), version, peers: {} } });
    }
  }
  return { installed: own.map((o) => o.entry), own: () => own };
}

/** A requirements file's pinned lines: `name==1.2.3`, with or without extras, markers, hashes and comments. A line that only bounds a version pins nothing. */
function pinnedRequirements(content: string): Lock {
  const installed: Installed[] = [];
  content.split('\n').forEach((raw, i) => {
    // the version runs to a space, a marker, a comment or the end: `1.*` is a pattern, not a version
    const pin = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\]\s*)?==\s*([A-Za-z0-9][A-Za-z0-9.!+_-]*)(?=\s|;|#|\\|$)/.exec(raw);
    if (pin) installed.push({ name: pythonPackageName(pin[1]!), version: pin[2]!, peers: {}, line: i + 1 });
  });
  return { installed };
}

/**
 * bun: a package by the way to it (`a/lodash` is the one `a` gets, `lodash`
 * everybody else's), as a list of what it was resolved to, where it is from
 * and what it needs; and the project's own packages with what they need.
 */
function bunLock(content: string): Lock {
  // JSON with trailing commas: TypeScript's reader takes it, and says what it could not read
  const { config: doc, error } = ts.parseConfigFileTextToJson('bun.lock', content);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, ' '));
  const lines = linesOf(content, /^\s*"([^"]+)":\s*\[/);
  const at = new Map<string, Installed>();
  /** The one a package gets when it asks for a name: under itself, else under what it is under, else everybody's. */
  const nearest = (from: string, name: string): Installed | undefined => {
    for (let way = from; ; way = way.replace(/(^|\/)(@[^/]+\/)?[^/]+$/, '')) {
      const it = at.get(way === '' ? name : `${way}/${name}`);
      if (it || way === '') return it;
    }
  };
  for (const [way, entry] of table(field(doc, 'packages'))) {
    const [resolved, ...rest] = Array.isArray(entry) ? (entry as unknown[]) : [];
    const [, name, version] = typeof resolved === 'string' ? /^(@?[^@]+)@(.*)$/.exec(resolved) ?? [] : [];
    // The project's own packages are listed as well, by where they are
    if (name === undefined || version === undefined || /^(workspace|link|file|root):/.test(version)) continue;
    const says = rest.find((r) => r !== null && typeof r === 'object');
    at.set(way, {
      name, version, peers: record(field(says, 'peerDependencies')), ...(lines.has(way) ? { line: lines.get(way)! } : {}),
      needs: () => [...RUNS_WITH, 'peerDependencies'].flatMap((kind) => table(field(says, kind)).filter(([n]) => kind !== 'peerDependencies' || !list(field(says, 'optionalPeers')).includes(n)).flatMap(([n, range]) => met(nearest(way, n), range))),
    });
  }
  return {
    installed: [...at.values()],
    overrides: overridesIn(field(doc, 'overrides')),
    own: () => table(field(doc, 'workspaces')).flatMap(([dir, own]) => [...RUNS_WITH, 'devDependencies'].flatMap((kind) => table(field(own, kind)).flatMap(([name]) => {
      // What a package of a workspace gets for itself is under the name it has there
      const its = nearest(String(field(own, 'name') ?? ''), name);
      return its ? [{ name, dir, development: kind === 'devDependencies', entry: its }] : [];
    }))),
  };
}

/** Go: the modules a build takes. What the project's code imports itself has no `// indirect`; what is there for a command it runs (`tool`) is for development. */
function goModules(content: string): Lock {
  const at = new Map<string, Installed>();
  const tools: string[] = [];
  const replaced: Array<{ from: string; only?: string; to?: { name: string; version: string } }> = [];
  let block = '';
  content.split('\n').forEach((raw, i) => {
    const line = raw.replace(/\/\/(?!\s*indirect\b).*$/, '').trim();
    if (block !== '' && line.startsWith(')')) { block = ''; return; }
    const opens = /^(\w+)\s*\($/.exec(line)?.[1];
    if (opens) { block = opens; return; }
    const [, word = block, said = ''] = (block === '' ? /^(\w+)\s+(.+)$/.exec(line) : null) ?? ['', block, line];
    if (word === 'require') {
      const need = /^"?([^\s"]+)"?\s+(v\S+)(\s*\/\/\s*indirect\b)?/.exec(said);
      if (need) at.set(need[1]!, { name: need[1]!, version: need[2]!, peers: {}, line: i + 1, ...(need[3] ? { indirect: true } : {}) });
    } else if (word === 'tool') tools.push(said);
    else if (word === 'replace') {
      const change = /^(\S+)(?:\s+(v\S+))?\s*=>\s*(\S+)(?:\s+(v\S+))?/.exec(said);
      // Replaced by a directory, it comes from nowhere else
      if (change) replaced.push({ from: change[1]!, ...(change[2] ? { only: change[2] } : {}), ...(change[4] ? { to: { name: change[3]!, version: change[4] } } : {}) });
    }
  });
  for (const { from, only, to } of replaced) {
    const it = at.get(from);
    if (only !== undefined && it?.version !== only) continue;
    if (it && to) Object.assign(it, to, { standsIn: true });
    else at.delete(from);
  }
  const runs = (name: string): boolean => tools.some((tool) => tool === name || tool.startsWith(`${name}/`));
  return {
    installed: [...at.values()],
    own: () => [...at].flatMap(([name, entry]) => (runs(name) || !entry.indirect ? [{ name, dir: '', development: runs(name), entry }] : [])),
  };
}

type Reader = (content: string) => Lock;

/** Each format that is read, with the ecosystem its packages are installed from. */
const READERS: ReadonlyArray<{ file: RegExp; ecosystem: Ecosystem; read: Reader }> = [
  { file: /^(package-lock|npm-shrinkwrap)\.json$/, ecosystem: 'npm', read: npmLock },
  { file: /^pnpm-lock\.yaml$/, ecosystem: 'npm', read: pnpmLock },
  { file: /^yarn\.lock$/, ecosystem: 'npm', read: yarnLock },
  { file: /^bun\.lock$/, ecosystem: 'npm', read: bunLock },
  { file: /^(poetry|uv|pdm)\.lock$/, ecosystem: 'pypi', read: tomlLock },
  { file: /^Pipfile\.lock$/, ecosystem: 'pypi', read: pipfileLock },
  { file: /^requirements[\w.-]*\.txt$/, ecosystem: 'pypi', read: pinnedRequirements },
  { file: /^go\.mod$/, ecosystem: 'go', read: goModules },
];

const readerOf = (path: string): (typeof READERS)[number] | undefined => READERS.find((r) => r.file.test(posix.basename(path)));

/** What writes each lockfile that is known by its name alone; a requirements file is read by pip. */
const MANAGERS: Readonly<Record<string, PackageManager>> = {
  'package-lock.json': 'npm', 'npm-shrinkwrap.json': 'npm', 'pnpm-lock.yaml': 'pnpm', 'bun.lock': 'bun', 'bun.lockb': 'bun',
  'poetry.lock': 'poetry', 'uv.lock': 'uv', 'pdm.lock': 'pdm', 'Pipfile.lock': 'pipenv', 'go.mod': 'go', 'go.sum': 'go',
};

/** What writes a lockfile: for yarn's its content says which of the two it is of. */
export function packageManagerOf(path: string, content: string): PackageManager {
  const name = posix.basename(path);
  if (name === 'yarn.lock') return isBerry(content) ? 'yarn' : 'yarn-classic';
  return MANAGERS[name] ?? 'pip';
}

/** The ecosystem a file's packages are installed from, when it is a lockfile this reads. */
export function lockfileEcosystem(path: string): Ecosystem | undefined {
  return readerOf(path)?.ecosystem;
}

/** Every package a lockfile installs, at the version it pins; none for a format that is not read. Throws for a file that does not parse. */
export const lockedPackages = (path: string, content: string): LockedPackage[] =>
  (readerOf(path)?.read(content).installed ?? []).filter((pkg) => pkg.name !== '').map(({ needs: _needs, standsIn: _standsIn, ...pkg }) => pkg);

/** A dependency of the project's own that brings an installed package in, and the packages on the way, itself first and the installed one last. */
export type Bringing = OwnDependency & { path: string[] };

/** Why a lockfile installs a package at the version it does. */
export interface WhyInstalled {
  /** The project's own dependencies it is there for, each by the shortest way. A package the project declares itself brings itself. */
  by: Bringing[];
  /** The versions the packages that need it ask for; absent where the lockfile does not say of each. */
  asked?: string[];
  /** The versions the project sets for it, where the lockfile repeats them. */
  overrides: string[];
  /** Another package stands in for it (Go's `replace`): asking for another version does not move it. */
  standsIn: boolean;
}

/**
 * For each of some installed versions (`name@version`), why it is there.
 *
 * @param declared - What the manifests the lockfile is for say they need: read where the lockfile does not say it.
 */
export function whyInstalled(path: string, content: string, declared: readonly Declared[], wanted: ReadonlySet<string>): Map<string, WhyInstalled> {
  const lock = readerOf(path)?.read(content) ?? { installed: [] };
  const own: readonly Own[] = lock.own?.() ?? declared.flatMap(({ range, ...its }) => {
    const entry = lock.resolved?.(its.name, range);
    return entry ? [{ ...its, entry }] : [];
  });
  /** Whether the format says what needs what at all. */
  const says = lock.installed.some((it) => it.needs !== undefined);
  const neededBy = new Map<Installed, Array<{ by: Installed; range?: string }>>();
  for (const by of [...lock.installed, ...(lock.extras?.() ?? [])]) for (const { it, range } of by.needs?.() ?? []) addUnder(neededBy, it, { by, ...(range === undefined ? {} : { range }) });

  const out = new Map<string, WhyInstalled>();
  for (const it of lock.installed) {
    const key = `${it.name}@${it.version}`;
    if (!wanted.has(key)) continue;
    // Upwards from it, nearest first: what each was reached from is the next step down
    const below = new Map<Installed, Installed | undefined>([[it, undefined]]);
    const queue = [it];
    for (let at = queue.shift(); at; at = queue.shift()) {
      for (const { by } of neededBy.get(at) ?? []) if (!below.has(by)) { below.set(by, at); queue.push(by); }
    }
    const by = own.flatMap(({ entry, ...its }): Bringing[] => {
      if (!below.has(entry)) return [];
      const way: string[] = [];
      for (let at: Installed | undefined = entry; at; at = below.get(at)) way.push(at.name);
      return [{ ...its, path: way }];
    });
    // One version installed in two places (npm's directories) is one package: it moves when both may
    const before = out.get(key);
    const ranges = (neededBy.get(it) ?? []).map((n) => n.range);
    const known = says && ranges.every((r) => r !== undefined) && (before === undefined || before.asked !== undefined);
    out.set(key, {
      by: [...(before?.by ?? []), ...by],
      ...(known ? { asked: [...new Set([...(before?.asked ?? []), ...ranges])].sort(inTextOrder) } : {}),
      overrides: [...new Set((lock.overrides ?? []).filter((o) => o.name === it.name).map((o) => o.range))],
      standsIn: it.standsIn === true,
    });
  }
  return out;
}
