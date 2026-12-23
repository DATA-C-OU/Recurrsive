/**
 * What names hold as code runs, in both languages: a name given a value
 * holds that one from there on, a branch says nothing of what follows unless
 * every way there does, and a check counts where it held. Each safe form
 * stands beside the one that only looks like it.
 */

import { describe, expect, it } from 'vitest';
import { extractPython } from '../extract/python.js';
import { extractTypeScript } from '../extract/typescript.js';

const text = (...lines: string[]): string => `${lines.join('\n')}\n`;

/** Whether request data is in the query a Flask view runs after these lines. */
const py = (...body: string[]): boolean => extractPython('app/views.py', text(
  'from flask import Flask, request, abort', 'from contextlib import suppress', 'from .db import cursor', 'app = Flask(__name__)', 'SORTS = ("name", "created_at")',
  '@app.route("/users")', 'def users():', '    sort = request.args["sort"]', ...body.map((l) => `    ${l}`), '    cursor.execute(f"SELECT * FROM users ORDER BY {sort}")',
)).dangerous.some((d) => d.kind === 'sql_interpolation' && d.inputDerived);

/** The same of an Express handler. */
const ts = (...body: string[]): boolean => extractTypeScript('src/app.ts', text(
  "import express from 'express';", "import { db } from './db.js';", 'const app = express();', "const SORTS = ['name', 'created'];",
  "app.get('/users', async (req, res) => {", '  let { sort } = req.query;', ...body.map((l) => `  ${l}`), '  res.json(await db.query(`select * from users order by ${sort}`));', '});',
)).dangerous.some((d) => d.kind === 'sql_interpolation' && d.inputDerived);

describe('a name given another value', () => {
  it('holds that one after a block that always runs, whatever the block is', () => {
    expect(py('try:', '    sort = int(sort)', 'except ValueError:', '    abort(400)')).toBe(false);
    expect(py('try:', '    sort = int(sort)', 'except ValueError:', '    sort = 1')).toBe(false);
    expect(py('with open("x") as f:', '    sort = "name"')).toBe(false);
    expect(py('try:', '    f()', 'finally:', '    sort = "name"')).toBe(false);
    expect(ts('try { sort = String(Number(sort)); } catch { return res.status(400).end(); }')).toBe(false);
    expect(ts("try { f(); } finally { sort = 'name'; }")).toBe(false);
  });

  it('may still hold the old one where the block did not run to its end, or at all', () => {
    expect(py('try:', '    sort = int(sort)', 'except ValueError:', '    pass')).toBe(true);
    expect(py('with suppress(ValueError):', '    sort = int(sort)')).toBe(true);
    expect(py('if request.args.get("plain"):', '    sort = "name"')).toBe(true);
    expect(py('for x in range(3):', '    sort = "name"')).toBe(true);
    expect(ts('try { sort = String(Number(sort)); } catch { log(sort); }')).toBe(true);
    expect(ts("if (req.query.plain) sort = 'name';")).toBe(true);
    expect(ts("items.forEach(() => { sort = 'name'; });")).toBe(true);
    expect(ts("for (const x of items) { sort = 'name'; }")).toBe(true);
  });

  it('holds it when every branch gives it one, and when the others leave', () => {
    expect(py('if request.args.get("up"):', '    sort = "name"', 'else:', '    sort = "created_at"')).toBe(false);
    expect(py('if request.args.get("up"):', '    sort = "name"', 'elif sort:', '    return ""', 'else:', '    sort = "created_at"')).toBe(false);
    expect(py('match sort:', '    case "up":', '        sort = "name"', '    case _:', '        sort = "created_at"')).toBe(false);
    expect(py('match sort:', '    case "up":', '        sort = "name"')).toBe(true);
    expect(ts("if (req.query.up) sort = 'name'; else sort = 'created';")).toBe(false);
    expect(ts("switch (sort) { case 'up': sort = 'name'; break; case 'down': default: sort = 'created'; }")).toBe(false);
    expect(ts("switch (sort) { case 'up': sort = 'name'; break; }")).toBe(true);
    // One case runs into the next
    expect(ts("switch (req.query.by) { case 'up': sort = 'name'; case 'down': log(sort); break; default: return; }")).toBe(true);
  });

  it('is followed out of a loop by what leaves it', () => {
    expect(py('sort = "name"', 'for key in request.args:', '    if key == "by":', '        sort = request.args[key]', '        break')).toBe(true);
    expect(py('sort = "name"', 'for key in request.args:', '    if key == "by":', '        sort = request.args[key]', '        return ""')).toBe(false);
    expect(ts("sort = 'name';", "for (const key of Object.keys(req.query)) { if (key === 'by') { sort = req.query.by; break; } }")).toBe(true);
    expect(ts("sort = 'name';", "for (const key of Object.keys(req.query)) { if (key === 'by') { sort = req.query.by; return; } }")).toBe(false);
  });
});

describe('a check', () => {
  it('counts after a branch that puts an allowed value in place of any other', () => {
    expect(py('if sort not in SORTS:', '    sort = "name"')).toBe(false);
    expect(py('if sort in SORTS:', '    pass', 'else:', '    sort = "name"')).toBe(false);
    expect(py('if sort not in SORTS:', '    print(sort)')).toBe(true);
    expect(ts("if (!SORTS.includes(sort)) sort = 'name';")).toBe(false);
    expect(ts('if (!SORTS.includes(sort)) log(sort);')).toBe(true);
  });

  it('counts when it is kept under a name, joined to others, or an equality', () => {
    expect(py('known = sort in SORTS', 'if not known:', '    abort(400)')).toBe(false);
    expect(py('known = sort in SORTS', 'print(known)')).toBe(true);
    expect(py('if sort != "name" and sort != "created_at":', '    abort(400)')).toBe(false);
    expect(py('if sort != "name" and request.args.get("x") != "1":', '    abort(400)')).toBe(true);
    expect(ts('const known = SORTS.includes(sort);', 'if (!known) return;')).toBe(false);
    expect(ts("if (sort !== 'name' && sort !== 'created') return;")).toBe(false);
    expect(ts('if (SORTS.indexOf(sort) === -1) return;')).toBe(false);
    expect(ts('if (SORTS.indexOf(sort) !== -1) return;')).toBe(true);
  });

  it('is gone once the name holds another value', () => {
    expect(py('if sort in SORTS:', '    sort = request.args["other"]', 'else:', '    sort = "name"')).toBe(true);
    expect(ts("if (!SORTS.includes(sort)) return;", 'sort = req.query.other;')).toBe(true);
  });

  it('of every item is known of the list', () => {
    const columns = (...body: string[]) => py('fields = request.args.getlist("f")', ...body, 'sort = ", ".join(fields)');
    expect(columns()).toBe(true);
    expect(columns('if not all(f in SORTS for f in fields):', '    abort(400)')).toBe(false);
    expect(columns('if any(f not in SORTS for f in fields):', '    abort(400)')).toBe(false);
    expect(columns('if any(f in SORTS for f in fields):', '    abort(400)')).toBe(true);
    expect(columns('if not set(fields).issubset(SORTS):', '    abort(400)')).toBe(false);
    expect(columns('if set(fields) - set(SORTS):', '    abort(400)')).toBe(false);
    expect(columns('for f in fields:', '    if f not in SORTS:', '        abort(400)')).toBe(false);
    expect(columns('for f in fields:', '    if f not in SORTS:', '        continue', '    print(f)')).toBe(true);
    expect(columns('fields = filter(lambda f: f in SORTS, fields)')).toBe(false);
    const names = (...body: string[]) => ts('const fields = req.body.fields;', ...body, "sort = fields.join(', ');");
    expect(names()).toBe(true);
    expect(names('if (!fields.every((f) => SORTS.includes(f))) return;')).toBe(false);
    expect(names('if (fields.some((f) => !SORTS.includes(f))) return;')).toBe(false);
    expect(names('for (const f of fields) if (!SORTS.includes(f)) throw new Error(f);')).toBe(false);
    expect(ts("sort = req.body.fields.filter((f) => SORTS.includes(f)).join(', ');")).toBe(false);
  });

  it('of the names of an object says nothing of what it holds under them', () => {
    expect(py('data = request.get_json()', 'if not all(k in SORTS for k in data):', '    abort(400)', 'sort = ", ".join(data)')).toBe(false);
    expect(py('data = request.get_json()', 'if not all(k in SORTS for k in data):', '    abort(400)', 'sort = ", ".join(f"{k} = {v}" for k, v in data.items())')).toBe(true);
  });

  it('of a part of the request is known where that part is read again, and nowhere else', () => {
    expect(py('if request.args["by"] not in SORTS:', '    abort(400)', 'sort = request.args.get("by")')).toBe(false);
    expect(py('if request.args["by"] not in SORTS:', '    abort(400)', 'sort = request.args.get("other")')).toBe(true);
    expect(ts('if (!SORTS.includes(req.query.by)) return;', 'sort = req.query.by;')).toBe(false);
    expect(ts('if (!SORTS.includes(req.query.by)) return;', 'sort = req.query.other;')).toBe(true);
    // nor past the branch it was asked in
    expect(ts("sort = req.query.by === 'undefined' ? '' : req.query.by ?? '';")).toBe(true);
    expect(ts("if (req.query.by === 'x') log(sort);", 'sort = req.query.by;')).toBe(true);
    expect(py('sort = "" if request.args["by"] == "undefined" else request.args["by"]')).toBe(true);
    expect(py('if request.args["by"] == "x":', '    print(sort)', 'sort = request.args["by"]')).toBe(true);
  });
});
