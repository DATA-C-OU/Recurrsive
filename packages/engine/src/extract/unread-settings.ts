/**
 * The settings an environment's example offers and nothing reads: whoever
 * configures the project sets them, and nothing happens. A setting outlives
 * what read it (a service that was dropped), or is written down by another
 * name than the one the code reads.
 *
 * A setting is read when its name stands anywhere in the repository but its
 * documents: that is asked first, of every file. What is left may still be
 * read by something that does not write its name, and is not reported when it
 * may: a dependency reads its own (`OTEL_EXPORTER_OTLP_HEADERS`), a name is
 * put together at run time (`${provider}_CLIENT_ID`), a configuration class
 * has it as a field in another case (`local_sandbox_root`), a configuration
 * file of the person's own refers to it (`${ANY_NAME}`), an image built
 * elsewhere is given the file whole.
 */

import { posix } from 'node:path';
import { load } from 'js-yaml';
import type { LockedPackageFact, PackageFact, UnreadSettingFact } from '@recurrsive/core';
import type { InventoryEntry } from '../inventory.js';
import { isEnvExample } from './project.js';

/** Roles whose examples configure nothing of the project: another project's, a tool's output, a test's. */
const NOT_CONFIGURATION: ReadonlySet<InventoryEntry['role']> = new Set(['fixture', 'vendored', 'generated', 'test']);
/** Roles of what runs or builds the project: how a name may be read without being written is asked of these. */
const RUNS: ReadonlySet<InventoryEntry['role']> = new Set(['source', 'config', 'build', 'script']);

const isExample = (f: InventoryEntry): boolean => isEnvExample(posix.basename(f.path));
const isDocument = (f: InventoryEntry): boolean => f.role === 'docs' || f.language === 'markdown';

/** A line that offers a setting, taken or commented out: `NAME=`, `# export NAME=…`. */
const OFFERS = /^[ \t]*(?:#[ \t]*)?(?:export[ \t]+)?([A-Z][A-Z0-9_]{2,})[ \t]*=/;

/** The settings the examples offer, each at the first line that does, but for those others are made of there (`API_URL=${HOST_URL}:3000`). */
function offered(files: readonly InventoryEntry[]): Map<string, UnreadSettingFact> {
  const out = new Map<string, UnreadSettingFact>();
  const examples = files.filter((f) => !NOT_CONFIGURATION.has(f.role) && isExample(f));
  for (const f of examples) {
    if (f.content === undefined) continue;
    f.content.split('\n').forEach((line, i) => {
      const name = OFFERS.exec(line)?.[1];
      if (name !== undefined && !out.has(name)) out.set(name, { name, loc: { file: f.path, line: i + 1, column: line.indexOf(name) + 1 } });
    });
  }
  for (const f of examples) for (const [, name] of f.content?.matchAll(/\$\{?([A-Z][A-Z0-9_]{2,})/g) ?? []) out.delete(name!);
  return out;
}

const CAPITALS = /[A-Z][A-Z0-9_]{2,}/g;

/** Which of the names stand in the files that are neither examples nor documents. */
export function namesStanding(files: readonly InventoryEntry[], names: ReadonlySet<string>): string[] {
  const found = new Set<string>();
  for (const f of files) {
    if (f.content === undefined || isDocument(f) || isExample(f)) continue;
    for (const [word] of f.content.matchAll(CAPITALS)) if (names.has(word)) found.add(word);
  }
  return [...found];
}

/** Code that takes a setting by a name it is handed: `process.env[name]`, `os.environ.get(key)`, `os.Getenv(name)`. */
const BY_A_NAME = /(?:process\.env|os\.environ|\benv)\s*\[\s*[A-Za-z_]|(?:getenv|Getenv|LookupEnv|environ\.get)\(\s*[A-Za-z_][\w.]*\s*[,)]/;
/** A pattern that finds `${NAME}` in a text. */
const FINDS_REFERENCES = /\\\$\\?\{/;
/** What expands every one there is. */
const EXPANDS = /\bexpandvars\b|\bExpandEnv\b|\benvsubst\b/;

/** Whether the project reads whatever name a person's own configuration refers to: no name can then be said to be read by nothing. */
function expandsReferences(files: readonly InventoryEntry[]): boolean {
  return files.some((f) => f.role === 'source' && f.content !== undefined && (EXPANDS.test(f.content) || (FINDS_REFERENCES.test(f.content) && BY_A_NAME.test(f.content))));
}

/** The example that stands for an environment file: `.env` for `.env.example`, in the same directory. */
const directoryOf = (path: string): string => { const dir = posix.dirname(path); return dir === '.' ? '' : dir; };

/** The directories whose environment file is given whole to an image that is not built here: what it reads of it is not in the repository. */
function givenToOthers(files: readonly InventoryEntry[], own: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const f of files) {
    if (f.language !== 'yaml' || f.content === undefined || !f.content.includes('env_file')) continue;
    let services: unknown;
    try { services = (load(f.content) as { services?: unknown } | null | undefined)?.services; } catch { continue; } // a template, or not Compose
    if (!services || typeof services !== 'object') continue;
    for (const service of Object.values(services as Record<string, { image?: unknown; build?: unknown; env_file?: unknown } | null>)) {
      if (!service?.env_file || service.build !== undefined || typeof service.image !== 'string') continue;
      if (wordsOf(service.image).some((word) => own.has(word))) continue;
      for (const given of [service.env_file].flat()) {
        const path = typeof given === 'string' ? given : (given as { path?: unknown } | null)?.path;
        if (typeof path === 'string') out.add(directoryOf(posix.normalize(posix.join(directoryOf(f.path), path))));
      }
    }
  }
  return out;
}

const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** What a package's name says of any package, and nothing of whose settings it reads. A framework that reads none but its own few is here too. */
const OF_ANY_PACKAGE: ReadonlySet<string> = new Set(('api app apps web server client core js ts node sdk react vue svelte next nuxt vite types type config configs cli server utils util common '
  + 'base lib libs tools tool plugin plugins loader parser the db data http https url auth user email file files log logs debug test tests dev prod default service services worker workers public '
  + 'private max min enable enabled disable code run build image images storage session secret key token use is to on of and for in id mode name path time cache rate limit site page').split(' '));
/** The word a setting begins with, where the package that reads it has another. */
const READ_BY: Readonly<Record<string, readonly string[]>> = {
  otel: ['opentelemetry'], aws: ['boto3', 'botocore', 's3'], gcp: ['google'], gcloud: ['google'], hf: ['huggingface', 'transformers'], huggingface: ['transformers'],
  pg: ['postgres', 'psycopg', 'psycopg2', 'pgx'], nextauth: ['auth'], blob: ['vercel'], turbo: ['turborepo'], xff: ['sveltejs'], mailgun: ['rails'], mandrill: ['rails'],
};
/** The manifests of the languages whose dependencies are not facts: every word in one may name a dependency. */
const OTHER_MANIFEST = /(^|\/)(Gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?|Cargo\.toml|mix\.exs|[^/]+\.csproj)$/;

/** A package a command fetches and runs, without a manifest that names it: `npx lingo.dev@latest run`, `uvx ruff`. */
const RUN_BY_NAME = /\b(?:npx|bunx|pnpx|uvx|pipx run|(?:pnpm|yarn) dlx)\s+(?:-\S+\s+)*([@\w][\w./@-]*)/g;

/** The words of what the project depends on, but for its own; of what those bring with them, the first, which says whose it is (`@opentelemetry/…`). */
function dependencyWords(files: readonly InventoryEntry[], packages: readonly PackageFact[], locked: readonly LockedPackageFact[], own: ReadonlySet<string>): Set<string> {
  const ownPackages = new Set(packages.flatMap((p) => p.name ?? []));
  const names = packages.flatMap((p) => [p.dependencies, p.devDependencies, p.peerDependencies].flatMap((d) => Object.keys(d))).filter((name) => !ownPackages.has(name));
  const words = new Set(names.flatMap((name) => { const parts = wordsOf(name); return [...parts, parts.join('')]; }));
  for (const { name } of locked) if (!ownPackages.has(name)) words.add(wordsOf(name)[0] ?? '');
  for (const f of files) {
    if (f.content === undefined || isDocument(f)) continue;
    if (OTHER_MANIFEST.test(f.path)) for (const word of wordsOf(f.content)) words.add(word);
    if (f.role !== 'source' && f.role !== 'test') for (const [, run] of f.content.matchAll(RUN_BY_NAME)) for (const word of wordsOf(run!)) words.add(word);
  }
  return new Set([...words].filter((word) => !OF_ANY_PACKAGE.has(word) && !own.has(word)));
}

/** How names are put together or matched at run time: what stands before or after the part that is not written. */
interface Pieces {
  /** What a name ends with after what is filled in: `${provider}_CLIENT_ID`, `prefix + '_URL'`. */
  ends: Set<string>;
  /** What a name begins with before what is filled in (`AUTH_${id}`), or is looked for by (`startsWith('LC_')`). */
  begins: Set<string>;
  /** What a configuration class or library puts before each of its fields (`env_prefix="APP_"`, `SetEnvPrefix("app")`), without what joins the two. */
  prefixes: Set<string>;
  /** Every identifier and key, squeezed: `local_sandbox_root`, `localSandboxRoot` and `local-sandbox-root` are one. */
  keys: Set<string>;
}

const squeezed = (name: string): string => name.replace(/[_.-]/g, '').toLowerCase();

const ENDS = /(?:\}|%s|["'`])(_[A-Z0-9][A-Z0-9_]*)/g;
const BEGINS = /(?<![A-Z0-9_])([A-Z][A-Z0-9_]*_)(?=\$\{|\{|%[sv])|(?:[sS]tarts?[wW]ith|HasPrefix)\([^)\n]{0,60}?["'`]([A-Z][A-Z0-9_]*_)["'`]/g;
const PREFIXES = /["'`]([A-Za-z][A-Za-z0-9_]*?)_*["'`]/g;
const KEYS = /[A-Za-z][A-Za-z0-9]*(?:[_-][A-Za-z0-9]+)*/g;

function piecesOf(files: readonly InventoryEntry[], names: readonly string[]): Pieces {
  const pieces: Pieces = { ends: new Set(), begins: new Set(), prefixes: new Set(), keys: new Set() };
  // Only what one of the names could be made of is kept
  const parts = new Set(names.flatMap((name) => name.split('_').flatMap((_, i, words) => [squeezed(words.slice(i).join('')), squeezed(words.slice(0, i + 1).join(''))])));
  for (const f of files) {
    if (f.content === undefined || !RUNS.has(f.role) || isExample(f) || isDocument(f)) continue;
    for (const [, end] of f.content.matchAll(ENDS)) pieces.ends.add(end!);
    for (const [, filled, looked] of f.content.matchAll(BEGINS)) pieces.begins.add((filled ?? looked)!);
    for (const [, prefix] of f.content.matchAll(PREFIXES)) { const word = squeezed(prefix!); if (parts.has(word)) pieces.prefixes.add(word); }
    for (const [key] of f.content.matchAll(KEYS)) { const word = squeezed(key); if (parts.has(word)) pieces.keys.add(word); }
  }
  return pieces;
}

/** Whether something may read a setting without writing its name. */
function mayBeRead(name: string, pieces: Pieces, dependencies: ReadonlySet<string>): boolean {
  const words = name.split('_');
  const first = words[0]!.toLowerCase();
  if (dependencies.has(first) || (READ_BY[first] ?? []).some((other) => dependencies.has(other))) return true;
  if ([...pieces.ends].some((end) => name.endsWith(end)) || [...pieces.begins].some((begin) => name.startsWith(begin))) return true;
  // A field of a configuration: by its whole name, or by what follows a prefix that is written
  return pieces.keys.has(squeezed(name)) || words.some((_, i) => i > 0 && pieces.prefixes.has(squeezed(words.slice(0, i).join(''))) && pieces.keys.has(squeezed(words.slice(i).join(''))));
}

/** The settings read that a name may be an earlier or a mistaken name of: those that hold all its words, or whose words it holds all, the nearest first. */
function readInstead(name: string, read: ReadonlySet<string>): string[] {
  const words = name.split('_');
  const holds = (long: readonly string[], short: readonly string[]): boolean => short.length >= 2 && long.some((_, i) => short.every((word, k) => long[i + k] === word));
  return [...read]
    .map((other) => ({ other, others: other.split('_') }))
    .filter(({ others }) => Math.abs(others.length - words.length) <= 2 && (holds(others, words) || holds(words, others)))
    .sort((a, b) => Math.abs(a.others.length - words.length) - Math.abs(b.others.length - words.length) || (a.other < b.other ? -1 : 1))
    .slice(0, 2).map(({ other }) => other);
}

/**
 * The settings the examples offer that nothing reads.
 *
 * @param locked - What the lockfiles install: a dependency's dependency reads its own settings too.
 * @param standing - Which of a set of names stand in the repository ({@link namesStanding}, asked file by file by whoever reads the files).
 * @param read - The settings the code is known to read, by name.
 * @param project - The project's name: what it is called is no dependency of it.
 */
export function extractUnreadSettings(
  files: readonly InventoryEntry[],
  packages: readonly PackageFact[],
  { locked, standing, read, project }: { locked: readonly LockedPackageFact[]; standing: (names: ReadonlySet<string>) => readonly string[]; read: ReadonlySet<string>; project: string },
): UnreadSettingFact[] {
  const settings = offered(files);
  if (settings.size === 0) return [];
  for (const name of [...standing(new Set(settings.keys())), ...read]) settings.delete(name);
  if (settings.size === 0) return [];
  // What was not read of the repository may read them: code too large to parse, another repository in a submodule
  if (files.some((f) => f.notRead !== undefined || f.path === '.gitmodules') || expandsReferences(files)) return [];
  const own = new Set(wordsOf(project).filter((word) => !OF_ANY_PACKAGE.has(word)));
  const others = givenToOthers(files, own);
  const left = [...settings.values()].filter((s) => !others.has(directoryOf(s.loc.file)));
  if (left.length === 0) return [];
  const pieces = piecesOf(files, left.map((s) => s.name));
  const dependencies = dependencyWords(files, packages, locked, own);
  return left.filter((s) => !mayBeRead(s.name, pieces, dependencies)).map((s) => {
    const instead = readInstead(s.name, read);
    return instead.length > 0 ? { ...s, instead } : s;
  });
}
