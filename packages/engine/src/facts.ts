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
} from '@recurrsive/core';
import { turn, appendAll } from '@recurrsive/core';
import { readHistory, type HistoryOptions } from './history.js';
import { gitHead, inventory, LOCKFILE, PARSED_LANGUAGES } from './inventory.js';
import { frameworkOfPackage } from './extract/frameworks.js';
import type { InventoryEntry } from './inventory.js';
import { namedByPath } from './extract/named-paths.js';
import { extractTypeScript } from './extract/typescript.js';
import type { TsFileFacts } from './extract/typescript.js';
import type { FactCache } from './fact-cache.js';
import { extractPython } from './extract/python.js';
import { djangoRoutes } from './extract/django.js';
import { placedRoutes } from './extract/placed-routes.js';
import { PythonModules } from './extract/python-modules.js';
import { aliasTarget, extractApiSpecs, extractPathAliasMappings, extractPathAliases, extractCi, extractContainers, extractDocs, extractEnvReferences, extractEnvironmentSetByContainers, extractJsxRuntimes, extractLockedPackages, extractMigrations, extractPackages } from './extract/project.js';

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
}

function emptyFileFacts(): TsFileFacts {
  return {
    symbols: [], imports: [], exports: [], endpoints: [], outbound: [], llmClients: [], llmCalls: [], envVars: [], secrets: [],
    dangerous: [], errorHandling: [], performance: [], requestHooks: [], calls: [], accessibility: [], objectReconstructions: [], urlLists: [], views: [], routeModules: [], routeConfigs: [], frameworks: new Set(),
  };
}

/** A specifier without what a bundler is asked of the module after `?` (`./worker?worker`, `$lib/logo.svg?url`): the file is the same. */
function withoutQuery(specifier: string): string {
  const at = specifier.indexOf('?');
  return at < 0 ? specifier : specifier.slice(0, at);
}

function resolveRelative(imp: ImportFact, files: Set<string>, language: Language): string | undefined {
  if (!imp.resolved) return undefined;
  const base = language === 'python' ? imp.resolved : withoutQuery(imp.resolved);
  if (language === 'python') {
    for (const c of [`${base}.py`, `${base}/__init__.py`, base]) if (files.has(c)) return c;
    return undefined;
  }
  if (files.has(base)) return base;
  // NodeNext ESM: `./x.js` refers to `./x.ts`
  const stripped = base.replace(/\.(m|c)?jsx?$/, '');
  for (const ext of TS_EXTS) if (files.has(`${stripped}${ext}`)) return `${stripped}${ext}`;
  for (const ext of TS_EXTS) if (files.has(`${base}/index${ext}`)) return `${base}/index${ext}`;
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
 * unused, nor is the package only a generated client imports. (Minified bundles are not read.)
 */
function isBuiltWithNotOwned(e: InventoryEntry): boolean {
  return PARSED_LANGUAGES.has(e.language)
    && (e.role === 'vendored' || e.role === 'generated') && e.content !== undefined && !/\.min\.[cm]?js$/i.test(e.path);
}

/**
 * Files read between two turns given to the runtime. A parser's tree is
 * freed between turns only (`turn` in the core), so this bounds how many are
 * held at once: read without a turn, a project of ten thousand Python files
 * held more than 7 GB of them.
 */
const FILES_PER_TURN = 20;

/** What the files a project builds with and does not maintain import. One that cannot be parsed says nothing: it is not the project's to fix. */
async function importsOfTheRest(entries: readonly InventoryEntry[], cache: FactCache | undefined): Promise<TsFileFacts['imports']> {
  const imports: TsFileFacts['imports'] = [];
  for (const [at, e] of entries.entries()) {
    if (at % FILES_PER_TURN === FILES_PER_TURN - 1) await turn();
    try {
      appendAll(imports, factsOfFile(e, cache).imports);
    } catch {
      // not the project's code: its uses stay unknown, which no rule reports
    }
  }
  return imports;
}

/** One file's facts: kept ones when its content has not changed since they were extracted, else read from it (and kept). */
function factsOfFile(e: InventoryEntry, cache: FactCache | undefined): TsFileFacts {
  const kept = cache?.get(e.path, e.content!);
  if (kept) return kept;
  const facts = e.language === 'python' ? extractPython(e.path, e.content!) : extractTypeScript(e.path, e.content!);
  cache?.set(e.path, e.content!, facts);
  return facts;
}

/** Roles of files that exercise or show the project rather than being it. */
const BESIDE_THE_PRODUCT: ReadonlySet<InventoryEntry['role']> = new Set(['test', 'fixture', 'example']);

/** The facts of every code file, together; a file that cannot be parsed is named with why, and skipped. */
async function extractCode(codeEntries: readonly InventoryEntry[], cache: FactCache | undefined): Promise<{ all: TsFileFacts; parseErrors: ProjectFacts['stats']['parseErrors'] }> {
  const all = emptyFileFacts();
  const parseErrors: ProjectFacts['stats']['parseErrors'] = [];
  for (const [at, e] of codeEntries.entries()) {
    if (at % FILES_PER_TURN === FILES_PER_TURN - 1) await turn();
    try {
      const facts = factsOfFile(e, cache);
      for (const key of Object.keys(all) as Array<keyof TsFileFacts>) {
        // What a project is built on is what its own code uses: a test's or a fixture's framework is not the project's
        if (key === 'frameworks') { if (!BESIDE_THE_PRODUCT.has(e.role)) facts.frameworks.forEach((f) => all.frameworks.add(f)); } else appendAll(all[key] as unknown[], facts[key] as unknown[]);
      }
    } catch (err) {
      parseErrors.push({ file: e.path, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { all, parseErrors };
}

/** Suppressions written in the repository: comments in code and config, and .recurrsiveignore. */
async function readSuppressions(entries: readonly InventoryEntry[]): Promise<Pick<ProjectFacts, 'suppressions' | 'invalidSuppressions'>> {
  const { extractInlineSuppressions, parseIgnoreFile, IGNORE_FILE } = await import('./suppressions.js');
  const suppressions: ProjectFacts['suppressions'] = [];
  const invalidSuppressions: ProjectFacts['invalidSuppressions'] = [];
  for (const e of entries) {
    if (e.content === undefined || e.role === 'vendored' || e.role === 'generated' || e.role === 'docs' || LOCKFILE.test(e.path)) continue;
    const found = e.path === IGNORE_FILE ? parseIgnoreFile(e.content) : extractInlineSuppressions(e.path, e.content);
    appendAll(suppressions, found.suppressions);
    appendAll(invalidSuppressions, found.invalid);
  }
  return { suppressions, invalidSuppressions };
}

/** Secrets in the text files that are not code (configs, env files, notebooks, …). */
async function secretsOutsideCode(entries: readonly InventoryEntry[], code: ReadonlySet<InventoryEntry>): Promise<TsFileFacts['secrets']> {
  const { scanSecrets } = await import('./extract/secrets.js');
  const secrets: TsFileFacts['secrets'] = [];
  for (const e of entries) {
    if (e.content === undefined || code.has(e) || e.role === 'vendored' || e.role === 'generated') continue;
    if (/\.(lock|sum)$|lock\.(json|yaml)$/.test(e.path)) continue;
    appendAll(secrets, scanSecrets(e.path, e.content));
  }
  return secrets;
}

/** What an import names, once every file is known: a file of the repository, a workspace package, or a package from outside. */
function resolveImports(
  imports: ImportFact[], entries: readonly InventoryEntry[], aliasMappings: ReturnType<typeof extractPathAliasMappings>, workspaceNames: ReadonlySet<string>,
): void {
  const filePaths = new Set(entries.map((e) => e.path));
  const fileLanguage = new Map(entries.map((e) => [e.path, e.language]));
  const languageOf = (file: string): Language => fileLanguage.get(file) ?? 'typescript';
  const python = new PythonModules(filePaths);
  // One Python import can load several files (`from app import views, models`): each is an import of its own
  const more: ImportFact[] = [];
  for (const imp of imports) {
    if (languageOf(imp.file) === 'python') {
      if (imp.kind === 'builtin') continue;
      const [first, ...rest] = pythonTargets(imp, python);
      if (first === undefined) {
        delete imp.resolved;
        continue;
      }
      // A module of this repository, however the import names it: from the top of the project or from where the file is
      imp.kind = 'relative';
      imp.resolved = first;
      delete imp.packageName;
      for (const target of rest) more.push({ ...imp, resolved: target });
    } else if (imp.kind === 'relative') {
      const r = resolveRelative(imp, filePaths, languageOf(imp.file));
      if (r) imp.resolved = r;
      else delete imp.resolved;
    } else if (imp.kind === 'package') {
      // A name the project defines (`@/lib/x`, `#app/x`, `$lib/x`) names a file of this repository: resolved, it is a relative import
      const aliased = aliasTarget(aliasMappings, imp.file, withoutQuery(imp.specifier))
        .map((target) => resolveRelative({ ...imp, resolved: target }, filePaths, languageOf(imp.file)))
        .find((r) => r !== undefined);
      if (aliased) {
        imp.kind = 'relative';
        imp.resolved = aliased;
        delete imp.packageName;
      } else if (imp.packageName && workspaceNames.has(imp.packageName)) {
        imp.kind = 'workspace';
      }
    }
  }
  appendAll(imports, more);
}

/**
 * The files of the repository a Python import loads. `from pkg import a, b`
 * loads the modules `pkg.a` and `pkg.b` where they are modules; a name that
 * is not one is taken from the package itself, which is then what is loaded.
 */
function pythonTargets(imp: ImportFact, modules: PythonModules): string[] {
  const module = imp.specifier;
  const targets = new Set<string>();
  let fromThePackage = imp.names === undefined || imp.names.length === 0;
  for (const name of imp.names ?? []) {
    const submodule = name === '*' ? undefined : modules.imported(`${module}${module.endsWith('.') ? '' : '.'}${name}`, imp.file);
    if (submodule) targets.add(submodule);
    else fromThePackage = true;
  }
  const itself = fromThePackage ? modules.imported(module, imp.file) : undefined;
  return [...(itself ? [itself] : []), ...targets].filter((target) => target !== imp.file);
}

/** An LLM call whose client lives in another file inherits the timeout setting when every client of that provider agrees. */
function inheritClientTimeouts(all: TsFileFacts): void {
  const clientTimeouts = new Map<LlmProvider, Set<Presence>>();
  for (const c of all.llmClients) clientTimeouts.set(c.provider, (clientTimeouts.get(c.provider) ?? new Set()).add(c.timeout));
  for (const call of all.llmCalls) {
    if (call.timeout !== 'unknown') continue;
    const set = clientTimeouts.get(call.provider);
    if (set && set.size === 1) call.timeout = [...set][0]!;
  }
}

/** The LLM providers the project uses: those it calls, and those it declares a package of. */
function aiProvidersOf(all: TsFileFacts, packages: ProjectFacts['packages']): LlmProvider[] {
  const providers = new Set<LlmProvider>([...all.llmCalls.map((c) => c.provider), ...all.llmClients.map((c) => c.provider)]);
  for (const p of packages) {
    for (const dep of Object.keys(p.dependencies)) {
      const provider = PROVIDER_PACKAGES[dep];
      if (provider) providers.add(provider);
    }
  }
  return [...providers].sort();
}

/** Packages that say which framework a project is built on, under the name the facts give it. */
/** The frameworks the project uses: those its code shows, and those it declares. */
function frameworksOf(all: TsFileFacts, packages: ProjectFacts['packages']): string[] {
  const frameworks = new Set(all.frameworks);
  for (const p of packages) {
    for (const dep of Object.keys({ ...p.dependencies, ...p.devDependencies })) {
      const framework = frameworkOfPackage(dep);
      if (framework) frameworks.add(framework);
    }
  }
  return [...frameworks].sort();
}

/** A module's first statement, past its comments, when it is one of React's boundary directives. */
const BOUNDARY_DIRECTIVE = /^\uFEFF?(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*(?:(["'])use strict\1;?\s*)?(["'])use (client|server)\2/;

/** The side of the server and client boundary a TypeScript or JavaScript module declares. */
function boundaryOf(language: Language, content: string | undefined): { boundary?: 'client' | 'server' } {
  const side = (language === 'typescript' || language === 'javascript') && content !== undefined ? BOUNDARY_DIRECTIVE.exec(content)?.[3] : undefined;
  return side ? { boundary: side as 'client' | 'server' } : {};
}

/** Extract every fact for the project rooted at `root`. */
export async function extractFacts(rootPath: string, options: ExtractOptions = {}): Promise<ProjectFacts> {
  const started = Date.now();
  const root = resolve(rootPath);
  const [entries, commit] = await Promise.all([inventory(root), gitHead(root)]);
  const history = options.gitHistory === false ? undefined : await readHistory(root, new Set(entries.map((e) => e.path)), options.gitHistory);

  const packages = extractPackages(entries);
  const lockedPackages = extractLockedPackages(entries);
  const rootPkg = packages.find((p) => p.dir === '' && p.ecosystem === 'npm') ?? packages.find((p) => p.dir === '');

  // Nearest manifest directory for each file.
  const manifestDirs = [...new Set(packages.map((p) => p.dir))].sort((a, b) => b.length - a.length);
  const packageDirOf = (path: string): string | undefined =>
    manifestDirs.find((d) => d === '' || path === d || path.startsWith(`${d}/`));

  const codeEntries = entries.filter(isCode);
  const { all, parseErrors } = await extractCode(codeEntries, options.cache);
  appendAll(all.imports, (await importsOfTheRest(entries.filter(isBuiltWithNotOwned), options.cache)));
  const { suppressions, invalidSuppressions } = await readSuppressions(entries);
  appendAll(all.secrets, (await secretsOutsideCode(entries, new Set(codeEntries))));

  // ── Cross-file resolution ───────────────────────────────────────────────
  const workspaceNames = new Set(packages.filter((p) => p.name && p.ecosystem === 'npm').map((p) => p.name!));
  resolveImports(all.imports, entries, extractPathAliasMappings(entries), workspaceNames);
  inheritClientTimeouts(all);
  // Django names a route in one module and what answers it in another
  const pythonFiles = codeEntries.filter((e) => e.language === 'python');
  const django = djangoRoutes(all.urlLists, all.views, new Map(pythonFiles.map((e) => [e.path, e.content!])), new Set(pythonFiles.filter((e) => e.role === 'test').map((e) => e.path)));
  appendAll(all.endpoints, django.endpoints);
  appendAll(all.imports, django.loads);
  // A URL configuration whose routes were not all read is named with the files that were not read, and why
  appendAll(parseErrors, django.unread);
  // Next.js, Nuxt, Astro and Remix name a route by its file's place, read from the package the file is in
  appendAll(all.endpoints, placedRoutes(all.routeModules, all.routeConfigs, all.imports, { files: entries.map((e) => e.path), packageDirOf }));

  const named = namedByPath(entries, all.imports, manifestDirs);
  // A file's code was read when its facts were extracted: the project's own, in a parsed language, and parsed without an error
  const notParsed = new Set(parseErrors.map((e) => e.file));
  const parsed = new Set(codeEntries.filter((e) => !notParsed.has(e.path)).map((e) => e.path));
  const files: FileFact[] = entries.map(({ path, language, role, bytes, lines, hash, content }) => {
    const packageDir = packageDirOf(path);
    const namedBy = named.get(path);
    return {
      path, language, role, bytes, lines, hash, ...(parsed.has(path) ? { parsed: true as const } : {}),
      ...(packageDir !== undefined ? { packageDir } : {}), ...(namedBy !== undefined ? { namedBy } : {}), ...boundaryOf(language, content),
    };
  });
  const languages: ProjectFacts['languages'] = {};
  for (const f of files) if (f.role === 'source' || f.role === 'test') languages[f.language] = (languages[f.language] ?? 0) + 1;

  return {
    root,
    name: options.name ?? (rootPkg?.name || basename(root)),
    ...(commit ? { commit } : {}),
    files,
    symbols: all.symbols,
    imports: all.imports,
    exports: all.exports,
    endpoints: all.endpoints,
    outbound: all.outbound,
    llmClients: all.llmClients,
    llmCalls: all.llmCalls,
    envVars: [...all.envVars, ...extractEnvironmentSetByContainers(entries)],
    secrets: all.secrets,
    dangerous: all.dangerous,
    errorHandling: all.errorHandling,
    performance: all.performance,
    requestHooks: all.requestHooks,
    calls: all.calls,
    accessibility: all.accessibility,
    objectReconstructions: all.objectReconstructions,
    packages,
    lockedPackages,
    docs: [...extractDocs(entries), ...extractEnvReferences(entries, new Set(all.envVars.filter((e) => !e.sets).map((e) => e.name)))],
    ci: extractCi(entries, rootPkg?.scripts ?? {}),
    containers: extractContainers(entries),
    migrations: extractMigrations(entries),
    apiSpecs: extractApiSpecs(entries),
    ...(history ? { history } : {}),
    suppressions,
    invalidSuppressions,
    pathAliases: extractPathAliases(entries),
    jsxRuntimes: extractJsxRuntimes(entries),
    languages,
    frameworks: frameworksOf(all, packages),
    aiProviders: aiProvidersOf(all, packages),
    stats: {
      files: files.length,
      sourceFiles: files.filter((f) => f.role === 'source').length,
      testFiles: files.filter((f) => f.role === 'test').length,
      sourceLines: files.filter((f) => f.role === 'source').reduce((n, f) => n + f.lines, 0),
      parseErrors,
      durationMs: Date.now() - started,
    },
  };
}

export type { InventoryEntry };
