/**
 * An import written with a name the project defines names a file of the
 * repository, whatever defined the name: a tsconfig (`paths`), a
 * package.json (`imports`, Node's own names, each starting with `#`), or the
 * framework the project is built with (SvelteKit's `$lib`, Nuxt's `~` and
 * `~~`). Such an import is in the import graph like a relative one, what it
 * uses is in use, and it is never taken for a package. And the files a
 * framework starts from by their place are in use though nothing imports
 * them. Repositories on disk, analyzed whole.
 *
 * Found on a project that names its own code `#app/…` in its package.json:
 * none of its 344 such imports was joined to a file, and 52 of its exports
 * were reported as used by nothing.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';
import type { AnalysisRun } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function analyzed(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'defined-names-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false });
}

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
/** What each import of a file was joined to: the file of the repository, or how the import is read when it is none. */
const joined = (run: AnalysisRun, file: string): Record<string, string> =>
  Object.fromEntries(run.facts.imports.filter((i) => i.file === file).map((i) => [i.specifier, i.resolved ?? `${i.kind}${i.packageName ? ` ${i.packageName}` : ''}`]));
const findings = (run: AnalysisRun, ruleId: string): string[] =>
  run.findings.filter((f) => f.metadata?.['rule_id'] === ruleId).map((f) => f.description.split('\n\n')[0]!).sort();

describe('a name a package.json defines for its own code', () => {
  const SHOP = {
    'package.json': JSON.stringify({
      name: 'shop', private: true, scripts: { start: 'node server.js' },
      imports: {
        '#app/*': './app/*',
        // a name for one kind of file, with what follows the star kept
        '#internal/*.js': './src/internal/*.js',
        // a name that leads into what the build writes leads to its source
        '#lib/*': './dist/lib/*.js',
        // by where the code runs: the file of this package is the one read
        '#crypto': { node: 'node:crypto', default: './app/polyfills/crypto.ts' },
        // another package under a name of the project's own: that package, with the path in it
        '#fetch': 'undici',
        '#db/*': '@shop/database/*',
        '#files': 'node:fs/promises',
      },
      dependencies: { express: '^5.0.0', '@shop/database': '^1.0.0', 'left-over': '^1.0.0' },
    }),
    'server.ts': lines(
      "import express from 'express';",
      "import { total } from '#app/cart.ts';",
      "import { format } from '#app/money';",
      "import { audit } from '#internal/audit.js';",
      "import { parse } from '#lib/dates';",
      "import { digest } from '#crypto';",
      "import { fetch } from '#fetch';",
      "import { users } from '#db/users';",
      "import { readFile } from '#files';",
      "import register from 'virtual:pwa-register';",
      '',
      'export const app = express();',
      'app.get("/total", (_req, res) => { res.json({ total: format(total([])), at: parse(""), by: digest(""), audit, fetch, register, users, readFile }); });',
    ),
    'app/cart.ts': lines('export const total = (items: number[]): number => items.length;', 'export const discount = (n: number): number => n;'),
    'app/money.ts': lines('export const format = (n: number): string => String(n);'),
    'app/polyfills/crypto.ts': lines('export const digest = (text: string): string => text;'),
    'src/internal/audit.ts': lines('export const audit = (): void => undefined;'),
    'src/lib/dates.ts': lines('export const parse = (text: string): number => text.length;'),
  };

  it('is joined to the file it names: by its pattern, through a build directory to the source, and by the first target that is a file', async () => {
    const run = await analyzed(SHOP);
    expect(joined(run, 'server.ts')).toEqual({
      express: 'package express',
      '#app/cart.ts': 'app/cart.ts',
      '#app/money': 'app/money.ts',
      '#internal/audit.js': 'src/internal/audit.ts',
      '#lib/dates': 'src/lib/dates.ts',
      '#crypto': 'app/polyfills/crypto.ts',
      // a name for a package is an import of that package; for a module of the runtime, of that module
      '#fetch': 'package undici',
      '#db/users': 'package @shop/database',
      '#files': 'builtin',
      // what no manifest defines names no file and no package
      'virtual:pwa-register': 'package',
    });
  });

  it('counts what is imported by such a name as used, and says nothing of the name as a package', async () => {
    const run = await analyzed(SHOP);
    // `total` is used through `#app/cart.ts`; `discount`, beside it, by nothing
    expect(findings(run, 'architecture.unused-export')).toEqual(['`discount` is exported from app/cart.ts, and no product code uses it.']);
    // the package a name stands for is held to the manifest as any other: `undici` is imported as `#fetch` and declared nowhere,
    // `@shop/database` is used through `#db/users`, and nothing uses `left-over`
    expect(findings(run, 'dependency.undeclared-import')).toEqual(['package.json does not declare `undici`, imported by 1 file.']);
    expect(findings(run, 'dependency.unused-runtime-dependency').join(' ')).toMatch(/`left-over`/);
    expect(findings(run, 'dependency.unused-runtime-dependency').join(' ')).not.toMatch(/shop\/database/);
  });

  it('is read from the manifest nearest the file that defines a matching name, whatever a tsconfig beside it defines', async () => {
    const run = await analyzed({
      'package.json': JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*'], imports: { '#shared/*': './shared/*' } }),
      'shared/names.ts': lines('export const name = "root";'),
      'packages/api/package.json': JSON.stringify({ name: 'api', imports: { '#db/*': './src/db/*' } }),
      // a config that defines names of its own does not hide those the manifests define
      'packages/api/tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
      'packages/api/src/db/users.ts': lines('export const users = (): string[] => [];'),
      'packages/api/src/index.ts': lines("import { users } from '#db/users';", "import { name } from '#shared/names';", "import { helper } from '@/helper';", 'export const run = () => [users(), name, helper];'),
      'packages/api/src/helper.ts': lines('export const helper = 1;'),
      'packages/web/package.json': JSON.stringify({ name: 'web', imports: { '#db/*': './lib/db/*' } }),
      'packages/web/lib/db/users.ts': lines('export const users = (): string[] => ["web"];'),
      'packages/web/main.ts': lines("import { users } from '#db/users';", 'export const run = () => users();'),
    });
    expect(joined(run, 'packages/api/src/index.ts')).toEqual({ '#db/users': 'packages/api/src/db/users.ts', '#shared/names': 'shared/names.ts', '@/helper': 'packages/api/src/helper.ts' });
    // the same name in another package is that package's own
    expect(joined(run, 'packages/web/main.ts')).toEqual({ '#db/users': 'packages/web/lib/db/users.ts' });
  });
});

describe('a name a framework defines in every project built with it', () => {
  it('SvelteKit: `$lib` is the project\'s `src/lib`, and what the framework itself provides is no package', async () => {
    const run = await analyzed({
      'package.json': JSON.stringify({ name: 'board', private: true, devDependencies: { '@sveltejs/kit': '^2.0.0', svelte: '^5.0.0' } }),
      'src/lib/index.ts': lines('export const title = "Board";'),
      'src/lib/server/db.ts': lines('export const rows = (): string[] => [];'),
      'src/lib/workers/render.ts': lines('export const render = (): void => undefined;'),
      'src/routes/api/rows/+server.ts': lines(
        "import { json } from '@sveltejs/kit';",
        "import { title } from '$lib';",
        "import { rows } from '$lib/server/db';",
        "import Render from '$lib/workers/render?worker';",
        "import { env } from '$env/dynamic/private';",
        "import { building } from '$app/environment';",
        '',
        'export const GET = () => json({ title, rows: rows(), env, building, Render });',
      ),
    });
    expect(joined(run, 'src/routes/api/rows/+server.ts')).toEqual({
      '@sveltejs/kit': 'package @sveltejs/kit',
      '$lib': 'src/lib/index.ts',
      '$lib/server/db': 'src/lib/server/db.ts',
      // what a bundler is asked of the module is not part of its name
      '$lib/workers/render?worker': 'src/lib/workers/render.ts',
      '$env/dynamic/private': 'package',
      '$app/environment': 'package',
    });
    expect(findings(run, 'dependency.undeclared-import')).toEqual([]);
  });

  it('Nuxt: `~` is the source directory, `app` where the project has one, and `~~` the project itself', async () => {
    const laidOutFor4 = await analyzed({
      'package.json': JSON.stringify({ name: 'site', private: true, dependencies: { nuxt: '^4.0.0' } }),
      'app/composables/cart.ts': lines('export const useCart = () => [];'),
      'shared/types.ts': lines('export type Item = { id: string };'),
      'server/utils/db.ts': lines('export const db = { items: (): string[] => [] };'),
      'server/api/items.get.ts': lines(
        "import { useCart } from '~/composables/cart';",
        "import { db } from '~~/server/utils/db';",
        "import type { Item } from '#shared/types';",
        "import { db as again } from '#server/utils/db';",
        "import { useRuntimeConfig } from '#imports';",
        '',
        'export default defineEventHandler((): Item[] => { useCart(); useRuntimeConfig(); return [db.items(), again].flat() as never; });',
      ),
    });
    expect(joined(laidOutFor4, 'server/api/items.get.ts')).toEqual({
      '~/composables/cart': 'app/composables/cart.ts',
      '~~/server/utils/db': 'server/utils/db.ts',
      '#shared/types': 'shared/types.ts',
      '#server/utils/db': 'server/utils/db.ts',
      '#imports': 'package',
    });
    expect(findings(laidOutFor4, 'dependency.undeclared-import')).toEqual([]);

    const laidOutBefore = await analyzed({
      'package.json': JSON.stringify({ name: 'site', private: true, dependencies: { nuxt: '^3.0.0' } }),
      'composables/cart.ts': lines('export const useCart = () => [];'),
      'server/api/items.get.ts': lines("import { useCart } from '@/composables/cart';", 'export default defineEventHandler(() => useCart());'),
    });
    expect(joined(laidOutBefore, 'server/api/items.get.ts')).toEqual({ '@/composables/cart': 'composables/cart.ts' });
  });

  it('is not defined in a project that is not built with the framework', async () => {
    const run = await analyzed({
      'package.json': JSON.stringify({ name: 'plain', private: true, dependencies: { express: '^5.0.0' } }),
      'src/lib/x.ts': lines('export const x = 1;'),
      'app/y.ts': lines('export const y = 1;'),
      'server.ts': lines("import { x } from '$lib/x';", "import { y } from '~/y';", 'export const both = [x, y];'),
    });
    expect(joined(run, 'server.ts')).toEqual({ '$lib/x': 'package', '~/y': 'package' });
  });
});

describe('the files a framework starts from', () => {
  const app = (dependency: string, files: Record<string, string>): Record<string, string> => ({
    'package.json': JSON.stringify({ name: 'app', private: true, scripts: { dev: 'vite dev' }, devDependencies: { [dependency]: '^1.0.0' } }),
    ...files,
  });
  const unused = (run: AnalysisRun): string[] => findings(run, 'architecture.unused-export');
  const component = lines('export default function App() { return null; }');

  it('are in use though nothing imports them: React Router\'s and Remix\'s root, route list and entries, SolidStart\'s application and entries', async () => {
    const reactRouter = await analyzed(app('@react-router/dev', {
      'app/root.tsx': lines('export const links = () => [];', 'export function Layout() { return null; }', component),
      'app/routes.ts': lines("import { index } from '@react-router/dev/routes';", "export default [index('./home.tsx')];"),
      'app/entry.server.tsx': lines('export const streamTimeout = 5000;', 'export default function handleRequest() { return new Response(""); }'),
      'app/entry.client.tsx': lines('export const started = true;'),
      'app/home.tsx': component,
      'app/unused.ts': lines('export const nothing = 1;'),
    }));
    expect(unused(reactRouter)).toEqual(['No product code imports app/unused.ts, which exports `nothing`.']);

    const remix = await analyzed(app('@remix-run/dev', {
      'app/root.tsx': lines('export const links = () => [];', component),
      'app/routes.ts': lines('export default [];'),
      'app/entry.server.tsx': lines('export default function handleRequest() { return new Response(""); }'),
      'app/unused.ts': lines('export const nothing = 1;'),
    }));
    expect(unused(remix)).toEqual(['No product code imports app/unused.ts, which exports `nothing`.']);

    const solidStart = await analyzed(app('@solidjs/start', {
      'src/app.tsx': component,
      'src/entry-server.tsx': lines('export default () => null;'),
      'src/entry-client.tsx': lines('export const mounted = true;'),
      'src/unused.ts': lines('export const nothing = 1;'),
    }));
    expect(unused(solidStart)).toEqual(['No product code imports src/unused.ts, which exports `nothing`.']);
  });

  it('are a project\'s own files where the framework is not what it is built with', async () => {
    const run = await analyzed({
      'package.json': JSON.stringify({ name: 'plain', private: true, main: 'src/main.ts', scripts: { start: 'node src/main.ts' }, dependencies: { express: '^5.0.0' } }),
      'src/main.ts': lines("import express from 'express';", 'export const server = express();'),
      // nothing imports it, and nothing here loads a file called so by its place
      'src/app.tsx': component,
    });
    expect(unused(run)).toEqual(['No product code imports src/app.tsx, which exports the default export.']);
  });
});
