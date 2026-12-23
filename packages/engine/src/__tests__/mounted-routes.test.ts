/**
 * The address a route answers at: its own path after wherever its router is
 * mounted, in whatever file, through as many routers as there are.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

const lines = (...l: string[]): string => `${l.join('\n')}\n`;

/** Every route of a project, by its name; one answering at several addresses, by each. */
async function routes(files: Record<string, string>): Promise<string[]> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-mounted-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const { facts } = await analyzeProject(root, { gitHistory: false });
  return facts.endpoints.filter((e) => !e.loc.file.includes('test')).flatMap((e) => [e.path, ...(e.otherAddresses ?? [])].map((path) => `${e.method} ${path}`)).sort();
}
const manifest = (dependency: string): string => `{ "name": "api", "dependencies": { "${dependency}": "*" } }`;

describe('a route answers where its router is mounted, in JavaScript', () => {
  it('through the routers of other files, by import and by require, in Express', async () => {
    expect(await routes({
      'package.json': manifest('express'),
      'src/app.js': lines("import express from 'express';", "import api from './api.js';", 'const app = express();', "app.get('/health', (req, res) => res.send('ok'));", "app.use('/api', cors(), api);", "app.use(express.json());", "app.use('/admin', require('./admin'));"),
      'src/api.js': lines("import { Router } from 'express';", "import { users } from './routes/index.js';", 'const api = Router();', "api.get('/me', (req, res) => res.json(1));", "api.use('/users', users);", 'export default api;'),
      'src/routes/index.js': lines("export { router as users } from './users.js';"),
      'src/routes/users.js': lines("import { Router } from 'express';", 'const router = Router();', "router.get('/', (req, res) => res.json([]));", "router.route('/:id').get((req, res) => res.json(1));", 'export { router };'),
      'src/admin.js': lines("const express = require('express');", 'const router = express.Router();', "router.post('/purge', (req, res) => res.end());", 'module.exports = router;'),
    })).toEqual(['GET /api/me', 'GET /api/users', 'GET /api/users/:id', 'GET /health', 'POST /admin/purge']);
  });

  it('as a plugin with a prefix in Fastify, a sub-application in Hono, and a router\'s middleware in Koa', async () => {
    expect(await routes({
      'package.json': manifest('fastify'),
      'src/app.ts': lines("import Fastify from 'fastify';", "import users from './users.js';", 'const app = Fastify();', "app.register(users, { prefix: '/v1/users' });", "app.register(async (admin) => { admin.get('/stats', async () => 1); }, { prefix: '/admin' });", "app.register(import('./orders.js'), { prefix: '/orders' });"),
      'src/users.ts': lines("import type { FastifyInstance } from 'fastify';", 'export default async function users(app: FastifyInstance) {', "  app.get('/', async () => []);", "  app.get('/:id', async () => 1);", '}'),
      'src/orders.ts': lines("import type { FastifyInstance } from 'fastify';", 'export default async (app: FastifyInstance) => {', "  app.get('/open', async () => []);", '};'),
    })).toEqual(['GET /admin/stats', 'GET /orders/open', 'GET /v1/users', 'GET /v1/users/:id']);
    expect(await routes({
      'package.json': manifest('hono'),
      'src/app.ts': lines("import { Hono } from 'hono';", "import { books } from './books.js';", 'const app = new Hono();', "app.route('/books', books);"),
      'src/books.ts': lines("import { Hono } from 'hono';", 'export const books = new Hono();', "books.get('/:id', (c) => c.json(1));"),
    })).toEqual(['GET /books/:id']);
    expect(await routes({
      'package.json': manifest('@koa/router'),
      'src/app.js': lines("import Router from '@koa/router';", "import { books } from './books.js';", 'const api = new Router();', "api.use('/books', books.routes());"),
      'src/books.js': lines("import Router from '@koa/router';", 'export const books = new Router();', "books.get('/:id', (ctx) => { ctx.body = 1; });"),
    })).toEqual(['GET /books/:id']);
    expect(await routes({
      'package.json': manifest('koa'),
      'src/app.js': lines("import Koa from 'koa';", "import mount from 'koa-mount';", "import api from './api.js';", 'const app = new Koa();', "app.use(mount('/api', api));"),
      'src/api.js': lines("import Koa from 'koa';", "import Router from '@koa/router';", 'const api = new Koa();', 'const router = new Router();', "router.post('documents.list', async (ctx) => { ctx.body = 1; });", 'api.use(router.routes());', 'export default api;'),
    })).toEqual(['POST /api/documents.list']);
  });

  it('at every address it is mounted at; at its own where the code makes the prefix, or where only a test mounts it', async () => {
    const users = lines("import { Router } from 'express';", 'export const users = Router();', "users.get('/list', (req, res) => res.json([]));");
    const app = (...mounts: string[]): Record<string, string> => ({ 'package.json': manifest('express'), 'src/users.ts': users, 'src/app.ts': lines("import express from 'express';", "import { users } from './users.js';", "const BASE = '/base';", 'const app = express();', ...mounts) });
    expect(await routes(app("app.use('/v1', users);", "app.use('/v2', users);"))).toEqual(['GET /v1/list', 'GET /v2/list']);
    expect(await routes(app('app.use(BASE, users);'))).toEqual(['GET /base/list']);
    expect(await routes(app('app.use(process.env.BASE, users);'))).toEqual(['GET /list']);
    expect(await routes(app('app.use(users);'))).toEqual(['GET /list']);
    expect(await routes({ ...app("app.use('/v1', users);"), 'src/__tests__/users.test.ts': lines("import express from 'express';", "import { users } from '../users.js';", "express().use('/t', users);", "const app = express(); app.use('/test', users);") })).toEqual(['GET /v1/list']);
  });
});

describe('where modules pass each other on', () => {
  it('a name nobody gives is given up, and one that is there is found', async () => {
    const files = (mounted: string): Record<string, string> => ({
      'package.json': manifest('express'),
      'src/a.ts': "export * from './b.js';\n", 'src/b.ts': "export * from './a.js';\nexport * from './users.js';\n",
      'src/users.ts': lines("import { Router } from 'express';", 'export const users = Router();', "users.get('/list', (req, res) => res.json([]));"),
      'src/app.ts': lines("import express from 'express';", `import { ${mounted} } from './a.js';`, 'const app = express();', `app.use('/v1', ${mounted});`),
    });
    expect(await routes(files('users'))).toEqual(['GET /v1/list']);
    expect(await routes(files('nobody'))).toEqual(['GET /list']);
  });
});

describe('a route answers where its router is mounted, in Python', () => {
  it('through the routers of other files, with each one\'s own prefix, in FastAPI', async () => {
    expect(await routes({
      'requirements.txt': 'fastapi\n',
      'app/__init__.py': '', 'app/routers/__init__.py': 'from .orders import router as orders_router\n',
      'app/main.py': lines('from fastapi import FastAPI', 'from app.api import api_router', 'app = FastAPI()', 'app.include_router(api_router, prefix="/api")', '@app.get("/health")', 'def health():', '    return 1'),
      'app/api.py': lines('from fastapi import APIRouter', 'from app.routers import users, orders_router', 'api_router = APIRouter()', 'api_router.include_router(users.router, prefix="/v1")', 'api_router.include_router(orders_router, prefix="/v1/orders", tags=["orders"])'),
      'app/routers/users.py': lines('from fastapi import APIRouter', 'router = APIRouter(prefix="/users")', '@router.get("/")', 'def users():', '    return []', '@router.get("/{id}")', 'def user(id: int):', '    return id'),
      'app/routers/orders.py': lines('from fastapi import APIRouter', 'router = APIRouter()', '@router.get("")', 'def orders():', '    return []'),
    })).toEqual(['GET /api/v1/orders', 'GET /api/v1/users/', 'GET /api/v1/users/{id}', 'GET /health']);
  });

  it('under the prefix it is registered with in place of its own in Flask, and at its own where none is given', async () => {
    const files = (register: string): Record<string, string> => ({
      'requirements.txt': 'flask\n',
      'app.py': lines('from flask import Flask', 'from users import bp', 'def create_app():', '    app = Flask(__name__)', `    app.register_blueprint(${register})`, '    return app'),
      'users.py': lines('from flask import Blueprint', 'bp = Blueprint("users", __name__, url_prefix="/users")', '@bp.route("/<int:id>")', 'def user(id):', '    return str(id)'),
    });
    expect(await routes(files('bp, url_prefix="/people"'))).toEqual(['GET /people/<int:id>']);
    expect(await routes(files('bp'))).toEqual(['GET /users/<int:id>']);
  });

  it('and ends where routers are mounted on one another in a circle', async () => {
    const n = 200;
    const files = { 'requirements.txt': 'fastapi\n', 'main.py': lines('from fastapi import APIRouter', ...Array.from({ length: n }, (_, i) => `r${i} = APIRouter()`), ...Array.from({ length: n }, (_, i) => `r${i}.include_router(r${(i + 1) % n}, prefix="/a")\nr${i}.include_router(r${(i * 7 + 3) % n}, prefix="/b")`), '@r0.get("/x")', 'def x():', '    return 1') };
    expect((await routes(files)).length).toBeGreaterThan(0);
  }, 10_000);
});
