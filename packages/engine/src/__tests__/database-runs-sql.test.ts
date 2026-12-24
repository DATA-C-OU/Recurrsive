/**
 * What a database is given to run is SQL, whatever it looks like: `select `
 * and the columns asked for hold no whole statement, and neither does
 * `vacuum ` and a name. What only might be a database's is asked to look
 * like SQL. One rule, in every language.
 */

import { describe, expect, it } from 'vitest';
import { extractGo } from '../extract/go.js';
import { extractPython } from '../extract/python.js';
import { runsAsSql } from '../extract/sql-text.js';
import { extractTypeScript } from '../extract/typescript.js';
import { file } from './go-project.js';

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
const reported = (facts: { dangerous: Array<{ kind: string; inputDerived: boolean; loc: { line: number } }> }): number[] => facts.dangerous.filter((d) => d.kind === 'sql_interpolation' && d.inputDerived).map((d) => d.loc.line);

/** One query run in a handler, in each language: the text before what the request sent, and what runs it. */
const typescript = (before: string, on = 'pool'): number[] => reported(extractTypeScript('src/app.ts', lines(
  "import express from 'express';", "import { pool, search } from './db';", 'const app = express();',
  "app.get('/x', async (req, res) => {", `  res.json(await ${on}.query('${before}' + req.query.q));`, '});',
)));
const python = (before: string, on = 'cursor', run = 'execute'): number[] => reported(extractPython('app.py', lines(
  'import sqlite3', 'from flask import Flask, request', 'app = Flask(__name__)', 'cursor = sqlite3.connect("x").cursor()',
  "@app.get('/x')", 'def x():', `    return ${on}.${run}("${before}" + request.args["q"])`,
)));
const inGo = (before: string, on = 'db'): number[] => reported(extractGo('main.go', file(['database/sql', 'net/http'], 'var db *sql.DB', 'func x(w http.ResponseWriter, r *http.Request) {', `\t${on}.Query("${before}" + r.FormValue("q"))`, '}')));

describe('a text a database runs', () => {
  it.each(['select ', 'SELECT DISTINCT ', 'vacuum ', 'CREATE DATABASE ', 'drop index ', 'PRAGMA table_info(', 'explain ', 'call ', '/* report */ select ', 'delete from orders where id = '])('is SQL: %s', (before) => {
    expect(typescript(before)).toHaveLength(1);
    expect(python(before)).toHaveLength(1);
    expect(inGo(before)).toHaveLength(1);
  });

  it.each(['name:', 'user/', 'What is '])('is not when it begins like none, and only a name says what runs it: %s', (before) => {
    expect(typescript(before)).toEqual([]);
    expect(python(before)).toEqual([]);
  });

  it('is SQL however it begins where a type says what runs it', () => {
    expect(inGo('name:')).toHaveLength(1);
    expect(inGo('name:', 'search')).toEqual([]);
  });

  it('has to look like a statement where nothing says it is a database', () => {
    expect(typescript('select ', 'search')).toEqual([]);
    expect(typescript('select * from orders where id = ', 'search')).toHaveLength(1);
    expect(inGo('select ', 'search')).toEqual([]);
    expect(inGo('select * from orders where id = ', 'search')).toHaveLength(1);
  });

  it('begins with a command, and not with a sentence', () => {
    for (const text of ['select ?', '(select ?', '-- the newest\nselect ?', 'with recent as (', 'with recursive tree(id) as (', 'insert into t', 'create or replace view v', 'alter ?', 'merge into t', 'refresh materialized view v']) expect(runsAsSql(text), text).toBe(true);
    for (const text of ['Select the passages that answer ?', 'Create a summary of ?', 'Drop me a line', 'with love from ?', 'selection ?', 'set-top box', 'settings', '']) expect(runsAsSql(text), text).toBe(false);
  });

  it('goes on from a text it was handed with a clause as SQL writes one, and not with the words of a sentence', () => {
    for (const text of [
      "? where name = '?'", '? WHERE u.id IN (?)', '? where not (a = ?', '? and created_at > ?', '? or "role" is null', '? having count(*) > 1'.replace('count(*)', 'n'), '? order by ?', '? ORDER BY u.name desc', '? group by team',
      '? limit ?', '? LIMIT 10 OFFSET ?', '? offset 20', '? join orders o on o.user = u.id', '? left outer join `teams` using (id)', '? union all select id from t', '? returning *', '? returning id',
      '? set name = ?', '? values (?, ?)', '? on conflict do nothing', '? from users where id = ?', '?from ? u',
    ]) expect(runsAsSql(text), text).toBe(true);
    for (const text of [
      '? where are you', '? where the answer is', '? and ?', '? and more', '? or else', '? order now', '? limit', '? limit reached', '? join us', '? join the team on Monday', '? union', '? set', '? values',
      '? from the team', '? from your friends', '? from', '?', '? is done', 'where a = ?',
    ]) expect(runsAsSql(text), text).toBe(false);
  });

  it.each(["' where name = '", ' order by ', ' limit '])('is SQL when it goes on from what a function handed over: %s', (after) => {
    const ts = reported(extractTypeScript('src/app.ts', lines(
      "import express from 'express';", "import { pool, base } from './db';", 'const app = express();',
      "app.get('/x', async (req, res) => {", `  res.json(await pool.query(base()${after.startsWith("'") ? ` + "${after.slice(1)}" + req.query.q + "'"` : ` + '${after}' + req.query.q`}));`, '});',
    )));
    expect(ts).toEqual([5]);
    const py = reported(extractPython('app.py', lines(
      'import sqlite3', 'from flask import Flask, request', 'from db import base', 'app = Flask(__name__)', 'cursor = sqlite3.connect("x").cursor()',
      "@app.get('/x')", 'def x():', `    return cursor.execute(base() + "${after.replace(/^'/, '')}" + request.args["q"])`,
    )));
    expect(py).toEqual([8]);
  });

  it('is asked in time that grows with its length', () => {
    const started = Date.now();
    for (const text of ['('.repeat(200_000), '--'.repeat(200_000), '/*'.repeat(200_000), `with ${'a'.repeat(200_000)}`, `with a ${'('.repeat(200_000)}`, ' '.repeat(200_000)]) runsAsSql(text);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
