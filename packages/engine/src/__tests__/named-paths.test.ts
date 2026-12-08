/**
 * Files named by their path other than by an import: what a manifest
 * script, a container or CI command, a tool's configuration or a path
 * written in code runs or loads. Read from real file contents.
 */

import { describe, it, expect } from 'vitest';
import type { ImportFact } from '@recurrsive/core';
import { namedByPath } from '../extract/named-paths.js';
import { languageOf, roleOf, type InventoryEntry } from '../inventory.js';

function entry(path: string, content = ''): InventoryEntry {
  const language = languageOf(path);
  return { path, absPath: `/repo/${path}`, language, role: roleOf(path, language), bytes: content.length, lines: content.split('\n').length, hash: '', content };
}

const imp = (file: string, specifier: string): ImportFact => ({ file, specifier, kind: 'relative', typeOnly: false, dynamic: false, loc: { file, line: 1, column: 1 } });

describe('files named by their path', () => {
  it('reads a manifest\'s scripts, mapping a build output to its source', () => {
    const named = namedByPath([
      entry('package.json', JSON.stringify({ scripts: { seed: 'tsx src/db/seed.ts', start: 'node dist/server.js', lint: 'eslint .', job: 'node --import ./register.mjs dist/jobs/nightly.js' } })),
      entry('src/db/seed.ts'), entry('src/server.ts'), entry('src/jobs/nightly.ts'), entry('register.mjs'), entry('src/unrelated.ts'),
    ], [], ['']);
    expect(Object.fromEntries(named)).toEqual({ 'src/db/seed.ts': 'package.json', 'src/server.ts': 'package.json', 'src/jobs/nightly.ts': 'package.json', 'register.mjs': 'package.json' });
  });

  it('reads a path from the directory of the file that writes it, from its package, and from the root', () => {
    const named = namedByPath([
      entry('apps/api/package.json', JSON.stringify({ name: 'api', scripts: { migrate: 'tsx src/migrate.ts' } })),
      entry('apps/api/src/migrate.ts'), entry('apps/api/src/server.ts'), entry('apps/api/src/worker.ts'),
      entry('Dockerfile', 'FROM node:22\nWORKDIR /app\nCMD ["node", "apps/api/dist/server.js"]\n'),
      entry('.github/workflows/ci.yml', 'jobs:\n  check:\n    steps:\n      - run: node apps/api/dist/worker.js --once\n'),
    ], [], ['', 'apps/api']);
    expect(Object.fromEntries(named)).toEqual({ 'apps/api/src/migrate.ts': 'apps/api/package.json', 'apps/api/src/server.ts': 'Dockerfile', 'apps/api/src/worker.ts': '.github/workflows/ci.yml' });
  });

  it('reads the paths code and tool configuration write: a worker\'s file, a build\'s entries, a test setup', () => {
    const named = namedByPath([
      entry('src/pool.ts', "import { run } from './run.js';\nexport const w = new Worker(new URL('./worker.ts', import.meta.url));\nconst child = fork(join(here, 'child.js'));\n"),
      entry('src/worker.ts'), entry('src/child.ts'), entry('src/run.ts'),
      entry('tsup.config.ts', "export default { entry: ['src/cli.ts', 'src/index.ts'] };\n"), entry('src/cli.ts'), entry('src/index.ts'),
      entry('vitest.config.ts', "export default { test: { setupFiles: ['./test/setup.ts'] } };\n"), entry('test/setup.ts'),
    ], [imp('src/pool.ts', './run.js')], ['']);
    expect(Object.fromEntries(named)).toEqual({
      'src/worker.ts': 'src/pool.ts',
      'src/child.ts': 'src/pool.ts', // the directory is computed: the one file called child is the one meant
      'src/cli.ts': 'tsup.config.ts', 'src/index.ts': 'tsup.config.ts',
      'test/setup.ts': 'vitest.config.ts',
    });
    // An import is not a naming by path: './run.js' is in the import graph, with what it takes
    expect(named.has('src/run.ts')).toBe(false);
  });

  it('reads a path written without its extension in configuration: a function\'s handler, a module to start', () => {
    const named = namedByPath([
      entry('serverless.yml', 'functions:\n  create:\n    handler: src/handlers/order.create\n  health:\n    handler: health.check\n'),
      entry('src/handlers/order.ts'), entry('src/health.ts'),
      entry('nodemon.json', JSON.stringify({ exec: 'node -r ts-node/register apps/api/src/main' })), entry('apps/api/src/main.ts'),
      entry('package.json', JSON.stringify({ name: 'svc', dependencies: { '@scope/order': '1.0.0' } })), entry('src/unrelated.ts'),
    ], [], ['']);
    expect(Object.fromEntries(named)).toEqual({ 'src/handlers/order.ts': 'serverless.yml', 'src/health.ts': 'serverless.yml', 'apps/api/src/main.ts': 'nodemon.json' });
  });

  it('a bare file name names a file only when one file of the repository is called that', () => {
    const files = [entry('scripts/build.mjs', "const out = join(dist, 'index.js');\nconst ref = join(dist, 'reference.js');\n"), entry('a/src/index.ts'), entry('b/src/index.ts'), entry('a/src/reference.ts')];
    expect(Object.fromEntries(namedByPath(files, [], ['']))).toEqual({ 'a/src/reference.ts': 'scripts/build.mjs' });
    expect(namedByPath([...files, entry('b/src/reference.ts')], [], ['']).size).toBe(0);
  });

  it('does not read tests, documents, data files or a file\'s naming of itself; the first file by path is the one given', () => {
    const named = namedByPath([
      entry('src/__tests__/a.test.ts', "vi.mock('../a.ts');\nconst p = './src/a.ts';\n"),
      entry('README.md', 'Run `node src/a.ts`.\n'),
      entry('data/labels.json', JSON.stringify({ file: 'src/a.ts' })),
      entry('src/a.ts', "export const self = 'src/a.ts';\n"),
      entry('src/b.ts'),
      entry('z.config.ts', "export default { entry: 'src/b.ts' };\n"), entry('a.config.ts', "export default { entry: 'src/b.ts' };\n"),
    ], [], ['']);
    expect(Object.fromEntries(named)).toEqual({ 'src/b.ts': 'a.config.ts' });
  });
});
