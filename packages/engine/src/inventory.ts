/**
 * Repository inventory: which files exist, what language they are in and
 * what role they play (source, test, fixture, generated, …).
 *
 * Inside a git work tree the file list comes from `git ls-files`, so
 * `.gitignore` is honoured exactly; elsewhere the tree is walked with the
 * same default exclusions.
 */

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join, posix, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import ignore from 'ignore';
import ts from 'typescript';
import type { FileFact, FileRole, Language } from '@recurrsive/core';
import { batchProcess } from '@recurrsive/core';

const exec = promisify(execFile);

/** Files above this size are inventoried but not parsed. */
export const MAX_PARSE_BYTES = 1_000_000;
/**
 * A document read as data, a lockfile or an API description, is read up to
 * this size: a large project's runs to several megabytes, and a fact read
 * from it (a peer, an operation) cannot be read from part of it.
 */
const MAX_DATA_BYTES = 32_000_000;

const ALWAYS_IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', '.turbo', '.cache', 'coverage',
  '__pycache__', '.venv', 'venv', '.tox', '.mypy_cache', '.pytest_cache', 'target', '.gradle',
  '.recurrsive', '.svelte-kit', '.vercel', '.output', 'bower_components',
]);

const EXT_LANGUAGE: Record<string, Language> = {
  '.ts': 'typescript', '.tsx': 'typescript', '.mts': 'typescript', '.cts': 'typescript',
  '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.py': 'python', '.pyi': 'python',
  '.go': 'go',
  '.sql': 'sql',
  '.md': 'markdown', '.mdx': 'markdown', '.rst': 'markdown', '.txt': 'other',
  '.json': 'json', '.jsonc': 'json',
  '.yml': 'yaml', '.yaml': 'yaml',
  '.toml': 'toml',
  '.sh': 'shell', '.bash': 'shell', '.zsh': 'shell',
};

const BINARY_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.bmp', '.avif', '.pdf', '.zip', '.gz', '.tgz',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.webm', '.mov', '.wasm', '.node', '.so',
  '.dylib', '.dll', '.exe', '.bin', '.jar', '.class', '.pyc', '.db', '.sqlite', '.lockb',
]);

const CODE_LANGS = new Set<Language>(['typescript', 'javascript', 'python', 'go']);

/**
 * The languages whose code is parsed and checked by the code rules. A file in
 * another language is inventoried (counted, its manifests, CI, containers and
 * docs read as project facts) but its code is not read.
 */
export const PARSED_LANGUAGES: ReadonlySet<Language> = new Set<Language>(['typescript', 'javascript', 'python']);

export interface InventoryEntry extends FileFact {
  /** Absolute path on disk. */
  absPath: string;
  /** Content for text files within MAX_PARSE_BYTES (a lockfile or an API description within MAX_DATA_BYTES); undefined otherwise. */
  content?: string;
}

export function languageOf(path: string): Language {
  const base = posix.basename(path).toLowerCase();
  if (base === 'dockerfile' || base.startsWith('dockerfile.') || base.endsWith('.dockerfile')) return 'dockerfile';
  const dot = base.lastIndexOf('.');
  if (dot < 0) return 'other';
  return EXT_LANGUAGE[base.slice(dot)] ?? 'other';
}

const TEST_PATTERNS = [
  // A directory of tests by any name that says so (`smoke-tests`, `unit_test`, `e2e-auth-server`), and a model's evaluations (`evals`)
  /(^|\/)(__tests__|tests?|spec|specs|e2e|e2e[-_][\w.-]+|[\w.-]+[-_]e2e|cypress|playwright|evals?|[\w.]+[-_]tests?)\//i,
  /\.(test|spec|e2e)\.[cm]?[jt]sx?$/i,
  /(^|\/)test_[^/]+\.py$/i,
  /_test\.(py|go)$/i,
  /(^|\/)conftest\.py$/i,
  // A container or Compose definition named for tests runs the tests: what it sets is for them, not for a deployment
  /(^|\/)(docker-compose|compose|dockerfile|containerfile)[.-](test|tests|e2e|ci)(\.[a-z]+)?$/i,
];
const FIXTURE_PATTERNS = [
  /(^|\/)(__fixtures__|fixtures?|__mocks__|testdata|__snapshots__|mocks?|stubs?|examples?\/fixtures)\//i,
  /\.snap$/i,
];
const EXAMPLE_PATTERNS = [/(^|\/)(examples?|samples?|demos?)\//i];
const GENERATED_PATTERNS = [
  /\.min\.(js|css)$/i,
  /\.generated\.[a-z]+$/i,
  /(^|\/)generated\//i,
  /\.pb\.go$/i,
  /_pb2(_grpc)?\.py$/i,
  /(^|\/)next-env\.d\.ts$/i,
  /\.d\.ts$/i,
];
const VENDORED_PATTERNS = [/(^|\/)(vendor|third_party|third-party|external)\//i];
const MIGRATION_PATTERNS = [/(^|\/)(migrations?|migrate|db\/migrate|alembic\/versions)\//i];
const CONFIG_FILE = /(^|\/)(package\.json|tsconfig[^/]*\.json|\.eslintrc[^/]*|eslint\.config\.[cm]?[jt]s|biome\.jsonc?|\.prettierrc[^/]*|[^/]+\.config\.[cm]?[jt]s|pyproject\.toml|setup\.cfg|go\.mod|turbo\.json|pnpm-workspace\.yaml|\.env[^/]*|docker-compose[^/]*\.ya?ml|vercel\.json|netlify\.toml)$/i;
export const LOCKFILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|poetry\.lock|uv\.lock|pdm\.lock|Pipfile\.lock|go\.sum|Cargo\.lock|composer\.lock|Gemfile\.lock)$/;
/** An OpenAPI or Swagger document, by its name (`openapi.yaml`, `swagger.json`, `immich-openapi-specs.json`). */
const API_DESCRIPTION = /(^|\/)[^/]*(openapi|swagger)[^/]*\.(json|ya?ml)$/i;

/** How much of a file is read, by what it is read as: a document of facts whole, anything else within MAX_PARSE_BYTES. */
const readLimit = (path: string): number => ([LOCKFILE, API_DESCRIPTION].some((data) => data.test(path)) ? MAX_DATA_BYTES : MAX_PARSE_BYTES);

/** Files whose directory is a package root: a manifest makes it one. */
const MANIFEST = /(^|\/)(package\.json|pyproject\.toml|setup\.py|setup\.cfg|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?)$/;

/** The package roots of a repository (the root, and every directory holding a manifest), from its file list. */
export function packageRootsOf(paths: readonly string[]): Set<string> {
  const roots = new Set<string>(['']);
  for (const p of paths) if (MANIFEST.test(p)) roots.add(posix.dirname(p) === '.' ? '' : posix.dirname(p));
  return roots;
}

/**
 * Whether a code file is a developer or ops script: under `scripts/`,
 * `tools/`, `bin/` or `hack/` at the root of the repository or of a package.
 * The same names deeper in a tree are product code (`app/api/chat/tools/`
 * is a route, `src/tools/` an MCP server's tools).
 */
function isScriptPath(path: string, packageRoots: ReadonlySet<string>): boolean {
  const segments = path.split('/');
  for (let i = 0; i < segments.length - 1; i++) {
    if (!/^(scripts?|tools|bin|hack)$/.test(segments[i]!)) continue;
    return packageRoots.has(segments.slice(0, i).join('/'));
  }
  return false;
}

/** What a repository's layout says about its files: its package roots, and the files its package scripts write. */
export interface RepositoryLayout {
  packageRoots: ReadonlySet<string>;
  /** Files written by a package script (`gen > types.ts`, `-o client.ts`, `--outDir lib`): generated, whatever their name. */
  generated: ReadonlySet<string>;
  /**
   * Files the project's own linter is told to skip (Biome's configuration, `.eslintignore`): code the project
   * does not hold to its own standards, because it was copied in or written by a tool (a component kit a
   * generator installed, a generated client). Not the project's code to maintain, whatever its path.
   */
  notLinted: ReadonlySet<string>;
}

const OUTPUT_FLAGS = new Set(['-o', '--out', '--output', '--outfile', '--out-file', '--output-file', '--outdir', '--out-dir', '--output-dir']);
/** Flags whose value may be a directory: everything under it is written by the script. `-o` names a file only (in some tools it means something else). */
const DIRECTORY_FLAGS = new Set(['--out', '--output', '--outdir', '--out-dir', '--output-dir']);

/**
 * The paths a package's scripts write, relative to the repository: the
 * target of a shell redirection (`> path`, `>> path`) and the value of an
 * output flag (`-o`, `--out`, `--output`, `--outfile`, `--outDir`, …),
 * resolved from the package's directory. Targets outside the repository,
 * devices and variables are left out.
 */
export function scriptOutputs(scripts: Readonly<Record<string, string>>, dir: string): Array<{ path: string; directory: boolean }> {
  const outputs: Array<{ path: string; directory: boolean }> = [];
  for (const command of Object.values(scripts)) {
    const tokens = command.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!;
      let target: string | undefined;
      let directory = false;
      if (token === '>' || token === '>>' || token === '1>') target = tokens[i + 1];
      else if (/^>>?[^>&]/.test(token)) target = token.replace(/^>>?/, '');
      else {
        const flag = /^(--?[A-Za-z-]+)(?:=(.+))?$/.exec(token);
        const name = flag?.[1]?.toLowerCase();
        if (flag && name && OUTPUT_FLAGS.has(name)) {
          target = flag[2] ?? tokens[i + 1];
          directory = DIRECTORY_FLAGS.has(name);
        }
      }
      const clean = target?.replace(/^["']|["']$/g, '');
      if (!clean || /^[-&$|]|^\/|^~|[*?{}]/.test(clean)) continue;
      const path = posix.normalize(posix.join(dir, clean)).replace(/\/$/, '');
      if (path === '.' || path.startsWith('../')) continue;
      outputs.push({ path, directory });
    }
  }
  return outputs;
}

/** The layout of a repository from its file list and its package manifests' scripts. */
export async function layoutOf(root: string, paths: readonly string[]): Promise<RepositoryLayout> {
  const packageRoots = packageRootsOf(paths);
  const listed = new Set(paths);
  const generated = new Set<string>();
  for (const manifest of paths.filter((p) => /(^|\/)package\.json$/.test(p))) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(join(root, ...manifest.split('/')), 'utf8'));
    } catch {
      continue; // unreadable or not JSON: the manifest's own finding, not the layout's
    }
    const scripts = parsed && typeof parsed === 'object' && 'scripts' in parsed ? parsed.scripts : undefined;
    if (!scripts || typeof scripts !== 'object') continue;
    const commands = Object.fromEntries(Object.entries(scripts).filter((e): e is [string, string] => typeof e[1] === 'string'));
    const dir = posix.dirname(manifest) === '.' ? '' : posix.dirname(manifest);
    for (const out of scriptOutputs(commands, dir)) {
      if (listed.has(out.path)) generated.add(out.path);
      else if (out.directory) for (const p of paths) if (p.startsWith(`${out.path}/`)) generated.add(p);
    }
  }
  return { packageRoots, generated, notLinted: await notLintedOf(root, paths) };
}

/** The entries of a JSON value at a dotted path that are strings (`files.includes` of a Biome configuration). */
function stringsAt(value: unknown, path: string): string[] {
  let at: unknown = value;
  for (const key of path.split('.')) at = at && typeof at === 'object' && key in at ? (at as Record<string, unknown>)[key] : undefined;
  return Array.isArray(at) ? at.filter((x): x is string => typeof x === 'string') : [];
}

/**
 * What a linter's configuration tells it to skip, as patterns relative to the configuration's directory.
 * Biome: the negated entries of `files.includes` and `linter.includes` (and `ignore`, its name before
 * version 2), which are relative to the configuration and match a folder with its contents; a pattern is
 * anchored there unless it starts with `**`. `.eslintignore`: its lines, which are already written this way.
 */
export function linterExclusions(file: string, content: string): string[] {
  if (/(^|\/)\.eslintignore$/.test(file)) {
    return content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'));
  }
  // Biome's configuration is JSON with comments and trailing commas: TypeScript's reader takes both
  const parsed: unknown = ts.parseConfigFileTextToJson(file, content).config;
  const negated = [...stringsAt(parsed, 'files.includes'), ...stringsAt(parsed, 'linter.includes')]
    .filter((g) => g.startsWith('!')).map((g) => g.replace(/^!+/, ''));
  const ignored = [...stringsAt(parsed, 'files.ignore'), ...stringsAt(parsed, 'linter.ignore')];
  return [...negated, ...ignored].filter((g) => g !== '').map((g) => (g.startsWith('**') || g.startsWith('/') ? g : `/${g}`));
}

const LINTER_CONFIGURATION = /(^|\/)(biome\.jsonc?|\.eslintignore)$/;

/** The files a repository's linter configurations tell the linter to skip. */
async function notLintedOf(root: string, paths: readonly string[]): Promise<Set<string>> {
  const skipped = new Set<string>();
  for (const file of paths.filter((p) => LINTER_CONFIGURATION.test(p))) {
    let content: string;
    try {
      content = await readFile(join(root, ...file.split('/')), 'utf8');
    } catch {
      continue; // unreadable: nothing is known to be skipped
    }
    const patterns = linterExclusions(file, content);
    if (patterns.length === 0) continue;
    const dir = posix.dirname(file) === '.' ? '' : `${posix.dirname(file)}/`;
    const matcher = ignore().add(patterns);
    for (const path of paths) {
      if (path.startsWith(dir) && path !== file && matcher.ignores(path.slice(dir.length))) skipped.add(path);
    }
  }
  return skipped;
}

const SINGLE_PACKAGE: RepositoryLayout = { packageRoots: new Set(['']), generated: new Set(), notLinted: new Set() };

export function roleOf(path: string, language: Language, head = '', layout: RepositoryLayout = SINGLE_PACKAGE): FileRole {
  const { packageRoots } = layout;
  if (VENDORED_PATTERNS.some((p) => p.test(path))) return 'vendored';
  if (layout.generated.has(path) || GENERATED_PATTERNS.some((p) => p.test(path)) || /@generated|DO NOT EDIT|auto-?generated/i.test(head)) {
    return 'generated';
  }
  if (FIXTURE_PATTERNS.some((p) => p.test(path))) return 'fixture';
  if (TEST_PATTERNS.some((p) => p.test(path))) return 'test';
  if (EXAMPLE_PATTERNS.some((p) => p.test(path))) return 'example';
  if (LOCKFILE.test(path) || language === 'dockerfile' || /(^|\/)(Makefile|Procfile|Justfile)$/.test(path)) return 'build';
  if (MIGRATION_PATTERNS.some((p) => p.test(path)) && (language === 'sql' || CODE_LANGS.has(language))) return 'migration';
  if (CONFIG_FILE.test(path) || (language === 'yaml' && !path.includes('/')) || path.startsWith('.github/')) return 'config';
  // Code in a directory whose name starts with a dot is a tool's (.storybook/main.ts, .vitepress/config.ts): the tool loads it by its place
  if (CODE_LANGS.has(language) && /(^|\/)\.[^/]+\//.test(path)) return 'config';
  if (language === 'markdown' || /(^|\/)docs?\//i.test(path) && !CODE_LANGS.has(language)) return 'docs';
  if (CODE_LANGS.has(language) && isScriptPath(path, packageRoots)) return 'script';
  if (language === 'shell') return 'script';
  // What would be the project's source, and its own linter is told to skip, is not its code to maintain
  if (CODE_LANGS.has(language) || language === 'sql') return layout.notLinted.has(path) ? 'vendored' : 'source';
  if (language === 'json' || language === 'yaml' || language === 'toml') return 'config';
  return 'asset';
}

async function gitFiles(root: string): Promise<string[] | null> {
  try {
    const { stdout } = await exec('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      maxBuffer: 256 * 1024 * 1024,
    });
    return stdout.split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

async function walk(root: string): Promise<string[]> {
  const ig = ignore();
  try {
    ig.add(await readFile(join(root, '.gitignore'), 'utf8'));
  } catch {
    // no .gitignore
  }
  const out: string[] = [];
  async function visit(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const abs = join(dir, e.name);
      const rel = relative(root, abs).split(sep).join('/');
      if (e.isDirectory()) {
        if (ALWAYS_IGNORED_DIRS.has(e.name) || ig.ignores(`${rel}/`)) continue;
        await visit(abs);
      } else if (e.isFile() && !ig.ignores(rel)) {
        out.push(rel);
      }
    }
  }
  await visit(root);
  return out;
}

/** HEAD commit of the work tree, if `root` is inside a git repository. */
export async function gitHead(root: string): Promise<string | undefined> {
  try {
    const { stdout } = await exec('git', ['-C', root, 'rev-parse', 'HEAD']);
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Inventory every tracked or untracked-but-not-ignored file under `root`.
 * Directories that are never source (node_modules, dist, …) are excluded
 * even when not git-ignored.
 */
export async function inventory(root: string): Promise<InventoryEntry[]> {
  const listed = (await gitFiles(root)) ?? (await walk(root));
  const paths = listed
    .filter((p) => !p.split('/').some((seg) => ALWAYS_IGNORED_DIRS.has(seg)))
    .sort();

  const layout = await layoutOf(root, paths);
  const entries: InventoryEntry[] = [];
  // A few files at a time: a large repository must not open every file at once (EMFILE) or hold them all mid-read
  await batchProcess(
    paths,
    async (path) => {
      const absPath = join(root, ...path.split('/'));
      let size: number;
      try {
        // lstat: a symbolic link is never followed. A repository can commit one
        // pointing anywhere (/proc/self/environ, the server's data); reading it
        // would analyze, store and send to a model what is outside the checkout.
        const st = await lstat(absPath);
        if (!st.isFile()) return;
        size = st.size;
      } catch {
        return; // deleted since listing
      }
      const language = languageOf(path);
      const ext = posix.extname(path).toLowerCase();
      let content: string | undefined;
      let hash = '';
      let lines = 0;
      if (!BINARY_EXT.has(ext) && size <= readLimit(path)) {
        const buf = await readFile(absPath);
        hash = createHash('sha256').update(buf).digest('hex');
        if (!buf.subarray(0, 8000).includes(0)) {
          content = buf.toString('utf8');
          lines = content.length === 0 ? 0 : content.split('\n').length;
        }
      }
      const role = roleOf(path, language, content?.slice(0, 400) ?? '', layout);
      entries.push({ path, absPath, language, role, bytes: size, lines, hash, ...(content !== undefined ? { content } : {}) });
    },
    { batchSize: 64 },
  );
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}
