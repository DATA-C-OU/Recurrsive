/**
 * Python's routes registered by a call or in a list, not by a decorator: what
 * each is called, what answers it, and where it answers.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { AnalysisRun } from '../index.js';
import { analyzeProject } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

const text = (...l: string[]): string => `${l.join('\n')}\n`;

async function analyzed(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-python-routes-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false });
}

/** Every route of a project, by its name and what answers it. */
const routes = async (files: Record<string, string>): Promise<string[]> =>
  (await analyzed(files)).facts.endpoints.map((e) => `${e.method} ${e.path} ${e.handler ?? e.handlerClass ?? '-'}`).sort();

/** Where a rule reports something, by file and line. */
const reported = async (rule: string, files: Record<string, string>): Promise<string[]> =>
  (await analyzed(files)).findings.filter((f) => f.metadata?.['rule_id'] === rule).flatMap((f) => f.locations.map((l) => `${l.file}:${l.start_line}`)).sort();

describe('a route registered by a call', () => {
  it('is Flask\'s, given a function, one in the hands of a check, or a class', async () => {
    expect(await routes({
      'requirements.txt': 'flask\n',
      'app.py': text('from flask import Flask', 'from views import Users, profile', 'app = Flask(__name__)', 'def index():', '    return "ok"',
        'app.add_url_rule("/", "index", index)', 'app.add_url_rule("/me", view_func=login_required(profile), methods=["GET", "POST"])', 'app.add_url_rule("/users", view_func=Users.as_view("users"))'),
      'views.py': text('from flask.views import MethodView', 'def profile():', '    return "me"', 'class Base(MethodView):', '    def delete(self):', '        return ""', 'class Users(Base):', '    def get(self):', '        return []', '    def post(self):', '        return ""'),
    })).toEqual(['DELETE /users views.py#Base.delete', 'GET / app.py#index', 'GET /me views.py#profile', 'GET /users views.py#Users.get', 'POST /me views.py#profile', 'POST /users views.py#Users.post']);
  });

  it('is FastAPI\'s, on a router the object keeps, by a method of its own or a decorator in one', async () => {
    expect(await routes({
      'requirements.txt': 'fastapi\n',
      'main.py': text('from fastapi import FastAPI', 'from users import users', 'app = FastAPI()', 'app.include_router(users.router, prefix="/api")'),
      'users.py': text('from fastapi import APIRouter', 'class Users:', '    def __init__(self):', '        self.router = APIRouter(prefix="/users")', '        self.router.add_api_route("/{id}", self.one, methods=["GET"])',
        '        @self.router.post("")', '        async def create(body: dict):', '            return body', '    async def one(self, id: int):', '        return id', 'users = Users()'),
    })).toEqual(['GET /api/users/{id} users.py#Users.one', 'POST /api/users users.py#Users.__init__.create']);
  });

  it('is Starlette\'s, in lists and mounts of lists, and aiohttp\'s, on its router or in a table', async () => {
    expect(await routes({
      'requirements.txt': 'starlette\n',
      'app.py': text('from starlette.applications import Starlette', 'from starlette.routing import Mount, Route, WebSocketRoute', 'from api import api_routes, home',
        'app = Starlette(routes=[Route("/", home), Mount("/v1", routes=api_routes), Mount("/admin", routes=[Route("/stats", home, methods=["POST"])]), WebSocketRoute("/ws", home)])'),
      'api.py': text('from starlette.routing import Route', 'async def home(request):', '    return 1', 'api_routes = [Route("/items", endpoint=home)]'),
    })).toEqual(['GET / api.py#home', 'GET /v1/items api.py#home', 'POST /admin/stats api.py#home']);
    expect(await routes({
      'requirements.txt': 'aiohttp\n',
      'app.py': text('from aiohttp import web', 'routes = web.RouteTableDef()', '@routes.get("/table")', 'async def table(request):', '    return 1', 'async def one(request):', '    return 1', 'class Items(web.View):', '    async def get(self):', '        return 1',
        'admin = web.Application()', 'admin.router.add_post("/purge", one)', 'app = web.Application()', 'app.router.add_get("/one", one)', 'app.router.add_route("PUT", "/two", one)', 'app.add_routes([web.get("/three", one), web.view("/items", Items)])', 'app.add_subapp("/admin", admin)', 'cache.get("/not/a/route", one)'),
    })).toEqual(['GET /items app.py#Items.get', 'GET /one app.py#one', 'GET /table app.py#table', 'GET /three app.py#one', 'POST /admin/purge app.py#one', 'PUT /two app.py#one']);
  });

  it('is Tornado\'s, in a list of patterns, and Falcon\'s, given an object: each answers by the class\'s methods, in whatever file', async () => {
    expect(await routes({
      'requirements.txt': 'tornado\n',
      'app.py': text('from tornado.web import Application', 'from handlers import OrderHandler', 'names = ["orders", ("not", OrderHandler)]', 'app = Application([(r"/orders/([0-9]+)", OrderHandler), (r"/(?P<kind>\\w+)/list", OrderHandler, {"x": 1})])'),
      'handlers.py': text('from tornado.web import RequestHandler', 'class OrderHandler(RequestHandler):', '    async def get(self, id):', '        pass', '    def helper(self):', '        pass'),
    })).toEqual(['GET /<kind>/list handlers.py#OrderHandler.get', expect.stringMatching(/^GET \/orders\/<[^>]*> handlers\.py#OrderHandler\.get$/)]);
    expect(await routes({
      'requirements.txt': 'falcon\n',
      'app.py': text('import falcon', 'from orders import Orders', 'orders = Orders(store)', 'app = falcon.App()', 'app.add_route("/orders", orders)', 'app.add_route("/orders/{id}", Orders(store))'),
      'orders.py': text('class Orders:', '    def on_get(self, req, resp):', '        pass', '    def on_post(self, req, resp):', '        pass'),
    })).toEqual(['GET /orders orders.py#Orders.on_get', 'GET /orders/{id} orders.py#Orders.on_get', 'POST /orders orders.py#Orders.on_post', 'POST /orders/{id} orders.py#Orders.on_post']);
  });

  it('is a view\'s of Flask-AppBuilder, where the class says it answers', async () => {
    expect(await routes({
      'requirements.txt': 'flask-appbuilder\n',
      'views.py': text('from flask_appbuilder import BaseView, expose', 'from flask_appbuilder.api import BaseApi', 'class ChartApi(BaseApi):', '    resource_name = "chart"', '    @expose("/<pk>", methods=["DELETE"])', '    @protect()', '    def delete(self, pk):', '        return pk',
        'class Home(BaseView):', '    route_base = "/home"', '    @expose("/")', '    def index(self):', '        return ""'),
    })).toEqual(['DELETE /api/v1/chart/<pk> views.py#ChartApi.delete', 'GET /home/ views.py#Home.index']);
    // one that says no address is at its own name, down to a class of the framework's; past a class of another file nothing says it
    expect(await routes({
      'requirements.txt': 'flask-appbuilder\n',
      'views.py': text('from flask_appbuilder import BaseView, ModelRestApi, expose', 'from shared import Shared', 'class Tabs(BaseView):', '    @expose("/<int:id>")', '    def one(self, id):', '        return ""',
        'class Charts(ModelRestApi):', '    @expose("/", methods=["POST"])', '    def add(self):', '        return ""', 'class Sign(BaseView):', '    route_base = ""', 'class SignIn(Sign):', '    @expose("/login/")', '    def login(self):', '        return ""',
        'class Else(Shared):', '    @expose("/all")', '    def all(self):', '        return ""'),
    })).toEqual(['GET /all views.py#Else.all', 'GET /login/ views.py#SignIn.login', 'GET /tabs/<int:id> views.py#Tabs.one', 'POST /api/v1/charts/ views.py#Charts.add']);
  });

  it('is a class\'s, declared by a decorator on it or given to a call with every path it answers, at the address of its namespace, API and blueprint', async () => {
    expect(await routes({
      'requirements.txt': 'flask-restx\n',
      'app.py': text('from flask import Blueprint, Flask', 'from flask_restx import Api', 'from orders import orders, plain', 'from extras import Tags, health', 'app = Flask(__name__)', 'v1 = Blueprint("v1", __name__, url_prefix="/v1")', 'api = Api(v1, prefix="/api")', 'api.add_namespace(orders)', 'api.add_namespace(plain, path="/other")',
        'tools = api.namespace("tools", description="tools")', '@tools.route("/run")', 'class Run(Resource):', '    def post(self):', '        return ""', 'app.register_blueprint(v1)', 'late = Api()', 'late.add_resource(health.Health, "/health", "/healthz", endpoint="health")', 'late.add_resource(Tags, "/tags")', 'late.init_app(app)', 'assets.add_resource("css", "/static")'),
      'orders.py': text('from flask_restx import Namespace, Resource', 'orders = Namespace("orders", description="orders")', 'plain = Namespace("plain", path="/plain")',
        '@orders.route("/", "/all")', 'class Orders(Resource):', '    def get(self):', '        return []', '    @orders.expect(order)', '    def post(self):', '        return ""', '@plain.route("/x")', 'class X(Resource):', '    def get(self):', '        return ""'),
      'extras/__init__.py': text('from .Tags import Tags'), 'extras/Tags.py': text('from ours import Resource', 'class Tags(Resource):', '    def get(self):', '        return []'), 'ours.py': text('from flask_restx import Resource'), 'extras/health.py': text('from flask_restx import Resource', 'class Health(Resource):', '    def get(self):', '        return "ok"'),
    })).toEqual(['GET /health extras/health.py#Health.get', 'GET /healthz extras/health.py#Health.get', 'GET /tags extras/Tags.py#Tags.get', 'GET /v1/api/orders/ orders.py#Orders.get', 'GET /v1/api/orders/all orders.py#Orders.get', 'GET /v1/api/other/x orders.py#X.get',
      'POST /v1/api/orders/ orders.py#Orders.post', 'POST /v1/api/orders/all orders.py#Orders.post', 'POST /v1/api/tools/run app.py#Run.post']);
    expect(await routes({
      'requirements.txt': 'flask-smorest\n',
      'app.py': text('from flask import Flask', 'from flask.views import MethodView', 'from flask_smorest import Api, Blueprint', 'app = Flask(__name__)', 'api = Api(app)', 'pets = Blueprint("pets", "pets", url_prefix="/pets")', '@pets.route("/<pet_id>")', 'class Pet(MethodView):', '    @pets.response(200, PetSchema)', '    def get(self, pet_id):', '        return pet_id', 'api.register_blueprint(pets)'),
    })).toEqual(['GET /pets/<pet_id> app.py#Pet.get']);
    expect(await routes({
      'requirements.txt': 'aiohttp\n',
      'app.py': text('from aiohttp import web', 'routes = web.RouteTableDef()', '@routes.view("/orders")', 'class Orders(web.View):', '    async def get(self):', '        return 1', '@registry.register("/not/a/route")', 'class Other:', '    def get(self):', '        return 1'),
    })).toEqual(['GET /orders app.py#Orders.get']);
  });

  it('is of the framework whose call it is, though the file imports the project\'s own blueprint, and is answered by a class that answers its own way', async () => {
    const { facts } = await analyzed({
      'requirements.txt': 'flask\n',
      'blueprint.py': text('from web import OurBlueprint, redirecting', 'from pages import Labels', 'bp = OurBlueprint("events", __name__, url_prefix="/events")', 'bp.add_url_rule("/labels", "labels", Labels, methods=("GET", "POST"))', 'bp.add_url_rule("/old", "old", redirecting(bp, "labels"))'),
      'pages.py': text('class Labels:', '    def _process(self):', '        return ""'),
    });
    expect(facts.endpoints.map((e) => `${e.framework} ${e.method} ${e.path} ${e.handler ?? '-'}`).sort()).toEqual(['flask GET /events/labels pages.py#Labels', 'flask GET /events/old -', 'flask POST /events/labels pages.py#Labels']);
  });

  it('is not what another `add_route` takes, nor a path nobody can read', async () => {
    expect(await routes({
      'requirements.txt': 'aiohttp\npyramid\n',
      'app.py': text('from aiohttp import web', 'app = web.Application()', 'app.router.add_route("GET", path, one)', 'app.router.add_route("*", "/any", one)'),
      'setup.py': text('def includeme(config):', '    config.add_route("orders.list", "/orders")', '    config.add_route(NAME, "/named")', '    config.add_route("/{user}", "/{user}")', '    executor.add_route("say", db.name, "say")'),
    })).toEqual(['ALL /any one']);
  });
});

describe('the same route twice', () => {
  const two = (...app: string[]): Promise<string[]> => reported('api.duplicate-route', { 'requirements.txt': 'flask\nstarlette\ntornado\n', 'app.py': text(...app) });

  it('is on one application, in one list, or by one class', async () => {
    expect(await two('from flask import Flask', 'app = Flask(__name__)', 'app.add_url_rule("/a", view_func=one)', 'app.add_url_rule("/a", view_func=two)')).toEqual(['app.py:3', 'app.py:4']);
    expect(await two('from tornado.web import Application', 'from pages import Page', 'pages = first + [', '    (r"/files", Page),', '    (r"/files", Page),', ']')).toEqual(['app.py:4', 'app.py:5']);
  });

  it('is not in two lists, on what two functions are handed, by two classes, or in two arms of a condition', async () => {
    expect(await two('from tornado.web import Application', 'from pages import Page, Root', 'top = [(r"/?", Root)]', 'each = [(r"/?", Page)]', 'def a():', '    return Application([(r"/x", Page)])', 'def b():', '    return Application([(r"/x", Page)])')).toEqual([]);
    expect(await two('from flask import Blueprint', 'def datasets(bp: Blueprint):', '    bp.add_url_rule("/new", view_func=one)', 'def resources(bp: Blueprint):', '    bp.add_url_rule("/new", view_func=two)')).toEqual([]);
    expect(await two('from flask_appbuilder import expose', 'from base import AuthView', 'class ByPassword(AuthView):', '    @expose("/login/")', '    def login(self):', '        return ""', 'class ByLdap(AuthView):', '    @expose("/login/")', '    def login(self):', '        return ""')).toEqual([]);
    expect(await two('from starlette.applications import Starlette', 'app = Starlette()', 'if icon.is_file():', '    app.add_route("/favicon.ico", given)', 'elif icon:', '    app.add_route("/favicon.ico", made)', 'else:', '    app.add_route("/favicon.ico", ours)')).toEqual([]);
  });
});

describe('a body a schema loads', () => {
  const post = (...body: string[]): Promise<string[]> => reported('api.mutating-endpoint-without-validation', { 'requirements.txt': 'flask\nmarshmallow\n', 'app.py': text('from flask import Flask, request', 'app = Flask(__name__)', '@app.route("/charts", methods=["POST"])', 'def add():', ...body.map((l) => `    ${l}`)) });

  it('is checked by it: by its name, or where the refusal is caught', async () => {
    expect(await post('item = ChartSchema().load(request.json)', 'return save(item)')).toEqual([]);
    expect(await post('form = request.form.to_dict()', 'return save(self.add_schema.load(form))')).toEqual([]);
    expect(await post('try:', '    item = login_post.load(request.json)', 'except ValidationError as error:', '    return error.messages', 'return save(item)')).toEqual([]);
  });

  it('is checked by a function that answers a question about it, or by a form that reads the request itself', async () => {
    expect(await post('url = request.form.get("url")', 'if not h.url_is_local(url):', '    abort(403)', 'return redirect(url)')).toEqual([]);
    expect(await post('form = EditForm()', 'if form.validate_on_submit():', '    save(request.form["content"])', 'return ""')).toEqual([]);
    expect(await post('this_list(request.form["url"])', 'return is_ready()')).toEqual(['app.py:3']);
  });

  it('is checked under a name an expression gives it on the way', async () => {
    expect(await post('if not (password := request.json.get("password")):', '    return "missing"', 'validate_format(password)', 'return save(password)')).toEqual([]);
    expect(await post('if not (password := request.json.get("password")):', '    return "missing"', 'return save(password)')).toEqual(['app.py:3']);
  });

  it('is one handler\'s to check, however many routes lead to it', async () => {
    const run = await analyzed({ 'requirements.txt': 'flask\n', 'app.py': text('from flask import Flask, request', 'app = Flask(__name__)', '@app.route("/chart", methods=["POST", "PUT"])', '@app.route("/chart/<id>", methods=["POST"])', 'def add(id=None):', '    return save(request.json["chart"])') });
    const said = run.findings.filter((f) => f.metadata?.['rule_id'] === 'api.mutating-endpoint-without-validation');
    expect(said.map((f) => f.description.split('\n')[0])).toEqual(['1 write endpoint in app.py has no visible validation: POST /chart (and 2 other routes it answers).']);
  });

  it('is not checked by a format\'s load', async () => {
    expect(await post('return save(json.loads(request.form["chart"]))')).toEqual(['app.py:3']);
    // Nor by what the project itself reads one with, whichever it is
    expect(await post('return save(parse_xml(request.data))')).toEqual(['app.py:3']);
    expect(await post('return save(parse_query_string(request.data))')).toEqual(['app.py:3']);
    expect(await post('return save(parse_chart(request.data))')).toEqual([]);
    expect(await post('try:', '    item = json.loads(request.form["chart"])', 'except ValidationError:', '    return ""', 'return save(item)')).toEqual(['app.py:3']);
  });
});

describe('a prefix the project keeps under a name', () => {
  const app = (prefix: string, more: Record<string, string> = {}): Record<string, string> => ({
    'requirements.txt': 'fastapi\n', 'app/__init__.py': '',
    'app/main.py': text('from fastapi import FastAPI', 'from app.config import settings, API, other', 'from app import config', 'from app.items import router', 'LOCAL = "/local"', 'app = FastAPI()', `app.include_router(router, prefix=${prefix})`),
    'app/config.py': text('import os', 'API = "/api"', 'class Settings(BaseSettings):', '    API_V1: str = "/api/v1"', '    ROOT: str = os.environ["ROOT"]', 'settings = Settings()'),
    'app/items.py': text('from fastapi import APIRouter', 'router = APIRouter()', '@router.get("/items")', 'def items():', '    return []'), ...more,
  });
  const at = async (prefix: string): Promise<string | undefined> => (await routes(app(prefix)))[0]?.split(' ')[1];

  it('is looked up where it is kept: a constant, another module\'s, a setting, or made of them', async () => {
    expect(await at('LOCAL')).toBe('/local/items');
    expect(await at('API')).toBe('/api/items');
    expect(await at('config.API')).toBe('/api/items');
    expect(await at('settings.API_V1')).toBe('/api/v1/items');
    expect(await at('f"{settings.API_V1}/shop"')).toBe('/api/v1/shop/items');
    expect(await at('API + "/shop"')).toBe('/api/shop/items');
  });

  it('is not known where nothing says it: the route keeps its own path', async () => {
    expect(await at('settings.ROOT')).toBe('/items');
    expect(await at('other')).toBe('/items');
    expect(await at('get_prefix()')).toBe('/items');
  });
});
