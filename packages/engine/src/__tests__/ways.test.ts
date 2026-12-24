/**
 * How a place is reached: the steps from where a request comes in to where
 * what is wrong happens, each with its file and line, whatever the language
 * and whichever rule found it. A step is checked against the line of code it
 * names, so one that points a line off fails.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Finding } from '@recurrsive/core';
import { casesOf } from '@recurrsive/opportunities';
import { analyzeChange, analyzeProject, type ProjectAnalysis } from '../index.js';

const FILES: Record<string, string[]> = {
  'package.json': ['{ "name": "cats", "dependencies": { "express": "^5.0.0", "pg": "^8.0.0" } }'],
  'requirements.txt': ['flask==3.0.0'],
  'src/app.ts': [
    "import express from 'express';",
    "import { find } from './find.js';",
    "import { convert, tidy } from './tools.js';",
    'const app = express();',
    "app.get('/cats', async (req, res) => {",
    '  res.json(await find(String(req.query.name)));',
    '});',
    "app.post('/convert', (req, res) => {",
    '  convert(req.query.name);',
    "  tidy(process.env.TMP ?? '');",
    '  res.end();',
    '});',
    "app.get('/here', async (req, res) => {",
    '  res.json(await pool.query(`select * from cats where id = ${req.query.id}`));',
    '});',
  ],
  'src/find.ts': ["import { readFileSync } from 'node:fs';", "import { run } from './db.js';", "const text = () => readFileSync('base.sql', 'utf8');", 'export function find(name: string) {', '  return run(text(), name);', '}'],
  'src/db.ts': ["import { Pool } from 'pg';", 'export const pool = new Pool();', 'export function run(base: string, name: string) {', "  return pool.query(`select * from (${base}) c where name = '${name}'`);", '}'],
  'src/tools.ts': ["import { exec } from 'node:child_process';", 'export function convert(name: string) {', '  exec(`convert ${name} out.png`);', '}', 'export function tidy(dir: string) {', '  exec(`rm -rf ${dir}`);', '}'],
  'py/app.py': ['from flask import Flask, request', 'from py.store import find', '', 'app = Flask(__name__)', '', '@app.route("/dogs")', 'def dogs():', '    return find(request.args.get("name"))'],
  'py/store.py': ['import sqlite3', '', 'def find(name):', '    db = sqlite3.connect("x.db")', '    return db.execute(f"select * from dogs where name = \'{name}\'").fetchall()'],
  'go/go.mod': ['module example.com/birds', '', 'go 1.23'],
  'go/main.go': ['package main', '', 'import (', '\t"net/http"', '', '\t"example.com/birds/store"', ')', '', 'func birds(w http.ResponseWriter, r *http.Request) {', '\tstore.Find(r.URL.Query().Get("name"))', '}', '', 'func main() {', '\thttp.HandleFunc("GET /birds", birds)', '\thttp.ListenAndServe(":80", nil)', '}'],
  'go/store/store.go': ['package store', '', 'import "database/sql"', '', 'var DB *sql.DB', '', 'func Find(name string) error {', '\t_, err := DB.Query("select * from birds where name = \'" + name + "\'")', '\treturn err', '}'],
};

let root: string;
let run: ProjectAnalysis;
const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: root, encoding: 'utf8' }).trim();

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'recurrsive-ways-'));
  for (const [path, lines] of Object.entries(FILES)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), `${lines.join('\n')}\n`);
  }
  git('init', '--quiet', '--initial-branch=main');
  git('add', '--all');
  git('commit', '--quiet', '-m', 'base');
  run = await analyzeProject(root, { gitHistory: false });
}, 120_000);
afterAll(async () => { await rm(root, { recursive: true, force: true }); });

const of = (rule: string): Finding[] => run.findings.filter((f) => f.metadata?.['rule_id'] === rule);
/** Each place of a rule's findings, and the steps to it, each with the code its line holds. */
const ways = (rule: string): Record<string, string[] | null> => Object.fromEntries(of(rule).flatMap((f) => f.locations.map((l) => [
  `${l.file}:${l.start_line}`, l.way?.map((s) => `${s.says} | ${FILES[s.file]![s.start_line - 1]!.trim()}`) ?? null,
])));

describe('how a place is reached', () => {
  it('is each step with its line, in every language, and nothing where it all happens at the place itself', () => {
    expect(ways('security.sql-built-from-input')).toEqual({
      'src/db.ts:4': ["GET /cats | app.get('/cats', async (req, res) => {", 'find() | res.json(await find(String(req.query.name)));', 'run() | return run(text(), name);'],
      'src/app.ts:14': null,
      'py/store.py:5': ['GET /dogs | @app.route("/dogs")', 'find() | return find(request.args.get("name"))'],
      'go/store/store.go:8': ['GET /birds | http.HandleFunc("GET /birds", birds)', 'store.Find() | store.Find(r.URL.Query().Get("name"))'],
    });
  });

  it('is said of the one place request data reaches, of several a rule reports in a file', () => {
    expect(ways('security.shell-command-from-input')).toEqual({
      'src/tools.ts:3': ["POST /convert | app.post('/convert', (req, res) => {", 'convert() | convert(req.query.name);'],
      'src/tools.ts:6': null,
    });
  });

  it('is the calls that lead to the work, for a rule about work', () => {
    expect(ways('performance.blocking-work')).toEqual({
      'src/find.ts:3': ["GET /cats | app.get('/cats', async (req, res) => {", 'find() | res.json(await find(String(req.query.name)));', 'text() | return run(text(), name);'],
    });
  });

  it('comes with the code of each step where a person reads it', () => {
    const o = run.opportunities.find((x) => x.tags?.includes('security.sql-built-from-input'))!;
    const place = casesOf(o, run.findings, { kept: run.code, repository: 'https://github.com/acme/cats', commit: 'c0' }).cases.flatMap((c) => c.locations).find((l) => l.file === 'src/db.ts')!;
    expect(place.way!.map(({ text, url }) => ({ text, url }))).toEqual([
      { text: FILES['src/app.ts']![4], url: 'https://github.com/acme/cats/blob/c0/src/app.ts#L5' },
      { text: FILES['src/app.ts']![5]!.trim(), url: 'https://github.com/acme/cats/blob/c0/src/app.ts#L6' },
      { text: FILES['src/find.ts']![4]!.trim(), url: 'https://github.com/acme/cats/blob/c0/src/find.ts#L5' },
    ]);
  });

  it('says which of a finding\'s places request data reaches: that one is as severe as the finding, the other as the rule', () => {
    const [shell] = of('security.shell-command-from-input');
    expect(shell!.severity).toBe('critical');
    expect(shell!.locations.map((l) => [l.start_line, l.severity])).toEqual([[3, 'critical'], [6, 'high']]);
  });

  it('a change that leads a request to a command that was there introduces it, though the finding has no more places than before', async () => {
    await writeFile(join(root, 'src/app.ts'), [...FILES['src/app.ts']!, "app.post('/tidy', (req, res) => { tidy(req.query.dir); res.end(); });", ''].join('\n'));
    try {
      const report = await analyzeChange(root, { base: 'HEAD' });
      const shell = report.introduced.find((c) => c.rule === 'security.shell-command-from-input')!;
      // One critical place of two before, two of two now: judged as what it added, a critical
      expect(shell).toMatchObject({ severity: 'critical', before: 1, after: 2, gate: 'fail', detail: { on_written_lines: true } });
      expect(shell).not.toHaveProperty('among');
      expect(shell.detail!.locations.map((l) => [l.start_line, l.way?.map((s) => s.says)])).toEqual([[6, ['POST /tidy', 'tidy()']]]);
      expect(report.verdict).toBe('fail');
      expect(report.summary).toContain('introduces');
    } finally {
      await writeFile(join(root, 'src/app.ts'), `${FILES['src/app.ts']!.join('\n')}\n`);
    }
  }, 120_000);

  it('a change that leads a request into code that was there is shown with the way it opened', async () => {
    await writeFile(join(root, 'src/old.ts'), ["import { pool } from './db.js';", 'export const byColor = (color: string) => pool.query(`select * from cats where color = ${color}`);', ''].join('\n'));
    git('add', '--all');
    git('commit', '--quiet', '-m', 'nothing calls it yet');
    await writeFile(join(root, 'src/app.ts'), [...FILES['src/app.ts']!, "import { byColor } from './old.js';", "app.get('/colors', async (req, res) => { res.json(await byColor(String(req.query.color))); });", ''].join('\n'));
    const [introduced, ...others] = (await analyzeChange(root, { base: 'HEAD' })).introduced;
    expect(others).toEqual([]);
    expect(introduced).toMatchObject({ rule: 'security.sql-built-from-input', before: 0, after: 1, detail: { on_written_lines: true } });
    const [place] = introduced!.detail!.locations;
    expect(place).toMatchObject({ file: 'src/old.ts', start_line: 2 });
    expect(place!.way!.map((s) => `${s.says} ${s.file}:${s.start_line}`)).toEqual(['GET /colors src/app.ts:17', 'byColor() src/app.ts:17']);
    expect(place!.way![0]!.text).toContain('byColor(String(req.query.color))');
  }, 120_000);
});
