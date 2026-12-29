/**
 * What each deployed image is built from. An app that reads a file from the
 * rest of the workspace (a stylesheet's import, a module's import, a
 * workspace package it depends on at run time) builds only when its
 * Dockerfile copies that path, and is deployed again when it changes only
 * when scripts/deployed.mjs counts the path as an input of its image.
 *
 * Found on 2026-12-18: the shared brand tokens (#131) were imported by both
 * frontends' stylesheets, their Dockerfiles copied only the app's directory,
 * and every build of either image failed ("Can't resolve
 * '../../../../packages/brand/tokens.css'") while CI, which builds no image,
 * stayed green.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const ROOT = resolve(__dirname, '../../../..');
const SERVICES = [
  { name: 'server', app: 'apps/server', dockerfile: 'docker/Dockerfile' },
  { name: 'dashboard', app: 'apps/dashboard', dockerfile: 'docker/Dockerfile.dashboard' },
  { name: 'website', app: 'apps/website', dockerfile: 'docker/Dockerfile.website' },
] as const;
const SKIPPED = new Set(['node_modules', '.next', 'dist', '.turbo', '__tests__']);
const posix = (p: string): string => p.split(sep).join('/');

/** The source files an app builds from: stylesheets and modules, not its tests. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIPPED.has(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(css|tsx?|mjs|js)$/.test(name) && !/\.test\.[tj]sx?$/.test(name) ? [path] : [];
  });
}

/** The relative paths a file imports: `@import "…"` in a stylesheet, `from '…'`, `import('…')` and `require('…')` in a module. */
function importsOf(text: string): string[] {
  const found = [...text.matchAll(/@import\s+(?:url\()?["'](\.{1,2}\/[^"']+)["']|\bfrom\s+["'](\.{1,2}\/[^"']+)["']|\b(?:import|require)\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g)];
  return found.map((m) => m[1] ?? m[2] ?? m[3] ?? '');
}

/** The file an import names, in the workspace: as it is written, or with the ending it leaves out. */
function fileNamed(path: string): string {
  const file = ['', '.ts', '.tsx', '/index.ts'].map((ending) => `${path}${ending}`).find((p) => existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isFile());
  if (!file) throw new Error(`${path} is imported, and is not in the repository`);
  return file;
}

/** The workspace's packages, each name with its directory. */
const WORKSPACE = new Map(
  ['apps', 'packages'].flatMap((top) => readdirSync(join(ROOT, top))
    .filter((d) => existsSync(join(ROOT, top, d, 'package.json')))
    .map((d) => [(JSON.parse(readFileSync(join(ROOT, top, d, 'package.json'), 'utf8')) as { name: string }).name, `${top}/${d}`] as const)),
);

/** Every path of the workspace outside the app that the app reads: the files its imports name outside its directory, and its run-time workspace packages. */
function readsFromWorkspace(app: string): string[] {
  const out = new Set<string>();
  // An app's scripts are run by a person in the repository, and are no part of its build
  const scripts = join(ROOT, app, 'scripts');
  for (const file of sources(join(ROOT, app)).filter((path) => !path.startsWith(scripts))) {
    for (const spec of importsOf(readFileSync(file, 'utf8'))) {
      const target = posix(relative(ROOT, resolve(dirname(file), spec)));
      if (!target.startsWith(`${app}/`) && !target.startsWith('..')) out.add(fileNamed(target));
    }
  }
  const manifest = JSON.parse(readFileSync(join(ROOT, app, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
  for (const [name, version] of Object.entries(manifest.dependencies ?? {})) {
    const dir = WORKSPACE.get(name);
    if (version.startsWith('workspace:') && dir) out.add(dir);
  }
  return [...out].sort();
}

/** The paths a Dockerfile copies from the build context (not from another stage). */
function copiedBy(dockerfile: string): string[] {
  return dockerfile.split('\n')
    .filter((line) => /^COPY\s/i.test(line.trim()) && !/--from=/.test(line))
    .flatMap((line) => {
      const parts = line.trim().split(/\s+/).slice(1).filter((p) => !p.startsWith('--'));
      return parts.slice(0, -1).map((p) => p.replace(/^\.\/|\/$/g, '') || '.');
    });
}

const copies = (copied: string[], path: string): boolean => copied.some((c) => c === '.' || c === path || path.startsWith(`${c}/`));

/** What scripts/deployed.mjs counts as the inputs of each image. */
function builtFrom(): Record<string, string[]> {
  const text = readFileSync(join(ROOT, 'scripts/deployed.mjs'), 'utf8');
  const shared = [...(/const SHARED = \[([^\]]*)\]/.exec(text)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
  return Object.fromEntries(SERVICES.map(({ name }) => {
    const list = new RegExp(`^  ${name}: \\[([^\\]]*)\\]`, 'm').exec(text)?.[1] ?? '';
    return [name, [...(list.includes('...SHARED') ? shared : []), ...[...list.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '')]];
  }));
}

describe('what each image is built from', () => {
  const counted = builtFrom();

  it('reads what the apps read from the workspace', () => {
    // the shared brand tokens, imported by both frontends' stylesheets, and the server's workspace packages
    // and how every surface writes, a file of the core that the dashboard reads as it is
    expect(readsFromWorkspace('apps/dashboard')).toEqual(expect.arrayContaining(['packages/brand/tokens.css', 'packages/core/src/words.ts']));
    expect(readsFromWorkspace('apps/website')).toContain('packages/brand/tokens.css');
    expect(readsFromWorkspace('apps/server')).toEqual(expect.arrayContaining(['packages/core', 'packages/engine']));
    expect(importsOf('@import "../../../../packages/brand/tokens.css";\nimport x from "../y.js";\nconst z = require("./z")')).toEqual(['../../../../packages/brand/tokens.css', '../y.js', './z']);
    expect(copiedBy('COPY --from=deps /app/node_modules ./node_modules\nCOPY apps/web/ ./apps/web/\nCOPY a b ./\nCOPY . .')).toEqual(['apps/web', 'a', 'b', '.']);
  });

  it.each(SERVICES)('$name: its Dockerfile copies every path of the workspace it reads, and deployed.mjs counts it', ({ name, app, dockerfile }) => {
    const copied = copiedBy(readFileSync(join(ROOT, dockerfile), 'utf8'));
    const inputs = counted[name] ?? [];
    expect(inputs, `deployed.mjs lists no inputs for ${name}`).toEqual(expect.arrayContaining([app, dockerfile]));
    for (const path of readsFromWorkspace(app)) {
      expect(copies(copied, path), `${dockerfile} does not copy ${path}, which ${app} reads`).toBe(true);
      expect(copies(inputs, path), `scripts/deployed.mjs does not count ${path} as an input of ${name}`).toBe(true);
    }
  });

  it.each(SERVICES)('$name: is built again when what it reads elsewhere changes', ({ app }) => {
    // Found on 2026-12-29: a change to packages/pages left both web apps' builds as they were in the build tool's cache,
    // so the browser check passed or failed on yesterday's. A package the app depends on is followed by the tool itself,
    // and so is each that one depends on
    const { globalDependencies } = JSON.parse(readFileSync(join(ROOT, 'turbo.json'), 'utf8')) as { globalDependencies: string[] };
    const followed = globalDependencies.map((glob) => glob.replace(/\/\*\*$/, ''));
    const known = new Set<string>();
    const follow = (dir: string): void => {
      if (known.has(dir)) return;
      known.add(dir);
      const { dependencies, devDependencies } = JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')) as Partial<Record<'dependencies' | 'devDependencies', Record<string, string>>>;
      for (const name of Object.keys({ ...dependencies, ...devDependencies })) if (WORKSPACE.has(name)) follow(WORKSPACE.get(name)!);
    };
    follow(app);
    expect(readsFromWorkspace(app).filter((path) => !copies(followed, path) && !copies([...known], path))).toEqual([]);
  });
});
