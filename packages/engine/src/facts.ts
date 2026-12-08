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
  PackageFact,
  Presence,
  ProjectFacts,
} from '@recurrsive/core';
import { readHistory, type HistoryOptions } from './history.js';
import { gitHead, inventory, LOCKFILE } from './inventory.js';
import type { InventoryEntry } from './inventory.js';
import { extractTypeScript } from './extract/typescript.js';
import type { TsFileFacts } from './extract/typescript.js';
import { extractPython } from './extract/python.js';
import { aliasTarget, extractApiSpecs, extractPathAliasMappings, extractPathAliases, extractCi, extractContainers, extractDocs, extractMigrations, extractPackages } from './extract/project.js';

/** Package names that imply an LLM provider when declared as dependencies. */
const PROVIDER_PACKAGES: Record<string, LlmProvider> = {
  openai: 'openai', '@anthropic-ai/sdk': 'anthropic', anthropic: 'anthropic', '@google/generative-ai': 'google',
  '@google/genai': 'google', 'google-generativeai': 'google', 'google-genai': 'google', '@mistralai/mistralai': 'mistral',
  mistralai: 'mistral', 'cohere-ai': 'cohere', cohere: 'cohere', 'groq-sdk': 'groq', groq: 'groq',
  '@aws-sdk/client-bedrock-runtime': 'bedrock', ollama: 'ollama', ai: 'vercel_ai', langchain: 'langchain',
  '@langchain/core': 'langchain', llamaindex: 'llamaindex', 'llama-index': 'llamaindex',
};

const TS_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];

export interface ExtractOptions {
  /** Project name; defaults to the root package name or directory name. */
  name?: string;
  /** Only extract these repository-relative paths' code facts (incremental runs). */
  onlyFiles?: Set<string>;
  /** The git history window to read; `false` reads none. */
  gitHistory?: HistoryOptions | false;
}

function emptyFileFacts(): TsFileFacts {
  return {
    symbols: [], imports: [], exports: [], endpoints: [], outbound: [], llmClients: [], llmCalls: [], envVars: [], secrets: [],
    dangerous: [], errorHandling: [], performance: [], accessibility: [], frameworks: new Set(),
  };
}

function resolveRelative(imp: ImportFact, files: Set<string>, language: Language): string | undefined {
  const base = imp.resolved;
  if (!base) return undefined;
  if (language === 'python') {
    for (const c of [`${base}.py`, `${base}/__init__.py`, base]) if (files.has(c)) return c;
    return undefined;
  }
  if (files.has(base)) return base;
  // NodeNext ESM: `./x.js` refers to `./x.ts`
  const stripped = base.replace(/\.(m|c)?jsx?$/, '');
  for (const ext of TS_EXTS) if (files.has(`${stripped}${ext}`)) return `${stripped}${ext}`;
  for (const ext of TS_EXTS) if (files.has(`${base}/index${ext}`)) return `${base}/index${ext}`;
  return undefined;
}

/** Extract every fact for the project rooted at `root`. */
export async function extractFacts(rootPath: string, options: ExtractOptions = {}): Promise<ProjectFacts> {
  const started = Date.now();
  const root = resolve(rootPath);
  const [entries, commit] = await Promise.all([inventory(root), gitHead(root)]);
  const history = options.gitHistory === false ? undefined : await readHistory(root, new Set(entries.map((e) => e.path)), options.gitHistory);

  const packages = extractPackages(entries);
  const rootPkg = packages.find((p) => p.dir === '' && p.ecosystem === 'npm') ?? packages.find((p) => p.dir === '');
  const docs = extractDocs(entries);
  const ci = extractCi(entries, rootPkg?.scripts ?? {});
  const containers = extractContainers(entries);
  const migrations = extractMigrations(entries);
  const apiSpecs = extractApiSpecs(entries);
  const aliasMappings = extractPathAliasMappings(entries);
  const pathAliases = extractPathAliases(entries);

  // Nearest manifest directory for each file.
  const manifestDirs = [...new Set(packages.map((p) => p.dir))].sort((a, b) => b.length - a.length);
  const packageDirOf = (path: string): string | undefined =>
    manifestDirs.find((d) => d === '' || path === d || path.startsWith(`${d}/`));

  const all = emptyFileFacts();
  const parseErrors: ProjectFacts['stats']['parseErrors'] = [];
  const codeEntries = entries.filter(
    (e) => (e.language === 'typescript' || e.language === 'javascript' || e.language === 'python')
      && e.role !== 'vendored' && e.role !== 'generated' && e.content !== undefined
      && (!options.onlyFiles || options.onlyFiles.has(e.path)),
  );
  const fileLanguage = new Map(entries.map((e) => [e.path, e.language]));
  for (const e of codeEntries) {
    try {
      const facts = e.language === 'python' ? extractPython(e.path, e.content!) : extractTypeScript(e.path, e.content!);
      for (const key of Object.keys(all) as Array<keyof TsFileFacts>) {
        if (key === 'frameworks') facts.frameworks.forEach((f) => all.frameworks.add(f));
        else (all[key] as unknown[]).push(...(facts[key] as unknown[]));
      }
    } catch (err) {
      parseErrors.push({ file: e.path, error: err instanceof Error ? err.message : String(err) });
    }
  }
  // Suppressions written in the repository: comments in code and config, and .recurrsiveignore
  const { extractInlineSuppressions, parseIgnoreFile, IGNORE_FILE } = await import('./suppressions.js');
  const suppressions: ProjectFacts['suppressions'] = [];
  const invalidSuppressions: ProjectFacts['invalidSuppressions'] = [];
  for (const e of entries) {
    if (e.content === undefined || e.role === 'vendored' || e.role === 'generated' || e.role === 'docs' || LOCKFILE.test(e.path)) continue;
    const found = e.path === IGNORE_FILE ? parseIgnoreFile(e.content) : extractInlineSuppressions(e.path, e.content);
    suppressions.push(...found.suppressions);
    invalidSuppressions.push(...found.invalid);
  }

  // Secrets in non-code text files (configs, env files, notebooks, …).
  const { scanSecrets } = await import('./extract/secrets.js');
  for (const e of entries) {
    if (e.content === undefined || codeEntries.includes(e) || e.role === 'vendored' || e.role === 'generated') continue;
    if (/\.(lock|sum)$|lock\.(json|yaml)$/.test(e.path)) continue;
    all.secrets.push(...scanSecrets(e.path, e.content));
  }

  // ── Cross-file resolution ───────────────────────────────────────────────
  const filePaths = new Set(entries.map((e) => e.path));
  const workspaceNames = new Set(packages.filter((p) => p.name && p.ecosystem === 'npm').map((p) => p.name!));
  for (const imp of all.imports) {
    if (imp.kind === 'relative') {
      const r = resolveRelative(imp, filePaths, fileLanguage.get(imp.file) ?? 'typescript');
      if (r) imp.resolved = r;
      else delete imp.resolved;
    } else if (imp.kind === 'package') {
      // A tsconfig path alias (`@/lib/x`) names a file of this repository: resolved, it is a relative import
      const aliased = aliasTarget(aliasMappings, imp.file, imp.specifier)
        .map((target) => resolveRelative({ ...imp, resolved: target }, filePaths, fileLanguage.get(imp.file) ?? 'typescript'))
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

  // An LLM call whose client lives in another file inherits the timeout
  // setting when every client of that provider agrees.
  const clientTimeouts = new Map<LlmProvider, Set<Presence>>();
  for (const c of all.llmClients) clientTimeouts.set(c.provider, (clientTimeouts.get(c.provider) ?? new Set()).add(c.timeout));
  for (const call of all.llmCalls) {
    if (call.timeout !== 'unknown') continue;
    const set = clientTimeouts.get(call.provider);
    if (set && set.size === 1) call.timeout = [...set][0]!;
  }

  const aiProviders = new Set<LlmProvider>([...all.llmCalls.map((c) => c.provider), ...all.llmClients.map((c) => c.provider)]);
  for (const p of packages) {
    for (const dep of Object.keys(p.dependencies)) {
      const prov = PROVIDER_PACKAGES[dep];
      if (prov) aiProviders.add(prov);
    }
  }

  const files: FileFact[] = entries.map(({ path, language, role, bytes, lines, hash }) => {
    const packageDir = packageDirOf(path);
    return { path, language, role, bytes, lines, hash, ...(packageDir !== undefined ? { packageDir } : {}) };
  });
  const languages: ProjectFacts['languages'] = {};
  for (const f of files) if (f.role === 'source' || f.role === 'test') languages[f.language] = (languages[f.language] ?? 0) + 1;

  const frameworks = new Set(all.frameworks);
  for (const p of packages) {
    for (const dep of Object.keys({ ...p.dependencies, ...p.devDependencies })) {
      if (['next', 'react', 'vue', 'svelte', '@angular/core', 'fastify', 'express', 'hono', 'koa', '@nestjs/core', 'django', 'flask', 'fastapi', 'astro', 'remix', '@remix-run/node', 'nuxt'].includes(dep)) frameworks.add(dep.replace('@nestjs/core', 'nestjs').replace('@angular/core', 'angular'));
    }
  }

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
    envVars: all.envVars,
    secrets: all.secrets,
    dangerous: all.dangerous,
    errorHandling: all.errorHandling,
    performance: all.performance,
    accessibility: all.accessibility,
    packages,
    docs,
    ci,
    containers,
    migrations,
    apiSpecs,
    ...(history ? { history } : {}),
    suppressions,
    invalidSuppressions,
    pathAliases,
    languages,
    frameworks: [...frameworks].sort(),
    aiProviders: [...aiProviders].sort(),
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

/** Index helpers used by analyzers. */
export function fileRoleIndex(facts: ProjectFacts): Map<string, FileFact> {
  return new Map(facts.files.map((f) => [f.path, f]));
}

export function packageFor(facts: ProjectFacts, file: string): PackageFact | undefined {
  const f = facts.files.find((x) => x.path === file);
  return f?.packageDir !== undefined ? facts.packages.find((p) => p.dir === f.packageDir && p.ecosystem !== 'go') : undefined;
}

export type { InventoryEntry };
