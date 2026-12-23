/**
 * Request data handed to a function of the project is in the query only if
 * what the function returns carries it. Found on a project whose handler
 * hands the request's filter to a helper that writes `column = $n` for each
 * condition and keeps the values beside them: the query was reported as
 * built from request input, though none of it was in the text. Repositories
 * on disk, analyzed whole, because the call is followed as the call graph
 * follows any.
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

/** The files reported as building SQL from request input. */
async function reported(files: Record<string, string>): Promise<string[]> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-text-through-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const run = await analyzeProject(root, { gitHistory: false });
  return run.findings.filter((f) => f.metadata?.['rule_id'] === 'security.sql-built-from-input')
    .flatMap((f) => (f.locations ?? []).map((l) => l.file)).sort();
}

describe('what a function returns that carries nothing it was handed', () => {
  const ownText = (...source: string[]): Record<string, string[]> =>
    Object.fromEntries(extractTypeScript('src/filters.ts', lines(...source)).symbols.filter((s) => s.ownText).map((s) => [s.name, s.ownText!]));

  it('is a text of placeholders, the values kept beside it', () => {
    expect(ownText(
      'export function where(filter: Filter) {',
      '  const parts: string[] = [];',
      '  const params: unknown[] = [];',
      '  const add = (condition: string, value: unknown) => { params.push(value); parts.push(condition.replace("?", `$${params.length}`)); };',
      "  if (filter.state) add('state = ?', filter.state);",
      '  if (filter.name) { params.push(`%${filter.name}%`); parts.push(`name ilike $${params.length}`); }',
      "  return { clause: parts.length > 0 ? `where ${parts.join(' and ')}` : '', params };",
      '}',
      "export const list = (ids: string[]) => ids.map((_, i) => `$${i + 1}`).join(', ');",
      'export function both(filter: Filter) { return [`state = $1`, [filter.state]]; }',
    )).toEqual({ where: ['clause'], list: [''], both: ['0'] });
  });

  it('is what the project wrote, chosen by what it was handed', () => {
    expect(ownText(
      "const COLUMNS: Record<string, string> = { name: 'u.name', created: 'u.created_at' };",
      "export const column = (sort: string) => COLUMNS[sort] ?? 'u.created_at';",
      "export function direction(sort: string) { switch (sort) { case 'up': return 'asc'; default: return 'desc'; } }",
      "export function limit(n: string) { return ` limit ${Math.min(Number(n), 100)}`; }",
      'export function known(filter: Filter) { const keys = Object.keys(COLUMNS).filter((k) => k in filter); return keys.map((k, i) => `${COLUMNS[k]} = $${i + 1}`).join(" and "); }',
    )).toEqual({ column: [''], direction: [''], limit: [''], known: [''] });
  });

  it('is not a text any of it was written into, whichever way it went', () => {
    expect(ownText(
      "export const quoted = (name: string) => `name = '${name}'`;",
      "export function plus(filter: Filter) { let sql = 'where 1 = 1'; sql += ' and name = ' + filter.name; return { sql }; }",
      "export function keys(filter: Filter) { return Object.keys(filter).map((k, i) => `${k} = $${i + 1}`).join(' and '); }",
      'export function pushed(filter: Filter) { const parts: string[] = []; for (const v of filter.names) parts.push(`name = "${v}"`); return { clause: parts.join(" or ") }; }',
      'export function inner(filter: Filter) { const add = (v: string) => parts.push(v); const parts: string[] = []; add(filter.name); return parts.join(","); }',
      'export function closed(filter: Filter) { const text = () => filter.name; return `name = ${text()}`; }',
      'export function elsewhere(filter: Filter) { const parts: string[] = []; addTo(parts, filter.name); return parts.join(" and "); }',
      'export function other(filter: Filter) { return build(filter); }',
      'export function spread(filter: Filter) { return { clause: "a = $1", ...filter }; }',
      'export function sometimes(filter: Filter) { return filter.raw ? { clause: filter.raw } : { clause: "a = $1" }; }',
      'export function handler(req: Request) { function where(n: number) { return `a = ${req.query.a} limit ${n}`; } return where(1); }',
    )).toEqual({});
  });

  it('nor one it may have reached by a way that is easy to miss', () => {
    expect(ownText(
      // a map's and a query string's keys come second
      'export function keyed(query: URLSearchParams) { const parts: string[] = []; query.forEach((value, key) => { parts.push(`${key} = $1`); }); return parts.join(" and "); }',
      'export function objectKeys(filter: Filter) { return _.map(filter, (value, key) => `${key} = $1`).join(" and "); }',
      // a library's getter is asked of its first argument, not of what it is called on
      'export function picked(filter: Filter) { return `name = ${_.get(filter, "name")}`; }',
      // a function declared inside, handed over by its name
      'export function byName(filter: Filter) { const parts: string[] = []; const add = (v: string) => { parts.push(v); }; filter.names.forEach(add); return parts.join(","); }',
      'export function mapped(filter: Filter) { const quote = (v: string) => `"${v}"`; return filter.names.map(quote).join(","); }',
      'export function spreadIn(filter: Filter) { const pair = (a: string, b: string) => `${b}`; return pair(...filter.names); }',
      'export function rest(filter: Filter) { const all = (...v: string[]) => v.join(","); return all("a", "b", filter.name); }',
      'export function assigned(filter: Filter) { let name = "a"; ({ name } = filter); return `name = ${name}`; }',
      'export function looped(filter: Filter) { let name = "a"; for (name of filter.names) { log(name); } return `name = ${name}`; }',
      'export function asKey(filter: Filter) { const seen: Record<string, boolean> = {}; seen[filter.name] = true; return Object.keys(seen).join(","); }',
      'export function computed(filter: Filter) { return Object.keys({ [filter.name]: 1 }).join(","); }',
      'export function kept(filter: Filter) { const state = { parts: [] as string[] }; fill(state.parts, filter.name); return state.parts.join(","); }',
      'export function built(filter: Filter) { const b = new Builder(); b.where(filter.name); return b.text; }',
      'export function thrown(filter: Filter) { try { return check(1); } catch (err) { return `failed: ${err}`; } }',
      'export function all_(filter: Filter) { return `name = ${arguments[0].name}`; }',
      'export class Query { text = ""; where(filter: Filter) { this.text = filter.name; return `where ${this.text}`; } }',
      'export function* each(filter: Filter) { return "a = $1"; }',
    )).toEqual({});
  });

  it('is asked only of a function handed something that gives back what may be text', () => {
    expect(ownText(
      "export function fixed() { return 'select 1'; }",
      'export function isOpen(state: string) { return state === "open"; }',
      'export function count(rows: Row[]) { return rows.length > 0 ? 1 : 0; }',
      'export function save(row: Row) { db.insert(row); }',
      'export const Badge = (props: Props) => { return null; };',
    )).toEqual({});
  });
});

describe('request input handed to a function of the project', () => {
  const filters = lines(
    'export function where(filter: { state?: string }) {',
    '  const parts: string[] = [];',
    '  const params: unknown[] = [];',
    '  if (filter.state) { params.push(filter.state); parts.push(`state = $${params.length}`); }',
    "  return { clause: parts.join(' and '), params };",
    '}',
    "export const quoted = (filter: { state?: string }) => ({ clause: `state = '${filter.state}'`, params: [] });",
    "const COLUMNS: Record<string, string> = { name: 'u.name' };",
    "export const column = (sort: unknown) => COLUMNS[String(sort)] ?? 'u.created_at';",
    'export const raw = (sort: unknown) => `u.${sort}`;',
  );
  const route = (...body: string[]): string => lines(
    "import express from 'express';",
    "import { column, quoted, raw, where } from './filters.js';",
    "import { sanitize } from 'some-library';",
    "import { db } from './db.js';",
    'const app = express();',
    "app.get('/orders', async (req, res) => {",
    ...body.map((l) => `  ${l}`),
    '});',
    'export default app;',
  );
  const base = { 'package.json': '{ "name": "orders", "dependencies": { "express": "^5.0.0", "some-library": "^1.0.0" } }', 'src/filters.ts': filters };

  it('is not in the query when what the function returns is its own', async () => {
    expect(await reported({
      ...base,
      'src/named.ts': route('const { clause, params } = where(req.query);', 'const { rows } = await db.query(`select * from orders where ${clause}`, params);', 'res.json(rows);'),
      'src/whole.ts': route('const w = where(req.query);', "const { rows } = await db.query('select * from orders where ' + w.clause, w.params);", 'res.json(rows);'),
      'src/again.ts': route('const { clause: narrowed, params } = where(req.query);', "const text = narrowed ? ` where ${narrowed}` : '';", 'const { rows } = await db.query(`select * from orders${text}`, params);', 'res.json(rows);'),
      'src/sorted.ts': route('const { rows } = await db.query(`select * from orders order by ${column(req.query.sort)}`);', 'res.json(rows);'),
      'src/chosen.ts': route("const { rows } = await db.query(`select * from orders order by ${req.query.sort === 'name' ? NAME : CREATED}`);", 'res.json(rows);'),
    })).toEqual([]);
  });

  it('and is in it when the function writes it there, when a value beside the text is used as text, or when nobody can say', async () => {
    expect(await reported({
      ...base,
      'src/quoted.ts': route('const { clause } = quoted(req.query);', 'const { rows } = await db.query(`select * from orders where ${clause}`);', 'res.json(rows);'),
      'src/sorted.ts': route('const { rows } = await db.query(`select * from orders order by ${raw(req.query.sort)}`);', 'res.json(rows);'),
      'src/values.ts': route('const { params } = where(req.query);', 'const { rows } = await db.query(`select * from orders where state in (${params})`);', 'res.json(rows);'),
      'src/library.ts': route('const clause = sanitize(req.query.state);', 'const { rows } = await db.query(`select * from orders where ${clause}`);', 'res.json(rows);'),
      'src/also.ts': route('const { clause } = where(req.query);', "const { rows } = await db.query(`select * from orders where ${clause} and name = '${req.query.name}'`);", 'res.json(rows);'),
      'src/either.ts': route('let { clause } = where(req.query);', 'if (req.query.all) clause = req.query.all;', 'const { rows } = await db.query(`select * from orders where ${clause}`);', 'res.json(rows);'),
    })).toEqual(['src/also.ts', 'src/either.ts', 'src/library.ts', 'src/quoted.ts', 'src/sorted.ts', 'src/values.ts']);
  });
});
