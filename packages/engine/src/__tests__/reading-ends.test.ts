/**
 * Reading a repository ends, whatever the repository holds, and what was not
 * read is said. An analysis reads code nobody here wrote, on a server other
 * analyses wait behind: a file or a project made to cost the reader (or one
 * that only happens to) must not hold it for minutes, end it with "Maximum
 * call stack size exceeded", or be read differently the second time.
 *
 * Each case here took the reader from seconds to longer than anyone waits, or
 * ended the analysis, before the reading was given bounds; the sizes are the
 * ones where that showed. A case that came back would not fail an assertion:
 * it would run out of the test's time.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../index.js';
import type { AnalysisRun } from '../index.js';
import { extractGo } from '../extract/go.js';
import { extractPython } from '../extract/python.js';
import { MAX_TREE_DEPTH } from '../extract/syntax-tree.js';

const roots: string[] = [];
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

async function analyzed(files: Record<string, string>): Promise<AnalysisRun> {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-reading-ends-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return analyzeProject(root, { gitHistory: false });
}

const lines = (...text: string[]): string => `${text.join('\n')}\n`;
const times = <T>(n: number, each: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => each(i));
const routes = (run: AnalysisRun): string[] => run.facts.endpoints.map((e) => `${e.method} ${e.path}`).sort();
const notRead = (run: AnalysisRun): string[] => run.facts.stats.parseErrors.map((e) => `${e.file}: ${e.error}`);

describe('a Python file made to cost the reader', () => {
  it('follows a name that leads to two names, sixty times over, once each', () => {
    // a0 = wrap(a1, a1), a1 = wrap(a2, a2) … : followed along every way to the last name, that is 2^60 ways
    const source = lines(
      'from django.urls import path',
      ...times(60, (i) => `a${i} = wrap(a${i + 1}, a${i + 1})`),
      'a60 = wrap(1, 1)',
      "urlpatterns = [path('x/', a0)]",
    );
    const facts = extractPython('app/urls.py', source);
    expect(facts.urlLists.flatMap((list) => list.entries)).toHaveLength(1);
  });

  it('reads what it can of a file that does not parse: a clause without its statement is a part of nothing', () => {
    // an `except` the parser found no `try` for closed a statement that was never opened, and the whole file was lost
    for (const broken of ['try:\n :\n  )\n except:\n', 'x = (\nfinally:\n    pass\n', 'case 1:\n    pass\n)']) {
      const facts = extractPython('app/a.py', lines('def kept(a):', '    return a', '', broken));
      expect(facts.symbols.map((s) => s.name), broken).toContain('kept');
    }
  });

  it('refuses code nested deeper than any code is, the same way every time', () => {
    const nested = (depth: number): string => `x = ${'('.repeat(depth)}1${')'.repeat(depth)}\n`;
    // the deepest of 13,902 files of three real projects is 123 levels
    expect(() => extractPython('app/a.py', nested(200))).not.toThrow();
    const refused = new RegExp(`nested more than ${MAX_TREE_DEPTH} levels deep`);
    // once the stack was nearly spent, the same file was read or not by how much of it the caller had used
    expect(() => extractPython('app/a.py', nested(4000))).toThrow(refused);
    expect(() => extractPython('app/a.py', nested(4000))).toThrow(refused);
    expect(() => extractPython('app/a.py', `x = a${'.b'.repeat(4000)}\n`)).toThrow(refused);
    expect(() => extractPython('app/a.py', `x = 1${' + 1'.repeat(4000)}\n`)).toThrow(refused);
  });

  it('gives the parser as long as a file of its size takes, and reads the next file from its start', () => {
    // nothing but line continuations: the parser took 15 s on these 80 KB, and four minutes on 300 KB
    const hostile = '\\\n'.repeat(40_000);
    expect(() => extractPython('app/a.py', hostile)).toThrow(/the parser did not finish it in the 3 s a file of its size is given/);
    // a parse cut short is resumed by the next call unless the parser is told to start over
    const next = extractPython('app/b.py', lines('import os', '', 'def first():', '    return os.getcwd()'));
    expect(next.imports.map((i) => i.specifier)).toEqual(['os']);
    expect(next.symbols.map((s) => s.name)).toEqual(['first']);
  }, 30_000);

  it.each([
    ['a body handed from name to name three thousand times', lines('def view(request):', '    x0 = request.data', ...times(3000, (i) => `    x${i + 1} = x${i}`), '    return x3000')],
    ['a name that starts like a check and goes on for forty kilobytes', lines('def view(request):', '    x = request.data', `    valid${'_a'.repeat(20_000)}`)],
    ['a name that asks a question over and over for six hundred kilobytes', lines('def view(request):', '    x = request.data', `    ${'is_'.repeat(200_000)}`)],
    ['a name that says it rejects over and over for six hundred kilobytes', lines('def view(request):', '    x = request.data', `    ${'reject_'.repeat(85_000)}`)],
    ['a name of six hundred kilobytes of underscores', lines('def view(request):', '    x = request.data', `    ${'_'.repeat(600_000)}`)],
    ['a name that says it is a schema over and over for six hundred kilobytes', lines('def view(request):', '    x = request.data', `    ${'schema'.repeat(100_000)}`)],
    ['a parameter, forty kilobytes of spaces, then its type', lines('from fastapi import FastAPI', 'app = FastAPI()', '@app.post("/x")', `def create(a:${' '.repeat(40_000)}${'x'.repeat(40_000)}):`, '    return 1')],
    ['a parameter name of forty kilobytes', lines('from fastapi import FastAPI', 'app = FastAPI()', '@app.post("/x")', `def create(${'a'.repeat(40_000)}):`, '    return 1')],
    ['a list bound to one name three thousand times', lines('from django.urls import path', ...times(3000, () => "urlpatterns = [path('x/', v)]"), 'def v(request): pass')],
    ['a function of three thousand parameters that registers on one of them three thousand times', lines('from rest_framework import routers', `def add(${times(3000, (i) => `p${i}`).join(', ')}):`, ...times(3000, () => "    p0.register('x', V)"))],
    ['five thousand reads of one file, each written back', lines('def f(p):', '    d = {}', ...times(5000, () => '    try:\n        d = json.load(open(p))\n    except Exception:\n        d = {}\n    json.dump(d, open(p, "w"))'))],
    ['two files put in each other\'s place three thousand times', lines('def f(a, b):', '    d = {}', '    try:\n        d = json.loads(a.read_text())\n    except Exception:\n        pass', '    a.write_text(json.dumps(d))', ...times(3000, (i) => (i % 2 ? '    os.replace(a, b)' : '    os.replace(b, a)')))],
    ['a class of three thousand methods that each read, change and save what it keeps', lines('class A:', '    def __init__(self):\n        self.d = {}', ...times(3000, (i) => `    def m${i}(self):\n        try:\n            self.d = json.loads(self.p.read_text())\n        except Exception:\n            self.d = {}\n        self.d[${i}] = 1\n        self.p.write_text(json.dumps(self.d))`))],
  ])('reads %s in the time its size takes', (_what, source) => {
    expect(() => extractPython('app/views.py', source)).not.toThrow();
  });
});

describe('a Django project made to cost the reader', () => {
  it('stops at the routes one repository is read into, and says which URL configuration was cut', async () => {
    // twelve lists that each take the next in ten times: a trillion routes in three kilobytes
    const run = await analyzed({
      'requirements.txt': 'django==5.1\n',
      'app/__init__.py': '',
      'app/views.py': lines('def index(request):', '    return None'),
      'app/urls.py': lines(
        'from django.urls import include, path',
        'from . import views',
        "l12 = [path('x/', views.index)]",
        ...times(12, (i) => 11 - i).map((i) => `${i === 0 ? 'urlpatterns' : `l${i}`} = [${times(10, (k) => `path('m${k}/', include(l${i + 1}))`).join(', ')}]`),
      ),
    });
    expect(run.facts.endpoints.length).toBeLessThanOrEqual(50_000);
    expect(notRead(run)).toEqual([expect.stringMatching(/^app\/urls\.py: its URL patterns lead to more than 50,000 routes, or 500,000 patterns followed to find them: the rest were not read$/)]);
  });

  it('says nothing was cut when every route was read', async () => {
    const run = await analyzed({
      'requirements.txt': 'django==5.1\n',
      'app/__init__.py': '',
      'app/views.py': lines('def index(request):', '    return None'),
      'app/urls.py': lines(
        'from django.urls import include, path',
        'from . import views',
        "inner = [path('x/', views.index)]",
        `urlpatterns = [${times(3, (k) => `path('m${k}/', include(inner))`).join(', ')}]`,
      ),
    });
    expect(routes(run)).toEqual(['ALL /m0/x/', 'ALL /m1/x/', 'ALL /m2/x/']);
    expect(notRead(run)).toEqual([]);
  });

  it('follows a view through three thousand classes, each made from the one before', async () => {
    const run = await analyzed({
      'requirements.txt': 'django==5.1\n',
      'app/__init__.py': '',
      'app/views.py': lines('from django.views import View', 'class C0(View):', '    def get(self, request):', '        return None', ...times(3000, (i) => `class C${i + 1}(C${i}): pass`)),
      'app/urls.py': lines('from django.urls import path', 'from . import views', "urlpatterns = [path('x/', views.C3000.as_view())]"),
    });
    // the bases are followed as far as a view's are followed, and the route is there either way
    expect(run.facts.endpoints.map((e) => e.path)).toEqual(['/x/']);
    expect(notRead(run)).toEqual([]);
  });

  it('reads a view with five thousand bases nothing in the project defines', async () => {
    const run = await analyzed({
      'requirements.txt': 'django==5.1\n',
      'app/__init__.py': '',
      'app/views.py': lines('from django.views import View', `class Big(${times(5000, (i) => `B${i}`).join(', ')}, View):`, '    def get(self, request):', '        return None'),
      'app/urls.py': lines('from django.urls import path', 'from . import views', "urlpatterns = [path('x/', views.Big.as_view())]"),
    });
    expect(routes(run)).toEqual(['GET /x/']);
  });
});

describe('a route whose path is made to cost the rules', () => {
  it('compares routes with an API description whatever the paths hold', async () => {
    // a hundred thousand opening braces took the comparison 55 s, and fifty thousand slashes 11 s
    const run = await analyzed({
      'requirements.txt': 'flask==3.0\n',
      'app.py': lines(
        'from flask import Flask',
        'app = Flask(__name__)',
        `@app.get("/${'{'.repeat(100_000)}")`, 'def braces():', '    return "ok"',
        `@app.get("/a${'/'.repeat(50_000)}b")`, 'def slashes():', '    return "ok"',
        '@app.get("/ok")', 'def ok():', '    return "ok"',
      ),
      'openapi.json': JSON.stringify({ openapi: '3.0.0', info: { title: 't', version: '1' }, paths: { '/ok': { get: { responses: {} } } } }),
    });
    expect(run.facts.endpoints).toHaveLength(3);
    expect(run.facts.apiSpecs.flatMap((spec) => spec.operations)).toHaveLength(1);
  });
});

describe('a Go function made to cost its reader', () => {
  const inHandler = (...body: string[]): string => lines(
    'package a', 'import (', '"database/sql"', '"fmt"', '"net/http"', '"github.com/go-chi/chi/v5"', ')', 'type S struct { db *sql.DB }',
    'func (s *S) f(w http.ResponseWriter, r *http.Request, m chi.Router) {', 'q := r.URL.Query().Get("q")', ...body, '}',
  );

  it.each<[string, number, string[]]>([
    ['a text grown twelve thousand times, then run', 1, [...times(12_000, (i) => `q = q + "a${i}"`), 's.db.Query(q)']],
    ['names made of the one before, twice each', 0, ['a0 := q', ...times(3_000, (i) => `a${i + 1} := a${i} + a${i}`)]],
    ['a text doubled by its own format', 0, times(3_000, () => 'q = fmt.Sprintf("%s%s", q, q)')],
    ['a router given again six thousand times', 0, times(6_000, (i) => `m = m.With(x)\nm.Get("/a${i}", h)`)],
    ['a check and a return five thousand times over', 1, [...times(5_000, (i) => `if err := check${i}(q); err != nil { return }`), 's.db.Query("select " + q)']],
    ['three thousand cases that each set a name and ask by it', 3_000, ['switch k {', ...times(3_000, (i) => `case "a${i}": q = q + "b"\ns.db.Query(q)`), '}']],
    ['nine hundred blocks deep, thirty thousand names given', 0, ['{'.repeat(900), ...times(30_000, (i) => `w = b${i % 7}`), '}'.repeat(900)]],
  ])('is read: %s', (_, queries, body) => {
    const facts = extractGo('a/a.go', inHandler(...body));
    expect(facts.dangerous.filter((d) => /^sql/.test(d.kind))).toHaveLength(queries);
  }, 10_000);
});

describe('a server made to cost what follows its requests', () => {
  const head = ["import express from 'express';", 'const app = express();', 'const check = (req, res, next) => { next(); };'];
  const post = (i: number, ...first: string[]): string => `app.post('/r${i}', ${[...first, '(req, res) => { save(req.body); res.end(); }'].join(', ')});`;
  /** How many steps the longest way to a route has, and whether every one that long ends in what nobody read. */
  const longest = (run: AnalysisRun): { steps: number; isSaid: boolean } => {
    const ways = run.facts.endpoints.flatMap((e) => e.passes ?? []);
    const steps = Math.max(...ways.map((way) => way.length));
    return { steps, isSaid: ways.filter((way) => way.length === steps).every((way) => { const last = way[way.length - 1]!; return last.name === '' && last.runs === undefined; }) };
  };
  const widths = (name: string, of: string, wide: number): string => `const ${name} = [${times(wide, () => of).join(', ')}];`;

  it('reads so much of lists made of lists, sixty wide and four deep, and says that there is more', async () => {
    // 2 KB that stood for thirteen million steps: the file took 27 s, and was given up
    const run = await analyzed({ 'package.json': '{"dependencies":{"express":"*"}}', 'src/app.ts': lines(...head, widths('a0', 'check', 60), ...times(4, (i) => widths(`a${i + 1}`, `a${i}`, 60)), 'app.use(a4);', post(0)) });
    expect(notRead(run)).toEqual([]);
    expect(longest(run)).toEqual({ steps: 300, isSaid: true });
  });

  it('and as much where each list is another file\'s, on every route that is given them', async () => {
    const files = Object.fromEntries(times(4, (i) => [`src/l${i + 1}.ts`, lines(`import { a${i} } from './l${i}';`, `export ${widths(`a${i + 1}`, `a${i}`, 60)}`)]));
    const run = await analyzed({
      'package.json': '{"dependencies":{"express":"*"}}', ...files, 'src/l0.ts': lines(head[2]!, `export ${widths('a0', 'check', 60)}`),
      'src/app.ts': lines(...head, "import { a4 } from './l4';", 'app.use(a4);', ...times(300, (i) => post(i, 'a4'))),
    });
    expect(longest(run)).toEqual({ steps: 300, isSaid: true });
  });

  it('keeps so many of three thousand steps for each of three thousand routes', async () => {
    const run = await analyzed({ 'package.json': '{"dependencies":{"express":"*"}}', 'src/app.ts': lines(...head, ...times(1500, () => 'app.use(check);'), ...times(1500, () => "app.all('*', check);"), ...times(3000, (i) => post(i))) });
    expect(run.facts.endpoints).toHaveLength(4500);
    expect(longest(run)).toEqual({ steps: 300, isSaid: true });
    // What was not read may check the body: nobody is told that nothing does
    expect(run.findings.filter((f) => f.metadata?.['rule_id'] === 'api.mutating-endpoint-without-validation')).toEqual([]);
  });

  it('asks so often whether one route comes before another, and of the routes past that says it is not known', async () => {
    const run = await analyzed({ 'package.json': '{"dependencies":{"express":"*"}}', 'src/app.ts': lines(...head, ...times(9000, (i) => `app.post('/r${i}/:id', missing.r${i});`)) });
    expect(run.facts.endpoints.at(0)?.passes).toEqual([[]]);
    expect(run.facts.endpoints.at(-1)?.passes?.map((way) => way.map((step) => step.name))).toEqual([['']]);
  });
});
