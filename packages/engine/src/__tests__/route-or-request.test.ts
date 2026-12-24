/**
 * `x.post('/path', …)` is written the same way to register a route and to
 * call one. Which it is does not depend on what the receiver is called: a
 * registration passes what handles the request, a client's call passes data
 * or uses the answer. Found on a product whose app keeps its HTTP client in
 * `api`: 95 of the 760 endpoints the engine saw there were the app's own
 * requests, reported as routes without validation and as routes registered
 * twice.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

const routes = (source: string) => extractTypeScript('src/file.ts', source).endpoints.map((e) => `${e.method} ${e.path}`);

describe('a route is registered where a handler is passed', () => {
  it('reads registrations in every form a handler takes', () => {
    const source = [
      "import express from 'express'",
      'const app = express(); const router = express.Router(); const api = express.Router()',
      "app.get('/inline', (req, res) => res.json({}))",
      "router.post('/function', function (req, res) { res.end() })",
      "api.put('/reference', auth, updateItem)",
      "api.delete('/member', controller.remove)",
      "app.patch('/wrapped', asyncHandler(async (req, res) => res.end()))",
      "const typed = app.post('/kept', createItem) // a chain kept for its type is still a registration",
      'declare const auth: never, updateItem: never, createItem: never, controller: { remove: never }; declare function asyncHandler(f: unknown): never',
    ].join('\n');
    expect(routes(source)).toEqual(['GET /inline', 'POST /function', 'PUT /reference', 'DELETE /member', 'PATCH /wrapped', 'POST /kept']);
  });

  it('reads no route where a client sends data or uses the answer', () => {
    const source = [
      "import { api } from './client'",
      'export const endpoints = {',
      "  create: (title: string) => api.post<{ id: string }>('/conversations', { kind: 'group', title }),",
      "  rename: (id: string, body: { title: string }) => api.patch(`/conversations/${id}`, body),",
      "  remove: (ids: string[]) => api.post('/conversations/remove', ids),",
      "  label: () => api.put('/me/label', 'work'),",
      '}',
      'export async function save(body: unknown) {',
      "  const saved = await api.post('/items', body)",
      "  api.post('/audit', body).then(() => undefined)",
      "  return api.put('/items/1', body)",
      '}',
    ].join('\n');
    expect(routes(source)).toEqual([]);
  });
});

/**
 * A router is known by where it is made, not by its name or its paths.
 * Outline's API registers its routes on a `@koa/router` under names such as
 * `documents.list`: 200 of the 221 routes in its server were not read as
 * routes because their path does not start with `/`, so no route rule saw
 * them.
 */
describe('a router is known by the binding of what it is called on', () => {
  const hooks = (source: string) => extractTypeScript('src/file.ts', source).requestHooks.map((h) => h.hook);
  const frameworks = (source: string) => extractTypeScript('src/file.ts', source).endpoints.map((e) => e.framework);

  it('reads any path on a router a framework makes, whatever the router is called', () => {
    const source = [
      "import Router from '@koa/router'",
      "import express, { Router as ExpressRouter } from 'express'",
      "import { Hono } from 'hono'",
      "const KoaRouter = require('koa-router')",
      'const documents = new Router()',
      "documents.post('documents.list', auth(), async (ctx) => { ctx.body = [] })",
      "documents.get('{/*path}', (ctx) => { ctx.body = '' })",
      'const members = express.Router()',
      "members.get(':id', (req, res) => res.end())",
      'const team = ExpressRouter()',
      "team.delete('', (req, res) => res.end())",
      "const app = new Hono().basePath('/api')",
      "app.get('items', (c) => c.json([]))",
      'const legacy = new KoaRouter()',
      "legacy.put('users.update', async (ctx) => { ctx.body = {} })",
      'declare function auth(): never',
    ].join('\n');
    expect(routes(source)).toEqual(['POST documents.list', 'GET {/*path}', 'GET :id', 'DELETE ', 'GET items', 'PUT users.update']);
    expect(frameworks(source)).toEqual(['koa', 'koa', 'express', 'express', 'hono', 'koa']);
  });

  it('takes what a set-up function is given with the application for no hook: it runs when that calls it, often once', () => {
    const handlers = (...source: string[]) => extractTypeScript('src/file.ts', source.join('\n')).requestHooks.map((h) => h.handler);
    const callers = (...source: string[]) => extractTypeScript('src/file.ts', ["import { readCertificate } from './certificate'", ...source].join('\n')).calls.filter((c) => c.to === 'readCertificate').map((c) => c.from);
    const given = [
      ["import express from 'express'", "import { listen } from './listen'", 'export async function main() {', '  const app = express()', '  await listen(app, () => { readCertificate() })', '}'],
      ["import { defineTool } from './define'", 'export function main(server) {', "  defineTool(server, 'list', async () => { readCertificate() })", '}'],
      ["import Fastify from 'fastify'", "import fp from 'fastify-plugin'", 'export function main() {', '  const app = Fastify()', '  app.register(fp(async () => { readCertificate() }))', '}'],
      ["import { NestFactory } from '@nestjs/core'", "import { SwaggerModule } from '@nestjs/swagger'", 'export async function main() {', '  const app = await NestFactory.create(AppModule)', "  SwaggerModule.setup('api', app, () => { readCertificate() })", '}'],
    ];
    for (const source of given) expect([handlers(...source), callers(...source)]).toEqual([[], ['main']]);
    // Given to run on requests, it is one: to the application, or to a route before what answers
    expect(handlers("import express from 'express'", 'const app = express()', 'app.use((req, res, next) => next())', "app.get('/cats', (req, res, next) => next(), list)")).toHaveLength(2);
  });

  it('knows the framework however its package is loaded', () => {
    const source = [
      "import * as Express from 'express'",
      "import KoaRouter = require('@koa/router')",
      "const { Router } = require('express')",
      'const a = Express.Router()',
      "a.get('a.list', (req, res) => res.end())",
      'const b = new KoaRouter()',
      "b.get('b.list', (ctx) => { ctx.body = [] })",
      'const c = Router()',
      "c.get('c.list', (req, res) => res.end())",
      'export async function start() {',
      "  const { Hono } = await import('hono')",
      '  const d = new Hono()',
      "  d.get('d.list', (ctx) => ctx.json([]))",
      '}',
    ].join('\n');
    expect(routes(source)).toEqual(['GET a.list', 'GET b.list', 'GET c.list', 'GET d.list']);
  });

  it('reads middleware given to such a router as a request hook', () => {
    const source = [
      "import Router from '@koa/router'",
      'const documents = new Router()',
      'documents.use(async (ctx, next) => { await next() })',
    ].join('\n');
    expect(hooks(source)).toEqual(['documents.use']);
  });

  it('reads no route where the binding shows something else, or nothing, and the path is not one', () => {
    const source = [
      "import Router from '@koa/router'",
      "import { createClient } from 'redis'",
      'const r = createClient()',
      "r.get('session:1', (err: unknown, value: unknown) => value)",
      'const router = new Router()',
      'export function cached(cache: { get(key: string, f: () => unknown): unknown }) {',
      '  const router = cache',
      "  router.get('key', () => 1)",
      '}',
      'export function mount(api: { post(path: string, f: () => unknown): unknown }) {',
      "  api.post('documents.list', () => 1)",
      '}',
      'const R = Router',
      "R.get('x', () => 1)",
      "router.get('/kept', (ctx) => { ctx.body = '' })",
    ].join('\n');
    expect(routes(source)).toEqual(['GET /kept']);
  });

  it('still reads a path that says it is one on a receiver named as routers are, where the binding shows nothing', () => {
    const source = [
      'export function register(router: { get(path: string, f: () => unknown): unknown }) {',
      "  router.get('/health', () => 'ok')",
      "  router.get('health', () => 'ok')",
      '}',
    ].join('\n');
    expect(routes(source)).toEqual(['GET /health']);
  });
});
