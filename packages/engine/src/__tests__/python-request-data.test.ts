/**
 * Request data followed to where it does harm in Python: inside a function,
 * and from one to the next through the call graph. Each way to write a flaw
 * stands beside the safe way to write the same thing.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';
import { extractPython } from '../extract/python.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

const text = (...lines: string[]): string => `${lines.join('\n')}\n`;

/** A Flask view with a body, and what the file around it declares. */
const view = (body: readonly string[]): string => text(
  'import os, re, shlex, subprocess, requests, httpx, aiohttp, urllib.request',
  'from flask import Flask, request, abort',
  'from sqlalchemy import text as sql_text',
  'from .db import db, cursor',
  'app = Flask(__name__)',
  'API = os.environ["API_URL"]',
  'SORTS = ("name", "created_at")',
  'COLUMNS = {"name": "u.name", "created": "u.created_at"}',
  'PLAIN = re.compile(r"^[A-Za-z_]+$")',
  'SEARCH = "SELECT * FROM users WHERE name = \'%s\'"',
  'FIND = "SELECT * FROM users WHERE name = \'{}\'"',
  '@app.route("/users/<name>")',
  'def users(name):',
  ...body.map((l) => `    ${l}`),
);
const file = (body: readonly string[]) => extractPython('app/views.py', view(body));
const sql = (...body: string[]): boolean => file(body).dangerous.some((d) => d.kind === 'sql_interpolation' && d.inputDerived);
const command = (...body: string[]): boolean => file(body).dangerous.some((d) => (d.kind === 'child_process_exec' || d.kind === 'child_process_spawn') && d.inputDerived);
const code = (...body: string[]): boolean => file(body).dangerous.some((d) => d.kind === 'eval' && d.inputDerived);
const host = (...body: string[]): boolean => file(body).outbound.some((o) => o.targetFromInput === true && !o.targetGuarded);

describe('request input in the text of a query, in Python', () => {
  it('is seen however the text is written', () => {
    expect(sql('cursor.execute(f"SELECT * FROM users WHERE name = \'{request.args[\'q\']}\'")')).toBe(true);
    expect(sql('q = request.args.get("q", "")', 'cursor.execute("SELECT * FROM users WHERE name = \'" + q + "\'")')).toBe(true);
    expect(sql('q = request.form["q"]', 'cursor.execute("SELECT * FROM users WHERE name = \'%s\' LIMIT %d" % (q, 5))')).toBe(true);
    expect(sql('q = request.form["q"]', 'cursor.execute("SELECT * FROM users WHERE name = \'%(q)s\'" % {"q": q})')).toBe(true);
    expect(sql('q = request.json["q"]', 'cursor.execute("SELECT * FROM users WHERE name = \'{}\'".format(q))')).toBe(true);
    expect(sql('q = request.json["q"]', 'cursor.execute("SELECT * FROM users WHERE name = \'{name}\'".format(name=q))')).toBe(true);
    expect(sql('cursor.execute(SEARCH % request.args["q"])')).toBe(true);
    expect(sql('cursor.execute(FIND.format(request.args["q"]))')).toBe(true);
    expect(sql('cursor.execute("SELECT * FROM users "', '    f"WHERE name = \'{request.args[\'q\']}\'")')).toBe(true);
  });

  it('is seen when the query is kept under a name, added to, or built of parts', () => {
    expect(sql('query = f"SELECT * FROM users WHERE name = \'{request.args[\'q\']}\'"', 'cursor.execute(query)')).toBe(true);
    expect(sql('query = "SELECT * FROM users WHERE 1 = 1"', 'if request.args.get("q"):', '    query += f" AND name = \'{request.args[\'q\']}\'"', 'cursor.execute(query)')).toBe(true);
    expect(sql('clauses = []', 'for key, value in request.args.items():', '    clauses.append(f"{key} = \'{value}\'")', 'cursor.execute("SELECT * FROM users WHERE " + " AND ".join(clauses))')).toBe(true);
    expect(sql('ids = ",".join(request.args.getlist("id"))', 'cursor.execute(f"SELECT * FROM users WHERE id IN ({ids})")')).toBe(true);
    expect(sql('data = request.get_json()', 'fields = ", ".join(f"{k} = ?" for k in data.keys())', 'cursor.execute(f"UPDATE users SET {fields} WHERE id = 1", list(data.values()))')).toBe(true);
    expect(sql('with db.engine.connect() as conn:', '    conn.execute(sql_text(f"SELECT * FROM users ORDER BY {request.args[\'sort\']}"))')).toBe(true);
    expect(sql('db.session.query(User).filter(sql_text(f"name = \'{request.args[\'q\']}\'"))')).toBe(true);
    expect(sql('cursor.execute(terminated("SELECT * FROM users WHERE name = \'{}\'".format(request.args["q"])))')).toBe(true);
    expect(sql('User.objects.extra(where=[f"name = \'{request.args[\'q\']}\'"])')).toBe(true);
  });

  it('is not a value bound beside the text', () => {
    expect(sql('cursor.execute("SELECT * FROM users WHERE name = %s", (request.args["q"],))')).toBe(false);
    expect(sql('db.session.execute(sql_text("SELECT * FROM users WHERE name = :q").bindparams(q=request.args["q"]))')).toBe(false);
    expect(sql('ids = request.json["ids"]', 'marks = ",".join(["%s"] * len(ids))', 'cursor.execute(f"SELECT * FROM users WHERE id IN ({marks})", ids)')).toBe(false);
    expect(sql('ids = request.json["ids"]', 'marks = ", ".join("?" for _ in ids)', 'cursor.execute(f"SELECT * FROM users WHERE id IN ({marks})", ids)')).toBe(false);
    expect(sql('names = {f"id_{i}": v for i, v in enumerate(request.json["ids"])}', 'marks = ", ".join(f":{k}" for k in names)', 'db.session.execute(sql_text(f"SELECT * FROM users WHERE id IN ({marks})"), names)')).toBe(false);
  });

  it('is told from what stands beside it in a list, through loops, generators and functions that count', () => {
    expect(sql('filters = tuple((column, value) for column, value in (("name", request.args["name"]), ("id", request.args["id"])) if value)', 'where = " AND ".join(f"{column} = ${i}" for i, (column, _) in enumerate(filters, start=1))', 'cursor.execute(f"SELECT * FROM users WHERE {where}", [value for _, value in filters])')).toBe(false);
    expect(sql('filters = tuple((column, value) for column, value in ((request.args["by"], request.args["name"]),))', 'where = " AND ".join(f"{column} = ${i}" for i, (column, _) in enumerate(filters, start=1))', 'cursor.execute(f"SELECT * FROM users WHERE {where}")')).toBe(true);
  });

  it('is not a number, what is looked up by it, or what it is escaped into', () => {
    expect(sql('cursor.execute(f"SELECT * FROM users LIMIT {int(request.args[\'limit\'])}")')).toBe(false);
    expect(sql('cursor.execute("SELECT * FROM users LIMIT %d" % request.args["limit"])')).toBe(false);
    expect(sql('page = request.args.get("page", 1, type=int)', 'cursor.execute(f"SELECT * FROM users OFFSET {page * 20}")')).toBe(false);
    expect(sql('cursor.execute(f"SELECT * FROM users ORDER BY {COLUMNS[request.args[\'sort\']]}")')).toBe(false);
    expect(sql('column = COLUMNS.get(request.args.get("sort"), "u.name")', 'cursor.execute(f"SELECT * FROM users ORDER BY {column}")')).toBe(false);
    expect(sql('direction = "DESC" if request.args.get("dir") == "desc" else "ASC"', 'cursor.execute(f"SELECT * FROM users ORDER BY name {direction}")')).toBe(false);
    expect(sql('cursor.execute(sql.SQL("SELECT * FROM users ORDER BY {}").format(sql.Identifier(request.args["sort"])))')).toBe(false);
  });

  it('is not one of a list of what is allowed, or of plain characters, where that was checked', () => {
    expect(sql('sort = request.args["sort"]', 'if sort not in SORTS:', '    abort(400)', 'cursor.execute(f"SELECT * FROM users ORDER BY {sort}")')).toBe(false);
    expect(sql('sort = request.args["sort"]', 'sort = sort if sort in SORTS else "name"', 'cursor.execute(f"SELECT * FROM users ORDER BY {sort}")')).toBe(false);
    expect(sql('sort = request.args["sort"].lower()', 'if sort in ("name", "id"):', '    cursor.execute(f"SELECT * FROM users ORDER BY {sort}")')).toBe(false);
    expect(sql('sort = request.args["sort"]', 'if not PLAIN.match(sort):', '    return "", 400', 'cursor.execute(f"SELECT * FROM users ORDER BY {sort}")')).toBe(false);
    expect(sql('sort = request.args["sort"]', 'if not sort.isidentifier():', '    raise ValueError(sort)', 'cursor.execute(f"SELECT * FROM users ORDER BY {sort}")')).toBe(false);
    expect(sql('columns = [c for c in request.json["columns"] if c in COLUMNS]', 'cursor.execute(f"SELECT {\', \'.join(columns)} FROM users")')).toBe(false);
  });

  it('is still one where the check says nothing: in the other branch, against what is refused, by a pattern that lets anything through', () => {
    expect(sql('sort = request.args["sort"]', 'if sort in SORTS:', '    pass', 'cursor.execute(f"SELECT * FROM users ORDER BY {sort}")')).toBe(true);
    expect(sql('sort = request.args["sort"]', 'if sort not in SORTS:', '    cursor.execute(f"SELECT * FROM users ORDER BY {sort}")')).toBe(true);
    expect(sql('sort = request.args["sort"]', 'if sort in RESERVED_WORDS:', '    abort(400)', 'cursor.execute(f"SELECT * FROM users ORDER BY {sort}")')).toBe(true);
    expect(sql('sort = request.args["sort"]', 'if not re.match(r"^[a-z]+", sort):', '    abort(400)', 'cursor.execute(f"SELECT * FROM users ORDER BY {sort}")')).toBe(true);
  });

  it('is read from the standard library\'s own server, on the handler', () => {
    const facts = extractPython('serve.py', text('from http.server import BaseHTTPRequestHandler', 'from urllib.parse import parse_qs, urlparse', 'class Handler(BaseHTTPRequestHandler):', '    def do_GET(self):', '        params = parse_qs(urlparse(self.path).query)', '        cursor.execute("SELECT * FROM users WHERE id = " + params["id"][0])', 'class Store:', '    def load(self):', '        cursor.execute("SELECT * FROM " + self.path + " WHERE id = 1")'));
    expect(facts.dangerous.map((d) => [d.loc.line, d.inputDerived])).toEqual([[6, true], [9, false]]);
    expect(facts.requestHooks.map((h) => h.handler)).toEqual(['serve.py#Handler.do_GET']);
  });

  it('is not an ORM\'s own expression, nor another store\'s query', () => {
    expect(sql('q = request.args["q"]', 'User.objects.filter(Q(name__icontains=q) | Q(email__icontains=q))')).toBe(false);
    expect(sql('User.query.filter(User.name == request.args["q"]).all()')).toBe(false);
    expect(file(['vectors_client.query(request.args["name"], limit=5)']).dangerous.map((d) => d.kind)).toEqual([]);
  });

  it('is reported where its text is written, not where it runs', () => {
    const facts = file(['query = f"SELECT * FROM users WHERE name = \'{request.args[\'q\']}\'"', 'log(query)', 'more()', 'cursor.execute(query)']);
    expect(facts.dangerous.map((d) => [d.kind, d.loc.line])).toEqual([['sql_interpolation', 14]]);
  });
});

describe('request input in a command or in code, in Python', () => {
  it('is seen in what a shell reads, and as the program that is started', () => {
    expect(command('os.system("ping " + request.args["host"])')).toBe(true);
    expect(command('subprocess.run(f"ping {request.args[\'host\']}", shell=True)')).toBe(true);
    expect(command('subprocess.Popen(["sh", "-c", f"ping {request.args[\'host\']}"])')).toBe(true);
    expect(command('subprocess.check_output([request.args["program"], "--version"])')).toBe(true);
    expect(command('args = request.json["args"].split()', 'subprocess.run(args)')).toBe(true);
  });

  it('is not an argument no shell reads, or one quoted for it', () => {
    expect(command('subprocess.run(["ping", "-c", "1", request.args["host"]])')).toBe(false);
    expect(command('os.system("ping " + shlex.quote(request.args["host"]))')).toBe(false);
  });

  it('is seen in what is evaluated', () => {
    expect(code('return str(eval(request.args["sum"]))')).toBe(true);
    expect(code('exec(compile(request.data, "<input>", "exec"))')).toBe(true);
    expect(code('compile(request.data, "<input>", "exec")')).toBe(false);
  });

  it('ignores explicitly sandboxed exec without request data, while still flagging request-derived input', () => {
    const clean = file([
      'def compile_custom(compiled):',
      '    sandbox_globals = build_sandbox_globals()',
      '    exec(compiled, sandbox_globals)',
    ]).dangerous.filter((d) => d.kind === 'eval');
    expect(clean).toEqual([]);

    expect(code('sandbox_globals = build_sandbox_globals()', 'exec(request.data, sandbox_globals)')).toBe(true);
  });
});

describe('an address the request chose, in Python', () => {
  it('is seen in every client\'s way to send a request', () => {
    expect(host('return requests.get(request.args["url"]).text')).toBe(true);
    expect(host('requests.request("GET", request.args["url"], timeout=5)')).toBe(true);
    expect(host('requests.post(url=request.json["hook"])')).toBe(true);
    expect(host('session = requests.Session()', 'session.get(request.args["url"])')).toBe(true);
    expect(host('with httpx.Client() as client:', '    client.get(f"https://{request.args[\'host\']}/status")')).toBe(true);
    expect(host('urllib.request.urlopen(request.args["url"])')).toBe(true);
    expect(host('requests.get("http://" + request.args["host"] + "/")')).toBe(true);
  });

  it('is not one whose host is the project\'s own', () => {
    expect(host('requests.get(f"{API}/users/{request.args[\'id\']}")')).toBe(false);
    expect(host('requests.get("https://api.example.com/users/" + request.args["id"])')).toBe(false);
    expect(host('requests.get("https://api.example.com/users", params={"id": request.args["id"]})')).toBe(false);
  });

  it('is not one whose host is checked, by the function or by what connects', () => {
    expect(host('url = request.args["url"]', 'if urlparse(url).hostname not in ALLOWED_HOSTS:', '    abort(400)', 'requests.get(url)')).toBe(false);
    expect(host('url = request.args["url"]', 'if not url.startswith("https://api.example.com/"):', '    abort(400)', 'requests.get(url)')).toBe(false);
    expect(host('url = request.args["url"]', 'if not url.startswith("https://api.example.com"):', '    abort(400)', 'requests.get(url)')).toBe(true);
    expect(host('client = httpx.Client(transport=PublicOnlyTransport())', 'client.get(request.args["url"])')).toBe(false);
    expect(host('client = httpx.Client(transport=httpx.HTTPTransport(retries=2))', 'client.get(request.args["url"])')).toBe(true);
  });

  it('is what is kept under a key, not the key', () => {
    expect(host('hook = get_hook_by_id(request.args["id"])', 'requests.post(hook.url)')).toBe(false);
  });
});

describe('whether a Python request waits without end', () => {
  const timeouts = (...body: string[]): string[] => file(body).outbound.map((o) => `${o.api} ${o.timeout}`);
  it('is told by what is called, the client it is called on, and what either was given', () => {
    expect(timeouts('requests.get("https://x.test")', 'requests.get("https://x.test", timeout=3)', 'requests.get("https://x.test", timeout=None)')).toEqual(['requests absent', 'requests present', 'requests absent']);
    expect(timeouts('s = requests.Session()', 's.get("https://x.test")')).toEqual(['requests absent']);
    expect(timeouts('with httpx.Client() as c:', '    c.get("https://x.test")', 'with httpx.Client(timeout=None) as c:', '    c.get("https://x.test")')).toEqual(['httpx present', 'httpx absent']);
    expect(timeouts('urllib.request.urlopen("https://x.test")', 'urllib.request.urlopen("https://x.test", None, 5)')).toEqual(['urllib absent', 'urllib present']);
    // One of the same name made elsewhere says nothing of it: what it was made with is not known
    expect(extractPython('a.py', text('import aiohttp', 'async def main():', '    async with aiohttp.ClientSession() as session:', '        await ping(session)', 'async def ping(session: aiohttp.ClientSession):', '    await session.get("https://x.test")', 'async def other(session):', '    await session.get("https://x.test")')).outbound.map((o) => `${o.loc.line} ${o.timeout}`)).toEqual(['6 unknown']);
    expect(timeouts('s = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=5))', 's.get("https://x.test")', 't = aiohttp.ClientSession()', 't.get("https://x.test")')).toEqual(['aiohttp present', 'aiohttp absent']);
  });
});

// ── Between functions ──────────────────────────────────────────────────────

/** The findings of one rule on a Python project written to disk, as `file:line` with what each says. */
async function findings(rule: string, files: Record<string, string>): Promise<{ at: string[]; says: string }> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-python-'));
  roots.push(root);
  const all: Record<string, string> = { 'requirements.txt': 'fastapi\nflask\ndjango\ngraphene\nhttpx\n', 'app/__init__.py': '', ...files };
  for (const [path, content] of Object.entries(all)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const run = await analyzeProject(root, { gitHistory: false });
  const found = run.findings.filter((f) => f.metadata?.rule_id === rule);
  return { at: found.flatMap((f) => (f.locations ?? []).map((l) => `${l.file}:${l.start_line}`)).sort(), says: found.map((f) => f.description).join('\n') };
}
const SQL = 'security.sql-built-from-input';
const URL_RULE = 'security.request-chooses-server-url';

/** A FastAPI route over a service over a repository, each in its own file. */
const layered = (route: string[], service: string[], repository: string[], more: Record<string, string> = {}): Record<string, string> => ({
  'app/main.py': text('from fastapi import FastAPI, Depends, Query', 'from app.service import OrderService, get_service', 'from app import schemas', 'app = FastAPI()', ...route),
  'app/service.py': text('from app.repository import OrderRepository', 'class OrderService:', '    def __init__(self, repo: OrderRepository):', '        self.repo = repo', ...service.map((l) => `    ${l}`), 'def get_service() -> OrderService:', '    return OrderService(OrderRepository())'),
  'app/repository.py': text('from sqlalchemy import text', 'from app.db import session', 'class OrderRepository:', ...repository.map((l) => `    ${l}`)),
  'app/schemas.py': text('from enum import Enum', 'from pydantic import BaseModel', 'class Sort(str, Enum):', '    name = "name"', 'class Page(BaseModel):', '    limit: int = 20', '    cursor: str | None = None', 'class Search(Page):', '    term: str', '    sort: Sort = Sort.name', '    page: Page | None = None'),
  ...more,
});

describe('request data handed from one Python function to the next', () => {
  it('is followed through a service made by injection, a repository it keeps, and arguments by name', async () => {
    const { at, says } = await findings(SQL, layered(
      ['@app.get("/orders")', 'async def list_orders(term: str, service: OrderService = Depends(get_service)):', '    return await service.search(term=term)'],
      ['async def search(self, term, limit=20):', '    return await self.repo.find(limit, term)'],
      ['async def find(self, limit, term):', '    return await session.execute(text(f"SELECT * FROM orders WHERE name = \'{term}\'"))'],
    ));
    expect(at).toEqual(['app/repository.py:5']);
    expect(says).toContain('Request data gets there from GET /orders: OrderService.search() → OrderRepository.find().');
  });

  it('is not what the parameter\'s type says it cannot be', async () => {
    const { at } = await findings(SQL, layered(
      ['@app.get("/orders")', 'async def list_orders(limit: int, sort: schemas.Sort, order: Literal["asc", "desc"], q: str = Query(pattern="^[a-z]+$"), service: OrderService = Depends(get_service)):', '    return await service.search(limit, sort, order, q)'],
      ['async def search(self, limit, sort, order, q):', '    return await self.repo.find(limit, sort, order, q)'],
      ['async def find(self, limit, sort, order, q):', '    return await session.execute(text(f"SELECT * FROM orders WHERE name = \'{q}\' ORDER BY {sort.value} {order} LIMIT {limit}"))'],
    ));
    expect(at).toEqual([]);
  });

  it('knows which fields of a body are numbers or listed words, inherited and nested ones too', async () => {
    const route = ['@app.post("/search")', 'async def search(body: schemas.Search, service: OrderService = Depends(get_service)):', '    return await service.search(body)'];
    const service = ['async def search(self, body):', '    return await self.repo.find(body)'];
    const safe = await findings(SQL, layered(route, service, ['async def find(self, body):', '    return await session.execute(text(f"SELECT * FROM orders ORDER BY {body.sort.value} LIMIT {body.limit} OFFSET {body.page.limit}"))']));
    expect(safe.at).toEqual([]);
    const unsafe = await findings(SQL, layered(route, service, ['async def find(self, body):', '    return await session.execute(text(f"SELECT * FROM orders WHERE name = \'{body.term}\' LIMIT {body.limit}"))']));
    expect(unsafe.at).toEqual(['app/repository.py:5']);
  });

  it('is reported where the query is written when another function runs it as it comes', async () => {
    const { at, says } = await findings(SQL, {
      'app/main.py': text('from fastapi import FastAPI', 'from app.db import run', 'app = FastAPI()', '@app.get("/users/{name}")', 'async def user(name: str):', '    query = f"""SELECT * FROM users', '        WHERE name = \'{name}\'"""', '    return await run(query, commit=False)'),
      'app/db.py': text('async def run(query, commit=False):', '    cursor = await connect()', '    return await cursor.execute(query)'),
    });
    expect(at).toEqual(['app/main.py:6']);
    expect(says).toContain('GET /users/{name}');
  });

  it('is kept out by a function of the project that returns text of its own', async () => {
    const files = (helper: string[]): Record<string, string> => ({
      'app/main.py': text('from flask import Flask, request', 'from app.sql import order_by', 'from app.db import cursor', 'app = Flask(__name__)', '@app.route("/users")', 'def users():', '    return cursor.execute(f"SELECT * FROM users {order_by(request.args[\'sort\'])}")'),
      'app/sql.py': text('COLUMNS = {"name": "u.name"}', ...helper),
    });
    expect((await findings(SQL, files(['def order_by(sort):', '    column = COLUMNS.get(sort, "u.id")', '    return f"ORDER BY {column}"']))).at).toEqual([]);
    expect((await findings(SQL, files(['def order_by(sort):', '    return f"ORDER BY {sort}"']))).at).toEqual(['app/main.py:7']);
  });

  it('is told apart in what a function makes: an address of the project\'s own beside the body that was sent', async () => {
    const files = (url: string): Record<string, string> => ({
      'app/main.py': text('from flask import Flask, request', 'import requests', 'from app.prepare import prepare', 'app = Flask(__name__)', '@app.post("/relay")', 'def relay():', '    prepared = prepare(request.json)', '    return requests.post(prepared.url, data=prepared.body, timeout=5).text'),
      'app/prepare.py': text('from dataclasses import dataclass', '@dataclass', 'class Prepared:', '    url: str', '    body: dict', 'def prepare(sent):', '    if not sent:', '        return sent', `    return Prepared(url=${url}, body=sent)`),
    });
    expect((await findings(URL_RULE, files('f"https://api.example.com/{sent[\'id\']}"'))).at).toEqual([]);
    expect((await findings(URL_RULE, files('sent["target"]'))).at).toEqual(['app/main.py:8']);
  });

  it('is read in the parts of a path Flask and Django hand over, unless the path takes only numbers or words there', async () => {
    const view = ['from django.db import connection', 'def report(request, name):', '    with connection.cursor() as cursor:', '        cursor.execute("SELECT * FROM reports WHERE name = \'%s\'" % name)'];
    const urls = (route: string): string => text('from django.urls import path, re_path', 'from app import views', `urlpatterns = [${route}]`);
    const django = (route: string): Record<string, string> => ({ 'manage.py': 'import django\n', 'app/settings.py': 'ROOT_URLCONF = "app.urls"\n', 'app/views.py': text(...view), 'app/urls.py': urls(route) });
    expect((await findings(SQL, django('path("reports/<str:name>/", views.report)'))).at).toEqual(['app/views.py:4']);
    expect((await findings(SQL, django('path("reports/<int:name>/", views.report)'))).at).toEqual([]);
    expect((await findings(SQL, django('path("reports/<slug:name>/", views.report)'))).at).toEqual([]);
    expect((await findings(SQL, django('re_path(r"^reports/(?P<name>[\\w-]+)/$", views.report)'))).at).toEqual([]);
    const flask = (part: string): Record<string, string> => ({ 'app/main.py': text('from flask import Flask', 'from app.db import cursor', 'app = Flask(__name__)', `@app.route("/reports/${part}")`, 'def report(name):', '    cursor.execute(f"SELECT * FROM reports WHERE name = \'{name}\'")') });
    expect((await findings(SQL, flask('<name>'))).at).toEqual(['app/main.py:6']);
    expect((await findings(SQL, flask('<int:name>'))).at).toEqual([]);
  });

  it('is the arguments of a GraphQL field', async () => {
    const { at, says } = await findings(SQL, {
      'app/schema.py': text('import graphene', 'from sqlalchemy import text', 'class Query(graphene.ObjectType):', '    pastes = graphene.List(Paste, title=graphene.String())', '    def resolve_pastes(self, info, title=None, limit=10):', '        return query.filter(text("title = \'%s\'" % title)).limit(limit)'),
    });
    expect(at).toEqual(['app/schema.py:6']);
    expect(says).toContain('the GraphQL field pastes');
  });

  it('is followed into what a request runs first, a thread, and a queue', async () => {
    const files = (call: string): Record<string, string> => ({
      'app/main.py': text('from fastapi import FastAPI, Depends', 'from fastapi.concurrency import run_in_threadpool', 'from app.fetch import fetch', 'from app.deps import remember', 'app = FastAPI()', '@app.post("/hooks")', 'async def hooks(url: str, seen=Depends(remember)):', `    ${call}`),
      'app/fetch.py': text('import httpx', 'def fetch(url, retries=1):', '    return httpx.get(url)'),
      'app/deps.py': text('from app.db import cursor', 'def remember(client: str):', '    cursor.execute(f"INSERT INTO seen VALUES (\'{client}\')")'),
    });
    expect((await findings(URL_RULE, files('return await run_in_threadpool(fetch, url)'))).at).toEqual(['app/fetch.py:3']);
    expect((await findings(URL_RULE, files('fetch.delay(url)'))).at).toEqual(['app/fetch.py:3']);
    const first = await findings(SQL, files('pass'));
    expect(first.at).toEqual(['app/deps.py:3']);
    expect(first.says).toContain('remember(), which requests run first');
  });

  it('stays in its language, and among functions a call can reach', async () => {
    const { at } = await findings(SQL, {
      'package.json': '{ "name": "web", "dependencies": { "express": "5" } }',
      'web/store.ts': text('import { db } from "./db";', 'export class Store {', '  lookupOrders(name: string) { return db.query(`select * from orders where name = \'${name}\'`); }', '}'),
      'app/main.py': text('from flask import Flask, request', 'app = Flask(__name__)', '@app.route("/orders")', 'def orders():', '    return client.lookupOrders(request.args["name"])'),
    });
    expect(at).toEqual([]);
  });

  it('is a request\'s where a framework says so, though the package\'s other routes do not lead there', async () => {
    const run = 'def find(name):\n    cursor.execute(f"SELECT * FROM orders WHERE name = \'{name}\'")';
    const { at } = await findings(SQL, {
      'app/main.py': text('from fastapi import FastAPI', 'app = FastAPI()', '@app.get("/health")', 'def health():', '    return "ok"'),
      'app/tornado_views.py': text('from tornado.web import RequestHandler', 'from app.a import find', 'class Orders(RequestHandler):', '    def get(self):', '        find(self.get_query_argument("name"))'),
      'app/a.py': text('from app.db import cursor', run),
      'app/typed.py': text('from starlette.requests import Request', 'from app.b import find', 'async def orders(request: Request):', '    find(request.query_params["name"])'),
      'app/b.py': text('from app.db import cursor', run),
      'app/helped.py': text('from flask import request', 'from app.c import find', 'class Orders:', '    def show(self):', '        find(self.name())', '    def name(self):', '        return request.args["name"]'),
      'app/c.py': text('from app.db import cursor', run),
      // What a program asks of a model, and no request of a server
      'app/model.py': text('from app.d import find', 'def ask(request):', '    find(request.params["name"])'),
      'app/d.py': text('from app.db import cursor', run),
    });
    expect(at).toEqual(['app/a.py:3', 'app/b.py:3', 'app/c.py:3']);
  });

  it('goes to the function a call names: through the class an import gives, and the modules of a package', async () => {
    const written = 'cursor.execute(f"SELECT * FROM orders WHERE name = \'{name}\'")';
    const passed = 'cursor.execute("SELECT * FROM orders WHERE name = %s", [name])';
    const { at, says } = await findings(SQL, {
      'app/main.py': text('from fastapi import FastAPI', 'from app import stores', 'from app.safe import Orders', 'app = FastAPI()',
        '@app.get("/safe")', 'def safe(name: str):', '    orders = Orders()', '    return orders.lookup(name), Orders().lookup(name), stores.safe.lookup(name)',
        '@app.get("/open")', 'def opened(name: str):', '    return stores.open.lookup(name)'),
      'app/safe.py': text('from app.db import cursor', 'class Orders:', '    def lookup(self, name):', `        ${passed}`),
      'app/other.py': text('from app.db import cursor', 'class Others:', '    def lookup(self, name):', `        ${written}`),
      'app/stores/__init__.py': '',
      'app/stores/safe.py': text('from app.db import cursor', 'def lookup(name):', `    ${passed}`),
      'app/stores/open.py': text('from app.db import cursor', 'def lookup(name):', `    ${written}`),
    });
    expect(at).toEqual(['app/stores/open.py:3']);
    expect(says).toContain('GET /open: stores.open.lookup()');
  });

  it('ends, and soon, where functions give each other\'s results back in circles, or wrap a value round and round', async () => {
    const n = 60;
    const python = Array.from({ length: n }, (_, i) => `def f${i}(x):\n    return f${(i + 1) % n}(x) + f${(i + 7) % n}(x) + f${(3 * i + 1) % n}(x)`);
    const script = Array.from({ length: n }, (_, i) => `function f${i}(x: string): string { return f${(i + 1) % n}(x) + f${(i + 7) % n}(x) + f${(3 * i + 1) % n}(x); }`);
    const wraps = Array.from({ length: 40 }, (_, i) => `    g({"k${i}": x})`);
    const { at } = await findings(SQL, {
      'package.json': '{ "name": "web", "dependencies": { "express": "5" } }',
      'web/app.ts': text("import express from 'express';", "import { db } from './db';", 'const app = express();', ...script, "app.get('/x', (req, res) => { db.query(`select * from t where a = ${f0(String(req.query.q))}`); });"),
      'app/main.py': text('from flask import Flask, request', 'from app.db import cursor', 'app = Flask(__name__)', ...python, 'def g(x):', '    cursor.execute("SELECT * FROM t WHERE a = " + x["k1"])', ...wraps, '@app.route("/x")', 'def x():', '    g({"k0": request.args["q"]})', '    cursor.execute("SELECT * FROM t WHERE a = " + f0(request.args["q"]))'),
    });
    // What nobody can say keeps it out is reported where it was read
    expect(at.map((l) => l.split(':')[0])).toEqual(['app/main.py', 'web/app.ts']);
  }, 10_000);

  it('is not another function\'s to say: who is signed in is no part of the request', async () => {
    const { at } = await findings(SQL, {
      'app/main.py': text('from typing import Annotated', 'from fastapi import FastAPI, Depends', 'from app.auth import User, current_user', 'from app.db import cursor', 'CurrentUser = Annotated[User, Depends(current_user)]', 'app = FastAPI()', '@app.get("/mine")', 'def mine(user: CurrentUser, other: User = Depends(current_user)):', '    cursor.execute(f"SELECT * FROM orders WHERE owner = \'{user.name}\' OR owner = \'{other.name}\'")'),
      'app/auth.py': text('class User:', '    name: str', 'def current_user():', '    return User()'),
    });
    expect(at).toEqual([]);
  });
});
