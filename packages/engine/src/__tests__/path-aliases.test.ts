/**
 * Imports through tsconfig/jsconfig path aliases (`@/lib/x`) name files of
 * the repository: they are resolved like relative imports, by the nearest
 * config, so the import graph sees them (a cycle through aliases is a
 * cycle) and they are never taken for packages. Found while checking
 * whether two files that change together import each other: every import
 * of a Next.js app written `@/…` was recorded as a package.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectFacts } from '@recurrsive/core';
import { extractFacts } from '../index.js';

let repo = '';
let facts: ProjectFacts;
const resolvedOf = (file: string): Record<string, string> =>
  Object.fromEntries(facts.imports.filter((i) => i.file === file).map((i) => [i.specifier, i.resolved ? `${i.kind}:${i.resolved}` : i.kind]));

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'recurrsive-aliases-'));
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'web', dependencies: { react: '^19' } }),
    // Root config: `@/*` from the root, `~lib/*` from baseUrl src
    'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: 'src', paths: { '@/*': ['../*'], '~lib/*': ['lib/*'], '#config': ['config/index.ts'] } } }),
    'types/index.ts': "export * from './models';\n",
    'types/models.ts': 'export type Model = string;\n',
    'src/lib/limits.ts': "import type { Model } from '@/types';\nimport { config } from '#config';\nexport const limit = (m: Model) => config.max;\n",
    'src/config/index.ts': 'export const config = { max: 1 };\n',
    'src/app/page.tsx': "import React from 'react';\nimport { limit } from '~lib/limits';\nimport { missing } from '@/nowhere';\nexport const Page = () => <p>{limit('x')}{missing}</p>;\n",
    // A nested app with its own config: its `@/*` means its own src
    'apps/admin/tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
    'apps/admin/src/a.ts': "import { b } from '@/b';\nexport const a = () => b();\n",
    'apps/admin/src/b.ts': "import { a } from '@/a';\nexport const b = (): number => (Math.random() > 2 ? a() : 0);\n",
  };
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(repo, path, '..'), { recursive: true });
    await writeFile(join(repo, path), text);
  }
  facts = await extractFacts(repo, { gitHistory: false });
}, 60_000);

afterAll(() => rm(repo, { recursive: true, force: true }));

describe('path aliases', () => {
  it('resolves an alias to the file it names, against baseUrl, with or without a wildcard', () => {
    expect(resolvedOf('src/lib/limits.ts')).toEqual({ '@/types': 'relative:types/index.ts', '#config': 'relative:src/config/index.ts' });
    expect(resolvedOf('src/app/page.tsx')).toEqual({ react: 'package', '~lib/limits': 'relative:src/lib/limits.ts', '@/nowhere': 'package' });
  });

  it('uses the nearest config, so the same alias means each app\'s own files', () => {
    expect(resolvedOf('apps/admin/src/a.ts')).toEqual({ '@/b': 'relative:apps/admin/src/b.ts' });
  });

  it('puts aliased imports in the import graph: a cycle through aliases is found', async () => {
    const { analyzeProject } = await import('../index.js');
    const run = await analyzeProject(repo, { persist: false, gitHistory: false });
    const cycles = run.findings.filter((f) => f.metadata?.['rule_id'] === 'architecture.import-cycle');
    expect(cycles.map((c) => (c.metadata?.['data'] as { modules: string[] }).modules)).toEqual([['apps/admin/src/a.ts', 'apps/admin/src/b.ts']]);
  });
});
