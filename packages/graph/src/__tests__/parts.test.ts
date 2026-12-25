/**
 * The map of a system: packages where there are several and folders where
 * there is one, what imports above what it imports, and the circles with the
 * files that close them. Read from the graph as an analysis stores it too.
 */

import { describe, expect, it } from 'vitest';
import { createGraphClient } from '../client.js';
import { circleWords, mapOf, mapWords, partAt, type PartsInput } from '../parts.js';

const file = (path: string, lines = 10) => ({ path, language: path.endsWith('.py') ? 'python' : 'typescript', lines });
/** `a/x.ts > b/y.ts`: a file imports a file; `a/x.ts > @b`: a package by its name. */
const input = (files: string[], imports: string[] = [], packages: Array<[string, string]> = []): PartsInput => ({
  files: files.map((f) => file(f)),
  imports: imports.map((i) => { const [from = '', to = ''] = i.split(' > '); return { from, to, ...(to.startsWith('@') ? { package: true } : {}) }; }),
  packages: packages.map(([dir, name]) => ({ dir, name })),
});
const many = (dir: string, n: number) => Array.from({ length: n }, (_, i) => `${dir}/f${i}.ts`);
const pathsOf = (map: ReturnType<typeof mapOf>) => map.parts.map((p) => p.path);

describe('the parts of a project', () => {
  it('are its packages where it has several, however large one is, each imported by its name', () => {
    const map = mapOf(input(
      [...many('apps/web/src/pages', 40), ...many('apps/web/src/lib', 40), ...many('apps/api/src', 5), ...many('packages/core/src', 3), 'packages/core/index.ts'],
      ['apps/web/src/pages/f0.ts > @core', 'apps/web/src/lib/f0.ts > @core', 'apps/api/src/f1.ts > @core', 'apps/web/src/pages/f0.ts > apps/web/src/lib/f1.ts'],
      [['', 'root'], ['apps/web', '@web'], ['apps/api', '@api'], ['packages/core', '@core']],
    ));
    expect(map.parts.map((p) => [p.path, p.package, p.files, p.layer])).toEqual([['apps/web', '@web', 80, 0], ['apps/api', '@api', 5, 0], ['packages/core', '@core', 4, 1]]);
    expect(map.uses).toEqual([
      { from: 'apps/api', to: 'packages/core', files: 1, by: [{ file: 'apps/api/src/f1.ts', imports: '@core' }] },
      { from: 'apps/web', to: 'packages/core', files: 2, by: [{ file: 'apps/web/src/lib/f0.ts', imports: '@core' }, { file: 'apps/web/src/pages/f0.ts', imports: '@core' }] },
    ]);
    expect(map.circles).toEqual([]);
  });

  it('are the folders of a project that is one package, the large ones opened and the way down to them not named', () => {
    const map = mapOf(input([...many('src/routes', 30), ...many('src/db/models', 5), ...many('src/db/queries', 5), ...many('src/util', 4), 'src/main.ts'], ['src/main.ts > src/routes/f0.ts', 'src/routes/f0.ts > src/db/models/f0.ts'], [['', 'app']]));
    // `src` holds everything: its folders are the parts, and what lies in it by itself is one more
    expect(new Set(pathsOf(map))).toEqual(new Set(['src/routes', 'src/db', 'src/util', 'src/*'].flatMap((p) => (p === 'src/db' ? ['src/db/models', 'src/db/queries'] : [p]))));
    expect(map.parts.find((p) => p.path === 'src/*')).toMatchObject({ files: 1, folders: 0 });
  });

  it('are never more than can be read at once: the largest by themselves, the others together, and any opened by itself', () => {
    const folders = Array.from({ length: 40 }, (_, i) => many(`src/m${String(i).padStart(2, '0')}/inner`, i + 1)).flat();
    const map = mapOf(input(folders));
    expect(map.parts).toHaveLength(16);
    expect(map.parts.reduce((n, p) => n + p.files, 0)).toBe(folders.length);
    expect(pathsOf(map)).toContain('src/m39/inner');
    expect(map.parts.find((p) => p.path === 'src/*')?.files).toBe(25 * 26 / 2);
    expect(mapOf(input(folders), 'nowhere')).toEqual({ within: 'nowhere', parts: [], uses: [], circles: [], unread: 0 });
  });

  it('of a folder are its own, with those outside it that they are connected to', () => {
    const files = [...many('apps/api/src/routes', 6), ...many('apps/api/src/store', 3), ...many('apps/web/src', 9), ...many('packages/core/src', 3)];
    const map = mapOf(input(files, ['apps/api/src/routes/f0.ts > apps/api/src/store/f0.ts', 'apps/api/src/store/f1.ts > @core', 'apps/web/src/f0.ts > @core'],
      [['apps/api', '@api'], ['apps/web', '@web'], ['packages/core', '@core']]), 'apps/api');
    // The website is outside and connected to nothing inside; that it imports core is no matter of this folder's
    expect(map.parts.map((p) => [p.path, p.outside ?? false])).toEqual([['apps/api/src/routes', false], ['apps/api/src/store', false], ['packages/core', true]]);
    expect(map.uses.map((u) => `${u.from} ${u.to}`)).toEqual(['apps/api/src/routes apps/api/src/store', 'apps/api/src/store packages/core']);
  });

  it('that import each other are a circle, and the fewest files that make it so are named', () => {
    const files = [...many('src/routes', 6), ...many('src/events', 3), ...many('src/store', 3), ...many('src/log', 2)];
    const uses = ['src/routes/f0.ts > src/events/f0.ts', 'src/routes/f1.ts > src/events/f0.ts', 'src/routes/f2.ts > src/store/f0.ts', 'src/events/f1.ts > src/store/f0.ts', 'src/events/f2.ts > src/routes/f5.ts', 'src/store/f0.ts > src/log/f0.ts'];
    const map = mapOf(input(files, uses));
    expect(map.circles).toEqual([['src/routes', 'src/events']]);
    expect(map.uses.filter((u) => u.against)).toEqual([{ from: 'src/events', to: 'src/routes', files: 1, against: true, by: [{ file: 'src/events/f2.ts', imports: 'src/routes/f5.ts' }] }]);
    expect(pathsOf(map)).toEqual(['src/routes', 'src/events', 'src/store', 'src/log']);
    expect(circleWords(map)).toEqual(['src/events imports src/routes, against the order: src/events/f2.ts imports src/routes/f5.ts']);
    expect(mapWords(map)[1]).toEqual({ path: 'src/events', is: '3 files, TypeScript', imports: 'src/routes (1, against the order), src/store (1)' });
  });

  it('in files that share nothing but their place close no circle', () => {
    // The entry point and the shared types lie side by side: one imports the pages, the pages import the other
    const map = mapOf(input([...many('src/pages', 6), ...many('src/lib', 4), 'src/app.ts', 'src/types.ts'], ['src/app.ts > src/pages/f0.ts', 'src/pages/f1.ts > src/types.ts', 'src/pages/f2.ts > src/lib/f0.ts']));
    expect(map.circles).toEqual([]);
    expect(map.uses.some((u) => u.against)).toBe(false);
  });

  it('are the same whatever order the files and imports are given in', () => {
    const files = [...many('a/x', 5), ...many('a/y', 5), ...many('b', 7), ...many('c', 2)];
    const imports = ['a/x/f0.ts > b/f0.ts', 'b/f1.ts > a/x/f1.ts', 'a/y/f0.ts > c/f0.ts', 'c/f0.ts > b/f2.ts', 'b/f3.ts > c/f1.ts'];
    expect(mapOf(input([...files].reverse(), [...imports].reverse()))).toEqual(mapOf(input(files, imports)));
  });

  it('are found for any place in the project: the deepest one that holds it', () => {
    const map = mapOf(input([...many('src/a', 6), ...many('src/b', 6), ...many('lib', 6), 'src/main.ts', 'top.ts']));
    expect(['src/a/deep/new.ts', 'src/other.ts', 'src/ab.ts', 'lib/f0.ts', 'elsewhere/x.ts'].map((p) => partAt(map, p))).toEqual(['src/a', 'src/*', 'src/*', 'lib', '*']);
    expect(partAt({ parts: [] }, 'src/a.ts')).toBeUndefined();
  });
});

describe('the map a graph holds', () => {
  it('is of the product\'s own source in languages whose imports are read, and says how many files are not', async () => {
    const client = await createGraphClient({ provider: 'sqlite', sqlitePath: ':memory:' });
    const at = '2026-01-01T00:00:00.000Z';
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const entity = (n: number, type: 'file' | 'module' | 'dependency', name: string, properties: Record<string, unknown>) => ({ id: id(n), type, name, qualified_name: name, source: 'test', properties, tags: [], created_at: at, updated_at: at, last_seen_at: at });
    const source = (n: number, path: string, role = 'source', language = 'typescript') => entity(n, 'file', path, { path, role, language, lines: 10 });
    const imports = (n: number, from: number, to: number) => ({ id: id(n), type: 'imports' as const, source_id: id(from), target_id: id(to), properties: {}, confidence: 1, source: 'test', created_at: at, updated_at: at });
    try {
      await client.upsertMany(
        [source(1, 'apps/web/a.ts'), source(2, 'apps/web/a.test.ts', 'test'), source(3, 'packages/core/b.ts'), source(4, 'packages/core/c.kt', 'source', 'kotlin'),
          entity(5, 'module', '@x/web', { dir: 'apps/web' }), entity(6, 'module', '@x/core', { dir: 'packages/core' }), entity(7, 'dependency', '@x/core', {}), entity(8, 'dependency', 'react', {})],
        [imports(20, 1, 7), imports(21, 1, 8), imports(22, 2, 7), imports(23, 3, 1)],
      );
      const map = await client.map();
      expect(map.parts.map((p) => [p.path, p.files, p.languages])).toEqual([['apps/web', 1, ['TypeScript']], ['packages/core', 1, ['TypeScript']]]);
      expect(map).toMatchObject({ unread: 1, circles: [['apps/web', 'packages/core']] });
      expect((await client.map('apps/web')).unread).toBe(0);
    } finally {
      await client.dispose();
    }
  });
});
