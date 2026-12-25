/**
 * What a name a file uses is, where another file of the project declares it:
 * followed through imports, what a module passes on (`export … from`, a
 * Python package's `__init__`), and a module kept whole (`require`, `import
 * routes`). One way for whatever is looked for: a router, a text, a class.
 * What a Go file names without a package before it is its package's: the
 * file's own, or another's of the same directory.
 */

import type { ExportFact, ImportFact, ModuleObjectFact } from '@recurrsive/core';
import { addUnder } from '@recurrsive/core';

const dirOf = (file: string): string => file.slice(0, file.lastIndexOf('/') + 1);

/**
 * What files declare themselves under names, of whatever is looked for:
 * routers, texts, classes, functions. `default` and `*` are what a module
 * gives without a name. Kept by the directory and the name, which is how the
 * files of a Go package share theirs.
 */
export class Declared<T> {
  private readonly items = new Map<string, Map<string, T[]>>();

  add(file: string, name: string, item: T): void {
    const place = `${dirOf(file)}\0${name}`;
    const files = this.items.get(place) ?? new Map<string, T[]>();
    this.items.set(place, files);
    addUnder(files, file, item);
  }

  /** What a file declares under a name; undefined when it declares nothing there. */
  in(file: string, name: string): readonly T[] | undefined {
    return this.items.get(`${dirOf(file)}\0${name}`)?.get(file);
  }

  /** What the files of a file's directory declare under a name, each with the file. */
  beside(file: string, name: string): Iterable<readonly [file: string, items: readonly T[]]> {
    return this.items.get(`${dirOf(file)}\0${name}`) ?? [];
  }
}

/** A name a file keeps what another name is under: `checks.cat` is `checkCat`, after `export const checks = { cat: checkCat }`. */
export interface SameAsFact {
  file: string;
  /** As the file, or one that takes it from there, names it: `default` and `*` for what a module gives without a name. */
  name: string;
  /** The name it is there. */
  is: string;
}

/** What a name of a file's top level is an object of: a class, as the file at hand names it. */
type ObjectOf = { file: string; of: string };

/** What an object holds is an object too: followed through this many. */
const MOST_HELD = 4;

export class GivenNames {
  private readonly bindings = new Map<string, Map<string, { target: string; exported: string }>>();
  private readonly passed = new Map<string, Array<{ as: string; name: string; from: string }>>();
  private readonly exported = new Map<string, Map<string, string>>();
  private readonly loaded = new Map<string, string>();
  private readonly objects = new Declared<ObjectOf>();
  private readonly same = new Map<string, Map<string, string>>();
  /** The files that share their names with the others of their directory: Go's. */
  private readonly shared: ReadonlySet<string>;

  constructor(imports: readonly ImportFact[], exports: readonly ExportFact[], objects: readonly ModuleObjectFact[], goFiles: readonly string[] = [], same: readonly SameAsFact[] = []) {
    this.shared = new Set(goFiles);
    for (const s of same) {
      const names = this.same.get(s.file) ?? new Map<string, string>();
      this.same.set(s.file, names);
      if (!names.has(s.name)) names.set(s.name, s.is);
    }
    for (const o of objects) this.objects.add(o.loc.file, o.name, { file: o.loc.file, of: o.of });
    for (const imp of imports) {
      if (!imp.resolved || imp.typeOnly) continue;
      const target = imp.resolved;
      this.loaded.set(`${imp.file}\0${imp.specifier}`, target);
      for (const [as, name] of Object.entries(imp.reexport ?? {})) addUnder(this.passed, imp.file, { as, name, from: target });
      if (!imp.bindings) continue;
      const own = this.bindings.get(imp.file) ?? new Map<string, { target: string; exported: string }>();
      this.bindings.set(imp.file, own);
      for (const [local, exported] of Object.entries(imp.bindings)) own.set(local, { target, exported });
    }
    for (const e of exports) {
      const names = this.exported.get(e.file) ?? new Map<string, string>();
      this.exported.set(e.file, names);
      names.set(e.name, e.local ?? e.name);
    }
  }

  /**
   * The name a name is in its file, by the longest part of it that is another there, with what follows: `checks.cat` → `checkCat`.
   * One search takes each step once: what a file gives under a name may be something of what it has under that name
   * (`module.exports = { home: home.home }`), and two may be something of each other. Followed again, the name would
   * grow at each step, for ever.
   */
  private otherName(file: string, name: string, seen: Set<string>): string | undefined {
    const same = this.same.get(file);
    if (!same) return undefined;
    for (let end = name.length; end > 0; end = name.lastIndexOf('.', end - 1)) {
      const part = name.slice(0, end);
      const is = same.get(part);
      const step = `${file}\0${part}\0is`;
      if (is === undefined || seen.has(step)) continue;
      seen.add(step);
      return `${is}${name.slice(end)}`;
    }
    return undefined;
  }

  /** What `name` is where `file` writes it (`users`, `routes.users`, `Settings.API`). */
  find<T>(file: string, name: string, declared: Declared<T>, seen = new Set<string>()): readonly T[] {
    const key = `${file}\0${name}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const own = declared.in(file, name) ?? this.declaredBeside(file, name, declared);
    if (own) return own;
    const other = this.otherName(file, name, seen);
    const asOther = other === undefined ? [] : this.find(file, other, declared, seen);
    if (asOther.length > 0) return asOther;
    const [root = '', ...rest] = name.split('.');
    const binding = this.bindings.get(file)?.get(root);
    if (!binding) return [];
    // A module kept whole: one name of it, or what it is itself (`const users = require('./users')`)
    const asked = binding.exported === '*' ? (rest.length === 0 ? '*' : rest.join('.')) : [binding.exported, ...rest].join('.');
    const found = this.given(binding.target, asked, declared, seen);
    if (found.length > 0 || binding.exported !== '*' || !binding.target.endsWith('.py')) return found;
    // A Python package gives a class of one of its modules under the module's own name (`from .Watch import Watch` in its `__init__`)
    const module = binding.target.slice(binding.target.lastIndexOf('/') + 1, -'.py'.length);
    return this.given(binding.target, [module, ...rest].join('.'), declared, seen);
  }

  /** What the other files of a Go file's package declare under a name; a test's names are the tests'. */
  private declaredBeside<T>(file: string, name: string, declared: Declared<T>): readonly T[] | undefined {
    if (!this.shared.has(file)) return undefined;
    for (const [other, items] of declared.beside(file, name)) {
      if (other !== file && this.shared.has(other) && (file.endsWith('_test.go') || !other.endsWith('_test.go'))) return items;
    }
    return undefined;
  }

  /** What a name is, or a member of the object it holds: `users.router`, where `users` is a `Users()` some file makes, is `Users.router`. */
  findMember<T>(file: string, name: string, declared: Declared<T>, deep = MOST_HELD): readonly T[] {
    const own = this.find(file, name, declared);
    const dot = name.lastIndexOf('.');
    if (own.length > 0 || dot < 0 || deep === 0) return own;
    return this.findMember(file, name.slice(0, dot), this.objects, deep - 1).flatMap((o) => this.findMember(o.file, `${o.of}${name.slice(dot)}`, declared, deep - 1));
  }

  /** What the module a file loads in place gives (`require('./users')`), or a member of it (`require('./users').router`). */
  inModule<T>(file: string, specifier: string, declared: Declared<T>, member = '*'): readonly T[] {
    const target = this.loaded.get(`${file}\0${specifier}`);
    return target === undefined ? [] : this.given(target, member, declared, new Set());
  }

  /** What a module gives under a name, through what it passes on from others. */
  private given<T>(file: string, name: string, declared: Declared<T>, seen: Set<string>): readonly T[] {
    // Two modules may pass each other on
    const asked = `${file}\0${name}\0given`;
    if (seen.has(asked)) return [];
    seen.add(asked);
    const whole = name === '*' || name === 'default';
    const own = declared.in(file, name) ?? this.declaredBeside(file, name, declared) ?? (whole ? declared.in(file, name === '*' ? 'default' : '*') : undefined);
    if (own) return own;
    const [root = '', ...rest] = name.split('.');
    // `import checks from './checks'` takes the whole of a module that gives itself as one (`module.exports = { cat }`)
    for (const as of whole ? ['*', 'default'] : root === 'default' ? [name, rest.join('.')] : [name]) {
      const other = this.otherName(file, as, seen) ?? (as !== name && !whole ? as : undefined);
      const found = other === undefined ? [] : this.find(file, other, declared, seen);
      if (found.length > 0) return found;
    }
    const local = this.exported.get(file)?.get(name === '*' ? 'default' : root);
    if (local !== undefined && local !== root) return this.find(file, [local, ...rest].join('.'), declared, seen);
    const through = (this.passed.get(file) ?? []).flatMap((p) => {
      if (p.as === root) return this.given(p.from, [p.name, ...rest].join('.'), declared, seen);
      return p.as === '*' && !whole ? this.given(p.from, name, declared, seen) : [];
    });
    // Python gives whatever a module imports, too
    return through.length > 0 || whole ? through : this.find(file, name, declared, seen);
  }
}
