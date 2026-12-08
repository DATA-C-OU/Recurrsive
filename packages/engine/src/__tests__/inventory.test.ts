import { describe, it, expect } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inventory, packageRootsOf, roleOf, scriptOutputs } from '../inventory.js';

describe('file roles', () => {
  it.each([
    ['src/server.ts', 'typescript', 'source'],
    ['lib/router/index.js', 'javascript', 'source'],
    ['examples/online/index.js', 'javascript', 'example'],
    ['packages/web/example/app.tsx', 'typescript', 'example'],
    ['samples/basic.py', 'python', 'example'],
    ['demos/chat/Dockerfile', 'dockerfile', 'example'],
    ['examples/fixtures/data.ts', 'typescript', 'fixture'],
    ['test/app.router.js', 'javascript', 'test'],
    ['src/__tests__/x.test.ts', 'typescript', 'test'],
    ['scripts/release.ts', 'typescript', 'script'],
    ['vendor/lib.js', 'javascript', 'vendored'],
    ['types/index.d.ts', 'typescript', 'generated'],
    ['docs/guide.md', 'markdown', 'docs'],
    ['Dockerfile', 'dockerfile', 'build'],
  ] as const)('%s → %s', (path, language, role) => {
    expect(roleOf(path, language)).toBe(role);
  });

  it('does not treat names that merely contain "example" as examples', () => {
    expect(roleOf('src/exampleService.ts', 'typescript')).toBe('source');
    expect(roleOf('src/examples-api/handler.ts', 'typescript')).toBe('source');
  });
});

describe('symbolic links', () => {
  it('are never followed: a link committed to point outside the checkout is not read', async () => {
    const { mkdtemp, mkdir, writeFile, symlink, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { execFileSync } = await import('node:child_process');
    const { inventory } = await import('../inventory.js');
    const base = await mkdtemp(join(tmpdir(), 'recurrsive-symlink-'));
    try {
      await mkdir(join(base, 'outside'));
      await writeFile(join(base, 'outside', 'secret.ts'), 'export const leaked = "OUTSIDE-THE-CHECKOUT";\n');
      const repo = join(base, 'repo');
      await mkdir(join(repo, 'src'), { recursive: true });
      await writeFile(join(repo, 'src', 'a.ts'), 'export const a = 1;\n');
      await symlink('../../outside/secret.ts', join(repo, 'src', 'linked.ts'));
      await symlink('../outside', join(repo, 'linked-dir'));
      // as a git repository (files listed by git, the link committed as a link) and as a plain directory
      for (const asGit of [true, false]) {
        if (asGit) {
          execFileSync('git', ['init', '-q'], { cwd: repo });
          execFileSync('git', ['add', '-A'], { cwd: repo });
          execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init'], { cwd: repo });
        } else {
          await rm(join(repo, '.git'), { recursive: true, force: true });
        }
        const entries = await inventory(repo);
        expect(entries.map((e) => e.path), asGit ? 'git' : 'walk').toEqual(['src/a.ts']);
        expect(JSON.stringify(entries)).not.toContain('OUTSIDE-THE-CHECKOUT');
      }
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe('scripts are scripts only at the root of the repository or of a package', () => {
  const roots = packageRootsOf(['package.json', 'apps/mcp/package.json', 'packages/core/package.json', 'app/api/chat/tools/route.ts']);

  it('a scripts/, tools/, bin/ or hack/ folder at a root holds scripts', () => {
    expect(roleOf('scripts/release.ts', 'typescript', '', { packageRoots: roots, generated: new Set() })).toBe('script');
    expect(roleOf('tools/gen.ts', 'typescript', '', { packageRoots: roots, generated: new Set() })).toBe('script');
    expect(roleOf('packages/core/scripts/build.mjs', 'javascript', '', { packageRoots: roots, generated: new Set() })).toBe('script');
    expect(roleOf('apps/mcp/bin/run.js', 'javascript', '', { packageRoots: roots, generated: new Set() })).toBe('script');
  });

  it('the same names deeper in a tree are product code: a Next.js route, an MCP server\'s tools', () => {
    expect(roleOf('app/api/chat/tools/route.ts', 'typescript', '', { packageRoots: roots, generated: new Set() })).toBe('source');
    expect(roleOf('apps/mcp/src/tools/analyze.ts', 'typescript', '', { packageRoots: roots, generated: new Set() })).toBe('source');
    expect(roleOf('src/bin/main.ts', 'typescript', '', { packageRoots: roots, generated: new Set() })).toBe('source');
  });
});

describe('files a package script writes are generated, whatever their name', () => {
  it('reads redirections and output flags, resolved from the package directory', () => {
    const outputs = scriptOutputs({
      'db-types': 'supabase gen types typescript --local > supabase/types.ts',
      api: 'openapi-typescript spec.yaml -o src/api/schema.ts',
      bundle: 'esbuild src/index.ts --outfile=dist/out.js && tsc --outDir lib',
      quiet: 'node run.js > /dev/null 2>&1',
      env: 'echo $TOKEN > $OUT',
      append: 'node stamp.js >>stamp.txt',
    }, 'apps/web');
    expect(outputs).toEqual([
      { path: 'apps/web/supabase/types.ts', directory: false },
      { path: 'apps/web/src/api/schema.ts', directory: false },
      { path: 'apps/web/dist/out.js', directory: false },
      { path: 'apps/web/lib', directory: true },
      { path: 'apps/web/stamp.txt', directory: false },
    ]);
  });

  it('marks the committed outputs of a repository\'s scripts as generated', async () => {
    const base = await mkdtemp(join(tmpdir(), 'recurrsive-layout-'));
    try {
      await mkdir(join(base, 'supabase'), { recursive: true });
      await mkdir(join(base, 'lib'), { recursive: true });
      await writeFile(join(base, 'package.json'), JSON.stringify({ scripts: { 'db-types': 'supabase gen types typescript --local > supabase/types.ts', build: 'tsc --outDir lib' } }));
      await writeFile(join(base, 'supabase/types.ts'), 'export type Json = string;\n');
      await writeFile(join(base, 'lib/index.js'), 'exports.a = 1;\n');
      await writeFile(join(base, 'supabase/client.ts'), 'export const client = 1;\n');
      const roles = Object.fromEntries((await inventory(base)).map((e) => [e.path, e.role]));
      expect(roles['supabase/types.ts']).toBe('generated');
      expect(roles['lib/index.js']).toBe('generated');
      expect(roles['supabase/client.ts']).toBe('source');
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});
