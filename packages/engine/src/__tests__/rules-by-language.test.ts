/**
 * What languages a rule reads is a claim, and this holds it: every rule that
 * reads code finds something here in each language it names, in a project
 * written in that language alone. And a project with no code in a rule's
 * languages is never told that the rule ran: it is no part of the analysis,
 * named beside the count with why.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { allRules, standingRules, type CodeReader } from '@recurrsive/analyzers';
import { reconcileOpportunities, ruleOf } from '@recurrsive/opportunities';
import { analyzeProject, describeCoverage, reconcileScopeOf, type AnalysisRun } from '../index.js';

const SAMPLE = resolve(__dirname, 'fixtures/sample-app');
const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function project(files: Record<string, string>, from?: { keep: (file: string) => boolean }): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-by-language-'));
  roots.push(root);
  if (from) {
    await cp(SAMPLE, root, { recursive: true });
    for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
      if (file.isFile() && !from.keep(file.name)) await rm(join(file.parentPath, file.name));
    }
  }
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}
const analyzed = (root: string): Promise<AnalysisRun> => analyzeProject(root, { gitHistory: false });
const lines = (...text: string[]): string => `${text.join('\n')}\n`;
const times = (n: number, each: (i: number) => string): string[] => Array.from({ length: n }, (_, i) => each(i));

/** What the sample application does not show of TypeScript and JavaScript. */
const TYPESCRIPT: Record<string, string> = {
  ...Object.fromEntries(times(4, (i) => `src/models/m${i}.ts`).map((file) => [file, lines("import OpenAI from 'openai';", 'const client = new OpenAI({ timeout: 1000 });', "export const ask = (q: string) => client.chat.completions.create({ model: 'gpt-4.1', max_tokens: 9, messages: [{ role: 'user', content: q }] });")])),
  'src/more.ts': lines(
    "import express from 'express';",
    "import https from 'node:https';",
    "import { readFile, writeFile } from 'node:fs/promises';",
    "import { createClient } from '@supabase/supabase-js';",
    'const app = express();',
    "const admin = createClient(process.env.URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);",
    "export const agent = new https.Agent({ rejectUnauthorized: false });",
    "app.get('/fetch', async (req, res) => { res.send(await fetch(String(req.query.url), { signal: AbortSignal.timeout(9) })); });",
    "app.get('/rows', async (req, res) => { res.json(await admin.from('rows').select('*').eq('id', req.query.id)); });",
    "app.get('/twice', (req, res) => { res.send('a'); });",
    "app.get('/twice', (req, res) => { res.send('b'); });",
    "app.get('/run', async (req, res) => { const { exec } = await import('node:child_process'); exec(`ls ${req.query.dir}`); res.end(); });",
    'export async function settled(done: () => Promise<boolean>) {',
    '  for (let i = 0; i < 9 && !(await done()); i++) await new Promise((r) => setTimeout(r, 9));',
    '}',
    'export async function remember(file: string, item: string) {',
    "  const items = await readFile(file, 'utf8').then(JSON.parse).catch(() => []);",
    '  items.push(item);',
    '  await writeFile(file, JSON.stringify(items));',
    '}',
    'interface Row { id: string; name: string; slug: string; branch: string; owner: string; locked?: boolean }',
    'declare function first(): Row;',
    'export function handedTo(owner: string): Row {',
    '  const row: Row = first();',
    '  const next: Row = { id: row.id, name: row.name, slug: row.slug, branch: row.branch, owner: owner };',
    '  return next;',
    '}',
    'export function tangled(a: number, b: number): number {',
    ...times(12, (i) => `  if (a > ${i}) { for (let i${i} = 0; i${i} < b; i${i}++) { if (i${i} % 2) { if (b > ${i}) a++; else b++; } } }`),
    '  return a + b;',
    '}',
  ),
  'app/page.tsx': lines("import { total } from './widget';", 'export default function Page({ html }: { html: string }) {', '  return <main><a onClick={() => {}}>go</a><p dangerouslySetInnerHTML={{ __html: html }} />{total()}</main>;', '}'),
  'app/widget.tsx': lines("'use client';", 'export function total() { return 1; }'),
};

const PYTHON: Record<string, string> = {
  'requirements.txt': 'fastapi==0.115.0\nopenai==1.50.0\nrequests==2.32.0\n',
  '.env.example': 'KNOWN=1\n',
  'openapi.yaml': lines('openapi: 3.0.0', 'info: { title: t, version: "1" }', 'paths:', '  /items:', '    get: { responses: { "200": { description: ok } } }'),
  'app/__init__.py': '',
  'app/first.py': lines('from app import second', '', '', 'def one():', '    return second.two()'),
  'app/second.py': lines('from app import first', '', '', 'def two():', '    return first.one()'),
  ...Object.fromEntries(times(4, (i) => `app/ask${i}.py`).map((file) => [file, lines('from openai import OpenAI', '', 'client = OpenAI(timeout=9)', '', '', 'def ask(q):', '    return client.chat.completions.create(model="gpt-4.1", max_tokens=9, messages=[{"role": "user", "content": q}])')])),
  'app/main.py': lines(
    'import json', 'import os', 'import subprocess', 'import requests',
    'from fastapi import FastAPI, Request', 'from openai import OpenAI', '',
    'app = FastAPI()', 'client = OpenAI()', 'SECRET = os.environ["NEVER_WRITTEN_DOWN"]', '', '',
    '@app.get("/items")', 'async def items(request: Request, cursor):',
    '    name = request.query_params["name"]',
    '    cursor.execute(f"SELECT * FROM items WHERE name = \'{name}\'")',
    '    return cursor.fetchall()', '', '',
    '@app.get("/items")', 'async def items_again():', '    return requests.get("https://example.com/slow").json()', '', '',
    '@app.get("/proxy")', 'async def proxy(request: Request):', '    return requests.get(request.query_params["url"], verify=False).text', '', '',
    '@app.get("/run")', 'async def run(request: Request):', '    subprocess.run("ls " + request.query_params["dir"], shell=True)', '    return eval(request.query_params["code"])', '', '',
    '@app.post("/orders")', 'async def orders(request: Request):', '    body = await request.json()', '    return {"id": body["id"]}', '', '',
    'def summary(text):',
    '    answer = client.chat.completions.create(model="gpt-3.5-turbo-0301", messages=[{"role": "user", "content": text}])',
    '    return json.loads(answer.choices[0].message.content)', '', '',
    'async def each(store, users):', '    for user in users:', '        await store.send(user, "hello")', '', '',
    'def quiet(path):', '    try:', '        os.remove(path)', '    except Exception:', '        pass', '', '',
    'def remember(path, item):', '    try:', '        kept = json.loads(path.read_text())', '    except Exception:', '        kept = []', '    kept.append(item)', '    path.write_text(json.dumps(kept))', '', '',
    'def tangled(a, b):',
    ...times(12, (i) => `    if a > ${i}:\n        for i${i} in range(b):\n            if i${i} % 2:\n                if b > ${i}:\n                    a += 1\n                else:\n                    b += 1`),
    '    return a + b',
  ),
};

/** Rules that read the git history beside the code: what they find in each language is shown where a history is (`history.test.ts`). */
const WITH_HISTORY = ['architecture.hotspot', 'architecture.change-coupling', 'architecture.knowledge-concentration'];
const codeRules = allRules().filter((rule) => rule.reads !== 'repository');
const claiming = (reader: CodeReader): string[] => codeRules.filter((rule) => rule.languages?.includes(reader) && !WITH_HISTORY.includes(rule.id)).map((rule) => rule.id).sort();
const foundIn = (run: AnalysisRun): Set<string> => new Set(run.findings.map((f) => String(f.metadata?.['rule_id'])));

describe('the languages each rule reads', () => {
  it('are named by every rule that reads code, and by no other', () => {
    for (const rule of allRules()) expect(rule.languages === undefined, rule.id).toBe(rule.reads === 'repository');
  });

  it('are ones it finds something in: TypeScript and JavaScript', async () => {
    const run = await analyzed(await project(TYPESCRIPT, { keep: (file) => extname(file) !== '.py' }));
    expect(run.facts.files.filter((f) => f.language === 'python')).toEqual([]);
    const found = foundIn(run);
    expect(claiming('js').filter((id) => !found.has(id))).toEqual([]);
  });

  it('are ones it finds something in: Python', async () => {
    const run = await analyzed(await project(PYTHON));
    const found = foundIn(run);
    expect(claiming('python').filter((id) => !found.has(id))).toEqual([]);
  });
});

describe('a project with no code in the languages a rule reads', () => {
  const ORDERS = { 'app/orders.py': lines('def total(rows):', '    return sum(row.price for row in rows)') };
  const PAGE = lines('export function Logo() {', "  return <img src='/logo.png' />;", '}');

  it('is told how many rules were its own, and which were not and why', async () => {
    const { coverage } = await analyzed(await project(ORDERS));
    const others = codeRules.filter((rule) => !rule.languages?.includes('python')).map((rule) => rule.id).sort();
    expect(others.length).toBeGreaterThan(0);
    const left = coverage.notAsked!.filter((rule) => rule.needId === 'code');
    expect(left.map((rule) => rule.ruleId)).toEqual(others);
    expect(new Set(left.map((rule) => rule.reason))).toEqual(new Set(['for TypeScript and JavaScript code, which this project does not have']));
    // not in the count, and no gap in the analysis: there is nothing of its kind to have missed
    expect(coverage.rules.total).toBe(standingRules().length - others.length);
    expect(coverage.evidenceSkipped.filter((skip) => skip.needId === 'code')).toEqual([]);
    expect(describeCoverage(coverage)).toContain(`${others.length} more rules were no part of this analysis (for TypeScript and JavaScript code, which this project does not have): ${others.slice(0, 4).join(', ')} and ${others.length - 4} more.`);
  });

  it('has every rule when it has both, and is told of code in a rule\'s language that could not be read', async () => {
    const both = await analyzed(await project({ ...ORDERS, 'web/logo.tsx': PAGE }));
    expect(both.coverage.notAsked!.filter((rule) => rule.needId === 'code')).toEqual([]);
    const unread = await analyzed(await project({ ...ORDERS, 'web/logo.tsx': `export const deep = ${'['.repeat(900)}${']'.repeat(900)};` }));
    expect(unread.coverage.notAsked!.filter((rule) => rule.needId === 'code')).toEqual([]);
    expect(unread.coverage.evidenceSkipped).toContainEqual({ ruleId: 'ux.image-without-alt', needId: 'code', state: 'unavailable', reason: '1 source file in TypeScript and JavaScript was not read' });
  });

  it('keeps nothing open of a rule whose language has left the project', async () => {
    const root = await project({ ...ORDERS, 'web/logo.tsx': PAGE });
    const before = await analyzed(root);
    const image = before.opportunities.find((o) => ruleOf(o) === 'ux.image-without-alt')!;
    expect(image.status).toBe('proposed');
    await rm(join(root, 'web'), { recursive: true });
    const after = await analyzed(root);
    const { opportunities } = reconcileOpportunities(before.opportunities, after.opportunities, '2026-12-24T00:00:00.000Z', reconcileScopeOf(after, undefined, before.engineVersion).scope);
    expect(opportunities.find((o) => o.id === image.id)).toMatchObject({ status: 'validated', resolution: 'verified' });
  });
});
