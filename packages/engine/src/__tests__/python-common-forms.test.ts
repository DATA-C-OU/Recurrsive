/**
 * Forms real Python servers are written in, each a module of one project
 * analyzed once: those a rule is to report, and those that look like them
 * and are safe. Each came from published code, or from a review that found
 * it misread.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Finding } from '@recurrsive/core';
import { analyzeProject } from '../index.js';

/** A form: what it is, the module it is written in, and whether the rule is to report it. */
type Form = [name: string, reported: boolean, ...lines: string[]];

const FLASK = ['import os, shlex, subprocess, requests', 'from flask import Flask, request, abort, url_for', 'from app.db import cursor, conn, session', 'app = Flask(__name__)', 'SORTS = {"name": "u.name", "created": "u.created_at"}'];
const FASTAPI = ['from typing import Annotated, Literal', 'import httpx', 'from fastapi import FastAPI, Depends, Query', 'from pydantic import BaseModel, Field, field_validator', 'from app.db import cursor, session, db', 'app = FastAPI()', 'SORTS = {"name": "u.name", "created": "u.created_at"}', 'client = httpx.AsyncClient(timeout=5)'];
const flask = (...body: string[]): string[] => [...FLASK, '@app.route("/x/<id>")', 'def view(id):', ...body.map((l) => `    ${l}`)];

const SQL: Form[] = [
  ['a number by the type asked for', false, ...flask('limit = request.args.get("limit", 20, type=int)', 'cursor.execute(f"SELECT * FROM users LIMIT {limit}")')],
  ['the same without the type', true, ...flask('limit = request.args.get("limit", 20)', 'cursor.execute(f"SELECT * FROM users LIMIT {limit}")')],
  ['a number something is added to', false, ...flask('cursor.execute(f"SELECT * FROM users LIMIT {request.args[\'limit\'] + 1}")')],
  ['a helper that gives back only what it found allowed', false, ...FLASK, 'def safe(value):', '    if value not in SORTS:', '        raise ValueError(value)', '    return value', '@app.route("/x")', 'def view():', '    cursor.execute(f"SELECT * FROM users ORDER BY {safe(request.args[\'sort\'])}")'],
  ['a helper that only says what is odd', true, ...FLASK, 'def safe(value):', '    if value not in SORTS:', '        print(value)', '    return value', '@app.route("/x")', 'def view():', '    cursor.execute(f"SELECT * FROM users ORDER BY {safe(request.args[\'sort\'])}")'],
  ['names of a query quoted by the driver, each', false, ...FLASK, 'from psycopg import sql', '@app.route("/x")', 'def view():', '    names = list(request.json)', '    cursor.execute(sql.SQL("INSERT INTO t ({})").format(sql.SQL(", ").join(map(sql.Identifier, names))))'],
  ['a placeholder for each', false, ...flask('ids = request.json["ids"]', 'marks = ", ".join(map(lambda _: "%s", ids))', 'cursor.execute(f"SELECT * FROM t WHERE id IN ({marks})", ids)')],
  ['each written as it is', true, ...flask('ids = request.json["ids"]', 'marks = ", ".join(map(lambda i: f"\'{i}\'", ids))', 'cursor.execute(f"SELECT * FROM t WHERE id IN ({marks})")')],
  ['the names of a model\'s own fields', false, ...FASTAPI, 'class UserUpdate(BaseModel):', '    name: str | None = None', '@app.patch("/users/{id}")', 'async def update(id: int, body: UserUpdate):', '    data = body.model_dump(exclude_unset=True)', '    sets = ", ".join(f"{k} = ${i}" for i, k in enumerate(data, start=2))', '    await db.execute(f"UPDATE users SET {sets} WHERE id = $1", id, *data.values())'],
  ['the values under them', true, ...FASTAPI, 'class UserUpdate(BaseModel):', '    name: str | None = None', '@app.patch("/users/{id}")', 'async def update(id: int, body: UserUpdate):', '    sets = ", ".join(f"{k} = \'{v}\'" for k, v in body.model_dump().items())', '    await db.execute(f"UPDATE users SET {sets} WHERE id = {id}")'],
  ['the names of a model that keeps any', true, ...FASTAPI, 'class Anything(BaseModel):', '    model_config = {"extra": "allow"}', '    name: str | None = None', '@app.patch("/users/{id}")', 'async def update(id: int, body: Anything):', '    sets = ", ".join(f"{k} = 1" for k in body.model_dump())', '    await db.execute(f"UPDATE users SET {sets} WHERE id = {id}")'],
  ['a parameter, a field and a named type held to a pattern', false, ...FASTAPI, 'Name = Annotated[str, Field(pattern="^[a-z_]+$")]', 'class Page(BaseModel):', '    sort: str = Field(pattern="^[a-z_]+$")', '    group: Name', '@app.post("/x")', 'async def view(body: Page, by: Annotated[str, Query(pattern="^[a-z_]+$")]):', '    cursor.execute(f"SELECT * FROM users GROUP BY {body.group} ORDER BY {body.sort}, {by}")'],
  ['a pattern that lets anything through', true, ...FASTAPI, 'class Page(BaseModel):', '    sort: str = Field(pattern="^.+$")', '@app.post("/x")', 'async def view(body: Page):', '    cursor.execute(f"SELECT * FROM users ORDER BY {body.sort}")'],
  ['words a named type lists', false, ...FASTAPI, 'SortBy = Literal["name", "id"]', 'class Page(BaseModel):', '    sort: SortBy = "name"', '@app.post("/x")', 'async def view(body: Page):', '    cursor.execute(f"SELECT * FROM users ORDER BY {body.sort}")'],
  ['a field the class checks', false, ...FASTAPI, 'class Page(BaseModel):', '    sort: str = "name"', '    @field_validator("sort")', '    @classmethod', '    def known(cls, value):', '        if value not in SORTS:', '            raise ValueError(value)', '        return value', '@app.post("/x")', 'async def view(body: Page):', '    cursor.execute(f"SELECT * FROM users ORDER BY {body.sort}")'],
  ['a field it only writes another way', true, ...FASTAPI, 'class Page(BaseModel):', '    sort: str = "name"', '    @field_validator("sort")', '    @classmethod', '    def known(cls, value):', '        return value.lower()', '@app.post("/x")', 'async def view(body: Page):', '    cursor.execute(f"SELECT * FROM users ORDER BY {body.sort}")'],
  ['a number of what was checked against a class', false, ...FLASK, 'from pydantic import BaseModel', 'class Page(BaseModel):', '    limit: int = 20', '    sort: str = "name"', '@app.route("/x")', 'def view():', '    page = Page.model_validate(request.args.to_dict())', '    cursor.execute(f"SELECT * FROM users LIMIT {page.limit}")'],
  ['a text of it', true, ...FLASK, 'from pydantic import BaseModel', 'class Page(BaseModel):', '    limit: int = 20', '    sort: str = "name"', '@app.route("/x")', 'def view():', '    page = Page.model_validate(request.args.to_dict())', '    cursor.execute(f"SELECT * FROM users ORDER BY {page.sort}")'],
  ['what a method of the body looks up', false, ...FASTAPI, 'class Search(BaseModel):', '    sort: str = "name"', '    def order_by(self):', '        return SORTS.get(self.sort, "u.id")', '@app.post("/x")', 'def view(body: Search):', '    cursor.execute(f"SELECT * FROM users u ORDER BY {body.order_by()}")'],
  ['a field checked before the body is handed on', false, ...FASTAPI, 'from app.store import listed', 'class Search(BaseModel):', '    sort: str = "name"', '@app.post("/x")', 'def view(body: Search):', '    if body.sort not in SORTS:', '        body.sort = "name"', '    return listed(body)'],
  ['one of the names a model has', false, ...FLASK, 'from app.models import Item', 'def values(model, field):', '    if field not in model.all_keys():', '        raise KeyError(field)', '    return conn.execute(f"SELECT DISTINCT {field} FROM items")', '@app.route("/values/<key>")', 'def view(key):', '    return values(Item, key)'],
  ['one of the names that were sent with it', true, ...flask('field, known = request.args["f"], request.args.getlist("known")', 'if field not in known:', '    abort(400)', 'cursor.execute(f"SELECT DISTINCT {field} FROM items")')],
  ['a workflow\'s engine', false, ...FASTAPI, 'from app.flows import workflow_engine', '@app.post("/x/{id}")', 'async def view(id: str):', '    return await workflow_engine.execute(id)'],
  ['a store that is asked with conditions, not SQL', false, ...FASTAPI, 'from app.fire import store', '@app.get("/x/{uid}")', 'async def view(uid: str):', '    return store.collection("rooms").where(f"members.{uid}", "==", True).stream()'],
  ['a condition written as text', true, ...FASTAPI, 'from app.models import User', '@app.get("/x/{uid}")', 'async def view(uid: str):', '    return session.query(User).filter(f"name = \'{uid}\'").all()'],
  ['a sentence that says select', false, ...FASTAPI, 'from app.search import query_engine', '@app.get("/x")', 'async def view(q: str):', '    return query_engine.query(f"Select the passages from the handbook that answer: {q}")'],
  ['a query built of the parts of a list', true, ...FASTAPI, '@app.get("/x")', 'async def view(q: str):', '    parts = ["SELECT * FROM t"]', '    parts.append(f"WHERE name = \'{q}\'")', '    return db.fetch(" ".join(parts))'],
  ['a format kept under a name of the function', true, ...FASTAPI, '@app.get("/x")', 'async def view(q: str):', '    query = "SELECT * FROM t WHERE a = \'%s\'"', '    return db.fetch(query % q)'],
  ['what a method of the view reads itself', true, ...FLASK, 'from flask.views import MethodView', 'class View(MethodView):', '    def term(self):', '        return request.args["q"]', '    def get(self):', '        cursor.execute(f"SELECT * FROM t WHERE a = \'{self.term()}\'")'],
];

const HOST: Form[] = [
  ['a row found by an id', false, ...FASTAPI, 'from app.models import Webhook', '@app.post("/hooks/{id}/test")', 'async def view(id: str):', '    hook = await session.get(Webhook, id)', '    await client.post(hook.url, json={})'],
  ['one found by a condition, or a cursor', false, ...FLASK, 'from app.models import Webhook', '@app.route("/x")', 'def view():', '    hook = Webhook.query.filter_by(id=request.json["id"]).first()', '    requests.post(hook.url, timeout=5)', '    row = conn.execute("SELECT url FROM hooks WHERE id = ?", (request.json["id"],)).fetchone()', '    requests.post(row["url"], timeout=5)'],
  ['an address the project makes', false, ...flask('requests.get(url_for("raw", key=request.args["key"], _external=True), timeout=5)')],
  ['an address the object keeps, asked for with what was sent', false, ...FASTAPI, 'class Proxy:', '    def __init__(self, base):', '        self.base = base', '    def target(self, account):', '        return self.base', 'proxy = Proxy("https://api.example.com")', '@app.get("/x/{account}")', 'async def view(account: str):', '    return await client.get(f"{proxy.target(account)}/shell/{account}")'],
  ['an address written part by part', false, 'import requests', 'from urllib.parse import urlunsplit', 'HOST = "metadata.internal"', 'def proxied(request):', '    url = urlunsplit(("http", HOST, request.path_info, request.query_string, ""))', '    return requests.request(method="GET", url=url, timeout=5)'],
  ['one whose host is a part that was sent', true, 'import requests', 'from urllib.parse import urlunsplit', 'def proxied(request):', '    url = urlunsplit(("http", request.headers["X-Host"], "/", "", ""))', '    return requests.request(method="GET", url=url, timeout=5)'],
  ['a message between the project\'s own processes, called a request', false, 'import requests', 'from app.worker import Request', 'def handled(req: Request):', '    return requests.get(req.args[0], timeout=5)'],
  ['the address that was sent', true, ...flask('requests.get(request.args["url"], timeout=5)')],
  ['what a dependency kept under a name fills', false, ...FASTAPI, 'from app.sandbox import SandboxService, get_sandboxes', 'sandboxes_dependency = Depends(get_sandboxes)', '@app.post("/x/{id}")', 'async def view(id: int, sandboxes: SandboxService = sandboxes_dependency):', '    sandbox = await sandboxes.find(id)', '    await client.post(f"{sandbox.url}/events", json={})'],
  ['one checked by a function named for it', false, ...FASTAPI, 'from app.net import validate_webhook_url', '@app.post("/x")', 'async def view(url: str):', '    validate_webhook_url(url)', '    await client.post(url, json={})'],
  ['one checked by a function that shows the check', false, ...FASTAPI, 'from app.net import ensure_known', '@app.post("/x")', 'async def view(link: str):', '    ensure_known(link)', '    await client.post(link, json={})'],
  ['one handed first to a function that checks what it fetches itself', true, ...FASTAPI, 'from app.net import page', '@app.post("/x")', 'async def view(link: str):', '    page(link)', '    await client.post(link, json={})'],
  ['one connected to under a guard', false, ...FASTAPI, 'from app.net import make_safe_connect', '@app.post("/x")', 'async def view(url: str):', '    with make_safe_connect():', '        await client.post(url, json={})'],
  ['a client of another kind kept under the same name', false, ...FASTAPI, 'import redis, requests', 'class Api:', '    def __init__(self):', '        self.client = requests.Session()', '    def load(self):', '        return self.client.get("https://api.example.com/x", timeout=5)', 'class Cache:', '    def __init__(self):', '        self.client = redis.Redis()', '    def look(self, key):', '        return self.client.get(key)', 'cache = Cache()', '@app.get("/x/{key}")', 'def view(key: str):', '    return cache.look(key)'],
];

const SHELL: Form[] = [
  ['an argument of a program, spread', false, ...FASTAPI, 'import asyncio', '@app.post("/x")', 'async def view(source: str):', '    cmd = ["ffmpeg", "-i", source, "out.mp4"]', '    await asyncio.create_subprocess_exec(*cmd)'],
  ['one of a text cut into words', false, ...FASTAPI, 'import subprocess', '@app.post("/x")', 'async def view(source: str):', '    subprocess.run(f"ping -c 1 {source}".split())'],
  ['the program itself', true, ...FASTAPI, 'import subprocess', '@app.post("/x")', 'async def view(command: str):', '    subprocess.run(command.split())'],
  ['arguments quoted for the shell', false, ...flask('subprocess.run(shlex.join(["ping", request.args["host"]]), shell=True)', 'os.system("tar cf x.tar " + " ".join(map(shlex.quote, request.json["files"])))')],
  ['one of a list joined for another system', false, ...FASTAPI, 'import os, subprocess', 'def started(command):', '    line = " ".join(command) if os.name == "nt" else [x for x in command]', '    return subprocess.Popen(line, shell=False)', '@app.post("/x")', 'async def view(name: str):', '    started(["tool", "export", name])'],
  ['a shell given its text in a list kept first', true, ...FASTAPI, 'import subprocess', '@app.post("/x")', 'async def view(h: str):', '    cmd = ["sh", "-c", f"ping {h}"]', '    subprocess.run(cmd)'],
];

const TIME: Form[] = [
  ['a table called requests', false, 'def cpu(container):', '    requests = container.resources.requests or {}', '    return requests.get("cpu", "0")'],
  ['a call waited for so long', false, 'import asyncio, aiohttp', 'async def poll():', '    async with aiohttp.ClientSession() as s:', '        async with asyncio.timeout(10):', '            async with s.get("https://x.test") as r:', '                await r.json()', '        return await asyncio.wait_for(s.get("https://x.test"), timeout=10)'],
  ['a client made with whatever it is given', false, 'import aiohttp', 'class Api:', '    def __init__(self, **options):', '        self.session = aiohttp.ClientSession(**options)', '    async def go(self):', '        return await self.session.get("https://x.test")'],
  ['a client made below what uses it', true, 'import requests', 'def go():', '    return session.get("https://x.test")', 'session = requests.Session()'],
  ['a package that may not be there', true, 'try:', '    import requests', 'except ImportError:', '    requests = None', 'def go():', '    return requests.get("https://x.test")'],
];

const NET = ['from urllib.parse import urlparse', 'import requests', 'HOSTS = {"api.example.com"}', 'def ensure_known(link):', '    if urlparse(link).hostname not in HOSTS:', '        raise ValueError(link)', 'def page(link):', '    if urlparse(link).hostname in HOSTS:', '        return requests.get(link, timeout=5)'];
const STORE = ['from app.db import cursor', 'def listed(search):', '    cursor.execute(f"SELECT * FROM users ORDER BY {search.sort}")'];

let root = '';
let found: readonly Finding[] = [];
const forms = { sql: SQL, host: HOST, shell: SHELL, time: TIME };
const pathOf = (kind: string, i: number): string => `app/${kind}_${i}.py`;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'recurrsive-forms-'));
  const files: Record<string, string> = { 'requirements.txt': 'fastapi\nflask\nhttpx\nrequests\naiohttp\nsqlalchemy\n', 'app/__init__.py': '', 'app/store.py': `${STORE.join('\n')}\n`, 'app/net.py': `${NET.join('\n')}\n` };
  for (const [kind, of] of Object.entries(forms)) for (const [i, [, , ...lines]] of of.entries()) files[pathOf(kind, i)] = `${lines.join('\n')}\n`;
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  found = (await analyzeProject(root, { gitHistory: false })).findings;
}, 30_000);
afterAll(async () => { await rm(root, { recursive: true, force: true }); });

/** The files a rule reports, those it calls critical only when asked. */
const reported = (rule: string, severity?: string): Set<string> => new Set(found.filter((f) => f.metadata?.['rule_id'] === rule && (severity === undefined || f.severity === severity)).flatMap((f) => (f.locations ?? []).map((l) => l.file)));

describe('of the forms Python servers are written in', () => {
  it.each(SQL.map((f, i) => [f[0], f[1], i] as const))('as a query built from input: %s is %s', (_name, is, i) => {
    expect(reported('security.sql-built-from-input').has(pathOf('sql', i))).toBe(is);
  });
  it('one checked before it is handed on is not reported where it arrives either', () => {
    expect(reported('security.sql-built-from-input').has('app/store.py')).toBe(false);
  });
  it.each(HOST.map((f, i) => [f[0], f[1], i] as const))('as an address the request chose: %s is %s', (_name, is, i) => {
    expect(reported('security.request-chooses-server-url').has(pathOf('host', i))).toBe(is);
  });
  it.each(SHELL.map((f, i) => [f[0], f[1], i] as const))('as a command the request writes: %s is %s', (_name, is, i) => {
    expect(reported('security.shell-command-from-input', 'critical').has(pathOf('shell', i))).toBe(is);
  });
  it.each(TIME.map((f, i) => [f[0], f[1], i] as const))('as a call without a timeout: %s is %s', (_name, is, i) => {
    expect(reported('reliability.http-call-without-timeout').has(pathOf('time', i))).toBe(is);
  });
});
