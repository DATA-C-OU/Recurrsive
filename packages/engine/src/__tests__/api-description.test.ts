/**
 * An API and its description: the routes a project declares are read by what
 * declares them, with what the code says of their place in the description,
 * and the description is read whole, whatever its size or the order of its keys.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { extractFacts } from '../facts.js';

let root: string;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'recurrsive-api-')); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

async function factsOf(files: Record<string, string>) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, dirname(path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return extractFacts(root, { gitHistory: false });
}
const routesOf = async (files: Record<string, string>): Promise<string[]> =>
  (await factsOf(files)).endpoints.map((e) => `${e.framework} ${e.method} ${e.path}${e.hidden ? ' hidden' : ''}`).sort();

describe('NestJS controllers', () => {
  it('are read by their decorators, whatever else the file imports', async () => {
    expect(await routesOf({
      'src/items.controller.ts': `
import { Controller, Get, Post as Create, Body } from '@nestjs/common';
import { Response } from 'express';
const BASE = 'items';
@Controller(BASE)
export class ItemsController {
  @Get() list(res: Response) { return res; }
  @Get(['recent', 'latest']) recent() { return []; }
  @Create(':id/copy') copy(@Body() dto: CopyDto) { return dto; }
}
@Controller({ path: 'v2/items', version: '2' })
export class ItemsV2Controller { @Get(':id') one() { return 1; } }
`,
      // The same names from another package declare no route
      'src/other.ts': `
import { Controller, Get } from 'some-client-generator';
@Controller('nope')
export class Other { @Get('x') x() { return 1; } }
`,
    })).toEqual(['nestjs GET /items', 'nestjs GET /items/latest', 'nestjs GET /items/recent', 'nestjs GET /v2/items/:id', 'nestjs POST /items/:id/copy']);
  });

  it('leave out a controller path of another file, as a mount path is, and a route whose own path cannot be read', async () => {
    expect(await routesOf({
      'src/users.controller.ts': `
import { Controller, Get } from '@nestjs/common';
import { RouteKey } from './keys';
@Controller(RouteKey.User)
export class UsersController {
  @Get('me') me() { return 1; }
  @Get(RouteKey.Search) search() { return 1; }
}
`,
    })).toEqual(['nestjs GET /me']);
  });
});

describe('what a route is registered on', () => {
  const on = async (files: Record<string, string>): Promise<string[]> => (await factsOf(files)).endpoints.map((e) => `${e.method} ${e.path} ${e.router}`).sort();

  it('tells routers of one file apart, and two bindings of one name', async () => {
    expect(await on({
      'src/app.ts': `import express, { Router } from 'express';
const users = Router();
const teams = Router();
users.get('/', (req, res) => { res.json([]); });
teams.get('/', (req, res) => { res.json([]); });
`,
      'src/plugins.ts': `import type { FastifyInstance } from 'fastify';
export async function a(app: FastifyInstance) { app.get('/', async () => 1); }
export async function b(app: FastifyInstance) { app.get('/', async () => 2); }
`,
    })).toEqual(['GET / app@2', 'GET / app@3', 'GET / teams@3', 'GET / users@2']);
  });

  it('reads a Python router by what makes it, whatever it is called, with the prefix it is made with', async () => {
    expect(await on({
      'api/people.py': `from fastapi import APIRouter
from .shared import router
users = APIRouter(prefix="/users")
teams = APIRouter(prefix=TEAMS)

@users.get("/{user_id}")
def one(user_id):
    return user_id

@teams.get("/all")
def every():
    return []

@router.get("/health")
def health():
    return "ok"

@cache.get("/not-a-route")
def cached():
    return 1
`,
      'web/views.py': `from flask import Blueprint
pages = Blueprint("pages", __name__, url_prefix="/pages")

@pages.route("/about")
def about():
    return ""
`,
    })).toEqual(['GET /all teams@4', 'GET /health router', 'GET /pages/about pages@2', 'GET /users/{user_id} users@3']);
  });
});

describe('a route the code keeps out of the description', () => {
  it('is marked, in each framework that has a way to say it', async () => {
    expect(await routesOf({
      'src/a.controller.ts': `
import { Controller, Get } from '@nestjs/common';
import { ApiExcludeController, ApiExcludeEndpoint } from '@nestjs/swagger';
@Controller('a')
export class A {
  @Get('shown') @ApiExcludeEndpoint(false) shown() { return 1; }
  @Get('old') @ApiExcludeEndpoint() old() { return 1; }
}
@ApiExcludeController()
@Controller('b')
export class B { @Get('any') any() { return 1; } }
`,
      'src/app.ts': `
import Fastify from 'fastify';
const app = Fastify();
app.get('/health', { schema: { hide: true } }, async () => 'ok');
app.route({ method: 'GET', url: '/metrics', schema: { hide: true }, handler: async () => '' });
app.get('/items', { schema: { response: {} } }, async () => []);
`,
      'api/main.py': `
from fastapi import APIRouter, Depends
router = APIRouter()
ui_router = APIRouter(dependencies=[Depends(check)], include_in_schema=False)

@router.get("/models")
def models():
    return []

@router.get("/debug", include_in_schema=False)
def debug():
    return []

@ui_router.get("/login")
def login():
    return ""
`,
    })).toEqual([
      'fastapi GET /debug hidden', 'fastapi GET /login hidden', 'fastapi GET /models',
      'fastify GET /health hidden', 'fastify GET /items', 'fastify GET /metrics hidden',
      'nestjs GET /a/old hidden', 'nestjs GET /a/shown', 'nestjs GET /b/any hidden',
    ]);
  });
});

describe('API descriptions', () => {
  it('are read whole, past the size at which other files are not, and wherever they say their version', async () => {
    const schemas = Object.fromEntries(Array.from({ length: 12_000 }, (_, i) => [`Schema${i}`, { type: 'object', description: 'x'.repeat(80) }]));
    // As a generator that sorts its keys writes it: every component before the version
    const large = JSON.stringify({ components: { schemas }, openapi: '3.1.0', paths: { '/items': { get: {}, parameters: [] } } });
    expect(large.length).toBeGreaterThan(1_000_000);
    const facts = await factsOf({
      'api/acme-openapi-specs.json': large,
      'docs/swagger.yaml': 'swagger: 2.0\nbasePath: /v1\npaths:\n  /users:\n    post: {}\n',
      // Mentions a version without being a description
      'config/tools.json': JSON.stringify({ tools: { openapi: '3.1.0' }, paths: { '/x': { get: {} } } }),
      'data/large.json': JSON.stringify({ openapi: '3.1.0', paths: {}, rows: 'x'.repeat(1_000_001) }),
    });
    expect(facts.apiSpecs).toEqual([
      { path: 'api/acme-openapi-specs.json', operations: [{ method: 'GET', path: '/items' }] },
      { path: 'docs/swagger.yaml', operations: [{ method: 'POST', path: '/v1/users' }] },
    ]);
  });
});
