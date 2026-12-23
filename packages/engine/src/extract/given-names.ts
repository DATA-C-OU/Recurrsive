/**
 * What a name a file uses is, where another file of the project declares it:
 * followed through imports, what a module passes on (`export … from`, a
 * Python package's `__init__`), and a module kept whole (`require`, `import
 * routes`). One way for whatever is looked for: a router, a text, a class.
 */

import type { ExportFact, ImportFact, ModuleObjectFact } from '@recurrsive/core';
import { addUnder } from '@recurrsive/core';

/** What a file declares itself under a name; undefined when it declares nothing there. `default` and `*` are what a module gives without a name. */
export type Declares<T> = (file: string, name: string) => readonly T[] | undefined;

/** What a name of a file's top level is an object of: a class, as the file at hand names it. */
type ObjectOf = { file: string; of: string };

export class GivenNames {
  private readonly bindings = new Map<string, Map<string, { target: string; exported: string }>>();
  private readonly passed = new Map<string, Array<{ as: string; name: string; from: string }>>();
  private readonly exported = new Map<string, Map<string, string>>();
  private readonly loaded = new Map<string, string>();
  private readonly objects = new Map<string, ObjectOf[]>();

  constructor(imports: readonly ImportFact[], exports: readonly ExportFact[], objects: readonly ModuleObjectFact[]) {
    for (const o of objects) addUnder(this.objects, `${o.loc.file}\0${o.name}`, { file: o.loc.file, of: o.of });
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

  /** What `name` is where `file` writes it (`users`, `routes.users`, `Settings.API`). */
  find<T>(file: string, name: string, declares: Declares<T>, seen = new Set<string>()): readonly T[] {
    const key = `${file}\0${name}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const own = declares(file, name);
    if (own) return own;
    const [root = '', ...rest] = name.split('.');
    const binding = this.bindings.get(file)?.get(root);
    if (!binding) return [];
    // A module kept whole: one name of it, or what it is itself (`const users = require('./users')`)
    const asked = binding.exported === '*' ? (rest.length === 0 ? '*' : rest.join('.')) : [binding.exported, ...rest].join('.');
    const found = this.given(binding.target, asked, declares, seen);
    if (found.length > 0 || binding.exported !== '*' || !binding.target.endsWith('.py')) return found;
    // A Python package gives a class of one of its modules under the module's own name (`from .Watch import Watch` in its `__init__`)
    const module = binding.target.slice(binding.target.lastIndexOf('/') + 1, -'.py'.length);
    return this.given(binding.target, [module, ...rest].join('.'), declares, seen);
  }

  /** What a name is, or a member of the object it holds: `users.router`, where `users` is a `Users()` some file makes, is `Users.router`. */
  findMember<T>(file: string, name: string, declares: Declares<T>): readonly T[] {
    const own = this.find(file, name, declares);
    const dot = name.lastIndexOf('.');
    if (own.length > 0 || dot < 0) return own;
    return this.find(file, name.slice(0, dot), (at, asked) => this.objects.get(`${at}\0${asked}`)).flatMap((o) => this.find(o.file, `${o.of}${name.slice(dot)}`, declares));
  }

  /** What the module a file loads in place gives (`require('./users')`). */
  inModule<T>(file: string, specifier: string, declares: Declares<T>): readonly T[] {
    const target = this.loaded.get(`${file}\0${specifier}`);
    return target === undefined ? [] : this.given(target, '*', declares, new Set());
  }

  /** What a module gives under a name, through what it passes on from others. */
  private given<T>(file: string, name: string, declares: Declares<T>, seen: Set<string>): readonly T[] {
    // Two modules may pass each other on
    const asked = `${file}\0${name}\0given`;
    if (seen.has(asked)) return [];
    seen.add(asked);
    const whole = name === '*' || name === 'default';
    const own = declares(file, name) ?? (whole ? declares(file, name === '*' ? 'default' : '*') : undefined);
    if (own) return own;
    const [root = '', ...rest] = name.split('.');
    const local = this.exported.get(file)?.get(name === '*' ? 'default' : root);
    if (local !== undefined && local !== root) return this.find(file, [local, ...rest].join('.'), declares, seen);
    const through = (this.passed.get(file) ?? []).flatMap((p) => {
      if (p.as === root) return this.given(p.from, [p.name, ...rest].join('.'), declares, seen);
      return p.as === '*' && !whole ? this.given(p.from, name, declares, seen) : [];
    });
    // Python gives whatever a module imports, too
    return through.length > 0 || whole ? through : this.find(file, name, declares, seen);
  }
}
