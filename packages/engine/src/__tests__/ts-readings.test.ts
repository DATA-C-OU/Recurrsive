/**
 * What TypeScript and JavaScript projects write, read as they mean it.
 *
 * Each case here was read wrongly before (the review of the TypeScript
 * reader, 2026-12-22): a route written another way was missed, a request to
 * another server or a file under a familiar directory was taken for a
 * route, a word was taken for a check of the request, an import was left
 * unjoined, or a file was given the wrong role. Each is fixed by what the
 * case is an instance of, so a case beside it is here too.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { viewsOf, bodyChecked } from '@recurrsive/analyzers';
import { analyzeProject } from '../index.js';
import type { AnalysisRun } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function analyzed(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-ts-readings-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false });
}

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
const pkg = (dependencies: Record<string, string>, extra: Record<string, unknown> = {}): string => JSON.stringify({ name: 'p', private: true, main: 'src/app.ts', dependencies, ...extra });
/** Each route as its method, path and framework, and what is known of its body: `!` taken unchecked, `=` checked. */
/** Whether a body is checked by the handler or before it (`=`), is not (`!`), or may be (`?`). */
const checked = (run: AnalysisRun, e: AnalysisRun['facts']['endpoints'][number]): string => ({ yes: ' =', no: ' !', unknown: ' ?' })[bodyChecked(e, viewsOf(run.facts).of({}).index)];
const routes = (run: AnalysisRun): string[] => run.facts.endpoints
  .map((e) => `${e.method} ${e.path} [${e.framework}]${e.readsBody === 'present' ? checked(run, e) : ''}`).sort();
const rules = (run: AnalysisRun): string[] => [...new Set(run.findings.map((f) => String(f.metadata?.['rule_id'])))].sort();
const roleOf = (run: AnalysisRun, path: string): string | undefined => run.facts.files.find((f) => f.path === path)?.role;
const joined = (run: AnalysisRun): string[] => run.facts.imports.filter((i) => i.resolved).map((i) => `${i.file}: ${i.specifier} > ${i.resolved}`).sort();

describe('a route, however it is registered', () => {
  it('takes its path from the route() its handlers are chained on', async () => {
    const run = await analyzed({ 'package.json': pkg({ express: '^4.19.0' }), 'src/app.ts': lines(
      "import express from 'express';",
      'const app = express();',
      'const router = express.Router();',
      "router.route('/books').get((req, res) => res.json([])).post((req, res) => { db.insert(req.body); res.end(); });",
      "app.route('/authors/:id').put((req, res) => { db.update(req.params.id, req.body); res.end(); }).delete(remove);",
      'app.use(router);',
    ) });
    expect(routes(run)).toEqual(['DELETE /authors/:id [express]', 'GET /books [express]', 'POST /books [express] !', 'PUT /authors/:id [express] !']);
  });

  it('is read where the router is made, and on what is chained on it', async () => {
    const run = await analyzed({ 'package.json': pkg({ hono: '^4.6.0' }), 'src/app.ts': lines(
      "import { Hono } from 'hono';",
      'const app = new Hono()',
      "  .get('/authors', (c) => c.json([]))",
      "  .post('/authors', async (c) => { const body = await c.req.json(); await db.insert(body); return c.json({}, 201); });",
      'const other = new Hono();',
      "other.get('/a', (c) => c.json([])).get('/b', (c) => c.json([]));",
      'export default app;',
    ) });
    expect(routes(run)).toEqual(['GET /a [hono]', 'GET /authors [hono]', 'GET /b [hono]', 'POST /authors [hono] !']);
  });

  it("is Hono's on(methods, paths, handler), and nobody else's on()", async () => {
    const run = await analyzed({ 'package.json': pkg({ hono: '^4.6.0' }), 'src/app.ts': lines(
      "import { Hono } from 'hono';",
      "import { EventEmitter } from 'node:events';",
      'const app = new Hono();',
      "app.on('POST', '/posts', async (c) => { await db.insert(await c.req.json()); return c.json({}); });",
      "app.on(['PUT', 'PATCH'], '/posts/:id', async (c) => c.json({}));",
      'const events = new EventEmitter();',
      "events.on('POST', '/not-a-route', () => undefined);",
      'export default app;',
    ) });
    expect(routes(run)).toEqual(['PATCH /posts/:id [hono]', 'POST /posts [hono] !', 'PUT /posts/:id [hono]']);
  });

  it('is answered by the handler its options name', async () => {
    const run = await analyzed({ 'package.json': pkg({ fastify: '^5.0.0' }), 'src/app.ts': lines(
      "import Fastify from 'fastify';",
      'const fastify = Fastify();',
      "fastify.post('/items', { handler: async (request) => { await db.insert(request.body); return {}; } });",
      "fastify.post('/checked', { schema: { body: { type: 'object' } }, handler: async (request) => db.insert(request.body) });",
      "fastify.get('/items', async () => []);",
    ) });
    expect(routes(run)).toEqual(['GET /items [fastify]', 'POST /checked [fastify] =', 'POST /items [fastify] !']);
  });

  it('has its path after its name, when it is given a name', async () => {
    const run = await analyzed({ 'package.json': pkg({ koa: '^2.15.0', '@koa/router': '^12.0.0' }), 'src/app.ts': lines(
      "import Koa from 'koa';",
      "import Router from '@koa/router';",
      'const app = new Koa();',
      'const router = new Router();',
      "router.get('user', '/users/:id', (ctx) => { ctx.body = {}; });",
      "router.post('createUser', '/users', (ctx) => { db.insert(ctx.request.body); ctx.body = {}; });",
      // a path that does not begin with a slash is still a path when no second one follows it
      "router.post('documents.list', auth(), (ctx) => { ctx.body = []; });",
      'app.use(router.routes());',
    ) });
    expect(routes(run)).toEqual(['GET /users/:id [koa]', 'POST /users [koa] !', 'POST documents.list [koa]']);
  });

  it('is not what a client a package made asks of another server, whatever the client is called', async () => {
    const run = await analyzed({ 'package.json': pkg({ axios: '^1.7.0', express: '^4.19.0' }), 'src/app.ts': lines(
      "import axios from 'axios';",
      "import express from 'express';",
      "const api = axios.create({ baseURL: 'https://example.com' });",
      "export function track(event) { api.post('/events', event); }",
      'export async function load(config) {',
      "  const [users, posts] = await Promise.all([api.get('/users', config), api.get('/posts', config)]);",
      "  const pending = api.put('/settings', config);",
      '  return { users, posts, pending };',
      '}',
      'const app = express();',
      "app.get('/health', (req, res) => res.end());",
    ) });
    expect(routes(run)).toEqual(['GET /health [express]']);
  });
});

describe("a file's place", () => {
  const webhook = lines(
    'export default function register(app) {',
    "  app.post('/webhooks/stripe', (req, res) => {",
    '    const handle = (event) => queue.push(event);',
    '    handle(req.body);',
    '    res.end();',
    '  });',
    '}',
  );

  it('is a framework\'s convention only where the project is built with the framework', async () => {
    const express = await analyzed({
      'package.json': pkg({ express: '^4.19.0' }),
      'src/app.ts': "import express from 'express';\nimport register from './server/routes/webhooks';\nconst app = express();\nregister(app);\n",
      'src/server/routes/webhooks.ts': webhook,
    });
    expect(routes(express)).toEqual(['POST /webhooks/stripe [unknown] !']);

    const nuxt = await analyzed({
      'package.json': pkg({ nuxt: '^3.13.0' }, { main: undefined }),
      'server/routes/hello.ts': 'export default defineEventHandler((event) => ({ ok: true }));\n',
      'server/api/items.post.ts': 'export default defineEventHandler(async (event) => db.insert(await readBody(event)));\n',
    });
    expect(routes(nuxt)).toEqual(['ALL /hello [nuxt]', 'POST /api/items [nuxt] !']);
  });

  it('is still read where no manifest says what the project is built with', async () => {
    const run = await analyzed({ 'server/api/items.post.ts': 'export default defineEventHandler(async (event) => db.insert(await readBody(event)));\n' });
    expect(routes(run)).toEqual(['POST /api/items [nuxt] !']);
  });

  it('is still read under a manifest that is not read as a package of the project: what it declares is not known', async () => {
    const run = await analyzed({
      'package.json': pkg({ express: '^4.19.0' }, { main: undefined }),
      'apps/fixtures/notes/package.json': JSON.stringify({ name: 'fixture-notes', private: true, dependencies: { '@solidjs/start': '^1.0.0' } }),
      'apps/fixtures/notes/src/routes/api/notes.ts': 'export async function GET() { return new Response("[]"); }\n',
    });
    expect(routes(run)).toEqual(['GET /api/notes [solid-start]']);
  });

  it('gives each handler of a module what that handler does, not what the module does', async () => {
    const run = await analyzed({ 'package.json': pkg({ next: '^15.0.0', zod: '^3.23.0' }, { main: undefined }), 'app/api/items/route.ts': lines(
      "import { z } from 'zod';",
      'const Query = z.object({ page: z.coerce.number() });',
      'export async function GET(request: Request) {',
      '  const query = Query.parse(Object.fromEntries(new URL(request.url).searchParams));',
      '  return Response.json(await db.list(query.page));',
      '}',
      'export async function POST(request: Request) {',
      '  const body = await request.json();',
      '  await db.insert(body);',
      '  return Response.json({ ok: true });',
      '}',
      'export async function PUT(request: Request) {',
      '  return Response.json(await db.replace(Item.parse(await request.json())));',
      '}',
      'const Item = z.object({ name: z.string() });',
    ) });
    // GET's check of its query said POST's body was checked, and POST's body was GET's
    expect(routes(run)).toEqual(['GET /api/items [nextjs]', 'POST /api/items [nextjs] !', 'PUT /api/items [nextjs] =']);
  });

  it('reads a module of one handler whole, with the helpers it calls', async () => {
    const run = await analyzed({ 'package.json': pkg({ next: '^15.0.0' }, { main: undefined }), 'app/api/items/route.ts': lines(
      'export async function POST(request: Request) {',
      '  return Response.json(await save(await read(request)));',
      '}',
      'async function read(request: Request) { return request.json(); }',
    ) });
    expect(routes(run)).toEqual(['POST /api/items [nextjs] !']);
  });
});

describe('a NestJS controller', () => {
  it('answers one path under two versions with two routes, and checks through a pipe on the method or the class', async () => {
    const main = lines("import { NestFactory } from '@nestjs/core';", "import * as cats from './app';", 'async function main() { const app = await NestFactory.create(moduleOf(cats)); await app.listen(3000); }');
    const run = await analyzed({ 'package.json': pkg({ '@nestjs/common': '^10.4.0', '@nestjs/core': '^10.4.0' }), 'src/main.ts': main, 'src/app.ts': lines(
      "import { Body, Controller, Get, Post, UsePipes, ValidationPipe, Version } from '@nestjs/common';",
      "import { ZodValidationPipe } from 'nestjs-zod';",
      'class CreateCatInput {}',
      "@Controller('cats')",
      'export class CatsController {',
      "  @Version('1') @Get() findAllV1() { return []; }",
      "  @Version('2') @Get() findAllV2() { return []; }",
      '  @Post() @UsePipes(new ValidationPipe({ whitelist: true })) create(@Body() cat: CreateCatInput) { return this.cats.create(cat); }',
      "  @Post('raw') raw(@Body() cat: CreateCatInput) { return this.cats.create(cat); }",
      '}',
      "@Controller({ path: 'dogs', version: '3' })",
      '@UsePipes(ZodValidationPipe)',
      'export class DogsController {',
      '  @Post() create(@Body() dog: CreateDogInput) { return this.dogs.create(dog); }',
      "  @Get('same') one() { return 1; }",
      "  @Get('same') two() { return 2; }",
      '}',
    ) });
    expect(routes(run)).toEqual(['GET /cats [nestjs]', 'GET /cats [nestjs]', 'GET /dogs/same [nestjs]', 'GET /dogs/same [nestjs]', 'POST /cats [nestjs] =', 'POST /cats/raw [nestjs] !', 'POST /dogs [nestjs] =']);
    expect(run.facts.endpoints.filter((e) => e.path === '/cats' && e.method === 'GET').map((e) => e.version)).toEqual(['1', '2']);
    expect(new Set(run.facts.endpoints.map((e) => e.id)).size).toBeGreaterThanOrEqual(6);
    // two versions of a path are two routes; the same path twice under one version is still one registered twice
    const twice = run.findings.filter((f) => f.metadata?.['rule_id'] === 'api.duplicate-route').map((f) => f.description.split('\n')[0]);
    expect(twice).toEqual(['GET /dogs/same (version 3) is registered 2 times in src/app.ts.']);
    // and a person reading the routes can tell the two versions apart, where a route has none its name says none
    const named = run.entities.filter((e) => e.type === 'endpoint').map((e) => e.name).sort();
    expect(named).toEqual(['GET /cats (version 1)', 'GET /cats (version 2)', 'GET /dogs/same (version 3)', 'GET /dogs/same (version 3)', 'POST /cats', 'POST /cats/raw', 'POST /dogs (version 3)']);
  });
});

describe('the same route in two arms of a condition', () => {
  const twice = async (...app: string[]): Promise<string[]> => {
    const run = await analyzed({ 'package.json': pkg({ express: '^4.19.0' }), 'src/app.ts': lines("import express from 'express';", 'const app = express();', ...app) });
    return run.findings.filter((f) => f.metadata?.['rule_id'] === 'api.duplicate-route').map((f) => f.description.split('\n')[0]!);
  };

  it('is registered once, since one of them runs; twice in one arm is twice', async () => {
    expect(await twice("if (bundled) { app.get('/', (req, res) => res.send(page)); } else { app.get('/', (req, res) => res.redirect(dev)); }")).toEqual([]);
    expect(await twice("switch (mode) { case 'a': app.get('/', one); break; default: app.get('/', two); }")).toEqual([]);
    expect(await twice("if (bundled) { app.get('/', (req, res) => res.send(page)); app.get('/', (req, res) => res.redirect(dev)); }")).toEqual(['GET / is registered 2 times in src/app.ts.']);
  });
});

describe('a word is not a check', () => {
  const handler = async (line: string): Promise<string[]> => routes(await analyzed({ 'package.json': pkg({ express: '^4.19.0', marked: '^14.0.0', zod: '^3.23.0' }), 'src/app.ts': lines(
    "import express from 'express';",
    "import path from 'node:path';",
    "import { marked } from 'marked';",
    "import { z } from 'zod';",
    "import { ItemSchema } from './schemas';",
    'const app = express();',
    line,
  ), 'src/schemas.ts': "import { z } from 'zod';\nexport const ItemSchema = z.object({ name: z.string() });\n" }));

  it('when it reads a format', async () => {
    expect(await handler("app.post('/a', async (req, res) => { const when = Date.parse(req.body.when); await db.insert({ ...req.body, when }); res.end(); });")).toEqual(['POST /a [express] !']);
    expect(await handler("app.post('/a', async (req, res) => { const html = marked.parse(req.body.text); await db.insert({ ...req.body, html }); res.end(); });")).toEqual(['POST /a [express] !']);
    expect(await handler("app.post('/a', async (req, res) => { const { name } = path.parse(req.body.file); await db.insert({ ...req.body, name }); res.end(); });")).toEqual(['POST /a [express] !']);
  });

  it('when it is part of another word, or says who asks', async () => {
    expect(await handler("const invalidateCache = (req, res, next) => { cache.clear(); next(); }; app.post('/a', invalidateCache, async (req, res) => { await db.insert(req.body); res.end(); });")).toEqual(['POST /a [express] !']);
    expect(await handler("app.post('/a', async (req, res) => { revalidatePath('/items'); await db.insert(req.body); res.end(); });")).toEqual(['POST /a [express] !']);
    expect(await handler("app.post('/a', async (req, res) => { assertSignedIn(req); await db.insert(req.body); res.end(); });")).toEqual(['POST /a [express] !']);
  });

  it("and a schema's check, a function named for checking the request and an assertion about the body still are; a middleware only named for it may be", async () => {
    expect(await handler("app.post('/a', async (req, res) => { await db.insert(ItemSchema.parse(req.body)); res.end(); });")).toEqual(['POST /a [express] =']);
    expect(await handler("app.post('/a', async (req, res) => { await db.insert(z.object({ name: z.string() }).parse(req.body)); res.end(); });")).toEqual(['POST /a [express] =']);
    expect(await handler("app.post('/a', validateBody(ItemSchema), async (req, res) => { await db.insert(req.body); res.end(); });")).toEqual(['POST /a [express] ?']);
    expect(await handler("app.post('/a', userValidationRules(), async (req, res) => { await db.insert(req.body); res.end(); });")).toEqual(['POST /a [express] ?']);
    expect(await handler("app.post('/a', async (req, res) => { validateRequest(req); await db.insert(req.body); res.end(); });")).toEqual(['POST /a [express] =']);
    expect(await handler("app.post('/a', async (req, res) => { assertItem(req.body); await db.insert(req.body); res.end(); });")).toEqual(['POST /a [express] =']);
  });
});

describe('an import', () => {
  it('is looked for under the base directory a configuration sets, before it is taken for a package', async () => {
    const run = await analyzed({
      'package.json': pkg({ lodash: '^4.17.21' }, { main: 'src/main.ts' }),
      'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: 'src' } }),
      'src/lib/helper.ts': 'export const helper = 1;\n',
      'src/main.ts': "import { helper } from 'lib/helper';\nimport chunk from 'lodash/chunk';\nexport const main = [helper, chunk];\n",
    });
    expect(joined(run)).toEqual(['src/main.ts: lib/helper > src/lib/helper.ts']);
    expect(rules(run)).not.toContain('dependency.undeclared-import');
  });

  it('of a directory is of its index, written with its slash or as a dot, never of the file beside it', async () => {
    const run = await analyzed({
      'package.json': pkg({}, { main: 'src/main.ts' }),
      'src/lib.ts': 'export const unrelated = 1;\n',
      'src/lib/index.ts': "export const helper = 1;\n",
      'src/lib/user.ts': "import { helper } from '.';\nexport const user = helper;\n",
      'src/lib/deep/more.ts': "import { helper } from '..';\nexport const more = helper;\n",
      'src/main.ts': "import { helper } from './lib/';\nimport { unrelated } from './lib';\nexport const main = [helper, unrelated];\n",
    });
    expect(joined(run)).toEqual([
      'src/lib/deep/more.ts: .. > src/lib/index.ts',
      'src/lib/user.ts: . > src/lib/index.ts',
      'src/main.ts: ./lib > src/lib.ts',
      'src/main.ts: ./lib/ > src/lib/index.ts',
    ]);
  });
});

describe("a file's role", () => {
  it('is test for what tests are written with, kept beside the source', async () => {
    const run = await analyzed({
      'package.json': pkg({ react: '^18.3.0' }, { main: 'src/index.tsx' }),
      'src/index.tsx': "import { App } from './App';\nimport { plan } from './testing';\nexport default [App, plan];\n",
      'src/App.tsx': 'export const App = () => null;\n',
      'src/test-utils.tsx': "export const renderWithProviders = (ui: unknown) => ui;\n",
      'src/setupTests.ts': "import '@testing-library/jest-dom';\n",
      'vitest.setup.ts': 'export {};\n',
      'src/App.test.tsx': "import { renderWithProviders } from './test-utils';\nimport { App } from './App';\nrenderWithProviders(App);\n",
      // a product module about tests is not one of them
      'src/testing.ts': 'export const plan = 1;\n',
    });
    expect(['src/test-utils.tsx', 'src/setupTests.ts', 'vitest.setup.ts', 'src/App.test.tsx', 'src/testing.ts', 'src/App.tsx'].map((f) => roleOf(run, f))).toEqual(['test', 'test', 'test', 'test', 'source', 'source']);
    // nothing is said of a module only tests use when it is what tests are written with
    expect(rules(run)).not.toContain('architecture.unused-export');
  });

  it('is source in a directory called spec that holds a specification, and test in one that holds tests', async () => {
    const product = await analyzed({
      'package.json': pkg({ express: '^4.19.0' }, { main: 'src/server.ts' }),
      'src/server.ts': "import express from 'express';\nimport { routes } from './spec/routes';\nconst app = express();\napp.use(routes);\n",
      'src/spec/routes.ts': "import express from 'express';\nexport const routes = express.Router();\nroutes.post('/spec', (req, res) => { db.insert(req.body); res.end(); });\n",
    });
    expect(roleOf(product, 'src/spec/routes.ts')).toBe('source');
    expect(rules(product)).toContain('api.mutating-endpoint-without-validation');

    const byName = await analyzed({ 'package.json': pkg({}), 'spec/user.spec.ts': 'export {};\n', 'spec/support/helpers.ts': 'export const helper = 1;\n' });
    expect(['spec/user.spec.ts', 'spec/support/helpers.ts'].map((f) => roleOf(byName, f))).toEqual(['test', 'test']);

    const byContent = await analyzed({ 'package.json': pkg({}), 'spec/user.js': "describe('a user', () => { it('signs in', () => { expect(1).toBe(1); }); });\n", 'spec/support/helpers.js': 'module.exports = {};\n' });
    expect(['spec/user.js', 'spec/support/helpers.js'].map((f) => roleOf(byContent, f))).toEqual(['test', 'test']);

    // code in a language whose tests are not read here: the directory stays what it is called
    const ruby = await analyzed({ 'package.json': pkg({}), 'spec/models/user.rb': 'class User; end\n', 'spec/javascripts/helper.js': 'window.helper = 1;\n' });
    expect(roleOf(ruby, 'spec/javascripts/helper.js')).toBe('test');
  });

  it('is source for a generator that holds the banner it writes, and generated for a file that carries it', async () => {
    const run = await analyzed({
      'package.json': pkg({}, { main: 'src/generate.ts' }),
      'src/generate.ts': "const BANNER = '// Code generated by p. DO NOT EDIT.';\nexport const generate = (body: string): string => `${BANNER}\\n${body}`;\n",
      'src/client.ts': '// Code generated by p. DO NOT EDIT.\nexport const client = 1;\n',
      'src/types.ts': '/**\n * This file was auto-generated by the schema.\n */\nexport type T = string;\n',
      'src/queries.sql': '-- NOTE: This file is auto generated by ./sql-generator\nselect 1;\n',
      'data/table.json': '{ "_comment": "auto-generated", "rows": [] }\n',
      // Said of something else in it, the file is a person's: what Alembic writes into a migration someone then adjusts
      'api/versions/0001_items.py': 'def upgrade():\n    # ### commands auto generated by Alembic - please adjust! ###\n    pass\n',
      'src/names.ts': '// A name that is automatically generated is never shown to its owner\nexport const names = 1;\n',
      // a Python module says it in the text it starts with, and a Python generator holds it in a string as any other does
      'api/types.py': '"""\nType definitions for an API.\n\nAuto-generated from its OpenAPI description.\n"""\n\nfrom api.generated import T\n',
      'api/writer.py': 'BANNER = "# Code generated by p. DO NOT EDIT."\n\ndef write(body):\n    return BANNER + body\n',
    });
    expect(['src/generate.ts', 'src/client.ts', 'src/types.ts', 'src/queries.sql', 'src/names.ts', 'data/table.json', 'api/types.py', 'api/writer.py'].map((f) => roleOf(run, f)))
      .toEqual(['source', 'generated', 'generated', 'generated', 'source', 'generated', 'generated', 'source']);
    expect(roleOf(run, 'api/versions/0001_items.py')).not.toBe('generated');
  });
});

describe('a Poetry manifest', () => {
  it('lists every dependency of its section, a name with a capital Z among them', async () => {
    const run = await analyzed({ 'pyproject.toml': lines(
      '[tool.poetry]',
      'name = "p"',
      'version = "1.0.0"',
      '',
      '[tool.poetry.dependencies]',
      'python = "^3.12"',
      'requests = "^2.31"',
      'PyZMQ = "^25.1"',
      'flask = "^3.0"',
      'SQLAlchemy = "^2.0"',
      '',
      '[tool.poetry.group.dev.dependencies]',
      'pytest = "^8.0"',
    ), 'p/__init__.py': '' });
    const [manifest] = run.facts.packages;
    expect(Object.keys(manifest?.dependencies ?? {}).sort()).toEqual(['flask', 'pyzmq', 'requests', 'sqlalchemy']);
    expect(Object.keys(manifest?.devDependencies ?? {})).toEqual(['pytest']);
  });
});
