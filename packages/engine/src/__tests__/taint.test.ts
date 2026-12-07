/**
 * "Built from request input" means a value the request supplied reaches the
 * query or command: not a string that happens to contain a request-like word,
 * and not a variable whose own declaration mentions the request (a query's
 * result row, queried with the request's id as a bound parameter, is data
 * from the database). Real extraction on real files.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DangerousCallFact } from '@recurrsive/core';
import { extractFacts } from '../index.js';

let dir = '';
let sinks: DangerousCallFact[] = [];
const at = (file: string, line: number) => sinks.find((d) => d.loc.file === file && d.loc.line === line);

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'recurrsive-taint-'));
  await mkdir(join(dir, 'src'), { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'taint', dependencies: { pg: '8.0.0' } }));
  await writeFile(join(dir, 'src/routes.ts'), [
    "declare const client: { query<T>(sql: string, args?: unknown[]): Promise<{ rows: T[] }> };",
    "declare function refsOf(alias: string): string;",
    "export async function one(req: { params: { id: string } }) {",
    "  // the row comes from the database; the request's id is a bound parameter",
    "  const e = (await client.query<{ id: string }>(`select e.id, ${refsOf('e')} as refs from entities e where e.id = $1`, [req.params.id])).rows[0];",
    "  return e;",
    "}",
    "export async function two(req: { query: { sort: string } }) {",
    "  const sort = req.query.sort;",
    "  return client.query(`select * from entities order by ${sort}`);",
    "}",
    "export async function three(req: { params: { id: string } }) {",
    "  return client.query(`select * from t where note = ${JSON.stringify('req.params')}`);",
    "}",
    "export async function four(req: { body: { name: string } }) {",
    "  return client.query(`select * from t where name = '${req.body.name}'`);",
    "}",
  ].join('\n'));
  await writeFile(join(dir, 'src/app.py'), [
    "from flask import request",
    "def one(db):",
    "    x = request.args.get('id')",
    "    return db.execute(f\"select * from t where id = {x}\")",
    "def two(db, table):",
    "    return db.execute(f\"select * from {table} where note = 'request.args'\")",
  ].join('\n') + '\n');
  sinks = (await extractFacts(dir)).dangerous.filter((d) => d.kind === 'sql_interpolation');
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('request input in queries', () => {
  it('a helper called with a constant, inside a declaration that mentions the request, is not request input', () => {
    expect(at('src/routes.ts', 5)).toMatchObject({ inputDerived: false });
  });

  it('a variable assigned from the request, used later, is', () => {
    expect(at('src/routes.ts', 10)).toMatchObject({ inputDerived: true });
  });

  it('a request-like word inside a string literal is not', () => {
    expect(at('src/routes.ts', 13)).toMatchObject({ inputDerived: false });
  });

  it('the request read directly in the query is', () => {
    expect(at('src/routes.ts', 16)).toMatchObject({ inputDerived: true });
  });

  it('Python: a name assigned from the request is; a request-like word in the string is not', () => {
    expect(at('src/app.py', 4)).toMatchObject({ inputDerived: true });
    expect(at('src/app.py', 6)).toMatchObject({ inputDerived: false });
  });
});
