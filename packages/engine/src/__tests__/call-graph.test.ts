/**
 * The call graph: calls as files write them, resolved across a project, and
 * what a request reaches through them. Built for a defect none of the rules
 * named: an analysis ran on the thread that answered requests, and held the
 * server for 50 s (fixed by moving it to a worker). Each test writes a small
 * repository to disk and reads it with the real extractor.
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FactIndex, allRules } from '#analyzers';
import { extractFacts } from '../facts.js';
import { extractTypeScript } from '../extract/typescript.js';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

/** A repository of the given files (a fastify server unless a manifest says otherwise). */
async function repo(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'calls-'));
  roots.push(root);
  const all = { 'package.json': JSON.stringify({ name: 'server', private: true, dependencies: { fastify: '^5' } }), ...files };
  for (const [path, content] of Object.entries(all)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

/** What the blocking-work rule says of a repository: one message per file. */
async function blockingWork(files: Record<string, string>): Promise<string[]> {
  const facts = await extractFacts(await repo(files), {});
  const rule = allRules().find((r) => r.id === 'performance.blocking-work')!;
  return rule.check(facts, new FactIndex(facts)).map((h) => h.message).sort();
}

describe('the call graph follows calls across a project', () => {
  it('stops at a function whose result is kept: by the wrapper\'s own code, or by a library\'s name for one', async () => {
    const serving = (version: string, ...more: string[]): Record<string, string> => ({
      'src/server.ts': ["import Fastify from 'fastify'", "import { version } from './version.js'", 'const app = Fastify()', "app.get('/version', async () => version())"].join('\n'),
      'src/version.ts': ["import { readFileSync } from 'node:fs'", "import { memoize } from 'lodash-es'", ...more, `export const version = ${version}`].join('\n'),
    });
    const read = "() => String(readFileSync('version'))";
    const once = 'const once = (make: () => string) => { let value: string | undefined; return () => (value ??= make()) }';
    const reached = ["1 call in src/version.ts holds the server's thread until done (readFileSync). GET /version reaches it: GET /version → version() → readFileSync()."];
    expect(await blockingWork(serving(`once(${read})`, once))).toEqual([]);
    expect(await blockingWork(serving(`memoize(${read})`))).toEqual([]);
    // one that says it by name and calls it every time, and one that only times it, keep nothing
    expect(await blockingWork(serving(`once(${read})`, 'function once(make: () => string) { return () => make() }'))).toEqual(reached);
    expect(await blockingWork(serving(`timed(${read})`, 'function timed(make: () => string) { return () => { const at = Date.now(); const made = make(); log(Date.now() - at); return made } }'))).toEqual(reached);
  });

  it('from a route through a local function, an import, a barrel and a method, to a blocking call', async () => {
    const said = await blockingWork({
      'src/server.ts': [
        "import Fastify from 'fastify'",
        "import { render } from './pages/index.js'",
        'const app = Fastify()',
        "app.get('/page', async () => page())",
        'function page() { return render() }',
      ].join('\n'),
      'src/pages/index.ts': "export * from './render.js'",
      'src/pages/render.ts': [
        "import { Templates } from '../templates.js'",
        'const templates = new Templates()',
        'export function render() { return templates.load() }',
      ].join('\n'),
      'src/templates.ts': [
        "import { readFileSync } from 'node:fs'",
        'export class Templates {',
        "  load() { return this.read('page.html') }",
        "  read(name: string) { return readFileSync(name, 'utf8') }",
        '}',
      ].join('\n'),
    });
    expect(said).toEqual([
      "1 call in src/templates.ts holds the server's thread until done (readFileSync). GET /page reaches it: GET /page → page() → render() → templates.load() → this.read() → readFileSync().",
    ]);
  });

  it('counts compilers and parsers as work that holds the thread, and a UI library\'s flushSync as none', async () => {
    const said = await blockingWork({
      'src/server.ts': [
        "import Fastify from 'fastify'",
        "import ts from 'typescript'",
        'const app = Fastify()',
        "app.post('/check', async (req) => ts.createSourceFile('a.ts', String(req.body), ts.ScriptTarget.Latest))",
      ].join('\n'),
    });
    expect(said).toEqual([
      "1 call in src/server.ts holds the server's thread until done (createSourceFile). POST /check reaches it: POST /check → createSourceFile().",
    ]);
    const ui = extractTypeScript('src/row.tsx', "import { flushSync } from 'react-dom'\nexport function Row() { flushSync(() => {}); return null }");
    expect(ui.performance).toEqual([]);
  });

  it('still reports work behind a flag that is cleared again, which keeps out a second caller only while it runs', async () => {
    const said = await blockingWork({
      'src/server.ts': [
        "import Fastify from 'fastify'",
        "import { readFileSync } from 'node:fs'",
        'const app = Fastify()',
        'let busy = false',
        "function reload() { if (busy) return; busy = true; readFileSync('config.json'); busy = false }",
        "app.post('/reload', async () => { reload(); return { ok: true } })",
      ].join('\n'),
    });
    expect(said).toEqual([
      "1 call in src/server.ts holds the server's thread until done (readFileSync). POST /reload reaches it: POST /reload → reload() → readFileSync().",
    ]);
  });

  it('starts from request hooks and from handlers a helper wraps', async () => {
    const said = await blockingWork({
      'src/server.ts': [
        "import Fastify from 'fastify'",
        "import { existsSync } from 'node:fs'",
        'const app = Fastify()',
        'app.setNotFoundHandler(async (req, reply) => (existsSync(req.url) ? reply.send() : reply.code(404).send()))',
      ].join('\n'),
      'src/express.ts': [
        "import express from 'express'",
        "import { statSync } from 'node:fs'",
        'const router = express.Router()',
        'declare function asyncHandler(f: unknown): never',
        "router.get('/size', asyncHandler(async (req, res) => res.json(statSync('x').size)))",
      ].join('\n'),
    });
    expect(said).toEqual([
      "1 call in src/express.ts holds the server's thread until done (statSync). GET /size reaches it: GET /size → statSync().",
      "1 call in src/server.ts holds the server's thread until done (existsSync). app.setNotFoundHandler reaches it: app.setNotFoundHandler → existsSync().",
    ]);
  });

  it('says nothing of work done once per process, at startup or in another thread', async () => {
    const said = await blockingWork({
      'src/server.ts': [
        "import Fastify from 'fastify'",
        "import { readFileSync } from 'node:fs'",
        "import { Worker } from 'node:worker_threads'",
        'const app = Fastify()',
        'let manifest: string | undefined',
        'let schema: string | undefined',
        "function readManifest() { if (manifest) return manifest; manifest = readFileSync('m.json', 'utf8'); return manifest }",
        "function readSchema() { return (schema ??= readFileSync('s.json', 'utf8')) }",
        'let ready = false',
        "function prepare() { if (!ready) { readFileSync('wasm.bin'); ready = true } }",
        // Outline's plugin loader: returns while its flag is set, and sets it once it has run
        "class Plugins { private static loaded = false; static load() { if (this.loaded) { return; } readFileSync('plugins.json'); this.loaded = true } }",
        "export async function start() { const page = readFileSync('index.html', 'utf8'); await app.listen({ port: 3000 }); return page }",
        "app.get('/manifest', async () => { prepare(); Plugins.load(); return readManifest() + readSchema() })",
        "app.post('/analyze', async () => { new Worker(new URL('./worker.js', import.meta.url)); return { started: true } })",
      ].join('\n'),
      'src/worker.ts': [
        "import { readFileSync } from 'node:fs'",
        "export function analyze() { return readFileSync('big.json', 'utf8') }",
        'analyze()',
      ].join('\n'),
    });
    expect(said).toEqual([]);
  });

  it('never follows a call on what a package from outside the repository made, by its name alone', async () => {
    const said = await blockingWork({
      'src/server.ts': [
        "import Fastify from 'fastify'",
        "import Anthropic from '@anthropic-ai/sdk'",
        'const app = Fastify()',
        'class Model {',
        '  private readonly client: Anthropic',
        '  constructor(client?: Anthropic) { this.client = client ?? new Anthropic() }',
        '  complete() { return this.client.messages.create({ model: "m", max_tokens: 1, messages: [] }) }',
        '}',
        "app.post('/explain', async () => new Model().complete())",
      ].join('\n'),
      'src/okta.ts': [
        "import { generateKeyPairSync } from 'node:crypto'",
        "export class Okta { create() { return generateKeyPairSync('ed25519') } }",
      ].join('\n'),
    });
    expect(said).toEqual([]);
  });

  // Outline: `Collection.build(…)` and `this.build(…)`, Sequelize's inherited static, were followed to the build script's `build()`
  it('follows a member a class does not declare, which it inherits, to methods only, never to a function of that name', async () => {
    const said = await blockingWork({
      'src/server.ts': [
        "import Fastify from 'fastify'",
        "import { Collection, Revision } from './models'",
        'const app = Fastify()',
        "app.post('/collections', async () => Collection.build({ name: 'x' }))",
        "app.post('/revisions', async () => Revision.fromDocument())",
        "app.get('/settings', async () => Revision.settings())",
      ].join('\n'),
      'src/models.ts': [
        "import { Model } from 'sequelize'",
        'export class Collection extends Model {}',
        'class Stored extends Model { static settings() { return readFileSync(\'settings.json\', \'utf8\') } }',
        "import { readFileSync } from 'node:fs'",
        'export class Revision extends Stored { static fromDocument() { return this.build({}) } }',
      ].join('\n'),
      'build.ts': [
        "import { readdirSync } from 'node:fs'",
        "export function build() { return readdirSync('plugins') }",
      ].join('\n'),
    });
    expect(said).toEqual([
      "1 call in src/models.ts holds the server's thread until done (readFileSync). GET /settings reaches it: GET /settings → Revision.settings() → readFileSync().",
    ]);
  });

  it('never takes an object\'s method for a static one of the same name, which is called on its class', async () => {
    const files = (call: string) => ({
      'package.json': JSON.stringify({ name: 'shop', private: true, dependencies: { fastify: '^5' } }),
      'src/cache.ts': [
        "import { openSync } from 'node:fs'",
        "export class Cache { static open(path: string) { return openSync(path, 'r') }; static read = (path: string) => openSync(path, 'r') }",
      ].join('\n'),
      'src/server.ts': [
        "import Fastify from 'fastify'",
        "import { Cache } from './cache.js'",
        'declare const tracker: { open(title: string): Promise<string>; read(id: string): Promise<string> }',
        'const app = Fastify()',
        `app.post('/issues', async () => ${call})`,
      ].join('\n'),
    });
    expect(await blockingWork(files("tracker.open('x')"))).toEqual([]);
    expect(await blockingWork(files("tracker.read('x')"))).toEqual([]);
    expect(await blockingWork(files("Cache.open('x')"))).toEqual([expect.stringContaining('POST /issues → Cache.open() → openSync()')]);
  });

  it('follows a method by its name alone only into packages the caller depends on', async () => {
    const files = {
      'package.json': JSON.stringify({ name: 'root', private: true, workspaces: ['apps/*', 'packages/*'] }),
      'apps/server/package.json': JSON.stringify({ name: 'server', private: true, dependencies: { fastify: '^5', engine: '*' } }),
      'apps/server/src/server.ts': [
        "import Fastify from 'fastify'",
        'const app = Fastify()',
        'declare const state: { runAnalysis(): unknown }',
        "app.post('/analyze', async () => state.runAnalysis())",
      ].join('\n'),
      'apps/cli/package.json': JSON.stringify({ name: 'cli', private: true, dependencies: { commander: '^12' } }),
      'apps/cli/src/state.ts': [
        "import { readFileSync } from 'node:fs'",
        "export class CliState { runAnalysis() { return readFileSync('x', 'utf8') } }",
      ].join('\n'),
    };
    expect(await blockingWork(files)).toEqual([]);
    const reachable = await blockingWork({
      ...files,
      'apps/server/package.json': JSON.stringify({ name: 'server', private: true, dependencies: { fastify: '^5', cli: '*' } }),
    });
    expect(reachable).toEqual([
      "1 call in apps/cli/src/state.ts holds the server's thread until done (readFileSync). POST /analyze reaches it: POST /analyze → state.runAnalysis() → readFileSync().",
    ]);
  });
});
