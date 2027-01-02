/**
 * Repository inventory: which files exist, what language they are in and
 * what role they play (source, test, fixture, generated, …).
 *
 * Inside a git work tree the file list comes from `git ls-files`, so
 * `.gitignore` is honoured exactly; elsewhere the tree is walked with the
 * same default exclusions.
 */

import { createHash } from 'node:crypto';
import { lstat, open, readdir, readFile } from 'node:fs/promises';
import { devNull } from 'node:os';
import { join, posix, relative, sep } from 'node:path';
import ignore from 'ignore';
import { parseConfigText } from './extract/ts-parse.js';
import type { FileFact, FileRole, Language } from '#core';
import { PRODUCT, addUnder, batchProcess, isProgrammingLanguage, PARSED_LANGUAGES, PROGRAMMING_LANGUAGE_BY_EXTENSION, inTextOrder } from '#core';
import { isMatchable } from './extract/patterns.js';
import { git } from './git.js';
import { Reading } from './reading.js';


/** A text file above this size is inventoried and its content not read, unless it is read as one of the kinds below. */
export const MAX_PARSE_BYTES = 1_000_000;
/**
 * The project's own code in a language the product reads is read up to this
 * size. A file a person wrote does grow past a megabyte (the first one met
 * was a server's main module of 23,810 lines), and it is the file the rules
 * have most to say about; what is larger than this is not written by hand.
 */
const MAX_CODE_BYTES = 4_000_000;
/**
 * A document read as data, a lockfile or an API description, is read up to
 * this size: a large project's runs to several megabytes, and a fact read
 * from it (a peer, an operation) cannot be read from part of it.
 */
const MAX_DATA_BYTES = 32_000_000;

const ALWAYS_IGNORED_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', '.turbo', '.cache', 'coverage',
  '__pycache__', '.venv', 'venv', '.tox', '.mypy_cache', '.pytest_cache', 'target', '.gradle',
  PRODUCT.folder, '.svelte-kit', '.vercel', '.output', 'bower_components',
]);

/** The language an extension says a file is in: a programming language (the core's table), or another kind of text. */
const EXT_LANGUAGE: Record<string, Language> = {
  ...Object.fromEntries(PROGRAMMING_LANGUAGE_BY_EXTENSION),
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

/**
 * The languages whose code is parsed and checked by the rules that read code
 * are the core's `PARSED_LANGUAGES`. A file in another programming language
 * is the project's source all the same: it has a role, a size and a history,
 * and what is written in it as text (a credential) is read; its code is not.
 */
export { PARSED_LANGUAGES };

export interface InventoryEntry extends FileFact {
  /** Absolute path on disk. */
  absPath: string;
  /** Content for text files within MAX_PARSE_BYTES (a lockfile or an API description within MAX_DATA_BYTES); undefined otherwise. */
  content?: string;
  /** Why code in a parsed language has no content, as a person reads it: it is the project's, and nothing was read of it. */
  notRead?: string;
}

export function languageOf(path: string): Language {
  const base = posix.basename(path).toLowerCase();
  if (base === 'dockerfile' || base.startsWith('dockerfile.') || base.endsWith('.dockerfile')) return 'dockerfile';
  const dot = base.lastIndexOf('.');
  if (dot < 0) return 'other';
  return EXT_LANGUAGE[base.slice(dot)] ?? 'other';
}

const TEST_PATTERNS = [
  // A directory of tests by any name that says so (`smoke-tests`, `unit_test`, `e2e-auth-server`), a model's evaluations (`evals`),
  // and what measures or watches the product instead of being it: benchmarks (Cargo's `benches`), load tests, a monitor's checks (Checkly's `__checks__`)
  /(^|\/)(__tests__|tests?|spec|specs|e2e|e2e[-_][\w.-]+|[\w.-]+[-_]e2e|cypress|playwright|evals?|[\w.]+[-_]tests?|(unit|functional|integration|system|acceptance|api|ui|load)tests?|__benchmarks__|benchmarks?|benches|bench|__checks__)\//i,
  // As .NET and Swift name them: `Shop.Tests/`, `ShopTests/`, `ShopUITests/`
  /(^|\/)[\w.-]*[\w.]Tests?\//,
  // A file its ecosystem's own runner takes for a test, by its name. JavaScript: Jest, Vitest (and its benchmarks), Playwright, Cypress
  /\.(test|spec|e2e|cy|bench)\.[cm]?[jt]sx?$/i,
  // Rust: the module `mod tests;` names, compiled for tests alone, and its like (`guardrails_tests.rs`)
  /(^|[\/_])tests\.rs$|_test\.rs$/,
  // The JVM: JUnit and Maven's integration tests; Spock and ScalaTest write specifications
  /[a-z0-9](Tests?|IT|ITCase)\.(java|kt|scala|groovy)$|[a-z0-9]Spec\.(scala|groovy)$/,
  // .NET (xUnit, NUnit), Swift (XCTest) and PHP (PHPUnit) name a test's class, and its file, for what it tests
  /[a-z0-9]Tests?\.(cs|fs|vb|swift|php)$/,
  // Ruby (RSpec, Minitest), Elixir (ExUnit), Dart and C++ (GoogleTest) put it after a line
  /_(test|spec)\.(rb|exs|dart)$|_(unit)?test\.(cc|cpp|cxx)$/,
  // A benchmark by its name, in the languages that have no runner's convention for one
  /(^|\/)(bench(mark)?_[^/]+|[^/]+_bench(mark)?)\.(py|rb|go|rs)$/,
  // What tests are set up and written with, kept beside the source by convention (Testing Library's `test-utils`, Create React App's `setupTests`, a runner's setup file)
  /(^|\/)(test[-_.]?(utils?|helpers?|setup)|setup[-_.]?tests?|(jest|vitest|mocha|playwright|cypress)[-_.]setup)\.[cm]?[jt]sx?$/i,
  /(^|\/)test_[^/]+\.py$/i,
  /_test\.(py|go)$/i,
  /(^|\/)conftest\.py$/i,
  // A container or Compose definition named for tests runs the tests: what it sets is for them, not for a deployment
  /(^|\/)(docker-compose|compose|dockerfile|containerfile)[.-](test|tests|e2e|ci)(\.[a-z]+)?$/i,
];
const FIXTURE_PATTERNS = [
  /(^|\/)(__fixtures__|fixtures?|__mocks__|testdata|__snapshots__|mocks?|stubs?|examples?\/fixtures)\//i,
  /\.snap$/i,
  // What tests are given, beside the source it is for: `auth_session_fixtures.go`
  /[._-]fixtures?\.[a-z]+$/i,
];
const EXAMPLE_PATTERNS = [
  // By the word alone, or what they are examples of before it (`push-examples/`)
  /(^|\/)\.?([a-z0-9.]+[-_])*(examples?|samples?|demos?)\//i,
  // A component shown in each of its states, for a person to look at: Storybook's and Ladle's stories, Histoire's
  /\.(stories|story)\.([cm]?[jt]sx?|mdx|svelte|vue)$/i,
  // Go builds nothing in a directory whose name starts with a line: what is there is to be read (`_examples/`)
  /(^|\/)_[^/]+\/(.+\/)?[^/]+\.go$/,
];
const GENERATED_PATTERNS = [
  /\.min\.(js|css)$/i,
  // What a bundler wrote of a library, kept to be served as it is: `swagger-ui-bundle.js`, `vendor.bundle.js`
  /[.-]bundle\.(js|css)$/i,
  /\.generated\.[a-z]+$/i,
  /(^|\/)generated\//i,
  /\.pb\.go$/i,
  /_pb2(_grpc)?\.py$/i,
  /(^|\/)next-env\.d\.ts$/i,
  /\.d\.ts$/i,
];
const VENDORED_PATTERNS = [/(^|\/)(vendor|third_party|third-party|external)\//i];
const MIGRATION_PATTERNS = [
  // By the word, or whose they are before it (`knex_migrations/`)
  /(^|\/)(([\w.]+[-_])?migrations?|migrate|db\/migrate|alembic\/versions)\//i,
  // All of them in one file, each added after the last and none changed again (`internal/database/migrations.go`)
  /(^|\/)migrations\.(go|py|rb|[cm]?[jt]s)$/i,
];
/** What fills a database for whoever develops or tries the product: under its schema's directory, by the name the tools give it. */
const SEED_PATTERN = /(^|\/)(prisma|db|database|supabase|drizzle|knex|typeorm|sequelize)\/(.+\/)?seed(s|er|ers|ing)?([-_.][^/]*)?(\/|\.[a-z]+$)/i;

/** A tool's configuration, or a manifest, by its name. */
export const CONFIG_FILE = /(^|\/)(package\.json|tsconfig[^/]*\.json|\.eslintrc[^/]*|eslint\.config\.[cm]?[jt]s|biome\.jsonc?|\.prettierrc[^/]*|[^/]+\.config\.[cm]?[jt]s|pyproject\.toml|setup\.cfg|go\.mod|turbo\.json|pnpm-workspace\.yaml|\.env[^/]*|docker-compose[^/]*\.ya?ml|vercel\.json|netlify\.toml)$/i;
export const LOCKFILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|poetry\.lock|uv\.lock|pdm\.lock|Pipfile\.lock|go\.sum|Cargo\.lock|composer\.lock|Gemfile\.lock)$/;
/** An OpenAPI or Swagger document, by its name (`openapi.yaml`, `swagger.json`, `immich-openapi-specs.json`). */
const API_DESCRIPTION = /(^|\/)[^/]*(openapi|swagger)[^/]*\.(json|ya?ml)$/i;

/** How much of a file is read, by what it is read as: a document of facts whole, code in a parsed language within MAX_CODE_BYTES, anything else within MAX_PARSE_BYTES. */
function readLimit(path: string, language: Language): number {
  if ([LOCKFILE, API_DESCRIPTION].some((data) => data.test(path))) return MAX_DATA_BYTES;
  return PARSED_LANGUAGES.has(language) ? MAX_CODE_BYTES : MAX_PARSE_BYTES;
}

/** How much of a file is looked at to tell what it is, as git does. */
const HEAD_BYTES = 8000;

/**
 * What a file is, by its first bytes. A NUL in them says a file is not text,
 * by git's measure, and it is right of an image and wrong of code: a program
 * may hold one in a string (a separator no name contains, written as it is),
 * and two source files of the first project met that does were passed over
 * as if they were pictures. So a file named as code is text when its bytes
 * are; when they are not, it is something else under a code file's name (a
 * video ends in `.ts` too), or text in an encoding that is not read.
 */
function kindOf(head: Buffer, language: Language): 'text' | 'binary' | 'utf-16' {
  if (!head.includes(0)) return 'text';
  if (!isProgrammingLanguage(language)) return 'binary';
  if ((head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff)) return 'utf-16';
  try {
    // `stream`: the head may end inside a character
    new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true });
    return 'text';
  } catch {
    return 'binary';
  }
}

/**
 * JavaScript whose lines are longer than a person writes is a tool's output
 * (a bundle, a minified library), whatever it is named: the measure GitHub's
 * Linguist uses, an average line over 110 bytes. A short file is left to its
 * name: one long line in it is a person's.
 */
const MINIFIED_LINE_BYTES = 110;
const MINIFIED_MIN_BYTES = 4_000;

/** A file's size, in bytes and lines: what says whether a person wrote it. */
export interface FileShape {
  bytes: number;
  lines: number;
}

function isMinified(language: Language, shape: FileShape | undefined): boolean {
  return language === 'javascript' && shape !== undefined && shape.bytes >= MINIFIED_MIN_BYTES && shape.lines > 0
    && shape.bytes / shape.lines > MINIFIED_LINE_BYTES;
}

/** Roles of files that are not the project's own code to be read: what is not read of them is not missing. */
const NOT_THE_PROJECTS: ReadonlySet<FileRole> = new Set<FileRole>(['generated', 'vendored', 'fixture', 'example', 'asset']);

/** Files whose directory is a package root: a manifest makes it one. */
export const MANIFEST = /(^|\/)(package\.json|pyproject\.toml|setup\.py|setup\.cfg|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?)$/;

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

/** Names of a directory beside the product, for whoever works on it. Less sure than `scripts`: one the product takes code from is a part of it. */
const BESIDE_THE_PRODUCT = /^(extras?|dev|devtools|tooling|ci)$/;

/**
 * The directories at the root of the repository or of a package that hold
 * what its developers run (`extra/release.mjs`, `dev/code-generation/`):
 * named so, no package of their own, and no code outside them takes any
 * code from them.
 */
function directoriesBesideTheProduct(entries: readonly InventoryEntry[], packageRoots: ReadonlySet<string>): Set<string> {
  const found = new Map<string, string>();
  for (const { path, role } of entries) {
    if (role !== 'source') continue;
    const segments = path.split('/');
    for (let i = 0; i < segments.length - 1; i++) {
      const name = segments[i]!;
      const dir = segments.slice(0, i + 1).join('/');
      if (BESIDE_THE_PRODUCT.test(name) && packageRoots.has(segments.slice(0, i).join('/')) && !packageRoots.has(dir)) found.set(dir, name);
    }
  }
  for (const [dir, name] of found) {
    // An import of any of the languages read: a path in quotes that goes through it (code, and no data kept there), or a module of Python's under it
    const takes = new RegExp(`(?:from|import|require\\()\\s*\\(?["'\`](?:[^"'\`\\n]*/)?${name}/(?![^"'\`\\n]*\\.json["'\`])|^[ \\t]*(?:from|import)[ \\t]+${name}\\b|^[ \\t]*(?:[\\w.]+[ \\t]+)?"[^"\\n]+/${name}(?:/[^"\\n]*)?"[ \\t]*$`, 'm');
    if (entries.some((e) => e.role === 'source' && e.content !== undefined && !e.path.startsWith(`${dir}/`) && takes.test(e.content))) found.delete(dir);
  }
  return new Set(found.keys());
}

/** What a repository's layout says about its files: its package roots, and the files its package scripts write. */
export interface RepositoryLayout {
  packageRoots: ReadonlySet<string>;
  /** Files a package script writes (`gen > types.ts`, `-o client.ts`, `--outDir lib`), and those the repository says a tool wrote (`.gitattributes`): generated, whatever their name. */
  generated: ReadonlySet<string>;
  /**
   * Files the project's own linter is told to skip (Biome's configuration, `.eslintignore`): code the project
   * does not hold to its own standards, because it was copied in or written by a tool (a component kit a
   * generator installed, a generated client). Not the project's code to maintain, whatever its path.
   */
  notLinted: ReadonlySet<string>;
  /** Files a package's own script runs to build, check or release it (`"release": "node server/scripts/release.js"`): a developer's, wherever they are. */
  runByHand: ReadonlySet<string>;
  /** Python packages called `test` or `tests` that are the product's and hold none: their name does not make their files tests. */
  productPackages: ReadonlySet<string>;
  /** By a package's directory, the test tools it is itself made with (it asks for them to run, or is a plugin of one): what imports those there is the product. */
  madeWithTestTools: ReadonlyMap<string, ReadonlySet<string>>;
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

/** What runs a file it is given: `node build.js`, `tsx watch scripts/dev.ts`, `bun run x.ts`. */
const RUNS_FILE = /^(node|tsx|ts-node|ts-node-esm|bun|deno|babel-node|jiti|vite-node|zx)$/;
/** A script's name that says it makes or ships the package, or runs around its installing and packing (npm's own names). */
const NAMED_FOR_BUILDING = /^(pre|post)?(build|compile|bundle|release|publish|package|pack|version|install|prepare|dist)([:\-_.]|$)|^prepublishOnly$/i;
/** A script's name that says it runs the package as it is used. */
const NAMED_FOR_RUNNING = /^(pre|post)?(start|serve|preview|prod)([:\-_.]|$)/i;

/**
 * The files a package's scripts run that are a developer's, relative to the
 * repository: one in a `scripts/` directory at any depth that a script runs,
 * and one that a script named for building or releasing runs
 * (`"build:server": "node ./build.js"`). A file a `start` or `serve` script
 * runs is the product, whatever else runs it; one that another script runs
 * (`"jobs": "tsx src/jobs-cli.ts"`) says nothing of its place.
 */
export function filesRunByHand(scripts: Readonly<Record<string, string>>, dir: string): string[] {
  const byHand = new Set<string>();
  const product = new Set<string>();
  for (const [name, command] of Object.entries(scripts)) {
    for (const step of command.split(/&&|\|\||[;|&]/)) {
      const [tool, ...given] = (step.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? []).map((token) => token.replace(/^["']|["']$/g, '')).filter((token) => !/^(cross-env|dotenv|npx|pnpm|exec|--)$|^\w+=/.test(token));
      if (!tool || !RUNS_FILE.test(tool)) continue;
      const file = given.find((token) => /\.[cm]?[jt]sx?$/.test(token) && !token.startsWith('-'));
      if (!file || file.startsWith('/')) continue;
      const path = posix.normalize(posix.join(dir, file));
      if (path.startsWith('../')) continue;
      if (NAMED_FOR_RUNNING.test(name)) product.add(path);
      else if (NAMED_FOR_BUILDING.test(name) || /(^|\/)scripts?\//.test(path)) byHand.add(path);
    }
  }
  return [...byHand].filter((path) => !product.has(path));
}

/** A file a Python test runner collects by its name: pytest's `test_*.py` and `*_test.py` (and the plural, `*_tests.py`), unittest's `test*.py`, and what configures them. */
const COLLECTED_AS_TEST = /(^|\/)(test[^/]*|[^/]*_tests?|conftest)\.py$/i;

const RUNNER_CONFIGURATION = /(^|\/)(pyproject\.toml|pytest\.ini|tox\.ini|setup\.cfg)$/;
/** How many names one configuration's `python_files` is read for, and how long each may be. */
const MAX_COLLECTED_NAMES = 20;
const MAX_NAME_LENGTH = 100;

/**
 * The file names a project tells pytest to collect its tests by
 * (`python_files = ["*_tests.py", "check_*.py"]` in `pyproject.toml`, or the
 * same names one after another in `pytest.ini`, `tox.ini` or `setup.cfg`),
 * as the patterns it writes.
 */
export function collectedNames(content: string): string[] {
  const value = /^[ \t]*python_files[ \t]*=[ \t]*(.*(?:\n[ \t]+[^\s#].*)*)/m.exec(content)?.[1];
  if (value === undefined) return [];
  const quoted = [...value.matchAll(/["']([^"'\n]+)["']/g)].map((m) => m[1]!);
  const names = (quoted.length > 0 ? quoted : value.split(/\s+/)).flatMap((name) => name.split(/\s+/)).filter((name) => name !== '' && name.length <= MAX_NAME_LENGTH);
  return names.slice(0, MAX_COLLECTED_NAMES);
}

/**
 * Whether a file's name fits a pattern as a shell reads one (`*` any run of
 * characters, `?` any one). Walked with one place to come back to, the last
 * `*`: at most the two lengths multiplied, where the same pattern made into
 * a regular expression takes a time that doubles with each `*` it holds.
 */
export function fitsPattern(name: string, pattern: string): boolean {
  let n = 0;
  let p = 0;
  let star = -1;
  let resume = 0;
  while (n < name.length) {
    if (p < pattern.length && (pattern[p] === '?' || pattern[p] === name[n])) {
      n++;
      p++;
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p++;
      resume = n;
    } else if (star >= 0) {
      p = star + 1;
      n = ++resume;
    } else return false;
  }
  while (p < pattern.length && pattern[p] === '*') p++;
  return p === pattern.length;
}

/** The names each test runner's configuration of a repository says tests are collected by, with the directory it speaks for. */
async function collectedBy(root: string, paths: readonly string[], reading: Reading): Promise<Array<{ dir: string; names: string[] }>> {
  const collected: Array<{ dir: string; names: string[] }> = [];
  for (const file of paths.filter((p) => RUNNER_CONFIGURATION.test(p))) {
    let content: string;
    try {
      content = await readFile(join(root, file), 'utf8');
    } catch {
      continue; // unreadable: the runner's own names stand
    }
    const names = reading.file({ path: file, bytes: content.length }, () => collectedNames(content), []);
    if (names.length > 0) collected.push({ dir: posix.dirname(file) === '.' ? '' : posix.dirname(file), names });
  }
  return collected;
}

/**
 * The Python packages called `test` or `tests` that are the product's: a
 * project about testing names a package after its subject (an application's
 * "Test" object, with its models, views and URLs). Such a package holds no
 * file a test runner would collect, which is what tells it from a directory
 * of tests, where the runner finds them by their names.
 */
function productPackagesNamedForTests(paths: readonly string[], collected: ReadonlyArray<{ dir: string; names: string[] }> = []): Set<string> {
  const packages = new Map<string, { modules: number; tests: boolean }>();
  for (const p of paths) if (/(^|\/)tests?\/__init__\.py$/i.test(p)) packages.set(posix.dirname(p), { modules: 0, tests: false });
  if (packages.size === 0) return new Set();
  const isCollected = (p: string): boolean => {
    if (COLLECTED_AS_TEST.test(p) || /\.(test|spec|e2e)\.[cm]?[jt]sx?$/i.test(p)) return true;
    const name = p.slice(p.lastIndexOf('/') + 1);
    return collected.some(({ dir, names }) => (dir === '' || p.startsWith(`${dir}/`)) && names.some((pattern) => fitsPattern(name, pattern)));
  };
  // Each file is counted in the packages above it: once through the files, not once through them for each package
  for (const p of paths) {
    const module = p.endsWith('.py') && !p.endsWith('/__init__.py');
    let tests: boolean | undefined;
    for (let dir = posix.dirname(p); dir !== '.' && dir !== '/'; dir = posix.dirname(dir)) {
      const pkg = packages.get(dir);
      if (!pkg) continue;
      if (module) pkg.modules++;
      pkg.tests ||= (tests ??= isCollected(p));
    }
  }
  return new Set([...packages].filter(([, pkg]) => pkg.modules > 0 && !pkg.tests).map(([dir]) => dir));
}

/**
 * The files a repository says a tool wrote, by the mark GitHub reads for it
 * (`linguist-generated` in `.gitattributes`), which is git's to work out:
 * files in several directories, a later line over an earlier one.
 *
 * `linguist-vendored` beside it is not taken. It is meant for code copied in,
 * and is also how a project keeps a language out of its statistics: of seven
 * public projects that use it, one marks its own frontend so (listmonk) and
 * one its developers' own files (statping).
 */
async function declaredGenerated(root: string, paths: readonly string[]): Promise<string[]> {
  if (!paths.some((p) => posix.basename(p) === '.gitattributes')) return [];
  try {
    // The repository's own word, not that of the machine it is read on
    const said = (await git(root, ['-c', `core.attributesFile=${devNull}`, 'check-attr', '-z', '--stdin', 'linguist-generated'], `${paths.join('\0')}\0`)).split('\0');
    // Each file as three texts: its path, the attribute, and what it is (`set` as a bare name, or the value it is given)
    return paths.filter((path, i) => said[i * 3] === path && /^(set|true)$/.test(said[i * 3 + 2] ?? ''));
  } catch {
    return []; // not a git repository: nothing reads the file
  }
}

const objectAt = (value: unknown, key: string): object => {
  const at: unknown = value && typeof value === 'object' && key in value ? Reflect.get(value, key) : undefined;
  return at && typeof at === 'object' ? at : {};
};

/** The Python packages that are plugins of pytest, by the entry point it finds one by: what imports it there is what they are. */
async function pytestPlugins(root: string, paths: readonly string[]): Promise<Array<[string, ReadonlySet<string>]>> {
  const manifests = paths.filter((p) => /(^|\/)(pyproject\.toml|setup\.(py|cfg))$/.test(p));
  const plugins = await Promise.all(manifests.map(async (path) => /\bpytest11\b/.test(await readFile(join(root, path), 'utf8').catch(() => ''))));
  return manifests.filter((_, i) => plugins[i]).map((path) => [posix.dirname(path) === '.' ? '' : posix.dirname(path), new Set(['pytest'])]);
}

/** The layout of a repository from its file list, what it declares of its files, and its package manifests' scripts. */
export async function layoutOf(root: string, paths: readonly string[], reading: Reading = new Reading()): Promise<RepositoryLayout> {
  const packageRoots = packageRootsOf(paths);
  const listed = new Set(paths);
  const generated = new Set<string>(await declaredGenerated(root, paths));
  const runByHand = new Set<string>();
  const madeWithTestTools = new Map<string, ReadonlySet<string>>(await pytestPlugins(root, paths));
  for (const manifest of paths.filter((p) => /(^|\/)package\.json$/.test(p))) {
    let parsed: unknown;
    let bytes = 0;
    try {
      const text = await readFile(join(root, manifest), 'utf8');
      bytes = text.length;
      parsed = JSON.parse(text);
    } catch {
      continue; // unreadable or not JSON: the manifest's own finding, not the layout's
    }
    const dir = posix.dirname(manifest) === '.' ? '' : posix.dirname(manifest);
    const tools = ['dependencies', 'peerDependencies'].flatMap((kind) => Object.keys(objectAt(parsed, kind))).filter((name) => JS_TEST_TOOL.test(name));
    if (tools.length > 0) madeWithTestTools.set(dir, new Set(tools));
    const commands = Object.fromEntries(Object.entries(objectAt(parsed, 'scripts')).filter((e): e is [string, string] => typeof e[1] === 'string'));
    for (const file of reading.file({ path: manifest, bytes }, () => filesRunByHand(commands, dir), [])) runByHand.add(file);
    for (const out of reading.file({ path: manifest, bytes }, () => scriptOutputs(commands, dir), [])) {
      if (listed.has(out.path)) generated.add(out.path);
      else if (out.directory) for (const p of paths) if (p.startsWith(`${out.path}/`)) generated.add(p);
    }
  }
  const productPackages = productPackagesNamedForTests(paths, await collectedBy(root, paths, reading));
  for (const dir of await specificationsOfTheProduct(root, paths, reading)) productPackages.add(dir);
  return { packageRoots, generated, notLinted: await notLintedOf(root, paths, reading), runByHand, productPackages, madeWithTestTools };
}

/** A file a test runner collects by its name, in any language: `x.spec.ts`, `x.test.js`, Jasmine's `xSpec.js`, RSpec's `x_spec.rb`. */
const NAMED_AS_TEST = /(spec|test)s?\.[A-Za-z0-9]+$/i;
/** What a test is written with: a runner's functions called, or one of its packages imported. */
const WRITTEN_AS_TEST = /\b(describe|it|test|expect|beforeEach|afterEach|beforeAll|afterAll)\s*(\.\w+\s*)?\(|from\s+['"](vitest|@jest\/globals|mocha|chai|node:test|@playwright\/test)['"]|require\(\s*['"](mocha|chai|node:test)['"]\s*\)/;
/** How many files of a directory are read to see whether tests are written in it. */
const FILES_READ_FOR_TESTS = 20;

/**
 * The directories called `spec` or `specs` that are the product's: the word
 * names a runner's tests (Jasmine, RSpec) and a specification alike
 * (`packages/spec`, `src/spec/routes.ts`). Tests are told by what a runner
 * collects (a file named for a test) or by what they are written with (a
 * runner's `describe` and `it`); a directory of JavaScript or TypeScript
 * that holds neither is not one of tests. One that holds code in another
 * language is left as its name says.
 */
async function specificationsOfTheProduct(root: string, paths: readonly string[], reading: Reading): Promise<Set<string>> {
  const code = new Map<string, string[]>();
  const tests = new Set<string>();
  for (const p of paths) {
    const at = /(^|\/)specs?\//i.exec(p);
    if (!at) continue;
    const dir = p.slice(0, at.index + at[0].length - 1);
    // Tests by a file's name, and a directory with code in a language whose tests are not read here, which stays what its name says
    if (NAMED_AS_TEST.test(p) || /(^|\/)__tests__\//.test(p) || (isProgrammingLanguage(languageOf(p)) && !/\.[cm]?[jt]sx?$/.test(p))) tests.add(dir);
    else if (/\.[cm]?[jt]sx?$/.test(p)) addUnder(code, dir, p);
  }
  const product = new Set<string>();
  for (const [dir, files] of code) {
    if (tests.has(dir)) continue;
    let written = false;
    for (const file of files.slice(0, FILES_READ_FOR_TESTS)) {
      let content: string;
      try {
        content = await readFile(join(root, file), 'utf8');
      } catch {
        continue; // unreadable: it says nothing
      }
      written = reading.file({ path: file, bytes: Buffer.byteLength(content) }, () => WRITTEN_AS_TEST.test(content), false);
      if (written) break;
    }
    if (!written) product.add(dir);
  }
  return product;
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
    return content.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#') && isMatchable(l));
  }
  // Biome's configuration is JSON with comments and trailing commas: TypeScript's reader takes both
  const parsed = parseConfigText(file, content);
  const negated = [...stringsAt(parsed, 'files.includes'), ...stringsAt(parsed, 'linter.includes')]
    .filter((g) => g.startsWith('!')).map((g) => g.replace(/^!+/, ''));
  const ignored = [...stringsAt(parsed, 'files.ignore'), ...stringsAt(parsed, 'linter.ignore')];
  return [...negated, ...ignored].filter((g) => g !== '' && isMatchable(g)).map((g) => (g.startsWith('**') || g.startsWith('/') ? g : `/${g}`));
}

const LINTER_CONFIGURATION = /(^|\/)(biome\.jsonc?|\.eslintignore)$/;

/** The files a repository's linter configurations tell the linter to skip. */
async function notLintedOf(root: string, paths: readonly string[], reading: Reading): Promise<Set<string>> {
  const skipped = new Set<string>();
  // Each pattern is held against every path: the time a configuration is given is by how much there is to match
  const pathBytes = paths.reduce((bytes, path) => bytes + path.length, 0);
  for (const file of paths.filter((p) => LINTER_CONFIGURATION.test(p))) {
    let content: string;
    try {
      content = await readFile(join(root, file), 'utf8');
    } catch {
      continue; // unreadable: nothing is known to be skipped
    }
    const dir = posix.dirname(file) === '.' ? '' : `${posix.dirname(file)}/`;
    const here = reading.file({ path: file, bytes: content.length + pathBytes }, () => {
      const patterns = linterExclusions(file, content);
      if (patterns.length === 0) return [];
      const matcher = ignore().add(patterns);
      return paths.filter((path) => path.startsWith(dir) && path !== file && matcher.ignores(path.slice(dir.length)));
    }, []);
    for (const path of here) skipped.add(path);
  }
  return skipped;
}

/** The layout of a repository of one package that says nothing of its files. */
export const SINGLE_PACKAGE: RepositoryLayout = { packageRoots: new Set(['']), generated: new Set(), notLinted: new Set(), runByHand: new Set(), productPackages: new Set(), madeWithTestTools: new Map() };

/** A path with the name of a product package called for tests left out of it, so that the name does not say what its files are. */
function withoutProductPackageName(path: string, productPackages: ReadonlySet<string>): string {
  if (productPackages.size === 0) return path;
  // The directories above the file are looked up, not every product package tried on every file
  const parts = path.split('/');
  let dir = '';
  for (let at = 0; at < parts.length - 1; at++) {
    dir = dir === '' ? parts[at]! : `${dir}/${parts[at]}`;
    if (productPackages.has(dir)) parts[at] = '_';
  }
  return parts.join('/');
}

/** A function of Go handed the test it runs in: what tests are written with, wherever the file is. */
const TAKES_A_GO_TEST = /\btesting\.(TB|[TBFM])\b/;

/**
 * The packages JavaScript's tests are written with: runners, what calls or
 * renders the product to look at it, and what measures it or shows it off
 * (a load test's k6, a benchmark's harness, Storybook's own modules).
 */
const JS_RUNNERS = 'vitest|@jest/globals|node:test|bun:test|mocha|ava|uvu|tap|@playwright/test';
const JS_TEST_TOOLS = String.raw`${JS_RUNNERS}|@testing-library/[\w-]+|@vue/test-utils|@angular/core/testing|@nestjs/testing|enzyme|supertest|k6(?:/[\w/-]+)?|tinybench|benchmark|mitata|autocannon|@storybook/[\w-]+|storybook/[\w/-]+`;
const JS_RUNNER = new RegExp(`^(?:${JS_RUNNERS})$`);
const JS_TEST_TOOL = new RegExp(`^(?:${JS_TEST_TOOLS})$`);
/** The import of one: what is taken of it, and its name. */
const IMPORTS_JS_TEST_TOOL = new RegExp(String.raw`(?:^|[;\n])[ \t]*import\s+(?!type\b)([^;'"]*?)['"](${JS_TEST_TOOLS})['"]|\brequire\(\s*['"](${JS_TEST_TOOLS})['"]\s*\)`, 'g');
/** Names taken of a runner that are all types: its functions have small letters (`vi`, `expect`), and a type is often taken without the word (`{ Mocked }`). */
const TYPES_ALONE = /^\{\s*(?:(?:type\s+)?[A-Z]\w*(?:\s+as\s+\w+)?\s*,?\s*)+\}\s*from\s*$/;
/**
 * The same in Python: pytest, Django's client or a load test's Locust
 * imported at the top of a module, or a case of `unittest` written in it. What only imports
 * `unittest` may be a program that runs tests, or take a double from it.
 */
const PYTHON_TESTS_WITH = /^(?:import|from)[ \t]+(pytest|django\.test|locust)\b|^class[ \t]+\w+\([^)\n]*\b(unittest)\.\w*TestCase\b/m;

/** What a file's tests are written with, by what it imports: it is one, or helps one, wherever it is and whatever it is called. */
function testToolOf(language: Language, text: string): string | undefined {
  if (language === 'python') {
    const found = PYTHON_TESTS_WITH.exec(text);
    return found?.[1] ?? found?.[2];
  }
  if (language !== 'typescript' && language !== 'javascript') return undefined;
  for (const [, taken = '', imported, required] of text.matchAll(IMPORTS_JS_TEST_TOOL)) {
    const tool = (imported ?? required)!;
    if (!(JS_RUNNER.test(tool) && TYPES_ALONE.test(taken))) return tool;
  }
  return undefined;
}

/** Whether the package a file is in is made with a test tool. */
function madeWith(path: string, tool: string, { packageRoots, madeWithTestTools }: RepositoryLayout): boolean {
  if (madeWithTestTools.size === 0) return false;
  for (let dir = path; dir !== '';) {
    dir = dir.includes('/') ? posix.dirname(dir) : '';
    if (packageRoots.has(dir)) return madeWithTestTools.get(dir)?.has(tool) ?? false;
  }
  return false;
}

/** A file of Go that is run by itself, or by a tool, and is no part of what the project builds: `//go:build ignore`. */
const RUN_BY_ITSELF = /^\/\/(?:go:build|[ \t]*\+build)[ \t]+(?:ignore|mage|tools?)\b/m;

/** What a tool writes at the top of its output. Without the hyphen the words are said of much else (the commands in a migration, a name made up for a user): then only of the file itself. */
const GENERATED_BANNER = /@generated|DO NOT EDIT|auto-?generated|\bFor license information please see \S+\.LICENSE\.txt|\bthis (?:file|code|content|module) (?:is|was|has been) auto(?:matically)? generated\b/i;
/** How a comment starts a line in the languages read, and how a line inside a block comment goes on. */
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|#|--|<!--|;|%)/;
/** The triple quotes a text starts a line with, as a Python module's docstring does. */
const TRIPLE_QUOTES = /^\s*("""|''')/;

/**
 * Whether the start of a file says a tool wrote it. In code, the banner is
 * a comment (a line of one, a block, or the text in triple quotes a Python
 * module starts with): a generator holds the banner it writes in a string,
 * and is the project's own source. In data, which has no comments to tell,
 * it is the banner anywhere in the start.
 */
function saysGenerated(head: string, language: Language): boolean {
  if (!GENERATED_BANNER.test(head)) return false;
  if (!isProgrammingLanguage(language)) return true;
  // What ends the comment a line is inside: a block comment's end, or the triple quotes of a text that starts a line (a module's docstring)
  let until: string | undefined;
  for (const line of head.split('\n')) {
    const quotes = until === undefined ? TRIPLE_QUOTES.exec(line)?.[1] : undefined;
    if ((until !== undefined || quotes !== undefined || COMMENT_LINE.test(line)) && GENERATED_BANNER.test(line)) return true;
    if (until !== undefined) {
      if (line.includes(until)) until = undefined;
    } else if (quotes !== undefined) {
      if (line.indexOf(quotes, line.indexOf(quotes) + quotes.length) < 0) until = quotes;
    } else {
      const opens = line.lastIndexOf('/*');
      if (opens >= 0 && line.indexOf('*/', opens + 2) < 0) until = '*/';
    }
  }
  return false;
}

/** How much of a file's start is read for a tool's banner. */
const BANNER_BYTES = 400;

/** @param text - What the file holds, or its start when it is not read whole. */
export function roleOf(path: string, language: Language, text = '', layout: RepositoryLayout = SINGLE_PACKAGE, shape?: FileShape): FileRole {
  const { packageRoots } = layout;
  if (VENDORED_PATTERNS.some((p) => p.test(path))) return 'vendored';
  if (layout.generated.has(path) || GENERATED_PATTERNS.some((p) => p.test(path)) || saysGenerated(text.slice(0, BANNER_BYTES), language)
    || isMinified(language, shape)) {
    return 'generated';
  }
  if (FIXTURE_PATTERNS.some((p) => p.test(path))) return 'fixture';
  const named = withoutProductPackageName(path, layout.productPackages);
  if (TEST_PATTERNS.some((p) => p.test(named)) || (language === 'go' && TAKES_A_GO_TEST.test(text))) return 'test';
  if (EXAMPLE_PATTERNS.some((p) => p.test(path))) return 'example';
  if (LOCKFILE.test(path) || language === 'dockerfile' || /(^|\/)(Makefile|Procfile|Justfile|([Gg]runt|[Gg]ulp|[Jj]ake)file\.[cm]?[jt]s)$/.test(path)) return 'build';
  if (MIGRATION_PATTERNS.some((p) => p.test(path)) && (language === 'sql' || isProgrammingLanguage(language))) return 'migration';
  if (CONFIG_FILE.test(path) || (language === 'yaml' && !path.includes('/')) || path.startsWith('.github/')) return 'config';
  // Code in a directory whose name starts with a dot is a tool's (.storybook/main.ts, .vitepress/config.ts): the tool loads it by its place
  if (isProgrammingLanguage(language) && /(^|\/)\.[^/]+\//.test(path)) return 'config';
  const tool = testToolOf(language, text);
  if (tool !== undefined && !madeWith(path, tool, layout)) return 'test';
  if (language === 'markdown' || /(^|\/)docs?\//i.test(path) && !isProgrammingLanguage(language)) return 'docs';
  if (isProgrammingLanguage(language) && (isScriptPath(path, packageRoots) || layout.runByHand.has(path) || SEED_PATTERN.test(path))) return 'script';
  if (language === 'go' && RUN_BY_ITSELF.test(text.slice(0, BANNER_BYTES))) return 'script';
  if (language === 'shell') return 'script';
  // What would be the project's source, and its own linter is told to skip, is not its code to maintain
  if (isProgrammingLanguage(language) || language === 'sql') return layout.notLinted.has(path) ? 'vendored' : 'source';
  if (language === 'json' || language === 'yaml' || language === 'toml') return 'config';
  return 'asset';
}

async function gitFiles(root: string): Promise<string[] | null> {
  try {
    return (await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])).split('\0').filter(Boolean);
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
    return (await git(root, ['rev-parse', 'HEAD'])).trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * The hash, the number of lines and the first characters of a file that is
 * not held in memory: read as a stream, so its size costs time and no memory.
 * A file that is not text has no lines.
 */
async function measure(absPath: string, language: Language): Promise<{ hash: string; lines: number; head: string; kind: ReturnType<typeof kindOf> }> {
  const digest = createHash('sha256');
  const buffer = Buffer.allocUnsafe(256 * 1024);
  let newlines = 0;
  let bytes = 0;
  let first: Buffer | undefined;
  const file = await open(absPath, 'r');
  try {
    for (;;) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length);
      if (bytesRead === 0) break;
      const chunk = buffer.subarray(0, bytesRead);
      first ??= Buffer.from(chunk.subarray(0, HEAD_BYTES));
      digest.update(chunk);
      bytes += bytesRead;
      for (let at = chunk.indexOf(10); at !== -1; at = chunk.indexOf(10, at + 1)) newlines++;
    }
  } finally {
    await file.close();
  }
  const kind = first ? kindOf(first, language) : 'text';
  const text = kind === 'text';
  return { hash: digest.digest('hex'), lines: !text || bytes === 0 ? 0 : newlines + 1, head: text ? (first?.subarray(0, BANNER_BYTES).toString('utf8') ?? '') : '', kind };
}

/**
 * Inventory every tracked or untracked-but-not-ignored file under `root`.
 * Directories that are never source (node_modules, dist, …) are excluded
 * even when not git-ignored.
 */
export async function inventory(root: string, reading: Reading = new Reading()): Promise<InventoryEntry[]> {
  const listed = (await gitFiles(root)) ?? (await walk(root));
  const paths = listed
    .filter((p) => !p.split('/').some((seg) => ALWAYS_IGNORED_DIRS.has(seg)))
    .sort();

  const layout = await layoutOf(root, paths, reading);
  const entries: InventoryEntry[] = [];
  // A few files at a time: a large repository must not open every file at once (EMFILE) or hold them all mid-read
  await batchProcess(
    paths,
    async (path) => {
      const absPath = join(root, path);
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
      let head = '';
      let kind: ReturnType<typeof kindOf> = 'text';
      if (!BINARY_EXT.has(ext) && size <= readLimit(path, language)) {
        const buf = await readFile(absPath);
        hash = createHash('sha256').update(buf).digest('hex');
        kind = kindOf(buf.subarray(0, HEAD_BYTES), language);
        if (kind === 'text') {
          content = buf.toString('utf8');
          lines = content.length === 0 ? 0 : content.split('\n').length;
          head = content;
        }
      } else if (!BINARY_EXT.has(ext) && isProgrammingLanguage(language)) {
        // Code too large to read is still measured: its size in lines and its hash are facts rules and the record of a fix read
        ({ hash, lines, head, kind } = await measure(absPath, language));
      }
      // Something else under a code file's name is no code of the project's
      const role = kind === 'binary' && isProgrammingLanguage(language) ? 'asset' : roleOf(path, language, head, layout, { bytes: size, lines });
      // What the project builds with and does not maintain is read for what it imports, within the size of any other text
      if ((role === 'generated' || role === 'vendored') && size > MAX_PARSE_BYTES) content = undefined;
      const notRead = content === undefined && PARSED_LANGUAGES.has(language) && !NOT_THE_PROJECTS.has(role)
        ? (kind === 'utf-16' ? 'it is written in UTF-16, and only UTF-8 is read' : `it is over the ${MAX_CODE_BYTES / 1_000_000} MB code is read at`)
        : undefined;
      entries.push({ path, absPath, language, role, bytes: size, lines, hash, ...(content !== undefined ? { content } : {}), ...(notRead ? { notRead } : {}) });
    },
    { batchSize: 64 },
  );
  const beside = [...directoriesBesideTheProduct(entries, layout.packageRoots)];
  if (beside.length > 0) for (const e of entries) if (e.role === 'source' && isProgrammingLanguage(e.language) && beside.some((dir) => e.path.startsWith(`${dir}/`))) e.role = 'script';
  return entries.sort((a, b) => inTextOrder(a.path, b.path));
}
