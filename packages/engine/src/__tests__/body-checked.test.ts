/**
 * A write endpoint validates its input when its handler hands the body to
 * something that checks it, a function as much as a method. Found on a
 * product whose 192 handlers call `parse(Schema, req.body)`: every one was
 * reported as having no validation, because only `schema.parse(…)` counted.
 * Reading a format is not a check: `JSON.parse(req.body)` validates nothing.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';
import { placedRoutes } from '../extract/placed-routes.js';

/** The routes a file's place names: a Next.js route file's are joined from what the file offers. */
const placed = (file: string, source: string) => {
  const facts = extractTypeScript(file, source);
  return placedRoutes(facts.routeModules, facts.routeConfigs, facts.imports, { files: [file], packageDirOf: () => undefined });
};

const validated = (source: string, file = 'src/server.ts') =>
  Object.fromEntries(extractTypeScript(file, source).endpoints.map((e) => [e.path, e.hasValidation]));

describe('a body handed to a check is validated', () => {
  it('whether the check is a function or a method, and whatever it is called', () => {
    const source = [
      "import fastify from 'fastify'",
      'const app = fastify()',
      "app.post('/function', async (req) => { const body = parse(ItemBody, req.body); return save(body) })",
      "app.post('/default', async (req) => { const body = parse(ItemBody, req.body ?? {}); return save(body) })",
      "app.put('/method', async (req) => save(ItemBody.parse(req.body)))",
      "app.post('/validate', async (req) => { validateItem(req.body); return save(req.body) })",
      "app.patch('/assert', async (req) => { assertShape(req.body, shape); return save(req.body) })",
      "app.post('/decode', async (req) => save(codec.decode(req.body)))",
      'declare const ItemBody: { parse(x: unknown): unknown }, codec: { decode(x: unknown): unknown }, shape: unknown',
      'declare function parse(s: unknown, x: unknown): unknown; declare function save(x: unknown): unknown',
      'declare function validateItem(x: unknown): void; declare function assertShape(x: unknown, s: unknown): void',
    ].join('\n');
    expect(validated(source)).toEqual({ '/function': true, '/default': true, '/method': true, '/validate': true, '/assert': true, '/decode': true });
  });

  it('but not when the body goes anywhere else, or is only read as a format', () => {
    const source = [
      "import fastify from 'fastify'",
      'const app = fastify()',
      "app.post('/stored', async (req) => db.insert(req.body))",
      "app.post('/fields', async (req) => { const { name } = req.body as { name: string }; return save(name) })",
      "app.post('/json', async (req) => save(JSON.parse(req.body as string)))",
      "app.post('/number', async (req) => save(parseInt((req.body as { n: string }).n, 10)))",
      "app.post('/elsewhere', async (req) => { parse(Query, req.query); return save(req.body) })",
      'declare const db: { insert(x: unknown): unknown }, Query: unknown',
      'declare function parse(s: unknown, x: unknown): unknown; declare function save(x: unknown): unknown',
    ].join('\n');
    expect(validated(source)).toEqual({ '/stored': false, '/fields': false, '/json': false, '/number': false, '/elsewhere': false });
  });

  it('holds for a Next.js route file, where the handlers are the file', () => {
    const checked = [
      'export async function POST(request: Request) {',
      '  return Response.json(parse(ItemBody, await request.json()))',
      '}',
      'declare const ItemBody: unknown; declare function parse(s: unknown, x: unknown): unknown',
    ].join('\n');
    const read = [
      'export async function POST(request: Request) {',
      '  return Response.json(JSON.parse(await request.text()))',
      '}',
    ].join('\n');
    expect(placed('app/api/items/route.ts', checked)[0]).toMatchObject({ hasValidation: true });
    expect(placed('app/api/items/route.ts', read)[0]).toMatchObject({ hasValidation: false });
  });
});

/**
 * A check counts when it is on the body or on what the code took from it,
 * under whatever names the code gave them: of 69 handlers first reported in
 * ten Nuxt, Astro, Remix and React Router repositories, 42 checked a name
 * (`parseWithZod(formData, …)`, `typeof title !== 'string'`, a typed getter)
 * or only asked about the body, and were reported because only a check
 * handed the read itself counted.
 */
describe('a check on what was taken from the body is a check of the body', () => {
  const server = (...handlers: string[]): string => ["import fastify from 'fastify'", 'const app = fastify()', ...handlers, DECLARED].join('\n');
  const DECLARED = [
    'declare const Item: unknown, db: { insert(x: unknown): unknown; find(x: unknown): Promise<unknown> }',
    'declare function parseWithZod(x: unknown, o: unknown): unknown; declare function save(...x: unknown[]): unknown',
    'declare class ObjectParser { constructor(x: unknown); getString(k: string): string }',
  ].join('\n');

  it('under the name the body was given, or a field was', () => {
    const source = server(
      "app.post('/named', async (req) => { const body = req.body; const made = parseWithZod(body, { schema: Item }); return save(made) })",
      "app.post('/assigned', async (req) => { let form; form = req.body; return save(parseWithZod(form, { schema: Item })) })",
      "app.post('/typeof', async (req) => { const { title } = req.body as { title: unknown }; if (typeof title !== 'string') throw new Error('title'); return save(title) })",
      "app.post('/instance', async (req) => { const file = (req.body as { file: unknown }).file; if (!(file instanceof Blob)) throw new Error('file'); return save(file) })",
      "app.post('/array', async (req) => { const { items } = req.body as { items: unknown }; if (!Array.isArray(items)) throw new Error('items'); return save(items) })",
      "app.post('/getter', async (req) => { const parser = new ObjectParser(req.body); return save(parser.getString('email')) })",
      "app.post('/built', async (req) => { const { email, password } = req.body as Record<string, unknown>; return save(parseWithZod({ email, password }, { schema: Item })) })",
    );
    expect(validated(source)).toEqual({ '/named': true, '/assigned': true, '/typeof': true, '/instance': true, '/array': true, '/getter': true, '/built': true });
  });

  it('but not a conversion that refuses nothing, nor a check of what a function the body was handed to gave back', () => {
    const source = server(
      "app.post('/string', async (req) => save(String((req.body as { name: unknown }).name)))",
      "app.post('/flag', async (req) => save(Boolean((req.body as { force: unknown }).force), req.body))",
      "app.post('/found', async (req) => { const user = await db.find((req.body as { id: unknown }).id); if (typeof user !== 'object') throw new Error('none'); return save(user, req.body) })",
    );
    expect(validated(source)).toEqual({ '/string': false, '/flag': false, '/found': false });
  });
});

/**
 * Asking about the body takes nothing from it: whether a field is there,
 * whether it is a value the code names. What is taken is what is handed on,
 * stored or sent, under whatever name. (As the Python reading has it:
 * ./python-input.test.ts.)
 */
describe('a body is read when something is taken from it', () => {
  const taken = (...handlers: string[]) => Object.fromEntries(extractTypeScript('src/server.ts', ["import fastify from 'fastify'", 'const app = fastify()', ...handlers, DECLARED].join('\n')).endpoints.map((e) => [e.path, e.readsBody]));
  const DECLARED = [
    'declare const db: { insert(x: unknown): unknown; update(...x: unknown[]): unknown }; declare function run(): unknown; declare function save(...x: unknown[]): unknown',
    'declare class User { constructor(x: unknown); save(): Promise<void> }',
  ].join('\n');

  it('not when the code only asks about it, or reads it for nothing', () => {
    expect(taken(
      "app.post('/asked', async (req) => { if ((req.body as { confirm?: string }).confirm === 'yes') return run(); return null })",
      "app.post('/present', async (req) => { const { all } = req.body as { all?: boolean }; return all ? run() : null })",
      "app.post('/switched', async (req) => { const intent = (req.body as { intent: string }).intent; switch (intent) { case 'a': return run(); default: return null } })",
      "app.post('/drained', async (req, reply) => { await (req as unknown as Request).text().catch(() => ''); return reply.status(204).send() })",
    )).toEqual({ '/asked': 'absent', '/present': 'absent', '/switched': 'absent', '/drained': 'absent' });
  });

  it('when it is handed on, stored or answered with, under whatever name', () => {
    expect(taken(
      "app.post('/stored', async (req) => db.insert(req.body))",
      "app.post('/effect', async (req) => { await new User(req.body).save(); return null })",
      "app.post('/fields', async (req) => { const { id, ...values } = Object.fromEntries(new URLSearchParams(req.body as string)); if (!id) return null; return db.update(id, values) })",
      "app.post('/result', async (req) => { const done = save((req.body as { code: string }).code); return done ? 1 : 0 })",
      "app.post('/echo', async (req) => ({ got: (req.body as { name: string }).name }))",
    )).toEqual({ '/stored': 'present', '/effect': 'present', '/fields': 'present', '/result': 'present', '/echo': 'present' });
  });
});

/**
 * A handler that answers is not one that reads. In Koa `ctx.body = …` sets the
 * response, and in Hono `c.body(…)` sends one: read as text, both counted as
 * reading the request's body, and Outline's API (on `@koa/router`) had 11 of
 * its read-only routes reported as write endpoints without validation.
 */
describe('a body is read from the request, not written to the response', () => {
  const reads = (source: string) => Object.fromEntries(extractTypeScript('src/server.ts', source).endpoints.map((e) => [e.path, e.readsBody]));

  it('in Koa and Hono, where the context holds the response body', () => {
    const source = [
      "import Router from '@koa/router'",
      "import { Hono } from 'hono'",
      'const router = new Router()',
      "router.post('auth.config', async (ctx) => { ctx.body = { data: await config() } })",
      "router.post('users.update', async (ctx) => { const { name } = ctx.request.body; ctx.body = await update(name) })",
      "router.post('users.echo', async (ctx) => { ctx.body ??= ctx.body })",
      'const app = new Hono()',
      "app.post('/answer', (c) => c.body('ok'))",
      "app.post('/form', async (c) => c.json(await c.req.parseBody()))",
      'declare function config(): Promise<unknown>; declare function update(x: unknown): Promise<unknown>',
    ].join('\n');
    expect(reads(source)).toEqual({ 'auth.config': 'absent', 'users.update': 'present', 'users.echo': 'absent', '/answer': 'absent', '/form': 'present' });
  });

  it('elsewhere, where a context body is the request one, unless it is written', () => {
    const source = [
      "import express from 'express'",
      'const app = express()',
      "app.post('/read', (req, res) => res.json(req.body))",
      "app.post('/replaced', (req, res) => { req.body = {}; res.end() })",
      "app.post('/json', async (request, res) => res.json(await request.json()))",
      'export function mount(router: { post(path: string, f: (context: { body: unknown }) => unknown): unknown }) {',
      "  router.post('/context', (context) => context.body)",
      '}',
    ].join('\n');
    expect(reads(source)).toEqual({ '/read': 'present', '/replaced': 'absent', '/json': 'present', '/context': 'present' });
  });
});
