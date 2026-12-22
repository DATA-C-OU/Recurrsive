/**
 * Who uses what a module exports (TypeScript and JavaScript): each import
 * followed to the module it names and, through `export … from`, to the
 * module whose own code declares the name. A workspace package's name leads
 * to the source file its manifest exposes.
 */

import type { ExportFact, ExportKind, ImportFact, PackageFact, ProjectFacts } from '@recurrsive/core';
import { addUnder, appendAll } from '@recurrsive/core';

/** Who an export is used by. */
export interface ExportUsers {
  /** Product code (anything that is not a test) imports it, here or through a re-export. */
  product: boolean;
  /** Test files that import it. */
  tests: Set<string>;
}

/** Files a framework loads by where they are and reads by the names they export: nothing imports them, and their exports are in use. */
const LOADED_BY_CONVENTION = new RegExp([
  // Next.js: the app router's files, the pages router, and the files at the root of the source
  String.raw`(^|/)app/(.*/)?(page|layout|route|loading|error|global-error|not-found|template|default|sitemap|robots|manifest|opengraph-image|twitter-image|icon|apple-icon)\.[cm]?[jt]sx?$`,
  String.raw`(^|/)pages/`,
  String.raw`(^|/)(middleware|proxy|instrumentation|instrumentation-client|mdx-components)\.[cm]?[jt]sx?$`,
  // Remix, SvelteKit, Nuxt, Astro, SolidStart: route files
  String.raw`(^|/)routes/`,
  String.raw`(^|/)\+(page|layout|server|error)(\.server)?\.[jt]s$`,
  // Serverless functions, database migrations and seeds, Storybook
  String.raw`(^|/)(api|functions|netlify|migrations|seeds|seeders)/`,
  String.raw`\.stories\.[cm]?[jt]sx?$`,
  // Tool configuration and type declarations
  String.raw`\.config\.[cm]?[jt]s$`,
  String.raw`\.d\.[cm]?ts$`,
].join('|'));

/** A TypeScript or JavaScript file that can be imported (a declaration file declares, and is not one). */
const SCRIPT_FILE = /(?<!\.d)\.[cm]?[jt]sx?$/;

/** Files that import TypeScript and JavaScript modules and whose imports are not read: one of them may be the only user of an export. */
const IMPORTS_NOT_READ = /\.(mdx|marko)$/;

/** Tools that import names into a project's code with no import written there: an export that no import names may be in use. */
const IMPORTS_BY_ITSELF: ReadonlySet<string> = new Set(['nuxt', 'unplugin-auto-import']);

/**
 * What a framework loads by its place in the package that depends on it,
 * whatever imports it: the directories in which a router makes every file a
 * route, and the files it starts from, each without its extension. Only in
 * a package that declares the dependency: `src/app.tsx` is SolidStart's
 * root there, and any other project's own file.
 */
const LOADED_BY_PLACE: ReadonlyArray<{ dependency: string; directories?: readonly string[]; files?: readonly string[] }> = [
  { dependency: 'expo-router', directories: ['app', 'src/app'] },
  // The root route, the list of routes, and what starts the application in the browser and on the server
  { dependency: '@react-router/dev', files: ['app/root', 'app/routes', 'app/entry.client', 'app/entry.server'] },
  { dependency: '@remix-run/dev', files: ['app/root', 'app/routes', 'app/entry.client', 'app/entry.server'] },
  { dependency: '@solidjs/start', files: ['src/app', 'src/entry-client', 'src/entry-server', 'src/middleware'] },
  // Beside their routes: the hooks, the parameter matchers and the service worker; the actions and the content collections
  { dependency: '@sveltejs/kit', directories: ['src/params'], files: ['src/hooks', 'src/hooks.server', 'src/hooks.client', 'src/service-worker', 'src/service-worker/index'] },
  { dependency: 'astro', directories: ['src/actions'], files: ['src/content/config', 'src/middleware/index'] },
];

/**
 * The variants of one module a platform chooses among (React Native's
 * resolution: `./player` is `player.web.tsx` in a browser, `player.native.tsx`
 * on a phone, `player.ios.tsx`, `player.android.tsx`). Whoever imports the
 * module imports all of them. The key is the path without the platform and
 * the extension.
 */
const PLATFORM_VARIANT = /\.(web|native|ios|android)(?=\.[cm]?[jt]sx?$)/;
const moduleKey = (file: string): string => file.replace(PLATFORM_VARIANT, '').replace(/\.[cm]?[jt]sx?$/, '');

export class ExportUse {
  private readonly own = new Map<string, Map<string, ExportFact>>();
  /** A module's exports by the local name behind each: one thing exported under several names is found without reading every export of the module. */
  private readonly ownByLocal = new Map<string, Map<string, ExportFact[]>>();
  /** What each module passes on from another: the name it has here (`*` for all), the module it comes from, the name it has there. */
  private readonly passed = new Map<string, Array<{ as: string; from: string; name: string }>>();
  private readonly users = new Map<string, ExportUsers>();
  private readonly importedByProduct = new Set<string>();
  /** Test files that import each module. */
  private readonly importedByTests = new Map<string, Set<string>>();
  /** Modules that only pass on what others export, or do so beside their own exports. */
  private readonly passesOn = new Set<string>();
  /** Files a manifest exposes or runs, in any package: published or not, they are where something starts. */
  private readonly entries = new Set<string>();
  /** Files something names by its path (a script, a CI command, a configuration entry, a path in code). */
  private readonly named = new Set<string>();
  /** Packages (by directory) in which something is known to start: only there can a module be said never to be reached. */
  private readonly rooted = new Set<string>();
  /** Directories whose every export counts as used: a package imported under a path that could not be followed, or one anyone outside may import from freely. */
  private readonly open: string[] = [];
  /** Packages (by directory) whose imports are not all written where they are read, each with why: nothing there is said to be unused. */
  private readonly unknown = new Map<string, string>();
  private readonly packages: Map<string, PackageFact>;

  private readonly packageDirOf: Map<string, string>;
  /** Directories in which a file-based router makes every file a route. */
  private readonly routeDirectories: string[] = [];
  /** The files a framework starts from, each without its extension. */
  private readonly startedFrom = new Set<string>();
  /** The files that are one module on different platforms, by the module's key (only modules that have variants). */
  private readonly variants = new Map<string, string[]>();
  /** The repository's modules each import names (several when the module has platform variants). */
  private readonly targets = new Map<ImportFact, string[]>();

  constructor(facts: ProjectFacts, private readonly isTest: (file: string) => boolean) {
    this.packages = new Map(facts.packages.filter((p) => p.ecosystem === 'npm' && p.name).map((p) => [p.name!, p]));
    this.packageDirOf = new Map(facts.files.map((f) => [f.path, f.packageDir ?? '']));
    for (const e of facts.exports) {
      this.own.set(e.file, (this.own.get(e.file) ?? new Map<string, ExportFact>()).set(e.name, e));
      if (e.local === undefined) continue;
      let byLocal = this.ownByLocal.get(e.file);
      if (!byLocal) this.ownByLocal.set(e.file, byLocal = new Map());
      addUnder(byLocal, e.local, e);
    }
    for (const p of facts.packages) {
      if (p.ecosystem === 'npm' && [...Object.keys(p.dependencies), ...Object.keys(p.devDependencies)].some((d) => IMPORTS_BY_ITSELF.has(d))) {
        this.unknown.set(p.dir, 'their package is built with a tool that imports names by itself (Nuxt, unplugin-auto-import), so an export that no import names may be in use');
      }
      for (const framework of LOADED_BY_PLACE) {
        if (p.dependencies[framework.dependency] === undefined && p.devDependencies[framework.dependency] === undefined) continue;
        const under = p.dir ? `${p.dir}/` : '';
        for (const directory of framework.directories ?? []) this.routeDirectories.push(`${under}${directory}/`);
        for (const file of framework.files ?? []) this.startedFrom.add(`${under}${file}`);
      }
    }
    for (const f of facts.files) {
      if (!PLATFORM_VARIANT.test(f.path)) continue;
      const key = moduleKey(f.path);
      addUnder(this.variants, key, f.path);
    }
    const followed = this.follow(facts.imports);
    this.readFiles(facts.files);
    this.readManifests(facts.packages);
    this.recordUses(followed);
    this.findRoots(facts.files);
  }

  /** Each import with the module it names, and what each re-export passes on. */
  private follow(imports: readonly ImportFact[]): Array<{ imp: ImportFact; target: string }> {
    const followed: Array<{ imp: ImportFact; target: string }> = [];
    for (const imp of imports) {
      const named = this.targetOf(imp);
      if (!named) continue;
      // The module's other platforms are imported, and passed on, with it
      const targets = [named, ...(this.variants.get(moduleKey(named)) ?? []).filter((variant) => variant !== named)];
      this.targets.set(imp, targets);
      for (const target of targets) followed.push({ imp, target });
      if (!imp.reexport) continue;
      this.passesOn.add(imp.file);
      const list = this.passed.get(imp.file) ?? [];
      for (const target of targets) for (const [as, name] of Object.entries(imp.reexport)) list.push({ as, from: target, name });
      this.passed.set(imp.file, list);
    }
    return followed;
  }

  /** What the files themselves say: one something names by its path; a package with files whose imports are not read. */
  private readFiles(files: ProjectFacts['files']): void {
    for (const f of files) {
      // MDX or Marko: what they import is not known, so nothing in their package is said to be unused
      if (IMPORTS_NOT_READ.test(f.path) && !this.unknown.has(f.packageDir ?? '')) this.unknown.set(f.packageDir ?? '', 'their package holds MDX or Marko files, whose imports are not read');
      if (f.namedBy !== undefined) this.named.add(f.path);
    }
  }

  /** What the manifests expose and run; and what the outside may import: a published package's entries, or all of one that does not say what it exposes. */
  private readManifests(packages: readonly PackageFact[]): void {
    for (const p of packages) {
      if (p.ecosystem !== 'npm') continue;
      const entries = Object.values(p.entries ?? {});
      for (const bin of p.bins ?? []) this.use(bin, '*', undefined);
      for (const file of [...(p.bins ?? []), ...entries]) this.entries.add(file);
      if (p.private) continue;
      if (entries.length === 0) this.open.push(p.dir);
      for (const entry of entries) this.use(entry, '*', undefined);
    }
  }

  /** Who imports each module, and which of its names each import takes. */
  private recordUses(followed: ReadonlyArray<{ imp: ImportFact; target: string }>): void {
    for (const { imp, target } of followed) {
      const test = this.isTest(imp.file);
      if (test) this.importedByTests.set(target, (this.importedByTests.get(target) ?? new Set()).add(imp.file));
      else this.importedByProduct.add(target);
      // A re-export uses nothing by itself: the names pass through to whoever imports them from this module
      if (imp.reexport) continue;
      for (const name of imp.names ?? ['*']) this.use(target, name, test ? imp.file : undefined);
    }
  }

  /**
   * Where each package starts: a file its manifest exposes or runs, one
   * something names by its path, one a framework loads by its place, or one
   * that exports nothing (it is run for what it does).
   */
  private findRoots(files: ProjectFacts['files']): void {
    for (const f of files) {
      if (f.role !== 'source' || !SCRIPT_FILE.test(f.path)) continue;
      const exportsNothing = !this.own.has(f.path) && !this.passesOn.has(f.path);
      if (exportsNothing || this.entries.has(f.path) || this.named.has(f.path) || this.loadedByConvention(f.path)) this.rooted.add(f.packageDir ?? '');
    }
  }

  /** The module an import names, when it is one of this repository's. */
  private targetOf(imp: ImportFact): string | undefined {
    if (imp.resolved) return imp.resolved;
    if (imp.kind !== 'workspace' || !imp.packageName) return undefined;
    const pkg = this.packages.get(imp.packageName);
    if (!pkg) return undefined;
    const subpath = imp.specifier === imp.packageName ? '.' : `.${imp.specifier.slice(imp.packageName.length)}`;
    const entry = pkg.entries?.[subpath];
    // A path into the package that its manifest does not explain: anything in it may be what is imported
    if (!entry) this.open.push(pkg.dir);
    return entry;
  }

  /** Mark `name` of `file` as used, following it to the module whose own code declares it. `byTest` is the test file using it, or undefined for product code. */
  private use(file: string, name: string, byTest: string | undefined, seen = new Set<string>()): void {
    const key = `${file}\0${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    const own = this.own.get(file);
    const passed = this.passed.get(file) ?? [];
    if (name === '*') {
      for (const e of own?.values() ?? []) this.mark(e, byTest);
      for (const p of passed) this.use(p.from, p.name, byTest, seen);
      return;
    }
    const declared = own?.get(name);
    if (declared) return this.mark(declared, byTest);
    for (const p of passed) {
      if (p.as === name) this.use(p.from, p.name, byTest, seen);
      else if (p.as === '*') this.use(p.from, name, byTest, seen);
    }
  }

  /** A use of an export is a use of the thing exported: of every name the module exports it under. */
  private mark(e: ExportFact, byTest: string | undefined): void {
    const sameThing = e.local === undefined ? [e] : this.ownByLocal.get(e.file)?.get(e.local) ?? [];
    for (const each of sameThing.length > 0 ? sameThing : [e]) {
      const key = `${each.file}\0${each.name}`;
      const users = this.users.get(key) ?? { product: false, tests: new Set<string>() };
      if (byTest === undefined) users.product = true;
      else users.tests.add(byTest);
      this.users.set(key, users);
    }
  }

  /** The repository's modules an import names: none when it names a package or a module that is not the repository's. */
  targetsOf(imp: ImportFact): readonly string[] {
    return this.targets.get(imp) ?? [];
  }

  /**
   * Where what `file` exports as `name` is declared: the modules whose own
   * code declares it, through every `export … from`, each with the name its
   * own code gives it.
   */
  declarationsOf(file: string, name: string, seen = new Set<string>()): Array<{ file: string; local: string; kind: ExportKind }> {
    const key = `${file}\0${name}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const declared = this.own.get(file)?.get(name);
    if (declared) return [{ file, local: declared.local ?? declared.name, kind: declared.kind }];
    const found: Array<{ file: string; local: string; kind: ExportKind }> = [];
    for (const p of this.passed.get(file) ?? []) {
      if (p.as === name) appendAll(found, this.declarationsOf(p.from, p.name, seen));
      else if (p.as === '*') appendAll(found, this.declarationsOf(p.from, name, seen));
    }
    return found;
  }

  /** Who uses an export. */
  usersOf(e: Pick<ExportFact, 'file' | 'name'>): ExportUsers {
    return this.users.get(`${e.file}\0${e.name}`) ?? { product: false, tests: new Set() };
  }

  /** Whether product code imports the module at all (for anything, or to pass it on). */
  moduleInUse(file: string): boolean {
    return this.importedByProduct.has(file);
  }

  /**
   * Whether nothing shows the module is ever loaded by the product: no
   * product code imports it, no manifest exposes or runs it, nothing names
   * it by its path, no framework loads it by its place, and its package is
   * not open to the outside. Tests may still import it. Said only in a
   * package where something is known to start: where nothing is (no entry,
   * no script, no file a framework loads), how its files are used is not
   * known, and no file of it can be said to be unused.
   */
  unreached(file: string): boolean {
    return !this.importedByProduct.has(file) && !this.entries.has(file) && !this.named.has(file) && !this.usedFromOutside(file)
      && this.rooted.has(this.packageDirOf.get(file) ?? '');
  }

  /**
   * Whether the rule cannot say whether the module is reached: nothing imports,
   * exposes, names or loads it, and nothing in its package is known to start,
   * so how its files are used is not known (where something is known to start,
   * such a module is unreached).
   */
  undecided(file: string): boolean {
    return !this.importedByProduct.has(file) && !this.entries.has(file) && !this.named.has(file) && !this.usedFromOutside(file)
      && !this.rooted.has(this.packageDirOf.get(file) ?? '');
  }

  /** The test files that import the module. */
  testsOf(file: string): Set<string> {
    return this.importedByTests.get(file) ?? new Set();
  }

  /** What the module gives to whoever imports it: its own exports, and whether it passes on what other modules export. */
  offers(file: string): { own: ExportFact[]; passesOn: boolean } {
    return { own: [...(this.own.get(file)?.values() ?? [])], passesOn: this.passesOn.has(file) };
  }

  /** Whether everything the file exports counts as used whatever imports it: a framework loads it, or its package is open to the outside. */
  usedFromOutside(file: string): boolean {
    return this.loadedByConvention(file) || this.open.some((dir) => dir === '' || file.startsWith(`${dir}/`)) || this.notKnown(file) !== undefined;
  }

  /**
   * Why nothing can be said of what a file exports: its package's imports
   * are not all written where they are read. Undefined when they are.
   */
  notKnown(file: string): string | undefined {
    for (const [dir, why] of this.unknown) if (dir === '' || file.startsWith(`${dir}/`)) return why;
    return undefined;
  }

  /** Whether a framework or a tool loads the file by its place, whatever imports it. */
  private loadedByConvention(file: string): boolean {
    return LOADED_BY_CONVENTION.test(file) || this.routeDirectories.some((directory) => file.startsWith(directory))
      || (this.startedFrom.size > 0 && this.startedFrom.has(file.replace(/\.[cm]?[jt]sx?$/, '')));
  }
}
