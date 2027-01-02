import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectedNames, filesRunByHand, fitsPattern, inventory, linterExclusions, packageRootsOf, roleOf, scriptOutputs, SINGLE_PACKAGE } from '../inventory.js';

describe('file roles', () => {
  it.each([
    ['src/server.ts', 'typescript', 'source'],
    ['lib/router/index.js', 'javascript', 'source'],
    ['examples/online/index.js', 'javascript', 'example'],
    ['packages/web/example/app.tsx', 'typescript', 'example'],
    ['samples/basic.py', 'python', 'example'],
    ['.examples/mtls/compose.yml', 'yaml', 'example'],
    ['demos/chat/Dockerfile', 'dockerfile', 'example'],
    ['extra/push-examples/python/index.py', 'python', 'example'],
    ['src/resamples/index.ts', 'typescript', 'source'],
    // What changes a database, one step after another, by whose tool it is or all in one file
    ['db/knex_migrations/2026-05-28-foreign-key.js', 'javascript', 'migration'],
    ['internal/database/migrations.go', 'go', 'migration'],
    ['src/immigrations/index.ts', 'typescript', 'source'],
    // What fills one for whoever develops the product
    ['packages/prisma/seed/initial-seed.ts', 'typescript', 'script'],
    ['packages/prisma/seed-database.ts', 'typescript', 'script'],
    ['db/seeds.rb', 'ruby', 'script'],
    ['src/wallet/seed.ts', 'typescript', 'source'],
    ['examples/fixtures/data.ts', 'typescript', 'fixture'],
    ['test/app.router.js', 'javascript', 'test'],
    ['src/__tests__/x.test.ts', 'typescript', 'test'],
    ['packages/e2e-auth-server/test-keys.ts', 'typescript', 'test'],
    ['apps/web-e2e/src/login.ts', 'typescript', 'test'],
    ['src/e2ee/keys.ts', 'typescript', 'source'],
    ['src/Shop.Tests/Orders.cs', 'csharp', 'test'],
    ['ios/ShopUITests/Login.swift', 'swift', 'test'],
    ['unittests/db.yml', 'yaml', 'test'],
    ['src/latest/index.ts', 'typescript', 'source'],
    ['src/Contest/index.ts', 'typescript', 'source'],
    ['auth/session_fixtures.go', 'go', 'fixture'],
    ['scripts/release.ts', 'typescript', 'script'],
    ['vendor/lib.js', 'javascript', 'vendored'],
    ['types/index.d.ts', 'typescript', 'generated'],
    ['docs/guide.md', 'markdown', 'docs'],
    ['Dockerfile', 'dockerfile', 'build'],
    // A test by the name its own ecosystem's runner gives it, in languages whose code is not read too
    ['gateway/src/http/tests.rs', 'rust', 'test'],
    ['gateway/src/mcp/guardrails_tests.rs', 'rust', 'test'],
    ['gateway/src/retry_test.rs', 'rust', 'test'],
    ['gateway/src/commands/test.rs', 'rust', 'source'],
    ['gateway/src/attests.rs', 'rust', 'source'],
    ['app/src/main/java/shop/OrderTest.java', 'java', 'test'],
    ['app/src/main/java/shop/CheckoutIT.java', 'java', 'test'],
    ['app/src/main/java/shop/Contest.java', 'java', 'source'],
    ['app/src/main/java/shop/KeySpec.java', 'java', 'source'],
    ['app/src/main/scala/shop/OrderSpec.scala', 'scala', 'test'],
    ['Shop/OrderTests.cs', 'csharp', 'test'],
    ['Sources/Shop/OrderTests.swift', 'swift', 'test'],
    ['src/OrderTest.php', 'php', 'test'],
    ['lib/order_spec.rb', 'ruby', 'test'],
    ['lib/order_test.exs', 'elixir', 'test'],
    ['lib/order_test.dart', 'dart', 'test'],
    ['src/order_unittest.cc', 'cpp', 'test'],
    ['web/src/cart.cy.ts', 'typescript', 'test'],
    // What measures or watches the product is not the product: benchmarks, load tests, a monitor's checks
    ['web/src/cart.bench.ts', 'typescript', 'test'],
    ['shop/proxy/scripts/benchmark_router_perf.py', 'python', 'test'],
    ['shop/router_bench.py', 'python', 'test'],
    ['crates/core/benches/parse.rs', 'rust', 'test'],
    ['packages/load/benchmarks/checkout.js', 'javascript', 'test'],
    ['__checks__/home.check.js', 'javascript', 'test'],
    ['shop/benchmarking/report.py', 'python', 'source'],
    // A component shown in its states for a person to look at is an example of it
    ['web/src/Button/Button.stories.tsx', 'typescript', 'example'],
    ['web/src/Button/Button.story.vue', 'vue', 'example'],
    ['web/src/stories.ts', 'typescript', 'source'],
    // What a bundler wrote of a library, kept to be served as it is
    ['backend/static/swagger-ui/swagger-ui-bundle.js', 'javascript', 'generated'],
    ['backend/static/vendor.bundle.js', 'javascript', 'generated'],
    ['web/src/bundle.ts', 'typescript', 'source'],
  ] as const)('%s → %s', (path, language, role) => {
    expect(roleOf(path, language)).toBe(role);
  });

  it('takes a file for a test by what it is written with: a load test, a benchmark, a story\'s own tools', () => {
    expect(roleOf('load/booking.js', 'javascript', "import http from 'k6/http';\nimport { check } from 'k6';\nexport default function () { check(http.get('https://shop.example'), {}); }\n")).toBe('test');
    expect(roleOf('perf/parse.mjs', 'javascript', "import { Bench } from 'tinybench';\nconst bench = new Bench();\n")).toBe('test');
    expect(roleOf('web/src/decorators.tsx', 'typescript', "import { fn } from 'storybook/test';\nexport const withTheme = fn();\n")).toBe('test');
    expect(roleOf('load/locustfile.py', 'python', 'from locust import HttpUser, task\n\nclass Shopper(HttpUser):\n    pass\n')).toBe('test');
    // a type of a tool is no use of it, and a word in the text is no import
    expect(roleOf('web/src/meta.ts', 'typescript', "import type { Meta } from '@storybook/react';\nexport const about = 'k6 and tinybench';\n")).toBe('source');
  });

  it('takes what a bundler wrote for no code of the project, by the line it leaves at the top', () => {
    expect(roleOf('public/viewer.js', 'javascript', '/*! For license information please see viewer.js.LICENSE.txt */\n!(function (e, t) { return t(); })(this, () => 1);\n')).toBe('generated');
    expect(roleOf('src/licenses.ts', 'typescript', "export const NOTE = 'For license information please see viewer.js.LICENSE.txt';\n")).toBe('source');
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
    const base = await mkdtemp(join(tmpdir(), 'symlink-'));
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
    expect(roleOf('scripts/release.ts', 'typescript', '', { ...SINGLE_PACKAGE, packageRoots: roots })).toBe('script');
    expect(roleOf('tools/gen.ts', 'typescript', '', { ...SINGLE_PACKAGE, packageRoots: roots })).toBe('script');
    expect(roleOf('packages/core/scripts/build.mjs', 'javascript', '', { ...SINGLE_PACKAGE, packageRoots: roots })).toBe('script');
    expect(roleOf('apps/mcp/bin/run.js', 'javascript', '', { ...SINGLE_PACKAGE, packageRoots: roots })).toBe('script');
  });

  it('one deeper is a script when a script of its package runs it, and so is what builds or releases the package, wherever it is', () => {
    expect(filesRunByHand({
      release: 'node --no-warnings ./server/scripts/release.js',
      'check:keys': 'yarn build && tsx lib/scripts/keys.ts --strict',
      'build:server': 'NODE_ENV=production cross-env X=1 node ./build.js',
      postinstall: "node 'tools/patch.mjs' || true",
    }, 'apps/api')).toEqual(['apps/api/server/scripts/release.js', 'apps/api/lib/scripts/keys.ts', 'apps/api/build.js', 'apps/api/tools/patch.mjs']);
  });

  it('what a package starts, serves, or runs under a name of its own is the product', () => {
    expect(filesRunByHand({
      start: 'node server.js',
      build: 'tsc && node server.js --warm',
      jobs: 'tsx src/jobs-cli.ts',
      dev: 'tsx watch src/index.ts',
      test: 'vitest run src/a.test.ts',
      outside: 'node ../../../elsewhere/scripts/shared.js',
    }, 'apps/api')).toEqual([]);
  });

  it('gives those files of a repository the role of scripts', async () => {
    const base = await mkdtemp(join(tmpdir(), 'by-hand-'));
    try {
      await mkdir(join(base, 'server/scripts'), { recursive: true });
      await writeFile(join(base, 'package.json'), JSON.stringify({ scripts: { start: 'node server/index.js', release: 'node server/scripts/release.js', build: 'node build.js' } }));
      for (const file of ['server/index.js', 'server/scripts/release.js', 'server/scripts/report.js', 'build.js']) await writeFile(join(base, file), 'export const x = 1;\n');
      const roles = Object.fromEntries((await inventory(base)).map((e) => [e.path, e.role]));
      expect(roles).toMatchObject({ 'server/index.js': 'source', 'server/scripts/release.js': 'script', 'server/scripts/report.js': 'source', 'build.js': 'script' });
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it('the same names deeper in a tree are product code: a Next.js route, an MCP server\'s tools', () => {
    expect(roleOf('app/api/chat/tools/route.ts', 'typescript', '', { ...SINGLE_PACKAGE, packageRoots: roots })).toBe('source');
    expect(roleOf('apps/mcp/src/tools/analyze.ts', 'typescript', '', { ...SINGLE_PACKAGE, packageRoots: roots })).toBe('source');
    expect(roleOf('src/bin/main.ts', 'typescript', '', { ...SINGLE_PACKAGE, packageRoots: roots })).toBe('source');
  });
});

describe('a directory beside the product, for whoever works on it', () => {
  const roles = async (files: Record<string, string>): Promise<Record<string, string>> => {
    const root = await mkdtemp(join(tmpdir(), 'inv-beside-'));
    try {
      for (const [path, text] of Object.entries(files)) {
        await mkdir(join(root, path, '..'), { recursive: true });
        await writeFile(join(root, path), text);
      }
      return Object.fromEntries((await inventory(root)).map((e) => [e.path, e.role]));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  };

  it('holds scripts where nothing of the product takes anything from it', async () => {
    expect(await roles({
      'package.json': '{}', 'server/index.js': "import './auth.js';\nconst names = require('../extra/names.json');\n// see extra/release.mjs", 'extra/names.json': '[]', 'extra/release/lib.mjs': 'export const a = 1;', 'extra/remove-2fa.mts': "import { a } from './release/lib.mjs';",
      'dev/code-generation/gen.py': 'import json', 'src/extra/index.ts': 'export {};',
    })).toMatchObject({ 'extra/release/lib.mjs': 'script', 'extra/remove-2fa.mts': 'script', 'dev/code-generation/gen.py': 'script', 'server/index.js': 'source', 'src/extra/index.ts': 'source' });
  });

  it.each([
    ['a path', { 'src/index.ts': "import { more } from '../extra/more.js';", 'extra/more.ts': 'export const more = 1;' }, 'extra/more.ts'],
    ['a module of Python', { 'app.py': 'from extra.more import more', 'extra/more.py': 'more = 1' }, 'extra/more.py'],
    ['a package of Go', { 'main.go': 'package main\n\nimport (\n\t"example.com/app/tooling"\n)\n', 'tooling/t.go': 'package tooling' }, 'tooling/t.go'],
    ['a package of its own', { 'extra/package.json': '{"name":"extra"}', 'extra/more.ts': 'export {};' }, 'extra/more.ts'],
  ])('is a part of the product where it is taken by %s', async (_, files, path) => {
    expect((await roles(files))[path]).toBe('source');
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
    const base = await mkdtemp(join(tmpdir(), 'layout-'));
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

/**
 * What a project's own linter is told to skip is not code the project holds to
 * its standards: a component kit a generator copied in, a generated client.
 * Found on the first repositories the rules had never run on: a reviewer judged
 * every "unused export" reported inside such a kit false.
 */
describe('files the project\'s own linter is told to skip', () => {
  it('reads Biome\'s negated includes, anchored at the configuration unless they start with **', () => {
    expect(linterExclusions('biome.jsonc', `{
      // comments and a trailing comma are part of the format
      "files": { "includes": ["**/*", "!components/ui", "!!lib/utils.ts", "!**/src/client/**/*",], },
      "linter": { "includes": ["**", "!legacy"] }
    }`)).toEqual(['/components/ui', '/lib/utils.ts', '**/src/client/**/*', '/legacy']);
  });

  it('reads the ignore lists Biome had before version 2, and an .eslintignore\'s lines', () => {
    expect(linterExclusions('biome.json', '{ "files": { "ignore": ["src/gen"] }, "linter": { "ignore": ["**/*.gen.ts"] } }')).toEqual(['/src/gen', '**/*.gen.ts']);
    expect(linterExclusions('web/.eslintignore', '# copied in\nsrc/components/ui\n\n*.gen.ts\n')).toEqual(['src/components/ui', '*.gen.ts']);
  });

  it('takes a container or Compose definition named for tests for a test', () => {
    // Found on a repository the rules had never run on: docker-compose.test.yml sets DISABLE_BOT_CHECK for its tests, which no deployment gets
    for (const name of ['docker-compose.test.yml', 'compose.e2e.yaml', 'docker-compose-ci.yml', 'ops/Dockerfile.test', 'Containerfile.tests']) {
      expect(roleOf(name, name.includes('ocker') && !name.includes('compose') || name.includes('Container') ? 'dockerfile' : 'yaml'), name).toBe('test');
    }
    expect(roleOf('docker-compose.yml', 'yaml')).toBe('config');
    expect(roleOf('docker-compose.prod.yml', 'yaml')).toBe('config');
    expect(roleOf('Dockerfile', 'dockerfile')).toBe('build');
  });

  it('takes code in a directory whose name starts with a dot for a tool\'s configuration, at any depth', () => {
    // Found on the same repositories: `.eloqnt/config.ts`, which a command-line tool loads by its place, reported for an export nothing imports
    expect(roleOf('.eloqnt/config.ts', 'typescript')).toBe('config');
    expect(roleOf('apps/docs/.vitepress/theme/index.ts', 'typescript')).toBe('config');
    expect(roleOf('.storybook/preview.tsx', 'typescript')).toBe('config');
    // a test there is still a test, and a name with a dot inside it is not such a directory
    expect(roleOf('.storybook/__tests__/preview.test.ts', 'typescript')).toBe('test');
    expect(roleOf('src/v1.2/handler.ts', 'typescript')).toBe('source');
  });

  it('says nothing for a configuration that excludes nothing, or is not one', () => {
    expect(linterExclusions('biome.json', '{ "files": { "includes": ["**"] } }')).toEqual([]);
    expect(linterExclusions('biome.json', 'not json')).toEqual([]);
  });

  it('makes them vendored, from the configuration\'s own directory down, and leaves tests and everything else as they were', async () => {
    const base = await mkdtemp(join(tmpdir(), 'notlinted-'));
    try {
      for (const dir of ['web/src/components/ui', 'web/src/client', 'web/src/app', 'web/tests', 'api/src/components/ui']) await mkdir(join(base, dir), { recursive: true });
      await writeFile(join(base, 'web/biome.json'), JSON.stringify({ files: { includes: ['**', '!**/src/components/ui/**/*', '!src/client', '!tests'] } }));
      await writeFile(join(base, 'web/src/components/ui/button.tsx'), 'export const Button = () => null;\n');
      await writeFile(join(base, 'web/src/client/sdk.ts'), 'export const sdk = 1;\n');
      await writeFile(join(base, 'web/src/app/page.tsx'), 'export default function Page() { return null; }\n');
      await writeFile(join(base, 'web/tests/page.test.ts'), 'export {};\n');
      await writeFile(join(base, 'api/src/components/ui/button.tsx'), 'export const Button = () => null;\n');
      const roles = Object.fromEntries((await inventory(base)).map((e) => [e.path, e.role]));
      expect(roles['web/src/components/ui/button.tsx']).toBe('vendored');
      expect(roles['web/src/client/sdk.ts']).toBe('vendored');
      expect(roles['web/src/app/page.tsx']).toBe('source');
      // a test the linter skips is still a test
      expect(roles['web/tests/page.test.ts']).toBe('test');
      // another package's files are not this configuration's to speak for
      expect(roles['api/src/components/ui/button.tsx']).toBe('source');
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe('a file the repository says a tool wrote', () => {
  it('is generated, as git works its .gitattributes out, and one it says was copied in is still read', async () => {
    const root = await mkdtemp(join(tmpdir(), 'declared-'));
    try {
      const files = ['src/client.ts', 'src/schema/tables.ts', 'src/schema/own.ts', 'src/server.ts', 'frontend/app.ts'];
      for (const file of files) {
        await mkdir(join(root, file, '..'), { recursive: true });
        await writeFile(join(root, file), 'export const a = 1;\n');
      }
      // Both ways of writing it, one in a directory of its own, and a later line over an earlier one
      await writeFile(join(root, '.gitattributes'), 'src/client.ts linguist-generated=true\nfrontend/** linguist-vendored\n');
      await writeFile(join(root, 'src/schema/.gitattributes'), '*.ts linguist-generated\nown.ts -linguist-generated\n');
      const roles = async () => Object.fromEntries((await inventory(root)).filter((e) => e.language === 'typescript').map((e) => [e.path, e.role]));
      // Without git nothing reads the declaration
      expect(new Set(Object.values(await roles()))).toEqual(new Set(['source']));
      execFileSync('git', ['init', '-q'], { cwd: root });
      expect(await roles()).toEqual({ 'src/client.ts': 'generated', 'src/schema/tables.ts': 'generated', 'src/schema/own.ts': 'source', 'src/server.ts': 'source', 'frontend/app.ts': 'source' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('a file is read by what it is, not only by its size', () => {
  it('calls JavaScript whose lines are longer than a person writes generated, whatever its name', () => {
    const shaped = (path: string, language: 'javascript' | 'typescript' | 'python', bytes: number, lines: number) => roleOf(path, language, '', undefined, { bytes, lines });
    // a bundle of three lines, and a library of one
    expect(shaped('public/app.js', 'javascript', 50_000, 3)).toBe('generated');
    expect(shaped('proxy/swagger/swagger-ui-bundle.js', 'javascript', 1_485_855, 1)).toBe('generated');
    // code a person wrote: lines of ordinary length
    expect(shaped('public/app.js', 'javascript', 50_000, 1_500)).toBe('source');
    // a short file with one long line is a person's
    expect(shaped('src/reexport.js', 'javascript', 300, 1)).toBe('source');
    // the measure is of JavaScript: nothing else is minified
    expect(shaped('src/table.ts', 'typescript', 50_000, 3)).toBe('source');
    expect(shaped('src/table.py', 'python', 50_000, 3)).toBe('source');
    // a file whose size was not measured is left to its name
    expect(roleOf('public/app.js', 'javascript')).toBe('source');
  });

  it('reads the project\'s own code past a megabyte, measures what it does not read, and does not read a bundle', async () => {
    const base = await mkdtemp(join(tmpdir(), 'large-'));
    try {
      const line = 'value = compute(first_argument, second_argument)\n';
      const written = line.repeat(Math.ceil(1_200_000 / line.length));
      const beyond = line.repeat(Math.ceil(4_100_000 / line.length));
      const bundle = `${'a=b(c,d);'.repeat(140_000)}\n${'e=f(g,h);'.repeat(10)}`;
      const small = `import x from './dep.js';${'a=b(c,d);'.repeat(2_000)}`;
      const rows = 'id,name\n'.repeat(160_000);
      await mkdir(join(base, 'src'), { recursive: true });
      await mkdir(join(base, 'public'), { recursive: true });
      await writeFile(join(base, 'src', 'server.py'), written);
      await writeFile(join(base, 'src', 'beyond.py'), beyond);
      await writeFile(join(base, 'public', 'bundle.js'), bundle);
      await writeFile(join(base, 'public', 'small.js'), small);
      await writeFile(join(base, 'rows.csv'), rows);
      const entries = Object.fromEntries((await inventory(base)).map((e) => [e.path, e]));
      const sha = (text: string): string => createHash('sha256').update(text).digest('hex');

      // 1.2 MB a person wrote: read whole
      expect(entries['src/server.py']).toMatchObject({ role: 'source', bytes: written.length, lines: written.split('\n').length, hash: sha(written), content: written });
      // past the limit for code: not read, and still measured
      expect(entries['src/beyond.py']).toMatchObject({ role: 'source', bytes: beyond.length, lines: beyond.split('\n').length, hash: sha(beyond) });
      expect(entries['src/beyond.py']?.content).toBeUndefined();
      // a bundle is generated by its shape; past a megabyte it is not read for what it imports
      expect(entries['public/bundle.js']).toMatchObject({ role: 'generated', lines: 2, hash: sha(bundle) });
      expect(entries['public/bundle.js']?.content).toBeUndefined();
      // within a megabyte it is, as any file the project builds with and does not maintain
      expect(entries['public/small.js']).toMatchObject({ role: 'generated', content: small });
      // what is not code is not measured past the limit: nothing reads its lines
      expect(entries['rows.csv']).toMatchObject({ bytes: rows.length, lines: 0, hash: '' });
      expect(entries['rows.csv']?.content).toBeUndefined();
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe('a Python package of the product called test', () => {
  // A project about testing names a package after its subject: an application's "Test" object, with its models, views and URLs
  it('is the product\'s when it holds no file a test runner collects, and a directory of tests stays one', async () => {
    const root = await mkdtemp(join(tmpdir(), 'named-test-'));
    const files = [
      'app/__init__.py', 'app/models.py',
      // the product's package for its "Test" object
      'app/test/__init__.py', 'app/test/models.py', 'app/test/ui/__init__.py', 'app/test/ui/views.py',
      // tests a runner finds by their names, and what helps them
      'app/tests/__init__.py', 'app/tests/test_models.py', 'app/tests/helpers.py',
      'lib/tests/__init__.py', 'lib/tests/checks.py', 'lib/tests/conftest.py',
      // not a Python package: tests by their place
      'web/test/app.js', 'scripts/test/run.py',
    ];
    try {
      for (const file of files) {
        await mkdir(join(root, file, '..'), { recursive: true });
        await writeFile(join(root, file), file.endsWith('.py') ? 'x = 1\n' : 'module.exports = 1;\n');
      }
      const roles = Object.fromEntries((await inventory(root)).map((e) => [e.path, e.role]));
      expect(roles).toMatchObject({
        'app/test/models.py': 'source', 'app/test/ui/views.py': 'source', 'app/test/__init__.py': 'source',
        'app/tests/test_models.py': 'test', 'app/tests/helpers.py': 'test',
        'lib/tests/checks.py': 'test', 'lib/tests/conftest.py': 'test',
        'web/test/app.js': 'test', 'scripts/test/run.py': 'test',
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('the Python files a test runner collects', () => {
  it('are those the project tells its runner to collect, beside the names every runner knows', async () => {
    const root = await mkdtemp(join(tmpdir(), 'collected-'));
    const files: Record<string, string> = {
      // pytest is told which files are tests: none of these is named `test_*.py`
      'pyproject.toml': '[tool.pytest.ini_options]\npython_files = ["*_tests.py", "check_*.py"]\n',
      'shop/__init__.py': '', 'shop/cart.py': 'def total(): return 1\n',
      'tests/__init__.py': '', 'tests/cart_tests.py': 'def test_total():\n    assert True\n', 'tests/check_prices.py': 'def test_prices():\n    assert True\n',
      // another project of the repository says it in its own file, for its own directory
      'billing/pytest.ini': '[pytest]\npython_files = spec_*.py\n',
      'billing/__init__.py': '', 'billing/invoices.py': 'X = 1\n',
      'billing/test/__init__.py': '', 'billing/test/spec_invoices.py': 'def test_it():\n    assert True\n',
      // a product package called test, with nothing any runner here is told to collect
      'lab/__init__.py': '', 'lab/test/__init__.py': '', 'lab/test/models.py': 'X = 1\n', 'lab/test/spec_sheet.py': 'X = 1\n',
    };
    try {
      for (const [file, content] of Object.entries(files)) {
        await mkdir(join(root, file, '..'), { recursive: true });
        await writeFile(join(root, file), content);
      }
      const roles = Object.fromEntries((await inventory(root)).map((e) => [e.path, e.role]));
      expect(roles).toMatchObject({
        'shop/cart.py': 'source',
        'tests/__init__.py': 'test', 'tests/cart_tests.py': 'test', 'tests/check_prices.py': 'test',
        'billing/invoices.py': 'source', 'billing/test/__init__.py': 'test', 'billing/test/spec_invoices.py': 'test',
        // `spec_*.py` is what the runner of `billing` collects, not this one's
        'lab/test/models.py': 'source', 'lab/test/spec_sheet.py': 'source',
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reads the names as each kind of file writes them, and fits a file to one however many stars it holds', () => {
    expect(collectedNames('[tool.pytest.ini_options]\npython_files = ["*_tests.py", "check_*.py"]\n')).toEqual(['*_tests.py', 'check_*.py']);
    expect(collectedNames('[pytest]\npython_files = test_*.py *_spec.py\naddopts = -q\n')).toEqual(['test_*.py', '*_spec.py']);
    expect(collectedNames('[tool:pytest]\npython_files =\n    checks_*.py\n    *_it.py\ntestpaths = tests\n')).toEqual(['checks_*.py', '*_it.py']);
    expect(collectedNames('[tool.black]\nline-length = 100\n')).toEqual([]);
    expect(fitsPattern('cart_tests.py', '*_tests.py')).toBe(true);
    expect(fitsPattern('cart_test.py', '*_tests.py')).toBe(false);
    expect(fitsPattern('check_a.py', 'check_?.py')).toBe(true);
    expect(fitsPattern('check_ab.py', 'check_?.py')).toBe(false);
    expect(fitsPattern('spec.py', '*')).toBe(true);
    expect(fitsPattern('', '*')).toBe(true);
    // fifty stars against a name that almost fits: made into a regular expression, this pattern does not end
    expect(fitsPattern(`${'a'.repeat(250)}.py`, `${'*a'.repeat(49)}*b`)).toBe(false);
  });
});

describe('a test is known by what it is written with, wherever it is and whatever it is called', () => {
  const js = (text: string, path = 'src/checkout/harness.tsx') => roleOf(path, 'typescript', text);
  const py = (text: string, path = 'shop/checks.py') => roleOf(path, 'python', text);

  it('by a runner, or what renders or calls the product to look at it, however it is taken', () => {
    expect(js("import { cart } from './cart';\nimport {\n  expect,\n  vi,\n} from \"vitest\";\n")).toBe('test');
    expect(js("import '@testing-library/jest-dom';")).toBe('test');
    expect(js("import { render } from '@testing-library/react';")).toBe('test');
    expect(js("const test = require('node:test');")).toBe('test');
    expect(py('"""Prices."""\nimport os\nimport pytest\n')).toBe('test');
    expect(py('from django.test import TestCase\n')).toBe('test');
    expect(py('import unittest\n\nclass Prices(unittest.TestCase):\n    pass\n')).toBe('test');
  });

  it('and not by a type of one, by a name like one, by a text that has one, or by running others\'', () => {
    expect(js("import type { Mock } from 'vitest';")).toBe('source');
    expect(js("import { Mocked, type MockInstance as M } from 'vitest';\nimport { z } from 'zod';")).toBe('source');
    expect(js("import { defineConfig } from 'vitest/config';")).toBe('source');
    expect(js("import { template } from './vitest';\nexport const code = `const a = 'vitest'`;")).toBe('source');
    expect(py('from unittest.mock import MagicMock\n')).toBe('source');
    expect(py('import unittest\n\ndef run(suite):\n    return unittest.TextTestRunner().run(suite)\n')).toBe('source');
    expect(py('def plugin():\n    import pytest\n    return pytest\n')).toBe('source');
    // What configures the runner is a configuration
    expect(js("import { defineConfig, devices } from '@playwright/test';", 'playwright.config.ts')).toBe('config');
  });

  it('and not where the package is made with it: it asks for it to run, or is a plugin of it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'made-with-'));
    try {
      const write = async (path: string, text: string) => { await mkdir(join(root, path, '..'), { recursive: true }); await writeFile(join(root, path), text); };
      await write('package.json', JSON.stringify({ name: 'shop', devDependencies: { vitest: '1' } }));
      await write('src/harness.ts', "import { vi } from 'vitest';\n");
      await write('packages/matchers/package.json', JSON.stringify({ name: 'matchers', peerDependencies: { vitest: '>=1' } }));
      await write('packages/matchers/src/index.ts', "import { expect } from 'vitest';\n");
      await write('packages/matchers/src/harness.ts', "import { render } from '@testing-library/react';\n");
      await write('packages/pytest-shop/pyproject.toml', '[project.entry-points.pytest11]\nshop = "shop_plugin"\n');
      await write('packages/pytest-shop/shop_plugin/hooks.py', 'import pytest\n');
      const roles = Object.fromEntries((await inventory(root)).map((e) => [e.path, e.role]));
      expect(roles).toMatchObject({
        'src/harness.ts': 'test', 'packages/matchers/src/index.ts': 'source', 'packages/matchers/src/harness.ts': 'test', 'packages/pytest-shop/shop_plugin/hooks.py': 'source',
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
