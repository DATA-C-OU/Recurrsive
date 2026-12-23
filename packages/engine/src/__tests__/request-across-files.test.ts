/**
 * Request data followed to where it does harm, inside a function and from
 * one to the next. What an expression carries is read once
 * (`extract/ts-carried.ts`): the same reading says what a handler writes
 * into its own query and what it hands to a function three files away. The
 * second part analyzes repositories written to disk, because a call is
 * followed as the call graph follows any.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';
import { extractTypeScript } from '../extract/typescript.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

const lines = (...text: string[]): string => `${text.join('\n')}\n`;

/** A handler with a body, and what the file around it declares. */
const handler = (body: string[]): string => lines(
  "import express from 'express';",
  "import { db } from './db.js';",
  'const app = express();',
  'const API = process.env.API_URL;',
  "const COLUMNS = { name: 'u.name', created: 'u.created_at' };",
  "const SORTS = ['name', 'created'];",
  "app.get('/users/:id', async (req, res) => {",
  ...body.map((l) => `  ${l}`),
  '});',
);
const sqlFromInput = (...body: string[]): boolean => extractTypeScript('src/app.ts', handler(body)).dangerous.some((d) => d.kind === 'sql_interpolation' && d.inputDerived);
const hostFromInput = (...body: string[]): boolean => extractTypeScript('src/app.ts', handler(body)).outbound.some((o) => o.targetFromInput === true);

describe('request input in the text of a query', () => {
  it('is seen when the query is kept in a variable before it is run', () => {
    expect(sqlFromInput('const sql = `select * from users order by ${req.query.sort}`;', 'res.json(await db.query(sql));')).toBe(true);
    expect(sqlFromInput("let sql = 'select * from users';", 'if (req.query.sort) sql += ` order by ${req.query.sort}`;', 'res.json(await db.query(sql));')).toBe(true);
  });

  it('is seen through what rewrites a text, and through a schema that only says it is one', () => {
    expect(sqlFromInput('const sort = String(req.query.sort).trim().toLowerCase();', 'res.json(await db.query(`select * from users order by ${sort}`));')).toBe(true);
    expect(sqlFromInput("const cols = req.body.columns.map((c) => `u.${c}`).join(', ');", 'res.json(await db.query(`select ${cols} from users`));')).toBe(true);
    expect(sqlFromInput('const { sort } = schema.parse(req.query);', 'res.json(await db.query(`select * from users order by ${sort}`));')).toBe(true);
    expect(sqlFromInput('res.json(await db.query(`update users set ${Object.keys(req.body).join()} where id = 1`));')).toBe(true);
  });

  it('is not what is looked up in the project\'s own table by it, a placeholder, a number or what it is escaped into', () => {
    expect(sqlFromInput('res.json(await db.query(`select * from users order by ${COLUMNS[req.query.sort]}`));')).toBe(false);
    expect(sqlFromInput('const n = [req.query.id].length;', 'res.json(await db.query(`select * from users where id = $${n}`, [req.query.id]));')).toBe(false);
    expect(sqlFromInput('res.json(await db.query(`select * from users limit ${req.query.limit * 1} offset ${Number(req.query.offset)}`));')).toBe(false);
    expect(sqlFromInput('res.json(await db.query(`select * from users order by ${client.escapeIdentifier(req.query.sort)}`));')).toBe(false);
  });

  it('is not a value found in a list of what is allowed, or matched whole by a pattern, from there on', () => {
    expect(sqlFromInput("const sort = SORTS.includes(req.query.sort) ? req.query.sort : 'name';", 'const { dir } = req.query;', "if (!['asc', 'desc'].includes(dir)) return res.status(400).end();", 'res.json(await db.query(`select * from users order by name ${dir}`));')).toBe(false);
    expect(sqlFromInput('const { sort } = req.query;', "if (!(sort in COLUMNS)) return res.status(400).end();", 'res.json(await db.query(`select * from users order by ${sort}`));')).toBe(false);
    expect(sqlFromInput('const { sort } = req.query;', 'if (!/^[a-z_]+$/.test(sort)) return res.status(400).end();', 'res.json(await db.query(`select * from users order by ${sort}`));')).toBe(false);
    // Found in what is refused, matched in part or by a pattern that lets anything through, it can still be anything
    for (const check of ["const BLOCKED = ['password']; if (BLOCKED.includes(sort))", 'if (!/^.+$/.test(sort))', 'if (!/^[^;]+$/.test(sort))']) {
      expect(sqlFromInput('const { sort } = req.query;', `${check} return res.status(400).end();`, 'res.json(await db.query(`select * from users order by ${sort}`));'), check).toBe(true);
    }
    expect(sqlFromInput('const { sort } = req.query;', 'if (!/[a-z]/.test(sort)) return res.status(400).end();', 'res.json(await db.query(`select * from users order by ${sort}`));')).toBe(true);
  });

  it('is still anything where the check does not hold: in the other branch, or after one that goes on', () => {
    const run = 'res.json(await db.query(`select * from users order by ${sort}`));';
    const asked = (...body: string[]) => sqlFromInput('const { sort, other } = req.query;', ...body);
    expect(asked(`if (SORTS.includes(sort)) { ${run} }`)).toBe(false);
    expect(asked(`if (SORTS.includes(sort)) log(sort); else ${run}`)).toBe(true);
    expect(asked('if (SORTS.includes(sort)) log(sort);', run)).toBe(true);
    expect(asked("if (!SORTS.includes(sort)) log('odd');", run)).toBe(true);
    expect(asked(`if (!sort || !SORTS.includes(sort)) { log('odd'); throw new Error('no such column'); }`, run)).toBe(false);
    expect(asked("if (other && !SORTS.includes(sort)) return;", run)).toBe(true);
    expect(asked(`if (other && SORTS.includes(sort)) { ${run} }`)).toBe(false);
    expect(asked(`if (other || SORTS.includes(sort)) { ${run} }`)).toBe(true);
    expect(asked('if (!SORTS.includes(sort)) notFound();', run)).toBe(false);
    expect(asked("res.json(await db.query(`select * from users order by ${SORTS.includes(sort) ? 'name' : sort}`));")).toBe(true);
    expect(asked('assert(SORTS.includes(sort));', run)).toBe(false);
    // A check inside a block says nothing past it
    expect(asked('if (other) { if (!SORTS.includes(sort)) return; log(sort); }', run)).toBe(true);
  });

  it('is told apart by the variable, not by how it is spelled, and by the property that is read', () => {
    expect(sqlFromInput('for (const sort of req.query.sorts) log(sort);', "const run = (sort) => db.query(`select * from users order by ${sort}`);", "res.json(await run('name'));")).toBe(false);
    expect(sqlFromInput("const options = { table: 'users', note: req.query.note };", 'res.json(await db.query(`select * from ${options.table}`));')).toBe(false);
    expect(sqlFromInput("const options = { table: req.query.table, note: 'x' };", 'res.json(await db.query(`select * from ${options.table}`));')).toBe(true);
    expect(sqlFromInput('let { sort } = req.query;', 'sort = COLUMNS[sort];', 'res.json(await db.query(`select * from users order by ${sort}`));')).toBe(false);
  });
});

describe('request input that decides where a server connects', () => {
  it('is what the address starts with, not what is written after an address of the project\'s own', () => {
    expect(hostFromInput('await fetch(req.query.url);')).toBe(true);
    expect(hostFromInput('await fetch(`https://${req.query.host}/status`);')).toBe(true);
    expect(hostFromInput("const target = new URL('/status', req.query.url);", 'await fetch(target);')).toBe(true);
    expect(hostFromInput('await fetch(`${API}/users/${req.params.id}`);')).toBe(false);
    expect(hostFromInput("await fetch(API + '/users?q=' + encodeURIComponent(req.query.q));")).toBe(false);
    expect(hostFromInput('const url = new URL(`/users/${req.params.id}`, API);', 'url.searchParams.set("q", req.query.q);', 'await fetch(url);')).toBe(false);
  });

  it('is still a host the request chose when only its characters were checked, and is not when it was found in a list', () => {
    expect(hostFromInput('const { host } = req.query;', 'if (!/^[a-z0-9.-]+$/.test(host)) return res.status(400).end();', 'await fetch(`https://${host}/status`);')).toBe(true);
    expect(hostFromInput('const { host } = req.query;', 'if (!REGIONS.includes(host)) return res.status(400).end();', 'await fetch(`https://${host}/status`);')).toBe(false);
  });

  it('is not an address found to start with the project\'s own, host and all', () => {
    const asked = (check: string) => hostFromInput('const { next } = req.query;', `if (!${check}) return res.status(400).end();`, 'await fetch(next);');
    for (const check of ['next.startsWith(`${API}/`)', "next.startsWith(API + '/v1/')", "next.startsWith('https://api.example.com/')", 'next.startsWith(API)', '/^https:\\/\\/([a-z]+\\.)?example\\.com\\//.test(next)', '/^https:\\/\\/example\\.com\\/.*\\.json$/.test(next)']) expect(asked(check), check).toBe(false);
    // A scheme, a host another one can start with, a path, an address the request gave itself, a pattern any host fits
    for (const check of ["next.startsWith('https://')", "next.startsWith('https://api.example.com')", "next.startsWith('/')", 'next.startsWith(`${req.query.base}/`)', '/^https:\\/\\/[\\w.-]+\\//.test(next)', '/^https:\\/\\/.*example\\.com\\//.test(next)']) expect(asked(check), check).toBe(true);
  });

  it('is not the server\'s own address, which every request carries, and is what that address\'s query says', () => {
    expect(hostFromInput("await fetch(new URL('/font.woff', request.url));")).toBe(false);
    expect(hostFromInput("await fetch(new URL(request.url).searchParams.get('image'));")).toBe(true);
    expect(hostFromInput('const { searchParams } = new URL(request.url);', "await fetch(searchParams.get('image'));")).toBe(true);
  });

  it('is read from the request the code answers, not from one it makes', () => {
    expect(extractTypeScript('src/a.ts', lines('export async function relay() {', '  const request = await fetch("https://api.example.com/next");', '  const { url } = await request.json();', '  return fetch(url);', '}')).outbound.map((o) => o.targetFromInput)).toEqual([undefined, undefined]);
  });

  it('says nothing of the time of a call that hands on whatever it is given', () => {
    expect(extractTypeScript('src/a.ts', 'export const get = (...args) => globalThis.fetch(...args);').outbound.map((o) => o.timeout)).toEqual(['unknown']);
  });

  it('is told of the clients a project may use, by the package they come from', () => {
    const from = (line: string, call: string) => extractTypeScript('src/a.ts', lines(line, `export const handler = async (req, res) => { ${call} };`)).outbound.map((o) => [o.api, o.targetFromInput ?? false, o.timeout]);
    expect(from("const needle = require('needle');", 'needle.get(req.query.url, done);')).toEqual([['needle', true, 'unknown']]);
    expect(from("import got from 'got';", 'await got(req.body.url);')).toEqual([['got', true, 'unknown']]);
    expect(from("import { request } from 'undici';", 'await request(`https://api.example.com/${req.params.id}`);')).toEqual([['undici', false, 'unknown']]);
    expect(from("import http from 'node:http';", 'http.request({ hostname: req.query.host, path: "/" });')).toEqual([['http', true, 'unknown']]);
    expect(from("import { get } from './store.js';", 'await get(req.query.url);')).toEqual([]);
  });

});

describe('a command', () => {
  const commands = (...source: string[]) => extractTypeScript('src/a.ts', lines(...source)).dangerous.filter((d) => d.kind.startsWith('child_process')).map((d) => [d.kind.replace('child_process_', ''), d.dynamic, d.inputDerived]);

  it('is child_process\'s however the file binds it', () => {
    const body = '(req.body.cmd);';
    for (const [bound, call] of [
      ["import { exec as run } from 'node:child_process';", 'run'], ["const exec = require('child_process').exec;", 'exec'], ["const { exec } = require('child_process');", 'exec'],
      ["import cp from 'child_process';", 'cp.exec'], ["import { exec } from 'child_process'; import { promisify } from 'util'; const execAsync = promisify(exec);", 'execAsync'],
    ]) expect(commands(bound!, `export const handler = (req) => ${call}${body}`), bound).toEqual([['exec', true, true]]);
    expect(commands("import { exec } from './runner.js';", `export const handler = (req) => exec${body}`)).toEqual([]);
  });

  it('is not built dynamically when all of it is the program\'s own', () => {
    expect(commands("import { exec } from 'child_process';", 'export function diff(all: boolean) {', "  let command = 'git diff';", "  if (all) command = `${command} HEAD`;", '  exec(command);', '}')).toEqual([['exec', false, false]]);
    expect(commands("import { execSync } from 'child_process';", "const dir = path.join(__dirname, '..', 'certs');", 'execSync(`mkcert -cert-file ${dir}/public.cert`);')).toEqual([['exec', false, false]]);
    expect(commands("import { execSync } from 'child_process';", 'const first = (command: string) => execSync(command);', "export const versions = () => [first('node --version'), first('git --version')];")).toEqual([['exec', false, false]]);
    // One caller hands it something else, or anyone may call it
    expect(commands("import { execSync } from 'child_process';", 'const first = (command: string) => execSync(command);', "export const versions = (tool: string) => [first('node --version'), first(`${tool} --version`)];")).toEqual([['exec', true, false]]);
    expect(commands("import { execSync } from 'child_process';", 'export const first = (command: string) => execSync(command);')).toEqual([['exec', true, false]]);
  });

  it('is a program the request names, or what it writes into a shell, and not the arguments of a program of the project\'s own', () => {
    const spawned = (call: string) => commands("import { spawn, execFile } from 'child_process';", `export const handler = (req) => { ${call} };`);
    expect(spawned("const [program, ...rest] = req.query.command.split(' '); spawn(program, rest);")).toEqual([['spawn', true, true]]);
    expect(spawned("spawn('sh', ['-c', `convert ${req.query.name}`]);")).toEqual([['spawn', false, true]]);
    expect(spawned("spawn('convert', [req.query.name], { shell: true });")).toEqual([['spawn', false, true]]);
    expect(spawned("execFile('/usr/bin/ping', ['-c', '3', req.query.host]);")).toEqual([]);
  });
});

describe('a value inside an object or a list', () => {
  it('is where it was put, and nowhere else', () => {
    const query = (...body: string[]): boolean => sqlFromInput(...body);
    expect(query("const options = { filter: { name: req.query.name, order: 'id' } };", 'await db.query(`select * from users order by ${options.filter.order}`);')).toBe(false);
    expect(query("const options = { filter: { name: 'x', order: req.query.order } };", 'await db.query(`select * from users order by ${options.filter.order}`);')).toBe(true);
    expect(query("const parts = [{ column: 'name', value: req.query.name }];", "const where = parts.map((p, i) => `${p.column} = $${i + 1}`).join(' and ');", 'await db.query(`select * from users where ${where}`, parts.map((p) => p.value));')).toBe(false);
    expect(query("const parts = [{ column: req.query.column, value: 'x' }];", "const where = parts.map((p, i) => `${p.column} = $${i + 1}`).join(' and ');", 'await db.query(`select * from users where ${where}`);')).toBe(true);
    expect(query("const options = { ...req.query, order: 'name' };", 'await db.query(`select * from users order by ${options.order}`);')).toBe(false);
    expect(query('const { page, ...rest } = req.query;', 'await db.query(`select * from users order by ${rest.order}`);')).toBe(true);
    // Each at its position in a list written out, wherever a loop, a pattern or a helper takes it from
    const range = (column: string) => query('const where = [];', `for (const [column, op, at] of [${column}]) where.push(\`\${column} \${op} $\${where.length + 1}\`);`, "await db.query(`select * from users where ${where.join(' and ')}`);");
    expect(range("['created_at', '>=', req.query.from], ['created_at', '<', req.query.to]")).toBe(false);
    expect(range("['created_at', '>=', req.query.from], [req.query.column, '<', 1]")).toBe(true);
    expect(query('const [table, ...values] = ["users", req.query.a, req.query.b];', 'await db.query(`select * from ${table}`);')).toBe(false);
    expect(query('const [table, ...values] = ["users", req.query.a, req.query.b];', "await db.query(`select * from users where id in (${values.join(', ')})`);")).toBe(true);
    expect(query('const [user, table] = await Promise.all([find(req.query.id), "users"]);', 'await db.query(`select * from ${table}`);')).toBe(false);
    expect(query("const pair = ['name', req.query.dir];", 'await db.query(`select * from users order by ${pair[0]}`);')).toBe(false);
    expect(query("const pair = ['name', req.query.dir].reverse();", 'await db.query(`select * from users order by ${pair[0]}`);')).toBe(true);
    expect(query('const sets = [];', 'for (const [column, value] of Object.entries(req.body)) sets.push(`${column} = $1`);', "await db.query(`update users set ${sets.join(', ')} where id = 1`);")).toBe(true);
  });
});

interface Reported { rule: string; severity: string; file: string; message: string }

/** What the three rules that follow request data report on a repository. */
async function analyzed(files: Record<string, string>): Promise<Reported[]> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-across-'));
  roots.push(root);
  const all = { 'package.json': '{ "name": "orders", "dependencies": { "express": "^5.0.0", "pg": "^8.0.0" } }', ...files };
  for (const [path, content] of Object.entries(all)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const run = await analyzeProject(root, { gitHistory: false });
  return run.findings.flatMap((f) => {
    const rule = String(f.metadata?.['rule_id']);
    return /sql-built|request-chooses|shell-command/.test(rule) ? (f.locations ?? []).map((l) => ({ rule: rule.replace('security.', ''), severity: f.severity, file: l.file, message: f.description })) : [];
  });
}

describe('request data handed from one function to another', () => {
  const route = (...body: string[]): string => lines(
    "import express from 'express';",
    "import { search, list, count } from './orders.js';",
    "import { preview, avatar, page } from './remote.js';",
    'const app = express();',
    "app.get('/orders', async (req, res) => {",
    ...body.map((l) => `  ${l}`),
    '});',
    'export default app;',
  );
  const orders = lines(
    "import { run } from './store.js';",
    'export const search = (q: { sort: string; direction: string; limit: number }) => run(`select * from orders`, q.sort, q.limit);',
    "export const list = (options: { sort: string; note: string }) => run(`select * from orders`, 'name', 10, options.note);",
    'export function count(filter: string) { return run(`select count(*) from orders`, filter.length, 1); }',
  );
  const store = lines(
    "import { Pool } from 'pg';",
    'const pool = new Pool();',
    'export async function run(base: string, sort: string, limit: number, note?: string) {',
    '  const text = `${base} order by ${sort} limit ${limit}`;',
    '  const sql = `select * from (${base}) o order by ${sort} limit ${limit}`;',
    '  return pool.query(sql);',
    '}',
  );

  it('is followed to the query it is written into, two files on, and the finding says how it gets there', async () => {
    const found = await analyzed({ 'src/app.ts': route('res.json(await search(req.query));'), 'src/orders.ts': orders, 'src/store.ts': store });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ rule: 'sql-built-from-input', file: 'src/store.ts' });
    expect(found[0]!.message).toContain('Request data gets there from GET /orders: search() → run().');
  });

  it('is not in the query when another property is handed on, or only its length', async () => {
    expect(await analyzed({ 'src/app.ts': route("res.json(await list({ sort: 'name', note: req.query.note }));", 'res.json(await count(req.query.filter));'), 'src/orders.ts': orders, 'src/store.ts': store })).toEqual([]);
  });

  const remote = lines(
    "import { assertPublicUrl } from './guard.js';",
    "const BASE = 'https://images.example.com';",
    'const join = (base: string, path: string) => `${base}/${path}`;',
    'export async function preview(link: string) { return load({ url: link, timeout: 1000 }); }',
    'async function load(options: { url: string; timeout: number }) { return fetch(options.url, { signal: AbortSignal.timeout(options.timeout) }); }',
    'export const avatar = (id: string) => fetch(join(BASE, id));',
    'export async function page(link: string) { await assertPublicUrl(link); return fetch(link); }',
  );

  it('is followed to the address a server connects to, through an object, and not past a check of its host or behind an address of the project\'s own', async () => {
    const found = await analyzed({ 'src/app.ts': route('await preview(String(req.query.link));', 'await avatar(req.params.id);', 'await page(req.query.link);'), 'src/remote.ts': remote });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ rule: 'request-chooses-server-url', file: 'src/remote.ts' });
    expect(found[0]!.message).toContain('1 server-side request in src/remote.ts');
    expect(found[0]!.message).toContain('Request data gets there from GET /orders: preview() → load().');
  });

  it('is not past a check that it starts with an address the function has from elsewhere', async () => {
    const pages = (check: string): string => lines(
      'const api = (ctx: Context) => `${ctx.config.API}/v1`;',
      'export async function preview(ctx: Context, query: { next?: string; base?: string }) {',
      '  const base = api(ctx);',
      '  let url = `${base}/items`;',
      `  if (query.next) { if (!${check}) throw new Error('not one of these'); url = query.next; }`,
      '  return ask(ctx, url);',
      '}',
      'const ask = (ctx: Context, url: string) => fetch(url, { signal: AbortSignal.timeout(1000) });',
      'export const avatar = preview;',
      'export const page = preview;',
    );
    const app = route('await preview(context, req.query);');
    expect(await analyzed({ 'src/app.ts': app, 'src/remote.ts': pages('query.next.startsWith(`${base}/`)') })).toEqual([]);
    expect(await analyzed({ 'src/app.ts': app, 'src/remote.ts': pages('query.next.startsWith(`${query.base}/`)') })).toHaveLength(1);
    expect(await analyzed({ 'src/app.ts': app, 'src/remote.ts': pages("query.next.startsWith('https://')") })).toHaveLength(1);
  });

  it('comes back from a function that gives back what it was handed, and not from one nobody can read', async () => {
    const query = lines(
      "import { Pool } from 'pg';",
      "import { mystery } from 'some-library';",
      'const pool = new Pool();',
      'const ordered = (by: string) => `order by ${by}`;',
      'export const written = (by: string) => pool.query(`select * from orders ${ordered(by)}`);',
      'export const unknown = (by: string) => pool.query(`select * from orders ${mystery(by)}`);',
    );
    const app = (call: string): string => lines("import express from 'express';", "import { written, unknown } from './query.js';", 'const app = express();', `app.get('/orders', async (req, res) => { res.json(await ${call}(req.query.by)); });`, 'export default app;');
    expect(await analyzed({ 'src/app.ts': app('written'), 'src/query.ts': query })).toHaveLength(1);
    expect(await analyzed({ 'src/app.ts': app('unknown'), 'src/query.ts': query })).toEqual([]);
  });

  it('is in a query its function does not run itself: said where the text is written, and where the request sends the whole of it', async () => {
    const query = lines("import { Pool } from 'pg';", 'const pool = new Pool();', 'export const rows = (text: string, values?: unknown[]) => one(text, values);', 'const one = (text: string, values?: unknown[]) => pool.query(text, values);');
    const app = (body: string): string => lines("import express from 'express';", "import { rows } from './query.js';", 'const app = express();', `app.get('/orders', async (req, res) => { ${body} });`, 'export default app;');
    const written = await analyzed({ 'src/app.ts': app('res.json(await rows(`select * from orders order by ${req.query.sort}`));'), 'src/query.ts': query });
    expect(written.map((f) => f.file)).toEqual(['src/app.ts']);
    const sent = await analyzed({ 'src/app.ts': app('res.json(await rows(req.query.sql));'), 'src/query.ts': query });
    expect(sent.map((f) => f.file)).toEqual(['src/query.ts']);
    expect(await analyzed({ 'src/app.ts': app("res.json(await rows('select * from orders where id = $1', [req.query.id]));"), 'src/query.ts': query })).toEqual([]);
  });

  it('is the request\'s only in code a request runs', async () => {
    const model = lines(
      "import { execSync } from 'node:child_process';",
      'const run = (options: { shell: string }) => execSync(`${options.shell} --version`);',
      '// what a program asks of a model, and no request of a server',
      'export const ask = (request) => run({ shell: request.params.shell });',
    );
    const app = lines("import express from 'express';", 'const app = express();', "app.get('/health', (req, res) => { res.json({ ok: true }); });", 'export default app;');
    expect((await analyzed({ 'src/app.ts': app, 'src/model.ts': model })).map((f) => f.severity)).toEqual(['high']);
  });

  it('is what a NestJS handler is handed as its body, and makes a shell command critical', async () => {
    const controller = lines(
      "import { Body, Controller, Param, Post } from '@nestjs/common';",
      "import { ConvertService } from './convert.service.js';",
      "@Controller('files')",
      'export class FilesController {',
      '  constructor(private readonly convert: ConvertService) {}',
      "  @Post(':id/convert')",
      '  run(@Param("id") id: string, @Body() body: ConvertDto) { return this.convert.convert(body.name, 3); }',
      '}',
    );
    const service = lines(
      "import { exec } from 'node:child_process';",
      'export class ConvertService {',
      '  convert(name: string, quality: number) { exec(`convert ${name} -quality ${quality} out.png`); }',
      '}',
    );
    const found = await analyzed({ 'package.json': '{ "name": "files", "dependencies": { "@nestjs/common": "^11.0.0" } }', 'src/files.controller.ts': controller, 'src/convert.service.ts': service });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ rule: 'shell-command-from-input', severity: 'critical', file: 'src/convert.service.ts' });
    expect(found[0]!.message).toContain('Request data gets there from POST /files/:id/convert: this.convert.convert().');
  });

  it('ends where functions hand it round in a circle', async () => {
    const circle = lines(
      "import { Pool } from 'pg';",
      'const pool = new Pool();',
      'export function first(by: string, n: number): unknown { return n > 0 ? second(`${by} `, n) : pool.query(`select * from orders order by ${by}`); }',
      'function second(by: string, n: number): unknown { return first(by, n - 1); }',
    );
    const app = lines("import express from 'express';", "import { first } from './circle.js';", 'const app = express();', "app.get('/orders', async (req, res) => { res.json(await first(req.query.by, 3)); });", 'export default app;');
    expect(await analyzed({ 'src/app.ts': app, 'src/circle.ts': circle })).toHaveLength(1);
    // and where each time round puts it one object deeper
    const deeper = lines("import { Pool } from 'pg';", 'const pool = new Pool();', 'export function first(by: unknown, n: number): unknown { return n > 0 ? first({ by }, n - 1) : pool.query(`select * from orders order by ${by}`); }');
    expect(await analyzed({ 'src/app.ts': app, 'src/circle.ts': deeper })).toHaveLength(1);
  });

  it('costs no more where many functions call one another in circles', async () => {
    const app = lines("import express from 'express';", "import { orders } from './circles.js';", 'const app = express();', "app.get('/orders', async (req, res) => { res.json(await orders({ k0: req.query.by })); });", 'export default app;');
    const reported = (...circles: string[]) => analyzed({ 'src/app.ts': app, 'src/circles.ts': lines("import { Pool } from 'pg';", 'const pool = new Pool();', ...circles) });
    // Sixty, each giving back what three others give: followed one by one, the ways through them are past counting
    const ring = ['export const orders = (o: { k0: string }) => pool.query(`select * from orders order by ${f0(o.k0)}`);', ...Array.from({ length: 60 }, (_, i) => `function f${i}(x: string): string { return f${(i + 1) % 60}(x) + f${(i + 7) % 60}(x) + f${(3 * i + 1) % 60}(x); }`)];
    expect(await reported(...ring)).toHaveLength(0);
    // and the same with one of them giving back what it is handed
    expect(await reported(...ring.map((f) => (f.startsWith('function f7(') ? 'function f7(x: string): string { return x; }' : f)))).toHaveLength(1);
    // Forty places where one puts what it is handed under another name and hands it to itself
    const wraps = Array.from({ length: 40 }, (_, i) => `  if (n === ${i}) return orders({ k${i}: o }, n - 1);`);
    expect(await reported('export function orders(o: any, n = 40): unknown {', ...wraps, '  return pool.query(`select * from orders order by ${o.k0}`);', '}')).toHaveLength(1);
  }, 20_000);

  it('is followed into a fetch of the project\'s own, whose calls wait without end unless it sets a time', async () => {
    const user = lines("import fetch from './fetch.js';", 'export const preview = (link: string) => fetch(link);', 'export const avatar = preview;', 'export const page = preview;');
    const own = (body: string): string => lines(`export default async function fetch(url: string, init?: RequestInit) { ${body} }`);
    const app = route('await preview(req.query.link);');
    const checked = own('await refusePrivateAddress(url); return globalThis.fetch(url, init);');
    expect(await analyzed({ 'src/app.ts': app, 'src/remote.ts': user, 'src/fetch.ts': checked })).toEqual([]);
    const open = await analyzed({ 'src/app.ts': app, 'src/remote.ts': user, 'src/fetch.ts': own('return globalThis.fetch(url, init);') });
    expect(open.map((f) => f.file)).toEqual(['src/fetch.ts']);

    const timed = async (body: string): Promise<string[]> => {
      const root = await mkdtemp(join(tmpdir(), 'recurrsive-own-fetch-'));
      roots.push(root);
      await mkdir(join(root, 'src'));
      await writeFile(join(root, 'package.json'), '{ "name": "orders", "dependencies": { "express": "^5.0.0" } }');
      await writeFile(join(root, 'src/remote.ts'), user);
      await writeFile(join(root, 'src/fetch.ts'), own(body));
      const run = await analyzeProject(root, { gitHistory: false });
      return run.findings.filter((f) => f.metadata?.['rule_id'] === 'reliability.http-call-without-timeout').flatMap((f) => (f.locations ?? []).map((l) => l.file));
    };
    expect(await timed('return globalThis.fetch(url, init);')).toEqual(['src/remote.ts']);
    expect(await timed('return globalThis.fetch(url, { ...init, signal: AbortSignal.timeout(5000) });')).toEqual([]);
  });
});
