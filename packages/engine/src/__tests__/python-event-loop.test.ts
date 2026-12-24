/**
 * What holds an event loop in Python: a synchronous wait, request, query or
 * process that an async handler reaches, through the functions it calls.
 * What a thread runs instead, or what runs once, holds nobody up.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

const text = (...lines: string[]): string => `${lines.join('\n')}\n`;

/** What the rule says of a service, by the lines it names (`services.py:4`) and its words. */
async function held(files: Record<string, string>, requirements: string | null = 'fastapi==0.115.0\n'): Promise<{ at: string[]; says: string }> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-event-loop-'));
  roots.push(root);
  for (const [path, content] of Object.entries({ ...(requirements === null ? {} : { 'requirements.txt': requirements }), ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const run = await analyzeProject(root, { gitHistory: false });
  const findings = run.findings.filter((f) => f.metadata?.['rule_id'] === 'performance.blocking-work');
  return { at: findings.flatMap((f) => f.locations.map((l) => `${l.file}:${l.start_line}`)).sort(), says: findings.map((f) => f.description).join('\n') };
}

/** One module with an async route whose body is given, after the module's own lines. */
const app = (module: readonly string[], ...body: string[]): string => text(
  'from fastapi import FastAPI', ...module, 'app = FastAPI()', '@app.get("/report")', 'async def report(name: str):', ...body.map((l) => `    ${l}`),
);
/** Whether such a route is said to hold the loop. */
const holds = async (module: readonly string[], ...body: string[]): Promise<boolean> => (await held({ 'main.py': app(module, ...body) })).at.length > 0;

describe('what holds the loop of an async handler', () => {
  it('is found in another file, through the functions that lead there', async () => {
    const said = await held({
      'main.py': text(
        'from fastapi import FastAPI, Depends', 'from sqlalchemy.orm import Session', 'from .reports import Reports, load', 'from .db import get_db', 'app = FastAPI()',
        '@app.get("/rates")', 'async def rates():', '    return Reports().rates()',
        '@app.get("/users")', 'async def users(db: Session = Depends(get_db)):', '    return load(db)',
      ),
      'reports.py': text(
        'import requests', 'from sqlalchemy.orm import Session', 'class Reports:',
        '    def rates(self):', '        return self._fetch("https://rates.example.com")',
        '    def _fetch(self, url):', '        return requests.get(url, timeout=5).json()',
        'def load(db: Session):', '    return db.query(User).all()',
      ),
      'db.py': text('def get_db():', '    yield None'),
    });
    expect(said.at).toEqual(['reports.py:7', 'reports.py:9']);
    expect(said.says).toContain('GET /rates reaches it: GET /rates → Reports.rates() → _fetch() → requests.get().');
  });

  it('is a wait, a request, a process, a query, a model asked or a password hashed', async () => {
    expect(await holds(['import time'], 'time.sleep(2)')).toBe(true);
    expect(await holds(['from time import sleep as pause'], 'pause(2)')).toBe(true);
    expect(await holds(['import httpx'], 'return httpx.get("https://rates.example.com").json()')).toBe(true);
    expect(await holds(['import httpx'], 'with httpx.Client() as client:', '    return client.get("https://rates.example.com").json()')).toBe(true);
    expect(await holds(['import subprocess'], 'return subprocess.run(["git", "log"], capture_output=True).stdout')).toBe(true);
    expect(await holds(['from sqlalchemy.orm import Session'], 'with Session(engine) as session:', '    return session.scalars(select(User)).all()')).toBe(true);
    expect(await holds(['from openai import OpenAI', 'client = OpenAI()'], 'return client.chat.completions.create(model="m", messages=[])')).toBe(true);
    expect(await holds(['import bcrypt'], 'return bcrypt.checkpw(name.encode(), known)')).toBe(true);
    expect(await holds([], 'with open("report.csv") as f:', '    return f.read()')).toBe(true);
  });

  it('is found in what runs around every request, and on a connection kept open', async () => {
    const said = await held({
      'main.py': text(
        'import time, requests', 'from fastapi import FastAPI, WebSocket', 'from starlette.middleware.base import BaseHTTPMiddleware', 'app = FastAPI()',
        '@app.middleware("http")', 'async def limit(request, call_next):', '    time.sleep(1)', '    return await call_next(request)',
        '@app.websocket("/ws")', 'async def live(ws: WebSocket):', '    beat()',
        'def beat():', '    requests.post("https://beat.example.com")',
        'class Audit(BaseHTTPMiddleware):', '    async def dispatch(self, request, call_next):', '        note()', '        return await call_next(request)',
        'def note():', '    requests.post("https://audit.example.com")',
        'class Trace:', '    async def __call__(self, scope, receive, send):', '        trace()',
        'def trace():', '    requests.post("https://trace.example.com")',
      ),
    });
    expect(said.at).toEqual(['main.py:13', 'main.py:19', 'main.py:24', 'main.py:7']);
  });

  it('is found from a handler no route is read for, told by the request it is handed or asks for', async () => {
    const files = (...handler: string[]): Record<string, string> => ({ 'main.py': text('import requests', ...handler, 'def fetch():', '    return requests.get("https://rates.example.com")') });
    const asked = async (...handler: string[]): Promise<number> => (await held(files(...handler), 'aiohttp\ntornado\n')).at.length;
    expect(await asked('from aiohttp import web', 'async def rates(request: web.Request):', '    return fetch()')).toBe(1);
    expect(await asked('from tornado.web import RequestHandler', 'class Rates(RequestHandler):', '    async def get(self):', '        day = self.get_query_argument("day")', '        self.write(fetch()[day])')).toBe(1);
    // A request the program makes is none it answers
    expect(await asked('from urllib.request import Request', 'async def rates(request: Request):', '    return fetch()')).toBe(0);
    expect(await asked('async def rates(request):', '    return fetch()')).toBe(0);
  });

  it('is found where an async function is handed over: it runs on the same loop', async () => {
    const said = await held({
      'main.py': text(
        'import time', 'from fastapi import FastAPI, BackgroundTasks', 'app = FastAPI()',
        '@app.post("/mail")', 'async def mail(tasks: BackgroundTasks):', '    tasks.add_task(deliver)', '    tasks.add_task(archive)',
        'async def deliver():', '    retry()', 'def retry():', '    time.sleep(3)',
        'def archive():', '    store()', 'def store():', '    time.sleep(3)',
      ),
    });
    // `archive` is not async: the framework gives it a thread
    expect(said.at).toEqual(['main.py:11']);
  });

  it('is said of an async function nothing known leads to for what it waits for itself, not for one file', async () => {
    const said = await held({
      'worker.py': text(
        'import time', 'async def poll():', '    time.sleep(5)', '    settle()', '    with open("state.json") as f:', '        return f.read()',
        'def settle():', '    time.sleep(1)',
      ),
    });
    expect(said.at).toEqual(['worker.py:3']);
    expect(said.says).toContain('poll() is asynchronous: everything else on its event loop waits too.');
  });
});

describe('a call is followed to the class of what it is called on', () => {
  const stores = text(
    'import requests, sqlite3', 'class Prices:', '    def lookup(self):', '        return requests.get("https://prices.example.com", timeout=5).json()',
    'class Cache:', '    def lookup(self):', '        return {}', 'class Shop:', '    prices: Prices', '    def catalog(self) -> Prices:', '        return self.prices',
    'prices = Prices()', 'cache = Cache()', 'shop = Shop()', '_later = None',
    'def get_prices():', '    global _later', '    if _later is None:', '        _later = Prices()', '    return _later',
    'def get_cache() -> "Cache":', '    return cache',
  );
  /** Whether a route that calls this holds the loop, with the two classes' `lookup` in the project. */
  const leads = async (imports: string, call: string): Promise<boolean> => {
    const { at } = await held({ 'main.py': text('from fastapi import FastAPI', imports, 'app = FastAPI()', '@app.get("/prices")', 'async def show():', `    return ${call}`), 'app/__init__.py': 'from app.stores import prices as shared\n', 'app/stores.py': stores });
    expect(at.filter((l) => l !== 'app/stores.py:4')).toEqual([]);
    return at.length > 0;
  };

  it('kept under a name of the module it is imported from', async () => {
    expect(await leads('from app.stores import prices', 'prices.lookup()')).toBe(true);
    expect(await leads('from app.stores import cache', 'cache.lookup()')).toBe(false);
    expect(await leads('from app import stores', 'stores.prices.lookup()')).toBe(true);
    expect(await leads('from app import shared', 'shared.lookup()')).toBe(true);
  });

  it('given by a function, by its annotation or by what it returns, or held in a field', async () => {
    expect(await leads('from app.stores import get_prices', 'get_prices().lookup()')).toBe(true);
    expect(await leads('from app.stores import get_cache', 'get_cache().lookup()')).toBe(false);
    expect(await leads('from app.stores import shop', 'shop.prices.lookup()')).toBe(true);
    expect(await leads('from app.stores import shop', 'shop.catalog().lookup()')).toBe(true);
  });

  it('and ends, and soon, where names and functions give each other round in circles', async () => {
    const n = 3000;
    const circle = text(...Array.from({ length: n }, (_, i) => `def make${i}() -> "thing":\n    return thing\nthing = make${i}()`), 'one = two', 'two = one');
    const { at } = await held({ 'main.py': text('import time', 'from fastapi import FastAPI', 'from things import thing, one', 'app = FastAPI()', '@app.get("/x")', 'async def x():', '    time.sleep(1)', '    return thing.lookup(), one.lookup()'), 'things.py': circle });
    expect(at).toEqual(['main.py:7']);
  }, 10_000);

  it('and not by its name alone: nothing says what is asked', async () => {
    expect(await leads('from elsewhere import thing', 'thing.lookup()')).toBe(false);
    expect(await leads('import app', 'app.state.current.lookup()')).toBe(false);
  });
});

describe('what holds nobody up', () => {
  it('is what a thread runs: a plain handler, and a function handed to one', async () => {
    const requests = ['import asyncio, requests', 'from fastapi.concurrency import run_in_threadpool', 'def fetch(url):', '    return requests.get(url, timeout=5).json()'];
    const plain = text('import requests', 'from fastapi import FastAPI', 'app = FastAPI()', '@app.get("/rates")', 'def rates():', '    return requests.get("https://rates.example.com", timeout=5).json()');
    expect((await held({ 'main.py': plain })).at).toEqual([]);
    expect(await holds(requests, 'return await asyncio.to_thread(fetch, "https://rates.example.com")')).toBe(false);
    expect(await holds(requests, 'return await run_in_threadpool(fetch, "https://rates.example.com")')).toBe(false);
    expect(await holds(requests, 'return await run_in_threadpool(lambda: requests.get("https://rates.example.com", timeout=5))')).toBe(false);
    expect(await holds(requests, 'loop = asyncio.get_running_loop()', 'return await loop.run_in_executor(None, fetch, "https://rates.example.com")')).toBe(false);
    expect(await holds(requests, 'return fetch("https://rates.example.com")')).toBe(true);
  });

  it('is what gives the thread back: the asynchronous interface of the same packages', async () => {
    expect(await holds(['import asyncio'], 'await asyncio.sleep(2)')).toBe(false);
    expect(await holds(['import httpx'], 'async with httpx.AsyncClient() as client:', '    return (await client.get("https://rates.example.com")).json()')).toBe(false);
    expect(await holds(['from sqlalchemy.ext.asyncio import AsyncSession'], 'async with AsyncSession(engine) as session:', '    return (await session.execute(select(User))).all()')).toBe(false);
    expect(await holds(['from openai import AsyncOpenAI', 'client = AsyncOpenAI()'], 'return await client.chat.completions.create(model="m", messages=[])')).toBe(false);
    expect(await holds(['import os'], 'return os.path.exists("report.csv")')).toBe(false);
    // One name for both kinds of engine: how it is used says which it is there
    const either = ['import asyncio', 'from sqlalchemy import Engine', 'engine: Engine = make()'];
    expect(await holds(either, 'with engine.begin() as connection:', '    connection.run()')).toBe(true);
    expect(await holds(either, 'async with engine.begin() as connection:', '    await connection.run()')).toBe(false);
    expect(await holds(either, 'await asyncio.gather(engine.begin(), engine.connect())')).toBe(false);
  });

  it('is what is done once: kept for the next caller, or made at first use', async () => {
    expect(await holds(['import requests', 'from functools import lru_cache', '@lru_cache(maxsize=1)', 'def keys():', '    return requests.get("https://keys.example.com", timeout=5).json()'], 'return keys()')).toBe(false);
    expect(await holds(['import requests', '_keys = None', 'def keys():', '    global _keys', '    if _keys is None:', '        _keys = requests.get("https://keys.example.com", timeout=5).json()', '    return _keys'], 'return keys()')).toBe(false);
  });

  it('is what is called once, at first use', async () => {
    const said = await held({
      'main.py': text('import requests', 'class App:', '    app = None', '    async def __call__(self, scope, receive, send):', '        if self.app is None:', '            self.app = self.build()', '        self.note()',
        '    def build(self):', '        return requests.get("https://settings.example.com", timeout=5).json()', '    def note(self):', '        requests.post("https://note.example.com", timeout=5)'),
    });
    expect(said.at).toEqual(['main.py:11']);
  });

  it('is a command or a benchmark kept beside the server: no module that answers requests loads it', async () => {
    const files = (loads: string): Record<string, string> => ({
      'main.py': text('from fastapi import FastAPI', loads, 'app = FastAPI()', '@app.get("/health")', 'async def health():', '    return "ok"'),
      'bench.py': text('import time', 'async def run():', '    time.sleep(5)'),
    });
    expect((await held(files('import json'))).at).toEqual([]);
    expect((await held({ ...files('import json'), 'tests/test_bench.py': text('from fastapi import FastAPI', 'import bench', 'app = FastAPI()', '@app.get("/x")', 'async def x():', '    return "ok"') })).at).toEqual([]);
    expect((await held(files('import json'), null)).at).toEqual([]);
    expect((await held(files('import bench'))).at).toEqual(['bench.py:3']);
  });

  it('is the async view of a framework that gives each request a thread and a loop of its own', async () => {
    const flask = text('import requests', 'from flask import Flask', 'app = Flask(__name__)', '@app.route("/rates")', 'async def rates():', '    return fetch()', 'def fetch():', '    return requests.get("https://rates.example.com", timeout=5).json()');
    expect((await held({ 'app.py': flask }, 'flask[async]==3.1.0\n')).at).toEqual([]);
  });
});
