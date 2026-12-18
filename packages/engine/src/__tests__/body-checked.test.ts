/**
 * A write endpoint validates its input when its handler hands the body to
 * something that checks it, a function as much as a method. Found on a
 * product whose 192 handlers call `parse(Schema, req.body)`: every one was
 * reported as having no validation, because only `schema.parse(…)` counted.
 * Reading a format is not a check: `JSON.parse(req.body)` validates nothing.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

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
    expect(extractTypeScript('app/api/items/route.ts', checked).endpoints[0]).toMatchObject({ hasValidation: true });
    expect(extractTypeScript('app/api/items/route.ts', read).endpoints[0]).toMatchObject({ hasValidation: false });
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
