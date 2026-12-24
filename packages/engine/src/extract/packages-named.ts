/**
 * The packages a project names otherwise than by importing them by name: in a
 * stylesheet (`@plugin "tailwind-scrollbar"`), in the configuration of a
 * tool (`plugins: ['prettier-plugin-x']`), in code that loads a module whose
 * name is worked out as it runs (./ts-loaded-names.ts), by a path into
 * `node_modules`, or by a name a bundler's plugin gives to what a package
 * holds (`~icons/lucide/x`). Nothing imports such a package by its name, and
 * the project does not run or build without it.
 */

import type { ImportFact, PackageFact, PackageNamedFact } from '@recurrsive/core';
import { COMPONENT_LANGUAGES } from '@recurrsive/core';
import { CONFIG_FILE, LOCKFILE, MANIFEST, type InventoryEntry } from '../inventory.js';
import { packageNameOf } from './frameworks.js';

const STYLESHEET = /\.(css|pcss|postcss|scss|sass|less|styl)$/i;
/** What a stylesheet loads: Tailwind's `@plugin`, `@config` and `@reference`, CSS's `@import`, Sass's `@use` and `@forward`. */
const LOADED_BY_STYLE = /@(?:plugin|import|use|forward|reference|config)\s+(?:\([\w\s,]*\)\s*)?(?:url\(\s*)?["']~?([^"'\n]+)["']/g;
/** A string that begins with what a package's name can be. */
const QUOTED = /["'`]((?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?:\/[^"'`\s]*)?)["'`]/gi;

/** Names a bundler's plugin gives to what a package holds, each with the package. */
const NAMES_FOR: ReadonlyArray<readonly [specifier: RegExp, packageOf: (part: string) => string]> = [
  // unplugin-icons: an icon by its set, from the package that holds the set
  [/^(?:~icons|virtual:icons)\/([a-z0-9-]+)\//, (set) => `@iconify-json/${set}`],
];

/** The package an import reaches otherwise than by its name; undefined when it does not. */
export function packageBehind(specifier: string): string | undefined {
  const inside = specifier.lastIndexOf('node_modules/');
  if (inside >= 0) return packageNameOf(specifier.slice(inside + 'node_modules/'.length));
  for (const [named, packageOf] of NAMES_FOR) {
    const part = named.exec(specifier)?.[1];
    if (part !== undefined) return packageOf(part);
  }
  return undefined;
}

/** The packages files name, of those some manifest declares: what else a string in them says is not a package's name. */
export function extractPackagesNamed(files: readonly InventoryEntry[], declared: ReadonlySet<string>): PackageNamedFact[] {
  const out: PackageNamedFact[] = [];
  for (const f of files) {
    if (f.content === undefined || f.role === 'vendored' || f.role === 'generated' || LOCKFILE.test(f.path) || MANIFEST.test(f.path)) continue;
    const says = STYLESHEET.test(f.path) || COMPONENT_LANGUAGES.has(f.language) ? LOADED_BY_STYLE : CONFIG_FILE.test(f.path) ? QUOTED : undefined;
    if (!says) continue;
    const names = new Set<string>();
    for (const [, written = ''] of f.content.matchAll(says)) {
      const name = packageBehind(written) ?? packageNameOf(written);
      if (declared.has(name)) names.add(name);
    }
    for (const name of names) out.push({ file: f.path, name });
  }
  return out;
}

/** The packages imports reach otherwise than by name. */
export function packagesBehind(imports: readonly ImportFact[]): PackageNamedFact[] {
  return imports.flatMap((i) => {
    const name = packageBehind(i.specifier);
    return name === undefined ? [] : [{ file: i.file, name }];
  });
}

/** Every dependency some manifest declares. */
export function declaredNames(packages: readonly PackageFact[]): Set<string> {
  return new Set(packages.flatMap((p) => [...Object.keys(p.dependencies), ...Object.keys(p.devDependencies)]));
}
