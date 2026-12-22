/**
 * Files named by their path other than by an import: what a manifest script,
 * a container or CI command, a tool's configuration or a path written in
 * code runs or loads. No import shows these uses, so a file named this way
 * is not one "nothing uses", whatever the import graph says.
 */

import { addUnder } from '@recurrsive/core';
import { posix } from 'node:path';
import type { ImportFact } from '@recurrsive/core';
import type { InventoryEntry } from '../inventory.js';
import { manifestSource } from './project.js';
import { Reading } from '../reading.js';

/** Files that say what to run or load, by name: manifests, tool and build configuration, CI. */
const SAYS_WHAT_RUNS = new RegExp([
  String.raw`(^|/)(package\.json|tsconfig[^/]*\.json|jsconfig\.json|nodemon\.json|vercel\.json|netlify\.toml|wrangler\.(toml|jsonc?)|serverless\.ya?ml|turbo\.json|nx\.json|project\.json|angular\.json)$`,
  String.raw`(^|/)docker-compose[^/]*\.ya?ml$`,
  String.raw`(^|/)(Makefile|Procfile|Justfile)$`,
  String.raw`^\.github/`,
  String.raw`(^|/)\.(circleci|gitlab|buildkite)/`,
  String.raw`^[^/]+\.ya?ml$`,
].join('|'));

/** A path to a JavaScript or TypeScript file, as it stands in a command or a configuration value. */
const PATH_TOKEN = /(?<![\w@.\-/])((?:[\w@.-]+\/)*[\w@.-]+\.[cm]?[jt]sx?)(?![\w])/g;
/**
 * A path written without its extension, as configuration names what to load:
 * a function's handler (`src/handlers/order.create`, `app.lambdaHandler`:
 * the file, then the export) or a module to start (`apps/api/src/main`).
 */
const LOOSE_PATH = /(?<![\w@.\-/])((?:\.{1,2}\/)?(?:[\w@-][\w@.-]*\/)+[\w@-][\w@.-]*)(?![\w/])/g;
const HANDLER = /\bhandler["']?\s*[:=]\s*["']?([\w@./-]+)/gi;

/** A string in code that reads as a path: it ends as a script file does, or starts from this directory or its parent. */
const PATH_STRING = /(['"`])((?:\.{1,2}\/[^'"`\n$]+)|(?:[^'"`\n$\s]*\.[cm]?[jt]sx?))\1/g;

const CODE = new Set(['typescript', 'javascript']);

function saysWhatRuns(e: InventoryEntry): boolean {
  if (e.role === 'build') return true; // a Dockerfile, a Makefile
  if (e.language === 'shell') return e.role === 'script';
  return e.role === 'config' && SAYS_WHAT_RUNS.test(e.path);
}

/** Script files by the name they have without directory and extension: `reference` → the files called reference.ts, reference.js… */
function filesByStem(paths: ReadonlySet<string>): Map<string, string[]> {
  const byStem = new Map<string, string[]>();
  for (const path of paths) {
    const m = /([^/]+?)\.[cm]?[jt]sx?$/.exec(path);
    if (m && !/\.d\.[cm]?ts$/.test(path)) addUnder(byStem, m[1]!, path);
  }
  return byStem;
}

/**
 * How a written path is read: from each of the places it may be relative
 * to, a build output naming its source. A bare file name that leads nowhere
 * from those places (`join(dist, 'reference.js')`: the directory is
 * computed) names the one file of the repository called that, when there is
 * exactly one.
 */
function pathReader(paths: ReadonlySet<string>, packageOf: (path: string) => string): (written: string, bases: readonly string[]) => string | undefined {
  const byStem = filesByStem(paths);
  return (written, bases) => {
    for (const base of bases) {
      const joined = posix.normalize(posix.join(base, written));
      if (joined.startsWith('..')) continue;
      const pkg = packageOf(joined);
      const found = manifestSource(pkg, pkg ? joined.slice(pkg.length + 1) : joined, paths);
      if (found) return found;
    }
    if (written.includes('/')) return undefined;
    const sameName = byStem.get(written.replace(/\.[cm]?[jt]sx?$/, '')) ?? [];
    return sameName.length === 1 ? sameName[0] : undefined;
  };
}

/** The paths code writes in its strings, other than the modules it imports: an import is in the import graph, with what it takes. */
function pathsInCode(content: string, imported: ReadonlySet<string> | undefined): string[][] {
  return [...content.matchAll(PATH_STRING)].map((m) => m[2]!).filter((written) => !imported?.has(written)).map((written) => [written]);
}

/** The paths a file that says what runs names: with their extension, and without it (as written, or as a file followed by the name of what it exports). */
function pathsInConfiguration(content: string): string[][] {
  const withExtension = [...content.matchAll(PATH_TOKEN)].map((m) => [m[1]!]);
  const without = [...content.matchAll(LOOSE_PATH), ...content.matchAll(HANDLER)].map((m) => m[1]!)
    .filter((written) => !/\.[cm]?[jt]sx?$/.test(written))
    .map((written) => [written, written.replace(/\.[\w$]+$/, '')]);
  return [...withExtension, ...without];
}

/** Each path a file names, as the ways it may be read (the first that names a file is the one meant). Nothing for a file that is not read. */
function pathsNamedIn(e: InventoryEntry, imported: ReadonlySet<string> | undefined): string[][] {
  if (e.content === undefined) return [];
  // Code in tests, examples, fixtures and documents is not read: a test naming a file does not run it for the product
  if (CODE.has(e.language)) return e.role === 'source' || e.role === 'script' || e.role === 'config' ? pathsInCode(e.content, imported) : [];
  return saysWhatRuns(e) ? pathsInConfiguration(e.content) : [];
}

/**
 * For each script file something names by its path: the first file (by
 * path) that names it.
 */
export function namedByPath(entries: readonly InventoryEntry[], imports: readonly ImportFact[], packageDirs: readonly string[], reading: Reading = new Reading()): Map<string, string> {
  const paths = new Set(entries.map((e) => e.path));
  /** Longest first, so the first directory that holds a path is its package. */
  const dirs = [...new Set([...packageDirs, ''])].sort((a, b) => b.length - a.length);
  const packageOf = (path: string): string => dirs.find((d) => d === '' || path.startsWith(`${d}/`)) ?? '';
  const fileNamed = pathReader(paths, packageOf);
  const imported = new Map<string, Set<string>>();
  for (const imp of imports) imported.set(imp.file, (imported.get(imp.file) ?? new Set()).add(imp.specifier));

  const named = new Map<string, string>();
  // What each file names is read from its text, file by file: a file that cannot be read names nothing
  const written = reading.each(entries, (some) => some.map((e) => ({ e, names: [...pathsNamedIn(e, imported.get(e.path))] })));
  for (const { e, names } of written) {
    const dir = posix.dirname(e.path) === '.' ? '' : posix.dirname(e.path);
    const bases = [...new Set([dir, packageOf(e.path), ''])];
    for (const readings of names) {
      const target = readings.map((written) => fileNamed(written, bases)).find((file) => file !== undefined);
      // Only what can be imported matters to a reader of this: script files
      if (!target || target === e.path || !/\.[cm]?[jt]sx?$/.test(target)) continue;
      const earlier = named.get(target);
      if (earlier === undefined || e.path < earlier) named.set(target, e.path);
    }
  }
  return named;
}
