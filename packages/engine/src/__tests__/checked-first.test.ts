/**
 * Whether what runs before a route's handler checks its body: on the route,
 * on its router, on what the router is mounted on, or in the application
 * that loads it. A check counts for the routes it runs before and for no
 * others, and for what it does and not for what it is called.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { bodyChecked, viewsOf } from '@recurrsive/analyzers';
import { analyzeProject } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

const lines = (...l: string[]): string => `${l.join('\n')}\n`;

/** Each route that takes a body, as its method and path: `=` when something checks the body, `!` when nothing does, `?` when that is not known. */
async function bodies(dependencies: string[], files: Record<string, string>): Promise<string[]> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-checked-first-'));
  roots.push(root);
  const manifest = JSON.stringify({ name: 'api', private: true, dependencies: Object.fromEntries(dependencies.map((d) => [d, '*'])) });
  for (const [path, content] of Object.entries({ 'package.json': manifest, ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const { facts } = await analyzeProject(root, { gitHistory: false });
  const ix = viewsOf(facts).of({}).index;
  const says = { yes: '=', no: '!', unknown: '?' } as const;
  return facts.endpoints.filter((e) => e.readsBody === 'present' && !e.loc.file.includes('test')).map((e) => `${e.method} ${e.path} ${says[bodyChecked(e, ix)]}`).sort();
}

const express = (...body: string[]): Record<string, string> => ({ 'src/app.ts': lines("import express from 'express';", "import { z } from 'zod';", 'const Cat = z.object({ name: z.string() });', 'const app = express();', ...body, 'app.listen(3000);') });
const takes = (path: string, on = 'app'): string => `${on}.post('${path}', (req, res) => { db.insert(req.body); res.end(); });`;
const CHECKS = '(req, res, next) => { req.body = Cat.parse(req.body); next(); }';

describe('a check given to an application or a router runs before the routes it is for', () => {
  it('those registered after it, and not those before (Express)', async () => {
    expect(await bodies(['express', 'zod'], express(takes('/early'), `app.use(${CHECKS});`, takes('/late')))).toEqual(['POST /early !', 'POST /late =']);
  });

  it('those under its path, piece by piece, and no others', async () => {
    expect(await bodies(['express', 'zod'], express(`app.use(['/cats', '/dogs/:id'], ${CHECKS});`, takes('/cats'), takes('/cats/:id/toys'), takes('/catsitters'), takes('/dogs'), takes('/dogs/7/walks'))))
      .toEqual(['POST /cats =', 'POST /cats/:id/toys =', 'POST /catsitters !', 'POST /dogs !', 'POST /dogs/7/walks =']);
  });

  it('whether one runs is not known under a path the code makes, or in one arm of a condition', async () => {
    expect(await bodies(['express', 'zod'], express(`app.use(process.env.BASE + '/cats', ${CHECKS});`, takes('/dogs')))).toEqual(['POST /dogs ?']);
    expect(await bodies(['express', 'zod'], express(`if (process.env.STRICT) app.use(${CHECKS});`, takes('/dogs')))).toEqual(['POST /dogs ?']);
    // What checks nothing leaves nothing open, whether or not it runs
    expect(await bodies(['express', 'morgan'], express("if (process.env.LOG) app.use(require('morgan')('dev'));", takes('/dogs')))).toEqual(['POST /dogs !']);
  });

  it('a package nobody knows may check a body, but not when it is told nothing and runs before every route', async () => {
    const run = (loads: string, ...body: string[]): Promise<string[]> => bodies(['express', 'some-package'], { 'src/app.ts': `${loads}\n${express(...body)['src/app.ts']}` });
    const before = (loads: string, what: string): Promise<string[]> => run(loads, `app.use(${what});`, takes('/dogs'));
    for (const [loads, what] of [['', "require('some-package')()"], ['', "require('some-package').everyone().always()"], ["import some from 'some-package';", 'some()'], ["import * as some from 'some-package';", 'some.everyone()']] as const) {
      expect(await before(loads, what), what).toEqual(['POST /dogs !']);
    }
    for (const [loads, what] of [
      ['', "require('some-package')(Cat)"], ['', "require('some-package')({ spec: './api.yaml' }).middleware()"],
      // Told where it is made, and not where it is put; and what is only named, which the package may have told
      ["import { Some } from 'some-package';\nconst some = new Some('./api.yaml');", 'some.middleware()'], ["import { checkDog } from 'some-package';", 'checkDog'],
    ] as const) expect(await before(loads, what), what).toEqual(['POST /dogs ?']);
    // Written for one route, or for the routes under a path, it may be theirs
    expect(await run("import { dogs } from 'some-package';", "app.post('/dogs', dogs(), (req, res) => { db.insert(req.body); res.end(); });")).toEqual(['POST /dogs ?']);
    expect(await run("import { dogs } from 'some-package';", "app.use('/dogs', dogs());", takes('/dogs'))).toEqual(['POST /dogs ?']);
  });

  it('a router nothing here mounts is reached through what nobody read', async () => {
    const cats = lines("import { Router } from 'express';", 'export const cats = Router();', takes('/cats', 'cats'));
    expect(await bodies(['express'], { 'src/cats.ts': cats })).toEqual(['POST /cats ?']);
    expect(await bodies(['express'], { 'src/cats.ts': cats, ...express("app.use(require('./cats').cats);") })).toEqual(['POST /cats !']);
    // What it checks itself is known all the same
    expect(await bodies(['express', 'zod'], { 'src/cats.ts': cats.replace('cats.post', `cats.use(${CHECKS});\ncats.post`) })).toEqual(['POST /cats =']);
  });

  it('a router made where it is used is one all the same, and one made of another answers past what runs there', async () => {
    const hono = (...body: string[]): Record<string, string> => ({ 'src/app.ts': lines("import { Hono } from 'hono';", "import { zValidator } from '@hono/zod-validator';", ...body) });
    const saves = 'async (c) => { await db.insert(await c.req.json()); return c.json({}); }';
    const run = (...body: string[]): Promise<string[]> => bodies(['hono', '@hono/zod-validator'], hono(...body));
    expect(await run('export default new Hono()', "  .post('/early', " + saves + ')', "  .use(zValidator('json', Cat))", "  .post('/late', " + saves + ');')).toEqual(['POST /early !', 'POST /late =']);
    expect(await run('const app = new Hono();', "app.use(zValidator('json', Cat));", "const v1 = app.basePath('/v1');", `v1.post('/cats', ${saves});`, 'export default app;')).toEqual(['POST /v1/cats =']);
    expect(await run('const app = new Hono();', "app.use('/cats/*', zValidator('json', Cat));", `app.route('/cats', new Hono().post('/', ${saves}));`, `app.route('/dogs', new Hono().post('/', ${saves}));`, 'export default app;')).toEqual(['POST /cats =', 'POST /dogs !']);
  });

  it('a router a function gives back is mounted by calling it, by any name that leads to the function', async () => {
    const make = (...how: string[]): Record<string, string> => ({
      ...express(...how), 'src/cats.ts': lines("import { Router } from 'express';", 'export function catRoutes(deps) {', '  const router = Router();', `  ${takes('/cats', 'router')}`, '  return router;', '}', 'export default catRoutes;'),
      'src/index.ts': lines("import catRoutes from './cats';", 'export const routes = { cats: catRoutes };'),
    });
    for (const how of ["import { catRoutes } from './cats'; app.use(CHECKS, catRoutes({}));", "import made from './cats'; const cats = made({}); app.use(CHECKS); app.use(cats);", "app.use(CHECKS); app.use(require('./cats').default({}));", "import { routes } from './index'; app.use(CHECKS); app.use('/', routes.cats({}));"]) {
      expect([how, ...await bodies(['express', 'zod'], make(how.replace('CHECKS', CHECKS)))]).toEqual([how, 'POST /cats =']);
    }
  });

  it('and one made outside the function that gives it back is the same router', async () => {
    const app = (...mount: string[]): Record<string, string> => ({ 'src/app.js': lines("const express = require('express');", 'const app = express();', ...mount, 'app.listen(3000);') });
    const file = (...give: string[]): Record<string, string> => ({ 'src/routes.js': lines("var express = require('express');", 'var router = express.Router();', ...give) });
    const inside = file('module.exports = function () {', `  ${takes('/calc', 'router')}`, '  return router;', '};');
    expect(await bodies(['express'], { ...inside, ...app("app.use('/app', require('./routes')());") })).toEqual(['POST /app/calc !']);
    expect(await bodies(['express'], { ...inside, ...app("const routes = require('./routes');", "app.use('/app', routes(db));") })).toEqual(['POST /app/calc !']);
    expect(await bodies(['express'], { ...file(takes('/calc', 'router'), 'function routes() { return router; }', 'module.exports = { routes };'), ...app("const { routes } = require('./routes');", "app.use('/app', routes());") })).toEqual(['POST /app/calc !']);
    expect(await bodies(['express'], { 'src/routes.js': lines("const router = require('express').Router();", takes('/calc', 'router'), 'module.exports = () => router;'), ...app("app.use('/app', require('./routes')());") })).toEqual(['POST /app/calc !']);
    // One that gives back another says nothing of this one
    expect(await bodies(['express'], { ...file(takes('/calc', 'router'), 'const other = express.Router();', 'module.exports = () => other;'), ...app("app.use('/app', require('./routes')());") })).toEqual(['POST /calc ?']);
  });

  it('an application or a router the same statement keeps under several names is known by each', async () => {
    for (const app of ['var app = module.exports = express();', 'const app = (module.exports = express());', 'const app = exports.app = express();', 'var app = exports = module.exports = express();']) {
      const files = { 'src/app.js': lines("const express = require('express');", app, "app.use('/cats', require('./cats'));", takes('/dogs')), 'src/cats.js': lines("const cats = module.exports = require('express').Router();", takes('/', 'cats')) };
      expect([app, await bodies(['express'], files)]).toEqual([app, ['POST /cats !', 'POST /dogs !']]);
    }
    expect(await bodies(['koa', '@koa/router'], { 'src/app.js': lines("const router = require('@koa/router')();", "const Koa = require('koa');", 'const app = module.exports = new Koa();', "router.get('/', list)", "  .post('/cats', async (ctx) => { await db.insert(ctx.request.body); });", 'app.use(router.routes());') })).toEqual(['POST /cats !']);
  });

  it('routers mounted by going through a list are mounted each where its item says', async () => {
    const routers = Object.fromEntries(['cats', 'dogs'].map((name) => [`src/${name}.ts`, lines("import { Router } from 'express';", 'const router = Router();', takes('/', 'router'), 'export default router;')]));
    const list = lines("import cats from './cats';", "import dogs from './dogs';", "const routes = [{ path: '/cats', route: cats, first: [validateCat] }, { path: '/dogs', route: dogs, first: [] }];", 'const validateCat = (req, res, next) => { req.body = Cat.parse(req.body); next(); };');
    for (const loop of ['routes.forEach((r) => { app.use(r.path, r.first, r.route); });', 'for (const { path, first, route } of routes) app.use(path, first, route);']) {
      expect([loop, ...await bodies(['express', 'zod'], { ...routers, ...express(list, loop) })]).toEqual([loop, 'POST /cats =', 'POST /dogs !']);
    }
  });

  it('a function is handed the application as any of its arguments, or makes one when it is given none', async () => {
    const start = (parameters: string, call: string): Record<string, string> => ({
      ...express(`app.use(${CHECKS});`, "import { start } from './start';", call), 'src/start.ts': lines("import type { Express } from 'express';", `export const start = (${parameters}) => {`, `  ${takes('/cats')}`, '};'),
    });
    for (const [parameters, call] of [['{ app }: { app: Express }', 'start({ app });'], ['port: number, app: Express', 'start(3000, app);'], ['{ app }: { app: Express }', 'start({ port: 1, app: app });']]) {
      expect([call, ...await bodies(['express', 'zod'], start(parameters!, call!))]).toEqual([call, 'POST /cats =']);
    }
    expect(await bodies(['koa', '@koa/router'], { 'src/app.ts': lines("import Koa from 'koa';", 'export default function init(app: Koa = new Koa()) {', "  app.use(async (ctx, next) => { await next(); });", '  app.use(router.routes());', '  return app;', '}', "import router from './cats';"),
      'src/cats.ts': lines("import Router from '@koa/router';", 'const router = new Router();', "router.post('/cats', async (ctx) => { await db.insert(ctx.request.body); });", 'export default router;') })).toEqual(['POST /cats !']);
  });

  it('a router of Koa\'s runs what it puts first for its own routes alone, whoever makes it', async () => {
    const router = (path: string, ...first: string[]): string => lines("import Router from '@koa/router';", "import { validateCat } from './checks';", 'const router = new Router();', ...first, `router.post('${path}', async (ctx) => { await db.insert(ctx.request.body); });`, 'export default router;');
    expect(await bodies(['koa', '@koa/router', 'zod'], {
      'src/app.ts': lines("import Koa from 'koa';", "import cats from './cats';", "import dogs from './dogs';", 'const app = new Koa();', 'for (const plugin of plugins) app.use(plugin.routes());', 'app.use(cats.routes()).use(cats.allowedMethods());', 'app.use(dogs.routes());', 'app.listen(3000);'),
      'src/cats.ts': router('/cats', 'router.use(validateCat);'), 'src/dogs.ts': router('/dogs'),
      'src/checks.ts': lines("import { z } from 'zod';", 'const Cat = z.object({ name: z.string() });', 'export const validateCat = async (ctx, next) => { ctx.request.body = Cat.parse(ctx.request.body); await next(); };'),
    })).toEqual(['POST /cats =', 'POST /dogs !']);
  });

  it('a router handed to a function is the same router there: before, in it, and after', async () => {
    expect(await bodies(['express', 'zod'], {
      'src/app.ts': lines("import express from 'express';", "import { setUp } from './set-up';", 'const app = express();', takes('/early'), 'setUp(app);', "require('./dogs')(app);", takes('/late'), 'app.listen(3000);'),
      'src/set-up.ts': lines("import { z } from 'zod';", 'const Cat = z.object({ name: z.string() });', 'export function setUp(app) {', `  app.use(${CHECKS});`, '}'),
      'src/dogs.js': lines('module.exports = (app) => {', `  ${takes('/dogs')}`, '};'),
    })).toEqual(['POST /dogs =', 'POST /early !', 'POST /late =']);
    // By a function nobody can read, anything may be put first
    expect(await bodies(['express', 'some-set-up'], express("require('some-set-up')(app);", takes('/late')))).toEqual(['POST /late ?']);
  });

  it('one that runs on errors, and one that only reads the body, check nothing', async () => {
    expect(await bodies(['express', 'zod'], express('app.use((err, req, res, next) => { log(Cat.safeParse(req.body)); next(err); });', 'app.use((req, res, next) => { log(req.body); next(); });', takes('/cats')))).toEqual(['POST /cats !']);
  });

  it('those of a router mounted behind it, in other files, and through several mounts', async () => {
    expect(await bodies(['express', 'zod'], {
      'src/app.ts': lines("import express from 'express';", "import api from './api';", "import open from './open';", "import { checkBody } from './check';", 'const app = express();', "app.use('/open', open);", "app.use('/api', checkBody, api);", 'app.listen(3000);'),
      'src/check.ts': lines("import { z } from 'zod';", 'const Any = z.object({ name: z.string() });', 'export function checkBody(req, res, next) { req.body = Any.parse(req.body); next(); }'),
      'src/api.ts': lines("import { Router } from 'express';", "import cats from './cats';", 'const api = Router();', "api.use('/cats', cats);", 'export default api;'),
      'src/cats.ts': lines("import { Router } from 'express';", 'const cats = Router();', takes('/', 'cats'), 'export default cats;'),
      'src/open.ts': lines("import { Router } from 'express';", 'const open = Router();', takes('/hook', 'open'), 'export default open;'),
    })).toEqual(['POST /api/cats =', 'POST /open/hook !']);
  });

  it('a router reached once behind a check and once without is reached without', async () => {
    const files = (second: string): Record<string, string> => ({
      'src/app.ts': lines("import express from 'express';", "import cats from './cats';", "import { z } from 'zod';", 'const Cat = z.object({ name: z.string() });', 'const app = express();', `app.use('/v1', ${CHECKS}, cats);`, second, 'app.listen(3000);'),
      'src/cats.ts': lines("import { Router } from 'express';", 'const cats = Router();', takes('/cats', 'cats'), 'export default cats;'),
    });
    expect(await bodies(['express', 'zod'], files("app.use('/v2', cats);"))).toEqual(['POST /v1/cats !']);
    expect(await bodies(['express', 'zod'], files(`app.use('/v2', ${CHECKS}, cats);`))).toEqual(['POST /v1/cats =']);
  });

  it('a test that puts a check before the product\'s routes says nothing of the product', async () => {
    expect(await bodies(['express', 'zod'], {
      'src/cats.ts': lines("import { Router } from 'express';", 'export const cats = Router();', takes('/cats', 'cats')),
      'src/app.ts': lines("import express from 'express';", "import { cats } from './cats';", 'const app = express();', 'app.use(cats);', 'app.listen(3000);'),
      'src/cats.test.ts': lines("import express from 'express';", "import { z } from 'zod';", "import { cats } from './cats';", 'const Cat = z.object({ name: z.string() });', 'const app = express();', `app.use(${CHECKS}, cats);`),
    })).toEqual(['POST /cats !']);
  });

  it('by the router and the path as Koa and Hono write them', async () => {
    expect(await bodies(['koa', '@koa/router', 'zod'], { 'src/app.js': lines("import Koa from 'koa';", "import Router from '@koa/router';", "import { z } from 'zod';", 'const Cat = z.object({ name: z.string() });', 'const router = new Router();', 'const app = new Koa();', 'app.use(router.routes());',
      "router.use('/cats', async (ctx, next) => { Cat.parse(ctx.request.body); await next(); });", "router.post('/cats', async (ctx) => { await db.insert(ctx.request.body); });", "router.post('/dogs', async (ctx) => { await db.insert(ctx.request.body); });") }))
      .toEqual(['POST /cats =', 'POST /dogs !']);
    const hono = (...body: string[]): Record<string, string> => ({ 'src/app.ts': lines("import { Hono } from 'hono';", "import { zValidator } from '@hono/zod-validator';", "import { Cat } from './cat';", 'const app = new Hono();', ...body, 'export default app;') });
    const posts = (path: string): string => `app.post('${path}', async (c) => { await db.insert(await c.req.json()); return c.json(1); });`;
    // Hono's path is itself alone, unless it says otherwise
    expect(await bodies(['hono', '@hono/zod-validator'], hono("app.use('/cats/*', zValidator('json', Cat));", "app.use('/dogs', zValidator('json', Cat));", posts('/cats'), posts('/cats/:id'), posts('/dogs'), posts('/dogs/:id'))))
      .toEqual(['POST /cats =', 'POST /cats/:id =', 'POST /dogs =', 'POST /dogs/:id !']);
    expect(await bodies(['hono', '@hono/zod-validator'], hono("app.use('*', zValidator('query', Cat));", posts('/cats')))).toEqual(['POST /cats !']);
  });
});

describe('a route whose handler hands the request on runs before the routes after it that it is for', () => {
  /** The routes, but for the one that checks: it is one itself, and checks what it is sent. */
  const others = async (dependencies: string[], files: Record<string, string>): Promise<string[]> => (await bodies(dependencies, files)).filter((route) => !/^ALL .*=$/.test(route));
  const run = (...body: string[]): Promise<string[]> => others(['express', 'zod'], express(...body));
  const ENDS = '(req, res) => { res.json(Cat.parse(req.body)); }';

  it('for every method where it is registered for all, and otherwise for its own', async () => {
    expect(await run(takes('/early'), `app.all('*', ${CHECKS});`, takes('/late'))).toEqual(['POST /early !', 'POST /late =']);
    expect(await run(`app.get('*', ${CHECKS});`, takes('/cats'))).toEqual(['GET * =', 'POST /cats !']);
    expect(await run(`app.post('*', ${CHECKS});`, takes('/cats'), takes('/cats').replace('.post', '.put'))).toEqual(['POST * =', 'POST /cats =', 'PUT /cats !']);
    // Some of the requests it answers pass the check
    expect(await run(`app.post('*', ${CHECKS});`, takes('/cats').replace('.post', '.all'))).toEqual(['ALL /cats ?', 'POST * =']);
  });

  it('under its own path, however that says it is for what follows', async () => {
    for (const open of ['/cats/*', '/cats/*rest', '/cats/{*rest}', '/cats/(.*)', '/cats/:rest(.*)', '/cats/:rest*', '/ca*']) {
      expect([open, await run(`app.all('${open}', ${CHECKS});`, takes('/cats/toys'), takes('/dogs/toys'))]).toEqual([open, ['POST /cats/toys =', 'POST /dogs/toys !']]);
    }
    expect(await run(`app.all('/cats/:id?', ${CHECKS});`, takes('/cats'), takes('/cats/7'), takes('/cats/7/toys'))).toEqual(['POST /cats =', 'POST /cats/7 =', 'POST /cats/7/toys !']);
  });

  it('those chained after it, on one line or several, and not those before', async () => {
    const save = '(req, res) => { db.insert(req.body); res.end(); }';
    expect(await run(`app.route('/cats').all(${CHECKS}).post(${save});`, `app.route('/dogs').post(${save}).all(${CHECKS});`)).toEqual(['POST /cats =', 'POST /dogs !']);
    expect(await run("app.route('/cats')", `  .post(${save})`, `  .all(${CHECKS})`, `  .put(${save});`)).toEqual(['POST /cats !', 'PUT /cats =']);
    expect(await run(`app.post('/cats', ${save}); app.use(${CHECKS}); app.post('/dogs', ${save});`)).toEqual(['POST /cats !', 'POST /dogs =']);
  });

  it('with what the route is registered with, which has run by then', async () => {
    expect(await run(`const check = ${CHECKS};`, 'const load = (req, res, next) => { req.user = find(req); next(); };', "app.all('/cats/*', check, load);", takes('/cats/toys'))).toEqual(['POST /cats/toys =']);
    // A list that ends in what answers is a route as any other
    expect(await run(`const check = ${CHECKS};`, 'const load = (req, res, next) => { req.user = find(req); next(); };', "app.all('/cats/*', [check, load]);", takes('/cats/toys'))).toEqual(['POST /cats/toys =']);
  });

  it('and one that answers, or says only what went wrong, runs before no other', async () => {
    expect(await run(`app.post('/:kind', ${ENDS});`, takes('/cats'))).toEqual(['POST /:kind =', 'POST /cats !']);
    expect(await run("app.post('/:kind', (req, res, next) => { try { res.json(Cat.parse(req.body)); } catch (e) { next(e); } });", takes('/cats'))).toEqual(['POST /:kind =', 'POST /cats !']);
    expect(await run("app.post('/:kind', (req, res, next) => { save(Cat.parse(req.body)).then(() => res.end()).catch(next); });", takes('/cats'))).toEqual(['POST /:kind =', 'POST /cats !']);
    // The second of two is the response, whoever it is handed to
    expect(await run('function show(req, res) { answer(Cat.parse(req.body), res); }', "app.post('/:kind', show);", takes('/cats'))).toEqual(['POST /:kind =', 'POST /cats !']);
  });

  it('read where the function is written, and through what wraps it', async () => {
    const checks = lines("import { z } from 'zod';", 'const Cat = z.object({ name: z.string() });', `export const check = ${CHECKS};`, `export const validate = (schema) => (req, res, next) => { schema.parse(req.body); next(); };`,
      `export const create = ${ENDS};`, 'export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);');
    const with_ = (...body: string[]): Promise<string[]> => others(['express', 'zod'], { 'src/checks.ts': checks, ...express("import { check, validate, create, wrap } from './checks';", ...body) });
    expect(await with_("app.all('*', check);", takes('/cats'))).toEqual(['POST /cats =']);
    expect(await with_("app.all('*', validate(Cat));", takes('/cats'))).toEqual(['POST /cats =']);
    expect(await with_("app.all('*', wrap(check));", takes('/cats'))).toEqual(['POST /cats =']);
    expect(await with_("app.post('/:kind', create);", takes('/cats'))).toEqual(['POST /:kind =', 'POST /cats !']);
    expect(await with_("app.post('/:kind', wrap(create));", takes('/cats'))).toEqual(['POST /:kind =', 'POST /cats !']);
    // Nobody can say of one that leads nowhere whether it hands on, nor what it does
    expect(await with_("app.all('*', checks.all);", takes('/cats'))).toEqual(['POST /cats ?']);
  });

  it('for a router mounted behind it, and in one arm of a condition it may', async () => {
    const cats = { 'src/cats.ts': lines("import { Router } from 'express';", 'const cats = Router();', takes('/', 'cats'), 'export default cats;') };
    const mounted = (...body: string[]): Promise<string[]> => others(['express', 'zod'], { ...cats, ...express("import cats from './cats';", ...body) });
    expect(await mounted(`app.all('/api/*', ${CHECKS});`, "app.use('/api/cats', cats);", "app.use('/cats', cats);")).toEqual(['POST /api/cats !']);
    expect(await mounted(`app.all('/api/*', ${CHECKS});`, "app.use('/api/cats', cats);")).toEqual(['POST /api/cats =']);
    expect(await mounted("app.use('/api/cats', cats);", `app.all('/api/*', ${CHECKS});`)).toEqual(['POST /api/cats !']);
    expect(await run(`if (process.env.STRICT) app.all('*', ${CHECKS});`, takes('/cats'))).toEqual(['POST /cats ?']);
  });

  it('as Hono and Koa write it', async () => {
    const saves = 'async (c) => { await db.insert(await c.req.json()); return c.json({}); }';
    const hono = (...body: string[]): Promise<string[]> => others(['hono', '@hono/zod-validator', 'zod'], { 'src/app.ts': lines("import { Hono } from 'hono';", "import { zValidator } from '@hono/zod-validator';", 'const app = new Hono();', ...body, 'export default app;') });
    expect(await hono(`app.post('/early', ${saves});`, "app.all('*', async (c, next) => { Cat.parse(await c.req.json()); await next(); });", `app.post('/late', ${saves});`)).toEqual(['POST /early !', 'POST /late =']);
    expect(await hono("app.all('/cats/*', zValidator('json', Cat));", `app.post('/cats/new', ${saves});`, `app.post('/dogs', ${saves});`)).toEqual(['POST /cats/new =', 'POST /dogs !']);
    const koa = (...body: string[]): Promise<string[]> => others(['koa', '@koa/router', 'zod'], { 'src/app.ts': lines("import Koa from 'koa';", "import Router from '@koa/router';", 'const app = new Koa();', 'const router = new Router();', ...body, 'app.use(router.routes());') });
    const saved = 'async (ctx) => { await db.insert(ctx.request.body); }';
    expect(await koa("router.all('/(.*)', async (ctx, next) => { Cat.parse(ctx.request.body); await next(); });", `router.post('/cats', ${saved});`)).toEqual(['POST /cats =']);
    expect(await koa(`router.post('/cats', ${saved});`, "router.all('/(.*)', async (ctx, next) => { Cat.parse(ctx.request.body); await next(); });")).toEqual(['POST /cats !']);
  });
});

describe('a hook of Fastify\'s runs for the instance it is added to', () => {
  const HOOK = "app.addHook('preValidation', async (request) => { request.body = Cat.parse(request.body); });";
  const posts = (path: string): string => `app.post('${path}', async (request) => { await db.insert(request.body); return 1; });`;
  const fastify = (...plugins: string[]): string => lines("import Fastify from 'fastify';", ...plugins);

  it('and for what is registered under it, whichever comes first', async () => {
    expect(await bodies(['fastify', 'zod'], {
      'src/app.ts': fastify("import { z } from 'zod';", "import cats from './cats';", 'const Cat = z.object({ name: z.string() });', 'const app = Fastify();', posts('/early'), "app.register(cats, { prefix: '/cats' });", HOOK),
      'src/cats.ts': lines("import type { FastifyInstance } from 'fastify';", 'export default async function cats(app: FastifyInstance) {', `  ${posts('/')}`, '}'),
    })).toEqual(['POST /cats =', 'POST /early =']);
  });

  it('a plugin keeps its hooks to itself, unless fastify-plugin made it', async () => {
    const files = (made: string): Record<string, string> => ({
      'src/app.ts': fastify("import checks from './checks';", 'const app = Fastify();', 'app.register(checks);', posts('/cats')),
      'src/checks.ts': lines("import fp from 'fastify-plugin';", "import { z } from 'zod';", 'const Cat = z.object({ name: z.string() });', `async function checks(app) { ${HOOK} ${posts('/inside')} }`, `export default ${made};`),
    });
    expect(await bodies(['fastify', 'fastify-plugin', 'zod'], files('checks'))).toEqual(['POST /cats !', 'POST /inside =']);
    expect(await bodies(['fastify', 'fastify-plugin', 'zod'], files('fp(checks)'))).toEqual(['POST /cats =', 'POST /inside =']);
  });

  it('a hook that runs before the body is read checks none', async () => {
    const app = (hook: string): Promise<string[]> => bodies(['fastify'], { 'src/app.ts': fastify("import { validateRequest } from 'somewhere';", 'const app = Fastify();', `app.addHook('${hook}', validateRequest);`, posts('/cats')) });
    expect(await app('onRequest')).toEqual(['POST /cats !']);
    expect(await app('preHandler')).toEqual(['POST /cats ?']);
    // What a package makes when it is told nothing knows nothing of cats, before every route; for the one it is decorated for, it may
    const told = (...body: string[]): Promise<string[]> => bodies(['fastify'], { 'src/app.ts': fastify("import { checks } from 'somewhere';", 'const app = Fastify();', ...body) });
    expect(await told("app.addHook('preHandler', checks());", posts('/cats'))).toEqual(['POST /cats !']);
    expect(await told("app.decorate('checkCat', checks());", "app.post('/cats', { preHandler: [app.checkCat] }, async (request) => { await db.insert(request.body); return 1; });")).toEqual(['POST /cats ?']);
  });

  it('what is decorated on the server is found under its name, wherever the server goes', async () => {
    const files = (does: string): Record<string, string> => ({
      'src/app.ts': fastify("import cats from './cats';", "import { z } from 'zod';", 'const Cat = z.object({ name: z.string() });', 'const app = Fastify();', `app.decorate('checkCat', async (request) => { ${does} });`, 'app.register(cats);'),
      'src/cats.ts': lines('export default async function cats(app) {', "  app.post('/cats', { preHandler: [app.checkCat] }, async (request) => { await db.insert(request.body); return 1; });", '}'),
    });
    expect(await bodies(['fastify', 'zod'], files('Cat.parse(request.body);'))).toEqual(['POST /cats =']);
    expect(await bodies(['fastify', 'zod'], files('await request.jwtVerify();'))).toEqual(['POST /cats !']);
  });
});

describe('a check counts for what it does', () => {
  const route = (middleware: string): string => `app.post('/cats', ${middleware}, (req, res) => { db.insert(req.body); res.end(); });`;
  const withModule = (module: string, middleware: string): Record<string, string> => ({
    'src/app.ts': lines("import express from 'express';", "import * as checks from './checks';", "import { guard, validateCat } from './checks';", 'const app = express();', route(middleware), 'app.listen(3000);'),
    'src/checks.ts': module,
  });

  it('read where it is written, whatever it is called', async () => {
    const parses = lines("import { z } from 'zod';", 'const Cat = z.object({ name: z.string() });', 'export const guard = (req, res, next) => { req.body = Cat.parse(req.body); next(); };');
    const forwards = lines('export const validateCat = (req, res, next) => { audit.write(req.body); next(); };');
    expect(await bodies(['express', 'zod'], withModule(parses, 'guard'))).toEqual(['POST /cats =']);
    expect(await bodies(['express', 'zod'], withModule(parses, 'checks.guard'))).toEqual(['POST /cats =']);
    expect(await bodies(['express', 'zod'], withModule(forwards, 'validateCat'))).toEqual(['POST /cats !']);
  });

  it('one that only answers whether the body fits checks it where somebody listens', async () => {
    const answers = (...body: string[]): Promise<string[]> => bodies(['express', 'zod'], express("app.post('/cats', async (req, res) => {", ...body, '  db.insert(req.body); res.end();', '});'));
    for (const unheard of ['  Cat.safeParse(req.body);', '  await Cat.safeParseAsync(req.body);', '  const fits = Cat.safeParse(req.body);', '  void safeValidate(req.body);']) expect([unheard, await answers(unheard)]).toEqual([unheard, ['POST /cats !']]);
    for (const heard of ['  if (!Cat.safeParse(req.body).success) return res.sendStatus(400);', '  const fits = Cat.safeParse(req.body);\n  if (!fits.success) return res.sendStatus(400);', '  const { success } = Cat.safeParse(req.body);\n  if (!success) return res.sendStatus(400);', '  Cat.parse(req.body);']) {
      expect([heard, await answers(heard)]).toEqual([heard, ['POST /cats =']]);
    }
  });

  it('a step that only asks whether the whole body fits, and refuses it when it does not, has checked it', async () => {
    const above = (...step: string[]): Promise<string[]> => bodies(['express', 'zod'], express('app.use((req, res, next) => {', ...step, '});', "app.post('/cats', (req, res) => { db.insert(req.body); res.end(); });"));
    for (const asks of [
      ['  if (!Cat.safeParse(req.body).success) return res.sendStatus(400);', '  next();'],
      ['  const fits = Cat.safeParse(req.body);', '  if (!fits.success) return res.sendStatus(400);', '  next();'],
      ['  const body = req.body;', '  if (!Cat.safeParse(body).success) { res.sendStatus(400); return; }', '  next();'],
      ['  Cat.safeParseAsync(req.body).then((fits) => (fits.success ? next() : res.sendStatus(400)));'],
    ]) expect([asks[0], await above(...asks)]).toEqual([asks[0], ['POST /cats =']]);
    // One value of the body says nothing of the others, and an answer nobody listens to says nothing at all
    for (const asks of [
      ['  if (!z.string().safeParse(req.body.token).success) return res.sendStatus(401);', '  next();'],
      ['  const { token } = req.body;', '  if (!Token.safeParse(token).success) return res.sendStatus(401);', '  next();'],
      ['  Cat.safeParse(req.body);', '  next();'],
      ['  if (!req.body) return res.sendStatus(400);', '  next();'],
    ]) expect([asks[0], await above(...asks)]).toEqual([asks[0], ['POST /cats !']]);
  });

  it('what reads a format gives what was sent, whoever wrote it, and checks nothing', async () => {
    const reads = (reader: string): Promise<string[]> => bodies(['express', 'zod'], express(`app.post('/cats', (req, res) => { const cat = ${reader}(req.body); db.insert(cat); res.end(); });`));
    for (const reader of ['parseXml', 'parseXML', 'parseQueryString', 'parseFormData', 'safeParseJson', 'decodeURIComponent', 'decodeBase64']) expect([reader, await reads(reader)]).toEqual([reader, ['POST /cats !']]);
    for (const check of ['parseCat', 'parseCsvRow', 'validateXml', 'decodeCat']) expect([check, await reads(check)]).toEqual([check, ['POST /cats =']]);
    // What is asked of what it gave is asked of the body
    expect(await bodies(['express', 'zod'], express("app.post('/cats', (req, res) => { const cat = parseXml(req.body); db.insert(Cat.parse(cat)); res.end(); });"))).toEqual(['POST /cats =']);
  });

  it('and for the part of the request it is told to read', async () => {
    const factory = lines("export const validateCat = (schema, part = 'body') => (req, res, next) => { req[part] = schema.parse(req[part]); next(); };");
    expect(await bodies(['express'], withModule(factory, "validateCat(Cat, 'body')"))).toEqual(['POST /cats =']);
    expect(await bodies(['express'], withModule(factory, "validateCat(Cat, 'query')"))).toEqual(['POST /cats !']);
    expect(await bodies(['express'], withModule(factory, 'validateCat(Cat)'))).toEqual(['POST /cats =']);
    // One that names no part may be told the body or not; the words it is made with say so
    const told = factory.replace("part = 'body'", 'part');
    for (const [made, answer] of [["validateCat(Cat, 'body')", '='], ["validateCat(Cat, 'query')", '!'], ['validateCat(Cat, WHERE)', '?']]) expect([made, ...await bodies(['express'], withModule(told, made!))]).toEqual([made, `POST /cats ${answer}`]);
  });

  it('made of the whole request, when it says the body is in it', async () => {
    const picks = (parts: string): string => lines("import Joi from 'joi';", "import pick from './pick';", 'export const checked = (schema) => (req, res, next) => {', `  const { error } = Joi.compile(schema).validate(pick(req, ${parts}));`, '  return error ? next(error) : next();', '};');
    expect(await bodies(['express', 'joi'], withModule(picks("['params', 'body']"), 'checks.checked(Cat)'))).toEqual(['POST /cats =']);
    expect(await bodies(['express', 'joi'], withModule(picks('Object.keys(schema)'), 'checks.checked(Cat)'))).toEqual(['POST /cats ?']);
  });

  it('the whole request is known by the context it comes in too (Koa)', async () => {
    const app = (check: string): Record<string, string> => ({
      'src/app.ts': lines("import Koa from 'koa';", "import Router from '@koa/router';", "import check from './check';", 'const app = new Koa();', 'const router = new Router();', "router.post('/cats', check(Cat), async (ctx) => { await db.insert(ctx.request.body); });", 'app.use(router.routes());', 'app.listen(3000);'),
      'src/check.ts': lines('export default function check(schema) {', `  return async function checking(ctx, next) { ${check} return next(); };`, '}'),
    });
    expect(await bodies(['koa', '@koa/router'], app('ctx.input = schema.parse(ctx.request);'))).toEqual(['POST /cats ?']);
    // What else is asked of a request says who sent it, or nothing: no check of what was sent
    for (const other of ["if (ctx.get('origin') !== HOME) ctx.throw(403);", 'ctx.user = jwt.verify(tokenOf(ctx.request), SECRET);', "const id = fieldsOf(ctx.request).id; if (typeof id === 'string') trace.tag(id);"]) expect([other, ...await bodies(['koa', '@koa/router'], app(other))]).toEqual([other, 'POST /cats !']);
  });

  it('made, listed or kept in an object where another file takes it from', async () => {
    const kept = lines("import { z } from 'zod';", 'const validate = (schema) => (req, res, next) => { req.body = schema.parse(req.body); next(); };', 'export const guard = validate(z.object({ name: z.string() }));', 'export const list = [validate(z.any())];', 'export const cats = { create: [validate(z.any())] };');
    for (const name of ['guard', 'checks.guard', 'checks.list', 'checks.cats.create', '...checks.list', 'wrap(checks.guard)', 'on && guard']) expect([name, ...await bodies(['express', 'zod'], withModule(kept, name))]).toEqual([name, `POST /cats ${/&&|wrap/.test(name) ? '?' : '='}`]);
  });

  it('a name is not evidence: one that leads nowhere says neither yes nor no', async () => {
    for (const name of ['validate(Cat)', 'validateToken', 'requireUser', 'auth.check', 'schemas.cat', '[limit, validateCat]']) expect([name, ...await bodies(['express'], express(route(name)))]).toEqual([name, 'POST /cats ?']);
  });

  it('what a package gives to check requests is a check, whatever the file calls it', async () => {
    const run = (middleware: string): Promise<string[]> => bodies(['express', 'celebrate', 'express-openapi-validator'], { 'src/app.ts': lines("import express from 'express';", "import { celebrate as shaped } from 'celebrate';", "import * as OpenApi from 'express-openapi-validator';", 'const app = express();', middleware, 'app.listen(3000);') });
    expect(await run(route('shaped({ body: Cat })'))).toEqual(['POST /cats =']);
    expect(await run(route('shaped({ query: Cat })'))).toEqual(['POST /cats !']);
    expect(await run(route('shaped({ query: Cat, body: Cat })'))).toEqual(['POST /cats =']);
    expect(await run(lines("app.use(OpenApi.middleware({ apiSpec: './api.yaml' }));", takes('/cats')))).toEqual(['POST /cats =']);
  });

  it('what is taken out of what a package makes is the package\'s, here or in the file it is taken from', async () => {
    const make = "const { generateToken, protect } = csrfSync({ size: 64 });";
    expect(await bodies(['express', 'csrf-sync'], express("import { csrfSync } from 'csrf-sync';", make, "app.post('/cats', protect, (req, res) => { db.insert(req.body); });"))).toEqual(['POST /cats !']);
    const csrf = { 'src/csrf.js': lines("const { csrfSync } = require('csrf-sync');", make, 'module.exports = { generateToken, protect };') };
    expect(await bodies(['express', 'csrf-sync'], { ...csrf, 'src/app.js': lines("const app = require('express')();", "const { protect } = require('./csrf');", "app.post('/cats', protect, (req, res) => { db.insert(req.body); });") })).toEqual(['POST /cats !']);
    // Of what the project itself makes, only what is written says
    expect(await bodies(['express'], express("import { makeChecks } from './checks';", 'const { protect } = makeChecks();', "app.post('/cats', protect, (req, res) => { db.insert(req.body); });"))).toEqual(['POST /cats ?']);
  });

  it('what a package is known to do instead checks nothing, and one nobody knows may', async () => {
    const run = (name: string): Promise<string[]> => bodies(['express', name], { 'src/app.ts': lines("import express from 'express';", `import given from '${name}';`, 'const app = express();', "app.use(express.json(), given({ mode: 'strict' }));", takes('/cats'), 'app.listen(3000);') });
    expect(await run('helmet')).toEqual(['POST /cats !']);
    expect(await run('some-middleware')).toEqual(['POST /cats ?']);
  });
});

describe('a pipe of NestJS\'s checks a body against the class declared for it', () => {
  const MAIN = (...setUp: string[]): string => lines("import { ValidationPipe } from '@nestjs/common';", "import { NestFactory } from '@nestjs/core';", "import { AppModule } from './app.module';", 'async function bootstrap() {', '  const app = await NestFactory.create(AppModule);', ...setUp, '  await app.listen(3000);', '}', 'void bootstrap();');
  const MODULE = lines("import { Module } from '@nestjs/common';", "import { CatsController } from './cats.controller';", '@Module({ controllers: [CatsController] })', 'export class AppModule {}');
  const controller = (parameter: string, body = 'return this.cats.create(cat);', above = ''): string => lines("import { Body, Controller, ParseIntPipe, DefaultValuePipe, Post, UsePipes, ValidationPipe } from '@nestjs/common';", "import { CatFace, CreateCat, type CatShape, CreateCatDto } from './cat';", "import { CatsService } from './cats.service';", "import { TrimPipe, SchemaPipe } from './pipes';", "@Controller('cats')", 'export class CatsController {', '  constructor(private readonly cats: CatsService) {}', `  @Post() ${above} create(${parameter}) { ${body} }`, '}');
  const REST = {
    'src/app.module.ts': MODULE,
    'src/cat.ts': lines("import { IsString } from 'class-validator';", 'export class CreateCat { @IsString() name!: string; }', 'export class CreateCatDto { @IsString() name!: string; }', 'export interface CatShape { name: string }', 'export type CatFace = { name: string };'),
    'src/cats.service.ts': lines('export class CatsService { create(cat) { this.all.push(cat); return cat; } }'),
    'src/pipes.ts': lines('export class TrimPipe { transform(value) { return trimmed(value); } }', 'export class SchemaPipe { constructor(private readonly schema) {} transform(value) { return this.schema.parse(value); } }'),
  };
  const nest = (files: Record<string, string>): Promise<string[]> => bodies(['@nestjs/common', '@nestjs/core', 'class-validator'], { ...REST, ...files });
  const GLOBAL = '  app.useGlobalPipes(new ValidationPipe({ whitelist: true }));';

  it('for the whole application, set where it is made, by a helper, or by a provider', async () => {
    const cats = { 'src/cats.controller.ts': controller('@Body() cat: CreateCat') };
    expect(await nest({ ...cats, 'src/main.ts': MAIN(GLOBAL) })).toEqual(['POST /cats =']);
    expect(await nest({ ...cats, 'src/main.ts': `import { setUp } from './set-up';\n${MAIN('  setUp(app);')}`, 'src/set-up.ts': lines("import { ValidationPipe } from '@nestjs/common';", 'const pipe = new ValidationPipe();', 'export function setUp(app) { app.useGlobalPipes(pipe); }') })).toEqual(['POST /cats =']);
    expect(await nest({ ...cats, 'src/main.ts': MAIN(), 'src/app.module.ts': lines("import { Module, ValidationPipe } from '@nestjs/common';", "import { APP_PIPE } from '@nestjs/core';", "import { CatsController } from './cats.controller';", '@Module({ controllers: [CatsController], providers: [{ provide: APP_PIPE, useClass: ValidationPipe }] })', 'export class AppModule {}') })).toEqual(['POST /cats =']);
  });

  it('a class named for it checks nothing where no pipe does', async () => {
    expect(await nest({ 'src/main.ts': MAIN(), 'src/cats.controller.ts': controller('@Body() cat: CreateCatDto') })).toEqual(['POST /cats !']);
    for (const above of ['@UsePipes(new ValidationPipe())', '@UsePipes(ValidationPipe)']) expect(await nest({ 'src/main.ts': MAIN(), 'src/cats.controller.ts': controller('@Body() cat: CreateCatDto', undefined, above) })).toEqual(['POST /cats =']);
    expect(await nest({ 'src/main.ts': MAIN(), 'src/cats.controller.ts': controller('@Body(ValidationPipe) cat: CreateCatDto') })).toEqual(['POST /cats =']);
  });

  it('nor anything against what is no class when the code runs: an interface, a shape, a list, any', async () => {
    for (const type of ['CatShape', 'CatFace', '{ name: string }', 'CreateCat[]', 'any', 'Record<string, unknown>']) {
      expect([type, ...await nest({ 'src/main.ts': MAIN(GLOBAL), 'src/cats.controller.ts': controller(`@Body() cat: ${type}`) })]).toEqual([type, 'POST /cats !']);
    }
  });

  it('a pipe of the project\'s own is read for what it does', async () => {
    const of = (above: string): Promise<string[]> => nest({ 'src/main.ts': MAIN(), 'src/cats.controller.ts': controller('@Body() cat: CatShape', undefined, above) });
    expect(await of('@UsePipes(new TrimPipe())')).toEqual(['POST /cats !']);
    expect(await of('@UsePipes(new SchemaPipe(Cat))')).toEqual(['POST /cats =']);
  });

  it('each value taken through a pipe of its own is checked by it, unless the pipe only fills in what is missing', async () => {
    const of = (parameters: string): Promise<string[]> => nest({ 'src/main.ts': MAIN(), 'src/cats.controller.ts': controller(parameters, 'return this.cats.create({ age });') });
    expect(await of("@Body('age', ParseIntPipe) age: number")).toEqual(['POST /cats =']);
    expect(await of("@Body('age', ParseIntPipe) age: number, @Body('name') name: string")).toEqual(['POST /cats !']);
    expect(await of("@Body('age', new DefaultValuePipe(1)) age: number")).toEqual(['POST /cats !']);
  });

  it('what the handler checks itself is checked', async () => {
    expect(await nest({ 'src/main.ts': MAIN(), 'src/cats.controller.ts': controller('@Body() cat: unknown', 'return this.cats.create(CatSchema.parse(cat));') })).toEqual(['POST /cats =']);
  });

  it('where no application is there to ask, nobody knows; one that only describes the API is none', async () => {
    expect(await nest({ 'src/cats.controller.ts': controller('@Body() cat: CreateCat') })).toEqual(['POST /cats ?']);
    const describes = MAIN().replace('  await app.listen(3000);', '  write(SwaggerModule.createDocument(app, config));');
    expect(await nest({ 'src/cats.controller.ts': controller('@Body() cat: CreateCat'), 'src/describe.ts': describes })).toEqual(['POST /cats ?']);
    expect(await nest({ 'src/cats.controller.ts': controller('@Body() cat: CreateCat'), 'src/describe.ts': describes, 'src/main.ts': MAIN(GLOBAL) })).toEqual(['POST /cats =']);
  });

  it('a pipe of the project\'s own is read for what it does: made into its class and validated, inherited, or written in place of what it inherits', async () => {
    const app = (...pipe: string[]): Record<string, string> => ({ 'src/main.ts': MAIN('app.useGlobalPipes(new OwnPipe());').replace(/^/, "import { OwnPipe } from './own';\n"), 'src/cats.controller.ts': controller('@Body() cat: CreateCat'), 'src/own.ts': lines(...pipe) });
    const validates = ["import { plainToClass } from 'class-transformer';", "import { validate } from 'class-validator';", 'export class OwnPipe { async transform(value, { metatype }) { const cat = plainToClass(metatype, value); if ((await validate(cat)).length > 0) throw new Error(); return value; } }'];
    expect(await nest(app(...validates))).toEqual(['POST /cats =']);
    const extending = (base: string, own = ''): string[] => [`import { ${base} } from '@nestjs/common';`, `export class OwnPipe extends ${base} { constructor() { super({ whitelist: true }); } ${own} }`];
    expect(await nest(app(...extending('ValidationPipe')))).toEqual(['POST /cats =']);
    expect(await nest(app(...extending('ValidationPipe', 'transform(value, metadata) { return super.transform(trimmed(value), metadata); }')))).toEqual(['POST /cats ?']);
    expect(await nest(app(...extending('StandardSchemaValidationPipe')))).toEqual(['POST /cats ?']);
  });

  it('a decorator of the project\'s own runs what it is made of', async () => {
    const cats = controller('@Body() cat: CreateCat', undefined, '@Checked()').replace("import { TrimPipe", "import { Checked } from './checked';\nimport { TrimPipe");
    const checked = (pipe: string): string => lines("import { applyDecorators, UsePipes, ValidationPipe, HttpCode } from '@nestjs/common';", "import { TrimPipe } from './pipes';", `export const Checked = () => applyDecorators(HttpCode(201), UsePipes(${pipe}));`);
    expect(await nest({ 'src/main.ts': MAIN(), 'src/cats.controller.ts': cats, 'src/checked.ts': checked('new ValidationPipe()') })).toEqual(['POST /cats =']);
    expect(await nest({ 'src/main.ts': MAIN(), 'src/cats.controller.ts': cats, 'src/checked.ts': checked('TrimPipe') })).toEqual(['POST /cats !']);
  });

  it('a pipe set up outside what an application is seen to load may be any one\'s, and a test\'s is none\'s of the product', async () => {
    const cats = { 'src/main.ts': MAIN('  configure(app);'), 'src/cats.controller.ts': controller('@Body() cat: CreateCat') };
    const sets = lines("import { ValidationPipe } from '@nestjs/common';", 'export function configure(app) { app.useGlobalPipes(new ValidationPipe()); }');
    expect(await nest({ ...cats, 'libs/set-up/index.ts': sets })).toEqual(['POST /cats ?']);
    expect(await nest({ ...cats, 'src/main.ts': MAIN(), 'test/set-up.e2e-spec.ts': sets })).toEqual(['POST /cats !']);
  });
});

describe('the graph says of a route what the rule was answered', () => {
  it('whether its body is checked, in one word, and what a request passes first, by name', async () => {
    const root = await mkdtemp(join(tmpdir(), 'recurrsive-checked-graph-'));
    roots.push(root);
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'api', private: true, dependencies: { express: '*', helmet: '*', zod: '*' } }));
    await writeFile(join(root, 'app.ts'), lines("import express from 'express';", "import helmet from 'helmet';", "import { z } from 'zod';", 'const Cat = z.object({ name: z.string() });', 'const app = express();', 'app.use(helmet());', takes('/early'), 'const checkCat = (req, res, next) => { req.body = Cat.parse(req.body); next(); };', takes('/late').replace("'/late', ", "'/late', checkCat, "), takes('/later').replace("'/later', ", "'/later', given(), "), "app.get('/cats', (req, res) => res.json([]));", 'app.listen(3000);'));
    const { entities } = await analyzeProject(root, { gitHistory: false });
    const said = entities.filter((e) => e.type === 'endpoint').map((e) => [e.properties['path'], e.properties['body_checked'], e.properties['passes_through']]);
    expect(said).toEqual([
      ['/early', 'no', ['helmet()']],
      ['/late', 'yes', ['helmet()', 'checkCat']],
      ['/later', 'not known', ['helmet()', 'given()']],
      ['/cats', undefined, ['helmet()']],
    ]);
  });
});
