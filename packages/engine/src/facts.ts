/**
 * Fact extraction for a whole project: inventory → per-file extraction →
 * cross-file resolution. Produces the typed {@link ProjectFacts} contract.
 */

import { basename, resolve } from 'node:path';
import type {
  FileFact,
  ImportFact,
  Language,
  LlmProvider,
  Presence,
  ProjectFacts,
  PackageFact,
} from '#core';
import { COMPONENT_LANGUAGES, turn, appendAll, counted } from '#core';
import { readHistory, type HistoryOptions } from './history.js';
import { isMaintained } from './repairs.js';
import { codeLines } from './extract/embedded.js';
import { gitHead, inventory, LOCKFILE, PARSED_LANGUAGES } from './inventory.js';
import { frameworkOfPackage, isRuntimeModule, packageNameOf } from './extract/frameworks.js';
import type { InventoryEntry } from './inventory.js';
import { namedByPath } from './extract/named-paths.js';
import { noFacts, type FileFacts } from './extract/file-facts.js';
import { extractUnreadSettings, namesStanding } from './extract/unread-settings.js';
import type { FactCache } from './fact-cache.js';
import { forgetParses, fromKept, readCodeFile, type KeptFacts } from './file-reader.js';
import { Readers, type FileGiven } from './readers.js';
import { GoPackages, heldByTypes } from './extract/go-packages.js';
import { MAX_ROUTES, Reading } from './reading.js';
import { djangoRoutes } from './extract/django.js';
import { answerByClass } from './extract/class-routes.js';
import { GivenNames } from './extract/given-names.js';
import { readHandlers } from './extract/handlers.js';
import { placeMounted } from './extract/mounted-routes.js';
import { joinPasses } from './extract/passes.js';
import { joinWrittenTexts } from './extract/written-texts.js';
import { placedRoutes } from './extract/placed-routes.js';
import { PythonModules } from './extract/python-modules.js';
import { manifestSource, aliasTarget, namesFor, extractApiSpecs, extractPathAliasMappings, aliasPrefixes, extractCi, extractContainers, extractDocs, extractEnvReferences, extractEnvironmentSetByContainers, extractJsxRuntimes, extractLockedPackages, extractMigrations, extractPackages, shellScripts } from './extract/project.js';
import { declaredNames, extractPackagesNamed, packagesBehind } from './extract/packages-named.js';

/** Package names that imply an LLM provider when declared as dependencies. */
const PROVIDER_PACKAGES: Record<string, LlmProvider> = {
  openai: 'openai', '@anthropic-ai/sdk': 'anthropic', anthropic: 'anthropic', '@google/generative-ai': 'google',
  '@google/genai': 'google', 'google-generativeai': 'google', 'google-genai': 'google', '@mistralai/mistralai': 'mistral',
  mistralai: 'mistral', 'cohere-ai': 'cohere', cohere: 'cohere', 'groq-sdk': 'groq', groq: 'groq',
  '@aws-sdk/client-bedrock-runtime': 'bedrock', ollama: 'ollama', ai: 'vercel_ai', langchain: 'langchain',
  '@langchain/core': 'langchain', llamaindex: 'llamaindex', 'llama-index': 'llamaindex',
};

const TS_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
/** The platforms a module may be written for apart (React Native's resolution): `./x` is then `x.web.tsx`, `x.native.tsx`, … */
const PLATFORMS = ['web', 'native', 'ios', 'android'];

export interface ExtractOptions {
  /** Project name; defaults to the root package name or directory name. */
  name?: string;
  /** The git history window to read; `false` reads none. */
  gitHistory?: HistoryOptions | false;
  /** Facts of files kept from an earlier analysis: a file whose content has not changed is not read again. */
  cache?: FactCache;
  /** How many threads read files beside the analysis: left out, as many as the machine is good for when there is much to read; under 2, none. The facts are the same. */
  readers?: number;
}

/** A specifier without what a bundler is asked of the module after `?` (`./worker?worker`, `$lib/logo.svg?url`): the file is the same. */
function withoutQuery(specifier: string): string {
  const at = specifier.indexOf('?');
  return at < 0 ? specifier : specifier.slice(0, at);
}

function resolveRelative(imp: ImportFact, files: Set<string>, language: Language): string | undefined {
  if (!imp.resolved) return undefined;
  if (language === 'python') {
    for (const c of [`${imp.resolved}.py`, `${imp.resolved}/__init__.py`, imp.resolved]) if (files.has(c)) return c;
    return undefined;
  }
  // The path as files are named: without what a bundler is asked of it, and without the slash a directory is written with
  const named = withoutQuery(imp.resolved);
  const base = named.endsWith('/') && named.length > 1 ? named.slice(0, -1) : named;
  // `.`, `..` and a specifier that ends with a slash name a directory: its index, never the file beside it of the same name
  const directory = /(^|\/)\.{1,2}$|\/$/.test(withoutQuery(imp.specifier));
  const stripped = base.replace(/\.(m|c)?jsx?$/, '');
  if (!directory) {
    if (files.has(base)) return base;
    // NodeNext ESM: `./x.js` refers to `./x.ts`
    for (const ext of TS_EXTS) if (files.has(`${stripped}${ext}`)) return `${stripped}${ext}`;
  }
  for (const ext of TS_EXTS) if (files.has(`${base}/index${ext}`)) return `${base}/index${ext}`;
  if (directory) return undefined;
  // A module written per platform only: the import names every variant; the first stands for them (export use follows the others)
  for (const platform of PLATFORMS) for (const ext of TS_EXTS) if (files.has(`${stripped}.${platform}${ext}`)) return `${stripped}.${platform}${ext}`;
  return undefined;
}

/** Whether a file is code the rules check: in a parsed language, read, and the project's own (not vendored or generated). */
export function isCheckedCode(e: InventoryEntry): boolean {
  return PARSED_LANGUAGES.has(e.language) && e.role !== 'vendored' && e.role !== 'generated' && e.content !== undefined;
}

/** Whether a file is code whose facts are extracted. */
function isCode(e: InventoryEntry): boolean {
  return isCheckedCode(e);
}

/**
 * Whether a file is code the project builds with and does not maintain: copied in, or written by a tool.
 * Nothing is reported in it, but what it imports is used: a hook only a copied component calls is not
 * unused, nor is the package only a generated client imports. (Minified bundles are not read, nor is what Go
 * keeps in `vendor/`: the modules `go.mod` requires, copied, which use nothing of the project's.)
 */
function isBuiltWithNotOwned(e: InventoryEntry): boolean {
  return PARSED_LANGUAGES.has(e.language)
    && (e.role === 'vendored' || e.role === 'generated') && e.content !== undefined && !/\.min\.[cm]?js$|(^|\/)vendor\/.+\.go$/i.test(e.path);
}

/**
 * Files read between two turns given to the runtime. A parser's tree is
 * freed between turns only (`turn` in the core), so this bounds how many are
 * held at once: read without a turn, a project of ten thousand Python files
 * held more than 7 GB of them.
 */
const FILES_PER_TURN = 20;

/** What is read of code the project builds with and does not maintain: what it imports, and the routes a tool wrote, which the project answers. */
type RestFacts = Pick<FileFacts, 'imports' | 'endpoints' | 'routers' | 'goFiles'>;

/** The facts of the files a project builds with and does not maintain. One that cannot be parsed says nothing: it is not the project's to fix. */
async function factsOfTheRest(entries: readonly InventoryEntry[], cache: FactCache | undefined, readers: number | undefined): Promise<RestFacts> {
  const rest: RestFacts = { imports: [], endpoints: [], routers: [], goFiles: [] };
  // Not the project's code: where it cannot be read its uses stay unknown, which no rule reports, so the file is not named
  const reading = new Reading(forgetParses);
  for await (const { some, given } of inTurns(entries, cache, readers)) {
    for (const { e, facts } of reading.each(some, (files) => files.map((e) => ({ e, facts: factsOfFile(e, cache, given.get(e)) })))) {
      appendAll(rest.imports, facts.imports);
      if (e.role !== 'generated') continue;
      appendAll(rest.endpoints, facts.endpoints);
      appendAll(rest.routers, facts.routers);
      appendAll(rest.goFiles, facts.goFiles);
    }
  }
  return rest;
}

/** Roles of files that exercise or show the project rather than being it. */
const BESIDE_THE_PRODUCT: ReadonlySet<InventoryEntry['role']> = new Set(['test', 'fixture', 'example']);

/** Whether the calls a file makes are read: no rule follows a call from a test, and in a large project most calls are made in one. */
const isFollowed = (e: InventoryEntry): boolean => !BESIDE_THE_PRODUCT.has(e.role);

/** One file's facts: kept ones when its content has not changed since they were extracted, else those a reader gave, else read from it here (and kept). */
function factsOfFile(e: InventoryEntry, cache: FactCache | undefined, given?: FileGiven): FileFacts {
  const followed = isFollowed(e);
  const kept = cache?.get(e.path, e.content!, followed);
  if (kept) return kept;
  const facts = given ? fromKept(JSON.parse(Buffer.from(given.buffer, given.byteOffset, given.byteLength).toString('utf8')) as KeptFacts)
    : readCodeFile({ path: e.path, language: e.language, content: e.content! }, followed);
  cache?.set(e.path, e.content!, facts, followed);
  return facts;
}

/** How many turns ahead of the analysis its readers are asked. */
const TURNS_AHEAD = 3;

/**
 * The files a few at a time ({@link FILES_PER_TURN}), in their order, each few
 * with what readers beside the analysis gave of those that are not kept.
 */
async function* inTurns(entries: readonly InventoryEntry[], cache: FactCache | undefined, readers: number | undefined): AsyncGenerator<{ some: InventoryEntry[]; given: ReadonlyMap<InventoryEntry, FileGiven> }> {
  const turns = Array.from({ length: Math.ceil(entries.length / FILES_PER_TURN) }, (_, i) => entries.slice(i * FILES_PER_TURN, (i + 1) * FILES_PER_TURN));
  const isKept = (e: InventoryEntry): boolean => cache?.has(e.path, e.content!, isFollowed(e)) === true;
  const toRead = turns.map((some) => some.filter((e) => !isKept(e)));
  const beside = Readers.forReading(toRead.flat().reduce((bytes, e) => bytes + e.bytes, 0), readers);
  const asked: Array<Promise<ReadonlyMap<InventoryEntry, FileGiven>>> = [];
  const ask = async (files: readonly InventoryEntry[]): Promise<ReadonlyMap<InventoryEntry, FileGiven>> => {
    const given = await beside!.read(files.map((e) => ({ path: e.path, language: e.language, content: e.content!, bytes: e.bytes, followed: isFollowed(e) })));
    return new Map(files.map((e, i) => [e, given[i] ?? null]));
  };
  try {
    for (const [i, some] of turns.entries()) {
      if (i > 0) await turn();
      if (beside) while (asked.length < Math.min(turns.length, i + 1 + beside.count * TURNS_AHEAD)) asked.push(ask(toRead[asked.length]!));
      yield { some, given: (await asked[i]) ?? new Map() };
      asked[i] = Promise.resolve(new Map()); // what was taken is not held
    }
  } finally {
    await beside?.close();
  }
}

/** The facts of every code file, together; a file that cannot be parsed is named with why, and skipped. */
async function extractCode(codeEntries: readonly InventoryEntry[], cache: FactCache | undefined, reading: Reading, readers: number | undefined): Promise<FileFacts> {
  const all = noFacts();
  for await (const { some, given } of inTurns(codeEntries, cache, readers)) {
    const read = reading.each(some, (files) => files.map((e) => ({ e, facts: factsOfFile(e, cache, given.get(e)) })));
    for (const { e, facts } of read) {
      for (const key of Object.keys(all) as Array<keyof FileFacts>) {
        // What a project is built on is what its own code uses: a test's or a fixture's framework is not the project's
        if (key === 'frameworks') { if (!BESIDE_THE_PRODUCT.has(e.role)) facts.frameworks.forEach((f) => all.frameworks.add(f)); } else appendAll(all[key] as unknown[], facts[key] as unknown[]);
      }
    }
  }
  return all;
}

/** Suppressions written in the repository: comments in code and config, and the ignore file. */
async function readSuppressions(entries: readonly InventoryEntry[], reading: Reading): Promise<Pick<ProjectFacts, 'suppressions' | 'invalidSuppressions'>> {
  const { extractInlineSuppressions, parseIgnoreFile, IGNORE_FILE, SUPPRESSION_MARKER } = await import('./suppressions.js');
  const suppressions: ProjectFacts['suppressions'] = [];
  const invalidSuppressions: ProjectFacts['invalidSuppressions'] = [];
  for (const e of entries) {
    const content = e.content;
    if (content === undefined || e.role === 'vendored' || e.role === 'generated' || e.role === 'docs' || LOCKFILE.test(e.path)) continue;
    // Most files hold no such comment: only one that names the marker is read for them
    if (e.path !== IGNORE_FILE && !content.includes(SUPPRESSION_MARKER)) continue;
    const found = reading.file(e, () => (e.path === IGNORE_FILE ? parseIgnoreFile(content) : extractInlineSuppressions(e.path, content)), undefined);
    if (!found) continue;
    appendAll(suppressions, found.suppressions);
    appendAll(invalidSuppressions, found.invalid);
  }
  return { suppressions, invalidSuppressions };
}

/** Secrets in the text files that are not code (configs, env files, notebooks, …). */
async function secretsOutsideCode(entries: readonly InventoryEntry[], code: ReadonlySet<InventoryEntry>, reading: Reading): Promise<FileFacts['secrets']> {
  const { scanSecrets, scanWrittenCredentials } = await import('./extract/secrets.js');
  const scanned = entries.filter((e) => e.content !== undefined && !code.has(e) && e.role !== 'vendored' && e.role !== 'generated' && !/\.(lock|sum)$|lock\.(json|yaml)$/.test(e.path));
  return reading.each(scanned, (some) => some.flatMap((e) => [...scanSecrets(e.path, e.content!), ...scanWrittenCredentials(e.path, e.content!)]));
}

/**
 * The frameworks the npm manifests above a file declare (its package's, and
 * those of the directories around it up to the repository's own: a
 * workspace's root often holds what its applications are built with).
 * Undefined for a file with no manifest above it, and for one whose nearest
 * `package.json` is not read as a package of the project (a fixture's, an
 * example's): what it declares is then not known, which is not "nothing".
 */
function frameworksDeclaredAbove(packages: readonly PackageFact[], files: readonly string[]): (file: string) => ReadonlySet<string> | undefined {
  const declaredIn = new Map<string, Set<string>>();
  for (const p of packages) {
    if (p.ecosystem !== 'npm') continue;
    const declared = declaredIn.get(p.dir) ?? new Set<string>();
    for (const dep of [...Object.keys(p.dependencies), ...Object.keys(p.devDependencies)]) {
      const framework = frameworkOfPackage(dep);
      if (framework !== undefined) declared.add(framework);
    }
    declaredIn.set(p.dir, declared);
  }
  const notRead = new Set(files.filter((f) => f === 'package.json' || f.endsWith('/package.json')).map((f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '')).filter((dir) => !declaredIn.has(dir)));
  const above = new Map<string, ReadonlySet<string> | undefined>();
  const of = (dir: string): ReadonlySet<string> | undefined => {
    if (above.has(dir)) return above.get(dir);
    const own = declaredIn.get(dir);
    const around = notRead.has(dir) || dir === '' ? undefined : of(dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '');
    const all = notRead.has(dir) ? undefined : own && around ? new Set([...own, ...around]) : own ?? around;
    above.set(dir, all);
    return all;
  };
  return (file) => of(file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '');
}

/** What an import names, once every file is known: a file of the repository, a workspace package, or a package from outside. */
function resolveImports(
  imports: ImportFact[], entries: readonly InventoryEntry[], aliasMappings: ReturnType<typeof extractPathAliasMappings>, workspace: ReadonlyMap<string, PackageFact>,
): void {
  const filePaths = new Set(entries.map((e) => e.path));
  const fileLanguage = new Map(entries.map((e) => [e.path, e.language]));
  const languageOf = (file: string): Language => fileLanguage.get(file) ?? 'typescript';
  const python = new PythonModules(filePaths);
  const couldName = namesFor(aliasMappings);
  // One Python import can load several files (`from app import views, models`): each is an import of its own
  const more: ImportFact[] = [];
  const pythonImport = (imp: ImportFact): void => {
    if (imp.kind === 'builtin') return;
    const [first, ...rest] = pythonTargets(imp, python);
    if (first === undefined) {
      delete imp.resolved;
      return;
    }
    // A module of this repository, however the import names it: from the top of the project or from where the file is
    imp.kind = 'relative';
    delete imp.packageName;
    for (const { file, bindings } of rest) more.push({ ...imp, resolved: file, bindings });
    Object.assign(imp, { resolved: first.file, bindings: first.bindings });
  };
  const byPath = (imp: ImportFact): void => {
    const r = resolveRelative(imp, filePaths, languageOf(imp.file));
    if (r) imp.resolved = r;
    else delete imp.resolved;
  };
  const byName = (imp: ImportFact): void => {
    // A name the project defines (`@/lib/x`, `#app/x`, `$lib/x`) names a file of this repository: resolved, it is a relative import
    const specifier = withoutQuery(imp.specifier);
    const { paths, packages } = aliasTarget(couldName(specifier), imp.file, specifier);
    delete imp.leadsTo;
    const aliased = paths
      .map((target) => resolveRelative({ ...imp, resolved: target }, filePaths, languageOf(imp.file)))
      .find((r) => r !== undefined);
    if (aliased) {
      imp.kind = 'relative';
      imp.resolved = aliased;
      delete imp.packageName;
      return;
    }
    // A name of the project's own for a package (`#db` for `@shop/database`): an import of that package, however it is written
    const [named] = packages;
    if (named !== undefined) {
      imp.leadsTo = named;
      if (isRuntimeModule(named)) {
        imp.kind = 'builtin';
        delete imp.packageName;
      } else {
        imp.packageName = packageNameOf(named);
      }
    }
    const own = imp.packageName === undefined ? undefined : workspace.get(imp.packageName);
    if (own) {
      imp.kind = 'workspace';
      // A package of this repository is its files: the import names one of them, as an import by a path does
      const inside = (named ?? specifier).slice(imp.packageName!.length + 1);
      const file = own.entries?.[inside === '' ? '.' : `./${inside}`] ?? (inside === '' ? undefined : manifestSource(own.dir, inside, filePaths));
      if (file !== undefined && file !== imp.file) imp.resolved = file;
      else delete imp.resolved;
    }
  };
  for (const imp of imports) {
    const language = languageOf(imp.file);
    // A Go import names a directory: it is led to its files with what they declare (./extract/go-packages.ts)
    if (language === 'go') continue;
    if (language === 'python') pythonImport(imp);
    else if (imp.kind === 'relative') byPath(imp);
    else if (imp.kind === 'package') byName(imp);
  }
  appendAll(imports, more);
}

/**
 * The files of the repository a Python import loads, each with the names it
 * gives the importing file. `from pkg import a, b` loads the modules `pkg.a`
 * and `pkg.b` where they are modules; a name that is not one is taken from
 * the package itself, which is then what is loaded.
 */
function pythonTargets(imp: ImportFact, modules: PythonModules): Array<{ file: string; bindings: Record<string, string> }> {
  const module = imp.specifier;
  const locals = Object.entries(imp.bindings ?? {});
  const submodules = new Map<string, Record<string, string>>();
  const own: Record<string, string> = {};
  let fromThePackage = imp.names === undefined || imp.names.length === 0;
  for (const name of new Set(imp.names ?? [])) {
    const file = name === '*' ? undefined : modules.imported(`${module}${module.endsWith('.') ? '' : '.'}${name}`, imp.file);
    const named = locals.filter(([, exported]) => exported === name).map(([local]) => local);
    if (file) submodules.set(file, { ...submodules.get(file), ...Object.fromEntries(named.map((local) => [local, '*'])) });
    else {
      fromThePackage = true;
      for (const local of named) own[local] = name;
    }
  }
  const itself = fromThePackage ? modules.imported(module, imp.file) : undefined;
  return [...(itself ? [{ file: itself, bindings: imp.names === undefined ? { ...imp.bindings } : own }] : []), ...[...submodules].map(([file, bindings]) => ({ file, bindings }))]
    .filter(({ file }) => file !== imp.file);
}

/** A part of a path a framework hands its handler by name: `<name>`, `<slug:title>`. */
const PATH_PART = /<(?:([^:<>]+):)?(\w+)>/g;
/** Converters whose values are never text someone chose freely: a number, an identifier, letters and dashes. */
const PLAIN_PART = /^(int|float|uuid|slug|any)\b/;

/**
 * The parts of a route's path a handler is handed as parameters of the same
 * names (Flask, Django): request input, unless what the path takes there is
 * a number or a word.
 */
function handPathParts(all: FileFacts): void {
  const declared = new Map(all.symbols.map((s) => [s.qualifiedName, s]));
  for (const e of all.endpoints) {
    if ((e.framework !== 'flask' && e.framework !== 'django') || !e.handler) continue;
    const parameters = declared.get(e.handler)?.parameters ?? [];
    const at = [...e.path.matchAll(PATH_PART)].filter(([, converter, name]) => !PLAIN_PART.test(converter ?? '') && !plainInPattern(e.pattern, name!))
      .map(([, , name]) => parameters.findIndex((p) => p.name === name && !p.plain)).filter((i) => i >= 0);
    if (at.length > 0) e.inputParameters = [...new Set(at)];
  }
}

/** Whether a path's own pattern takes only plain characters for a part (`(?P<pk>\d+)`, `(?P<name>[\w-]+)`). */
function plainInPattern(pattern: string | undefined, name: string): boolean {
  const from = pattern?.indexOf(`(?P<${name}>`) ?? -1;
  if (from < 0) return false;
  const rest = pattern!.slice(from + name.length + 5);
  return /^(\\[dw]|\[(\\[dw]|[\w-])+\])([+*?]|\{[\d,]+\})?\)/.test(rest);
}

/** A `fetch` a file imports from the project is the project's own function, not the platform's: known once every import is resolved. */
function markOwnFetch(all: FileFacts): void {
  const own = new Set(all.imports.filter((i) => i.bindings?.['fetch'] !== undefined && (i.resolved !== undefined || i.kind === 'workspace')).map((i) => i.file));
  for (const o of all.outbound) if (o.api === 'fetch' && own.has(o.loc.file)) o.own = true;
}

/** An LLM call whose client lives in another file inherits the timeout setting when every client of that provider agrees. */
function inheritClientTimeouts(all: FileFacts): void {
  const clientTimeouts = new Map<LlmProvider, Set<Presence>>();
  for (const c of all.llmClients) clientTimeouts.set(c.provider, (clientTimeouts.get(c.provider) ?? new Set()).add(c.timeout));
  for (const call of all.llmCalls) {
    if (call.timeout !== 'unknown') continue;
    const set = clientTimeouts.get(call.provider);
    if (set && set.size === 1) call.timeout = [...set][0]!;
  }
}

/** The LLM providers the project uses: those it calls, and those it declares a package of. */
function aiProvidersOf(all: FileFacts, packages: ProjectFacts['packages']): LlmProvider[] {
  const providers = new Set<LlmProvider>([...all.llmCalls.map((c) => c.provider), ...all.llmClients.map((c) => c.provider)]);
  for (const p of packages) {
    for (const dep of Object.keys(p.dependencies)) {
      const provider = PROVIDER_PACKAGES[dep];
      if (provider) providers.add(provider);
    }
  }
  return [...providers].sort();
}

/** The frameworks the project uses: those its code shows, and those it declares. */
function frameworksOf(all: FileFacts, packages: ProjectFacts['packages']): string[] {
  const frameworks = new Set(all.frameworks);
  for (const p of packages) {
    for (const dep of Object.keys({ ...p.dependencies, ...p.devDependencies })) {
      const framework = frameworkOfPackage(dep);
      if (framework) frameworks.add(framework);
    }
  }
  return [...frameworks].sort();
}

/**
 * A module's first statement, past its comments, when it is one of React's
 * boundary directives (after `'use strict'` when the module starts with
 * that). Read with one place in the text that only moves forward: as a
 * pattern, thirty comments at the top of a file could be taken apart in
 * half a billion ways when no directive followed them.
 */
export function boundaryDirective(content: string): 'client' | 'server' | undefined {
  let at = content.charCodeAt(0) === 0xfeff ? 1 : 0;
  const pastComments = (): void => {
    for (;;) {
      while (at < content.length && /\s/.test(content[at]!)) at++;
      const closes = content.startsWith('//', at) ? '\n' : content.startsWith('/*', at) ? '*/' : undefined;
      if (closes === undefined) return;
      const end = content.indexOf(closes, at + 2);
      at = end < 0 ? content.length : end + closes.length;
    }
  };
  /** The directive written where the reading stands, if one is: a short text in quotes. */
  const directive = (): string | undefined => {
    const quote = content[at];
    if (quote !== '"' && quote !== "'") return undefined;
    const end = content.indexOf(quote, at + 1);
    if (end < 0 || end - at > 16) return undefined;
    const text = content.slice(at + 1, end);
    at = end + 1;
    return text;
  };
  pastComments();
  let first = directive();
  if (first === 'use strict') {
    if (content[at] === ';') at++;
    pastComments();
    first = directive();
  }
  return first === 'use client' ? 'client' : first === 'use server' ? 'server' : undefined;
}

/**
 * What a file says itself of where its code runs: the side of the server and
 * client boundary a TypeScript or JavaScript module declares, and the runs of
 * code a component holds with the side of each.
 */
function sideOf(language: Language, content: string | undefined, parsed: boolean): Pick<FileFact, 'boundary' | 'codeLines'> {
  if (content === undefined) return {};
  if (COMPONENT_LANGUAGES.has(language)) return parsed ? { codeLines: codeLines(language, content) } : {};
  const side = language === 'typescript' || language === 'javascript' ? boundaryDirective(content) : undefined;
  return side ? { boundary: side } : {};
}

/** Extract every fact for the project rooted at `root`. */
export async function extractFacts(rootPath: string, options: ExtractOptions = {}): Promise<ProjectFacts> {
  const started = Date.now();
  const root = resolve(rootPath);
  // Every reader of a file's content reads it through this: a file it cannot read is named, and the rest are read
  const reading = new Reading(forgetParses);
  const [entries, commit] = await Promise.all([inventory(root, reading), gitHead(root)]);
  const history = options.gitHistory === false ? undefined : await readHistory(
    root, new Set(entries.map((e) => e.path)), options.gitHistory, new Map(entries.flatMap((e) => (e.content !== undefined && isMaintained(e) ? [[e.path, e.content]] : []))),
  );

  const packages = extractPackages(entries, reading);
  const lockedPackages = reading.each(entries, extractLockedPackages);
  const rootPkg = packages.find((p) => p.dir === '' && p.ecosystem === 'npm') ?? packages.find((p) => p.dir === '');

  // Nearest manifest directory for each file.
  const manifestDirs = [...new Set(packages.map((p) => p.dir))].sort((a, b) => b.length - a.length);
  const packageDirOf = (path: string): string | undefined =>
    manifestDirs.find((d) => d === '' || path === d || path.startsWith(`${d}/`));
  const frameworksDeclaredFor = frameworksDeclaredAbove(packages, entries.map((e) => e.path));

  const codeEntries = entries.filter(isCode);
  const all = await extractCode(codeEntries, options.cache, reading, options.readers);
  // A file's code was read when its facts were extracted: the project's own, in a parsed language, and read to its end
  const notParsed = new Set(reading.notRead.map((e) => e.file));
  // Code nothing was read of, for its size or its encoding, is named with the files a reader failed on
  for (const { path, notRead } of entries) if (notRead) reading.notRead.push({ file: path, error: notRead });
  const rest = await factsOfTheRest(entries.filter(isBuiltWithNotOwned), options.cache, options.readers);
  appendAll(all.imports, rest.imports);
  const { suppressions, invalidSuppressions } = await readSuppressions(entries, reading);
  appendAll(all.secrets, (await secretsOutsideCode(entries, new Set(codeEntries), reading)));

  // ── Cross-file resolution ───────────────────────────────────────────────
  const workspace = new Map(packages.flatMap((p) => (p.name && p.ecosystem === 'npm' ? [[p.name, p] as const] : [])));
  const names = reading.each(entries, extractPathAliasMappings);
  resolveImports(all.imports, entries, names, workspace);
  // What a tool wrote for a Go package is among its names too
  new GoPackages([...all.goFiles, ...rest.goFiles], packages).join(all);
  markOwnFetch(all);
  inheritClientTimeouts(all);
  // Django names a route in one module and what answers it in another
  const pythonFiles = codeEntries.filter((e) => e.language === 'python');
  const django = djangoRoutes(all.urlLists, all.views, new Map(pythonFiles.map((e) => [e.path, e.content!])), new Set(pythonFiles.filter((e) => e.role === 'test').map((e) => e.path)));
  appendAll(all.endpoints, django.endpoints);
  const given = new GivenNames(all.imports, all.exports, [...all.objects, ...heldByTypes(all.symbols)], all.goFiles.map((f) => f.file), all.sameNames);
  // A class answers by its methods, wherever it is declared
  answerByClass(all, given);
  // Text kept in one file and put into a page, a shell or `eval` in another
  joinWrittenTexts(all, given);
  // What answers a route is read where it is written
  readHandlers(all, given);
  const inProduct = new Set(entries.filter((e) => e.role === 'source').map((e) => e.path));
  // What a request passes through before what answers it is put on the route, or anywhere above it
  joinPasses(all, given, (file) => inProduct.has(file));
  // Of a route in a file a tool wrote only its address is asked
  for (const e of rest.endpoints) {
    delete e.passes;
    delete e.mayHandOn;
  }
  // A router's routes are registered in one place, and given their address in another
  placeMounted(all, given, (file) => inProduct.has(file));
  placeMounted({ endpoints: rest.endpoints, routers: [...all.routers, ...rest.routers], mounts: all.mounts, addressTexts: all.addressTexts }, given, (file) => inProduct.has(file));
  handPathParts(all);
  appendAll(all.imports, django.loads);
  // A URL configuration whose routes were not all read is named with the files that were not read, and why
  appendAll(reading.notRead, django.unread);
  // Next.js, Nuxt, Astro and Remix name a route by its file's place, read from the package the file is in
  appendAll(all.endpoints, placedRoutes(all.routeModules, all.routeConfigs, all.imports, { files: entries.map((e) => e.path), packageDirOf, frameworksDeclaredFor }));
  // The routes past as many as a project is read to have are left out, and the file they start in is named
  const firstLeftOut = all.endpoints[MAX_ROUTES];
  if (firstLeftOut) {
    reading.notRead.push({ file: firstLeftOut.loc.file, error: `the project is read to have more than ${counted(MAX_ROUTES)} routes: those from this file on were not read` });
    all.endpoints.length = MAX_ROUTES;
  }

  const named = namedByPath(entries, all.imports, manifestDirs, reading);
  const scripts = shellScripts(entries);
  const parsed = new Set(codeEntries.filter((e) => !notParsed.has(e.path)).map((e) => e.path));
  const files: FileFact[] = entries.map(({ path, language, role, bytes, lines, hash, content }) => {
    const packageDir = packageDirOf(path);
    const namedBy = named.get(path);
    return {
      path, language, role, bytes, lines, hash, ...(parsed.has(path) ? { parsed: true as const } : {}),
      ...(packageDir !== undefined ? { packageDir } : {}), ...(namedBy !== undefined ? { namedBy } : {}), ...sideOf(language, content, parsed.has(path)),
    };
  });
  // What only describes the repository, each read file by file
  const docs = [...reading.each(entries, extractDocs), ...reading.each(entries, (some) => extractEnvReferences(some, new Set(all.envVars.filter((e) => !e.sets).map((e) => e.name))))];
  const declared = declaredNames(packages);
  const projectName = options.name ?? (rootPkg?.name || basename(root));
  const unreadSettings = extractUnreadSettings(entries, packages, {
    locked: lockedPackages,
    standing: (names) => reading.each(entries, (some) => namesStanding(some, names)),
    read: new Set(all.envVars.map((e) => e.name)),
    project: projectName,
  });
  const described = {
    docs,
    unreadSettings,
    ci: reading.each(entries, (some) => extractCi(some, rootPkg?.scripts ?? {})),
    containers: reading.each(entries, (some) => extractContainers(some, scripts)),
    migrations: reading.each(entries, extractMigrations),
    apiSpecs: reading.each(entries, extractApiSpecs),
    jsxRuntimes: reading.each(entries, extractJsxRuntimes),
    packagesNamed: [...reading.each(entries, (some) => extractPackagesNamed(some, declared)), ...packagesBehind(all.imports), ...all.packagesNamed.filter((p) => declared.has(p.name))],
    setByContainers: reading.each(entries, extractEnvironmentSetByContainers),
  };
  const languages: ProjectFacts['languages'] = {};
  for (const f of files) if (f.role === 'source' || f.role === 'test') languages[f.language] = (languages[f.language] ?? 0) + 1;

  return {
    root,
    name: projectName,
    ...(commit ? { commit } : {}),
    files,
    symbols: all.symbols,
    imports: all.imports,
    exports: all.exports,
    endpoints: all.endpoints,
    ...(rest.endpoints.length > 0 ? { generatedEndpoints: rest.endpoints } : {}),
    outbound: all.outbound,
    llmClients: all.llmClients,
    llmCalls: all.llmCalls,
    envVars: [...all.envVars, ...described.setByContainers],
    secrets: all.secrets,
    dangerous: all.dangerous,
    errorHandling: all.errorHandling,
    performance: all.performance,
    requestHooks: all.requestHooks,
    calls: all.calls,
    handedOn: all.handedOn,
    objects: all.objects,
    routers: all.routers,
    mounts: all.mounts,
    addressTexts: all.addressTexts,
    accessibility: all.accessibility,
    objectReconstructions: all.objectReconstructions,
    savedOver: all.savedOver,
    packages,
    lockedPackages,
    docs: described.docs,
    unreadSettings: described.unreadSettings,
    ci: described.ci,
    containers: described.containers,
    migrations: described.migrations,
    apiSpecs: described.apiSpecs,
    ...(history ? { history } : {}),
    suppressions,
    invalidSuppressions,
    pathAliases: aliasPrefixes(names),
    jsxRuntimes: described.jsxRuntimes,
    packagesNamed: described.packagesNamed,
    languages,
    frameworks: frameworksOf(all, packages),
    aiProviders: aiProvidersOf(all, packages),
    stats: {
      files: files.length,
      sourceFiles: files.filter((f) => f.role === 'source').length,
      testFiles: files.filter((f) => f.role === 'test').length,
      sourceLines: files.filter((f) => f.role === 'source').reduce((n, f) => n + f.lines, 0),
      parseErrors: reading.notRead,
      durationMs: Date.now() - started,
    },
  };
}

export type { InventoryEntry };
