/**
 * Who uses what a module exports (TypeScript and JavaScript): each import
 * followed to the module it names and, through `export … from`, to the
 * module whose own code declares the name. A workspace package's name leads
 * to the source file its manifest exposes.
 */

import type { ExportFact, ImportFact, PackageFact, ProjectFacts } from '@recurrsive/core';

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

/** Files that import TypeScript and JavaScript modules and whose imports are not read: a component in one of them may be the only user of an export. */
const IMPORTS_NOT_READ = /\.(vue|svelte|astro|mdx|marko)$/;

/** Whether a framework or a tool loads the file by its place, whatever imports it. */
export function loadedByConvention(file: string): boolean {
  return LOADED_BY_CONVENTION.test(file);
}

export class ExportUse {
  private readonly own = new Map<string, Map<string, ExportFact>>();
  /** What each module passes on from another: the name it has here (`*` for all), the module it comes from, the name it has there. */
  private readonly passed = new Map<string, Array<{ as: string; from: string; name: string }>>();
  private readonly users = new Map<string, ExportUsers>();
  private readonly importedByProduct = new Set<string>();
  /** Directories whose every export counts as used: a package imported under a path that could not be followed, or one anyone outside may import from freely. */
  private readonly open: string[] = [];
  private readonly packages: Map<string, PackageFact>;

  constructor(facts: ProjectFacts, private readonly isTest: (file: string) => boolean) {
    this.packages = new Map(facts.packages.filter((p) => p.ecosystem === 'npm' && p.name).map((p) => [p.name!, p]));
    for (const e of facts.exports) {
      const names = this.own.get(e.file) ?? new Map<string, ExportFact>();
      names.set(e.name, e);
      this.own.set(e.file, names);
    }
    const followed: Array<{ imp: ImportFact; target: string }> = [];
    for (const imp of facts.imports) {
      const target = this.targetOf(imp);
      if (!target) continue;
      followed.push({ imp, target });
      if (imp.reexport) {
        const list = this.passed.get(imp.file) ?? [];
        for (const [as, name] of Object.entries(imp.reexport)) list.push({ as, from: target, name });
        this.passed.set(imp.file, list);
      }
    }
    // A package with single-file components or MDX: what they import is not known, so nothing in it is said to be unused
    for (const f of facts.files) if (IMPORTS_NOT_READ.test(f.path)) this.open.push(f.packageDir ?? '');
    // What the outside may import: a published package's entries, and all of a published package that does not say what it exposes
    for (const p of facts.packages) {
      if (p.ecosystem !== 'npm') continue;
      for (const bin of p.bins ?? []) this.use(bin, '*', undefined);
      if (p.private) continue;
      if (!p.entries || Object.keys(p.entries).length === 0) this.open.push(p.dir);
      for (const entry of Object.values(p.entries ?? {})) this.use(entry, '*', undefined);
    }
    for (const { imp, target } of followed) {
      const test = this.isTest(imp.file);
      if (!test) this.importedByProduct.add(target);
      // A re-export uses nothing by itself: the names pass through to whoever imports them from this module
      if (imp.reexport) continue;
      for (const name of imp.names ?? ['*']) this.use(target, name, test ? imp.file : undefined);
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

  private mark(e: ExportFact, byTest: string | undefined): void {
    const key = `${e.file}\0${e.name}`;
    const users = this.users.get(key) ?? { product: false, tests: new Set<string>() };
    if (byTest === undefined) users.product = true;
    else users.tests.add(byTest);
    this.users.set(key, users);
  }

  /** Who uses an export. */
  usersOf(e: Pick<ExportFact, 'file' | 'name'>): ExportUsers {
    return this.users.get(`${e.file}\0${e.name}`) ?? { product: false, tests: new Set() };
  }

  /** Whether product code imports the module at all (for anything, or to pass it on). */
  moduleInUse(file: string): boolean {
    return this.importedByProduct.has(file);
  }

  /** Whether everything the file exports counts as used whatever imports it: a framework loads it, or its package is open to the outside. */
  usedFromOutside(file: string): boolean {
    return loadedByConvention(file) || this.open.some((dir) => dir === '' || file.startsWith(`${dir}/`));
  }
}
