/**
 * Which file of a project a Python module name is: `app.urls` is
 * `app/urls.py` or `app/urls/__init__.py` under some directory Python is
 * started from, which a repository does not say. So a name is looked up by
 * its end: the files whose path ends with the name's parts, and among
 * several, the one nearest the file that names it.
 */

import { posix } from 'node:path';

/** The parts of the module a file is, by its path: `a/b/c.py` and `a/b/c/__init__.py` are both `a.b.c`. */
function partsOf(path: string): string[] {
  return path.replace(/\.py$/, '').replace(/\/__init__$/, '').split('/');
}

/** How many leading directories two paths share. */
export function sharedDirectories(a: string, b: string): number {
  const x = a.split('/').slice(0, -1);
  const y = b.split('/').slice(0, -1);
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n;
}

export class PythonModules {
  /** Files by the last part of their module name. */
  private readonly byLastPart = new Map<string, Array<{ path: string; parts: string[] }>>();
  private readonly paths: ReadonlySet<string>;

  constructor(paths: Iterable<string>) {
    const python = [...paths].filter((p) => p.endsWith('.py')).sort();
    this.paths = new Set(python);
    for (const path of python) {
      const parts = partsOf(path);
      const last = parts.at(-1)!;
      this.byLastPart.set(last, [...(this.byLastPart.get(last) ?? []), { path, parts }]);
    }
  }

  /** The file a module name written with leading dots is, from the file that writes it. */
  private relative(module: string, from: string): string | undefined {
    const dots = /^\.+/.exec(module)![0].length;
    let dir = posix.dirname(from);
    for (let up = 1; up < dots; up++) dir = posix.dirname(dir);
    const rest = module.slice(dots).replace(/\./g, '/');
    const base = posix.normalize(rest ? `${dir}/${rest}` : dir);
    return [`${base}.py`, `${base}/__init__.py`].find((candidate) => this.paths.has(candidate));
  }

  /**
   * The file a module name is, from the file that names it; undefined when no
   * file of the project is that module, or when several are and none is
   * nearer than the others.
   */
  resolve(module: string, from: string): string | undefined {
    if (module.startsWith('.')) return this.relative(module, from);
    const wanted = module.split('.');
    const candidates = (this.byLastPart.get(wanted.at(-1)!) ?? []).filter(({ parts }) => (
      parts.length >= wanted.length && wanted.every((part, i) => parts[parts.length - wanted.length + i] === part)
    ));
    if (candidates.length <= 1) return candidates[0]?.path;
    // Several projects in one repository each have their `app.urls`: the one beside the file that names it
    const scored = candidates.map((c) => ({ path: c.path, near: sharedDirectories(c.path, from), extra: c.parts.length - wanted.length }));
    scored.sort((a, b) => b.near - a.near || a.extra - b.extra || a.path.localeCompare(b.path));
    const [best, next] = scored as [typeof scored[number], typeof scored[number]];
    return best.near === next.near && best.extra === next.extra ? undefined : best.path;
  }

  /** Whether a directory, or one above it, is a package: Python is not started inside one. */
  private partOfAPackage(dir: string): boolean {
    const parts = dir.split('/');
    return parts.some((_, i) => this.paths.has(`${parts.slice(0, i + 1).join('/')}/__init__.py`));
  }

  /**
   * The file an `import` of a module name loads, from the file that writes
   * it. Stricter than `resolve`: Python finds a module from the directories
   * it is started with, so the file has to be reachable that way from the
   * importing file: the name counted from the repository's root, or from a
   * directory above the importing file that is not part of a package
   * (neither it nor a directory above it has an `__init__.py`). A module of
   * another project in the repository, a script that shares a library's
   * name, or the module beside a file inside a package (`import jwt` next
   * to a `jwt.py` is the library) is not what is imported.
   */
  imported(module: string, from: string): string | undefined {
    if (module.startsWith('.')) return this.relative(module, from);
    const wanted = module.split('.');
    const reachable = (this.byLastPart.get(wanted.at(-1)!) ?? []).filter(({ path, parts }) => {
      if (parts.length < wanted.length || !wanted.every((part, i) => parts[parts.length - wanted.length + i] === part)) return false;
      const root = parts.slice(0, parts.length - wanted.length).join('/');
      if (root === '') return true;
      return from.startsWith(`${root}/`) && !this.partOfAPackage(root) && path !== from;
    });
    if (reachable.length <= 1) return reachable[0]?.path;
    // Several directories above the file could each be where Python starts: the nearest one is
    return reachable.sort((a, b) => b.parts.length - a.parts.length || a.path.localeCompare(b.path))[0]!.path;
  }

  /**
   * A dotted name split into the module that is a file and the names inside
   * it: `app.views.index` is `index` of `app/views.py`. The longest module
   * that is a file wins.
   */
  split(dotted: string, from: string): { file: string; names: string[] } | undefined {
    const dots = /^\.*/.exec(dotted)![0];
    const parts = dotted.slice(dots.length).split('.').filter((p) => p !== '');
    for (let take = parts.length; take >= (dots ? 0 : 1); take--) {
      const file = this.resolve(`${dots}${parts.slice(0, take).join('.')}`, from);
      if (file) return { file, names: parts.slice(take) };
    }
    return undefined;
  }
}
