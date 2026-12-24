/**
 * A route is read with the function that answers it, wherever that is
 * written: in another file, as a method of a class or of an object, handed
 * through what a module passes on.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FactIndex, bodyCheckedFirst } from '@recurrsive/analyzers';
import { analyzeProject } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

const text = (...l: string[]): string => `${l.join('\n')}\n`;

/** What is said of each route's body (`?` where nothing is known, `-` where none is read), and where the rule reports one unchecked. */
async function read(files: Record<string, string>): Promise<{ routes: string[]; reported: string[] }> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-handlers-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const { facts, findings } = await analyzeProject(root, { gitHistory: false });
  const said = { unknown: '?', absent: '-' } as const;
  const ix = new FactIndex(facts);
  const isChecked = (e: (typeof facts.endpoints)[number]): boolean => e.hasValidation || bodyCheckedFirst(e, ix) === 'yes';
  return {
    routes: facts.endpoints.map((e) => `${e.method} ${e.path} ${e.handler ?? '-'} ${e.readsBody === 'present' ? (isChecked(e) ? 'checked' : 'unchecked') : said[e.readsBody]}`).sort(),
    reported: findings.filter((f) => f.metadata?.['rule_id'] === 'api.mutating-endpoint-without-validation').flatMap((f) => f.locations.map((l) => `${l.file}:${l.start_line}`)).sort(),
  };
}

const express = { 'package.json': JSON.stringify({ name: 'shop', dependencies: { express: '^4.19.0', zod: '^3.23.0' } }) };

describe('a route answered from another file, in TypeScript and JavaScript', () => {
  it('is read with the function there, by its name or as one of a module\'s', async () => {
    const { routes, reported } = await read({
      ...express,
      'src/routes.ts': text("import { Router } from 'express';", "import * as orders from './orders.js';", "import { pay as charge } from './index.js';", "import { validateOrder } from './checks.js';", 'const router = Router();',
        "router.post('/orders', orders.create);", "router.put('/orders', orders.replace);", "router.get('/orders', orders.list);", "router.post('/pay', charge);", "router.post('/safe', validateOrder, orders.create);", "router.post('/else', somewhere.create);", 'export default router;'),
      'src/app.ts': text("import express from 'express';", "import routes from './routes.js';", 'express().use(routes).listen(3000);'),
      'src/checks.ts': text("import { Order } from './schema.js';", 'export const validateOrder = (req, res, next) => { req.body = Order.parse(req.body); next(); };'),
      'src/index.ts': text("export { pay } from './pay.js';"),
      'src/pay.ts': text("import type { Request, Response } from 'express';", 'export const pay = async (req: Request, res: Response) => {', '  await gateway.charge(req.body.amount);', '  res.end();', '};'),
      'src/orders.ts': text("import type { Request, Response } from 'express';", "import { Order } from './schema.js';", 'export async function create(req: Request, res: Response) {', '  await db.insert(req.body);', '  res.end();', '}',
        'export async function replace(req: Request, res: Response) {', '  const order = Order.parse(req.body);', '  await db.update(order);', '  res.end();', '}', 'export function list(req: Request, res: Response) {', '  res.json([]);', '}'),
    });
    expect(routes).toEqual(['GET /orders src/orders.ts#list -', 'POST /else somewhere.create ?', 'POST /orders src/orders.ts#create unchecked', 'POST /pay src/pay.ts#pay unchecked', 'POST /safe src/orders.ts#create checked', 'PUT /orders src/orders.ts#replace checked']);
    expect(reported).toEqual(['src/orders.ts:3', 'src/pay.ts:2']);
  });

  it('is read in CommonJS, and as a method of an object', async () => {
    const { routes } = await read({
      ...express,
      'routes.js': text("const router = require('express').Router();", "const orders = require('./orders');", "const { remove } = require('./remove');", "const { UserController } = require('./users');", "const accounts = require('./accounts');", 'const users = new UserController();',
        "router.post('/orders', orders.create);", "router.post('/remove', remove);", "router.post('/users', users.create);", "router.post('/users/bound', users.create.bind(users));", "router.post('/accounts', accounts.create);", 'module.exports = router;'),
      'orders.js': text('exports.create = async (req, res) => {', '  await db.insert(req.body);', '  res.end();', '};'),
      'remove.js': text('async function remove(req, res) {', '  await db.remove(req.body.id);', '  res.end();', '}', 'module.exports = { remove };'),
      'users.js': text('class UserController {', '  async create(req, res) {', '    await db.insert(req.body);', '    res.end();', '  }', '}', 'module.exports = { UserController };'),
      'accounts.js': text('class AccountController {', '  create = async (req, res) => {', '    await db.insert(req.body);', '    res.end();', '  };', '}', 'module.exports = new AccountController();'),
    });
    expect(routes).toEqual(['POST /accounts accounts.js#AccountController.create unchecked', 'POST /orders orders.js#create unchecked', 'POST /remove remove.js#remove unchecked', 'POST /users users.js#UserController.create unchecked', 'POST /users/bound users.js#UserController.create unchecked']);
  });
});

describe('a yes-or-no question about the body', () => {
  it('checks it, but for the question whether it is there', async () => {
    const { routes, reported } = await read({
      ...express,
      'src/app.ts': text("import express from 'express';", "import validator from 'validator';", 'const app = express();', "app.post('/sign-up', signUp);", "app.post('/sign-in', signIn);",
        'function signUp(req, res) {', '  if (!validator.isEmail(req.body.email)) return res.status(400).end();', '  return db.insert(req.body.email);', '}',
        "app.post('/code', (req, res) => { const code = validator.trim(req.body.code || ''); if (!validator.isNumeric(code)) return res.status(400).end(); return db.find(code); });",
        'function signIn(req, res) {', '  if (isEmpty(req.body.email)) return res.status(400).end();', '  return db.find(req.body.email);', '}'),
    });
    expect(routes).toEqual([expect.stringMatching(/^POST \/code .* checked$/), 'POST /sign-in src/app.ts#signIn unchecked', 'POST /sign-up src/app.ts#signUp checked']);
    expect(reported).toEqual(['src/app.ts:11']);
  });
});

describe('a handler in the hands of what wraps it', () => {
  it('is known by the name the module gives it: kept under one, or given as its export', async () => {
    const { routes, reported } = await read({
      ...express,
      'src/routes.ts': text("import express from 'express';", "import wrap from 'express-async-handler';", "import { create, replace } from './orders.js';", "import pay from './pay.js';", "import * as users from './users.js';", 'const app = express();',
        "app.post('/orders', create);", "app.put('/orders', replace);", "app.post('/pay', pay);", "app.post('/users', wrap(users.create));"),
      'src/orders.ts': text("import wrap from 'express-async-handler';", "import { z } from 'zod';", 'export const create = wrap(async (req, res) => {', '  await db.insert(req.body);', '  res.end();', '});', 'export const replace = wrap(async (req, res) => {', '  await db.update(z.object({ id: z.string() }).parse(req.body));', '  res.end();', '});'),
      'src/pay.ts': text('export default async (req, res) => {', '  await gateway.charge(req.body.amount);', '  res.end();', '};'),
      'src/users.ts': text('export const create = async (req, res) => {', '  await db.insert(req.body);', '  res.end();', '};', 'const names = list.map((user) => user.name);'),
    });
    expect(routes).toEqual(['POST /orders src/orders.ts#create unchecked', 'POST /pay src/pay.ts#default unchecked', 'POST /users src/users.ts#create unchecked', 'PUT /orders src/orders.ts#replace checked']);
    expect(reported).toEqual(['src/orders.ts:3', 'src/pay.ts:1', 'src/users.ts:1']);
  });
});

describe('a route answered from another file, or by a class, in Python', () => {
  it('is read with the function or the method there', async () => {
    const { routes, reported } = await read({
      'requirements.txt': 'flask\nflask-restx\n',
      'app.py': text('from flask import Flask', 'from flask_restx import Api', 'from orders import create, replace', 'import payments', 'from users import Users', 'app = Flask(__name__)', 'api = Api(app)',
        'app.add_url_rule("/orders", view_func=create, methods=["POST"])', 'app.add_url_rule("/orders/<id>", view_func=replace, methods=["PUT"])', 'app.add_url_rule("/pay", view_func=payments.pay, methods=["POST"])', 'api.add_resource(Users, "/users")'),
      'orders.py': text('from flask import request', 'def create():', '    db.insert(request.json)', '    return ""', 'def replace(id):', '    order = OrderSchema().load(request.json)', '    return db.update(id, order)'),
      'payments.py': text('from flask import request', 'def pay():', '    return gateway.charge(request.form["amount"])'),
      'users.py': text('from flask import request', 'from flask_restx import Resource', 'class Users(Resource):', '    def get(self):', '        return []', '    def post(self):', '        return db.insert(request.get_json())'),
    });
    expect(routes).toEqual(['GET /users users.py#Users.get -', 'POST /orders orders.py#create unchecked', 'POST /pay payments.py#pay unchecked', 'POST /users users.py#Users.post unchecked', 'PUT /orders/<id> orders.py#replace checked']);
    expect(reported).toEqual(['orders.py:2', 'payments.py:2', 'users.py:6']);
  });

  it('is checked by what is written above the method, and reported where the method is, in the file that registers it too', async () => {
    const { routes, reported } = await read({
      'requirements.txt': 'flask-restx\n',
      'app.py': text('from flask import Flask, request', 'from flask_restx import Api, Resource', 'app = Flask(__name__)', 'api = Api(app)', '@api.route("/orders")', 'class Orders(Resource):', '    @api.validate(order_schema)', '    def post(self):', '        return db.insert(request.json)', '    @api.response(200, "ok")', '    def put(self):', '        schema = load_schema()', '        return db.update(request.json, schema)'),
    });
    expect(routes).toEqual(['POST /orders app.py#Orders.post checked', 'PUT /orders app.py#Orders.put unchecked']);
    expect(reported).toEqual(['app.py:11']);
  });

  it('is the function under the route, where a file gives several one name', async () => {
    const { routes } = await read({
      'requirements.txt': 'flask\n',
      'app.py': text('from flask import Flask, request', 'app = Flask(__name__)', '@app.post("/a")', '@app.post("/a/")', 'def _():', '    return db.insert(request.json)', '@app.post("/b")', 'def _():', '    return "ok"'),
    });
    expect(routes).toEqual(['POST /a app.py#_ unchecked', 'POST /a/ app.py#_ unchecked', 'POST /b app.py#_ -']);
  });

  const said = async (...body: string[]): Promise<string> => (await read({
    'requirements.txt': 'flask\n',
    'app.py': text('from flask import Flask, request', 'app = Flask(__name__)', '@app.post("/a")', 'def add():', ...body.map((l) => `    ${l}`)),
  })).routes[0]!.split(' ').at(-1)!;

  it('is checked by a model made of the body whose refusal is caught, what refuses it by name, and what reads the request itself', async () => {
    expect(await said('model = request.get_json()', 'try:', '    grant = ShareGrant(**model)', 'except ValidationError as e:', '    abort(400, str(e))', 'save(grant)')).toBe('checked');
    expect(await said('data = request.get_json()', 'reject_option_injection(data["branch"], "Branch")', 'git.delete(data["branch"])')).toBe('checked');
    expect(await said('call = request.json["call"]', 'if not api.is_authorized(call, user):', '    abort(403)', 'run(call)')).toBe('unchecked');
    expect(await said('lists.reject_message(request.form["id"], request.form["reason"])')).toBe('unchecked');
    expect(await said('for key, value in request.form.items():', '    value, err = minimal_validate_field(fields[key], value)', '    row[key] = value')).toBe('checked');
    expect(await said('if not _is_request_valid():', '    abort(400)', 'save(**request.json)')).toBe('checked');
    expect(await said('validate_request_body(request, "nothing sent")', 'save(request.json["path"])')).toBe('checked');
    expect(await said('form = project_form()', 'if form.validate():', '    save(request.form["name"])')).toBe('checked');
    expect(await said('data = {"by": user}', 'data.update(request.get_json())', 'validate(data, SCHEMA)', 'save(data)')).toBe('checked');
    expect(await said('try:', '    user = users.create(request.json["name"])', '    return Response({"name": user.name})', 'except ValidationError:', '    abort(409)')).toBe('unchecked');
    expect(await said('grant = ShareGrant(**request.get_json())', 'save(grant)')).toBe('unchecked');
    expect(await said('other.validate()', 'perform()', 'save(request.json)')).toBe('unchecked');
  });

  it('is read in the words of Tornado, Falcon and aiohttp', async () => {
    const tornado = await read({
      'requirements.txt': 'tornado\n',
      'app.py': text('import json', 'from tornado.web import Application, RequestHandler', 'class Orders(RequestHandler):', '    def post(self):', '        db.insert(json.loads(self.request.body))', '    def put(self):', '        db.update(self.get_body_argument("name"))', '    def patch(self):', '        db.update(validate_order(self.get_json_body()))', '    def delete(self):', '        db.remove(self.get_query_argument("id"))', 'app = Application([(r"/orders", Orders)])'),
    });
    expect(tornado.routes).toEqual(['DELETE /orders app.py#Orders.delete -', 'PATCH /orders app.py#Orders.patch checked', 'POST /orders app.py#Orders.post unchecked', 'PUT /orders app.py#Orders.put unchecked']);
    const falcon = await read({ 'requirements.txt': 'falcon\n', 'app.py': text('import falcon', 'class Orders:', '    def on_post(self, req, resp):', '        db.insert(req.media)', '    def on_put(self, req, resp):', '        order = req.get_media()', '        jsonschema.validate(order, SCHEMA)', 'app = falcon.App()', 'app.add_route("/orders", Orders())') });
    expect(falcon.routes).toEqual(['POST /orders app.py#Orders.on_post unchecked', 'PUT /orders app.py#Orders.on_put checked']);
    const aiohttp = await read({ 'requirements.txt': 'aiohttp\n', 'app.py': text('from aiohttp import web', 'import views', 'app = web.Application()', 'app.router.add_post("/orders", views.create)'), 'views.py': text('async def create(request):', '    data = await request.post()', '    await db.insert(data["name"])') });
    expect(aiohttp.routes).toEqual(['POST /orders views.py#create unchecked']);
  });
});
