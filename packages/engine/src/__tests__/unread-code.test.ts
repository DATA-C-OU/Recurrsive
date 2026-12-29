/**
 * Code that was not read is said, never judged. A rule that reads code looks
 * only at files in a language the product parses: in a project written in
 * another one it finds nothing, which is not a clean result, and in a
 * project of several it cannot say that something is absent when a file it
 * did not read could hold it. The repositories here are real ones on disk,
 * analyzed whole.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { AdvisoryFact } from '#core';
import { allRules, needsOf } from '#analyzers';
import { analyzeProject, describeCoverage, evaluateGate, unreadCode } from '../index.js';
import type { AdvisorySource, AnalysisRun } from '../index.js';
import { PRODUCT } from '#core';

// Written in parts, as the other tests write one: a scanner that reads this file finds no key in it
const KEY = ['AKIA', 'Q3EGUD7PSZT5XK4M'].join('');
const RUST = `use axum::{extract::Query, routing::get, Router};
use std::process::Command;

const ACCESS_KEY: &str = "${KEY}";

async fn users(Query(q): Query<Params>, pool: Pool) -> String {
    sqlx::query(&format!("SELECT * FROM users WHERE name = '{}'", q.name)).execute(&pool).await.unwrap();
    Command::new("sh").arg("-c").arg(format!("echo {}", q.name)).status().unwrap();
    q.name
}

#[tokio::main]
async fn main() { axum::serve(listener().await, Router::new().route("/users", get(users))).await.unwrap(); }
`;
const JAVA = 'public class App {\n  public static void main(String[] a) throws Exception {\n    Runtime.getRuntime().exec("sh -c " + a[0]);\n  }\n}\n';

const roots: string[] = [];
async function repository(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'unread-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}
afterAll(async () => { await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true }))); });

const ruleOf = (run: AnalysisRun, id: string) => run.findings.filter((f) => f.metadata?.['rule_id'] === id);
/** What an analysis skipped for want of code that was read (these repositories have no git history: the rules that read one are skipped for that). */
const forCode = (run: AnalysisRun) => run.coverage.evidenceSkipped.filter((skip) => skip.needId.startsWith('code'));
const READS_CODE = new Set(allRules().filter((rule) => needsOf(rule).includes('code')).map((rule) => rule.id));

describe('a project none of whose code is in a language that is read', () => {
  let run: AnalysisRun;
  beforeAll(async () => {
    run = await analyzeProject(await repository({ 'src/main.rs': RUST, 'src/main/java/App.java': JAVA, 'Cargo.toml': '[package]\nname = "svc"\nversion = "0.1.0"\n', 'README.md': '# svc\n' }));
  });

  it('knows the files as the project\'s source, in their languages', () => {
    expect(run.facts.languages).toEqual({ rust: 1, java: 1 });
    expect(run.facts.files.filter((f) => f.role === 'source').map((f) => f.path).sort()).toEqual(['src/main.rs', 'src/main/java/App.java']);
    expect(run.facts.files.some((f) => f.parsed)).toBe(false);
  });

  it('says the rules that read code did not run, and why, once', () => {
    const skipped = new Set(forCode(run).map((skip) => skip.ruleId));
    expect([...skipped].sort()).toEqual([...READS_CODE].sort());
    expect(new Set(forCode(run).map((skip) => skip.reason))).toEqual(new Set([
      `none of the 2 source files was read (Java 1, Rust 1; ${PRODUCT.name} reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components)`,
    ]));
    expect(run.coverage.code).toEqual({ files: 2, read: 0, unread: { java: 1, rust: 1 } });
    expect(run.coverage.complete).toBe(false);
    expect(run.coverage.rules.run).toBeLessThanOrEqual(run.coverage.rules.total - READS_CODE.size);
    // the sentence names a few rules and counts the rest: forty names say nothing more than the reason does
    expect(describeCoverage(run.coverage)).toMatch(new RegExp(`^\\d+ of \\d+ rules ran; none of the 2 source files was read \\(Java 1, Rust 1; ${PRODUCT.name} reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components\\): [\\w.-]+, [\\w.-]+, [\\w.-]+, [\\w.-]+ and \\d+ more[;.]`));
  });

  it('still reads what is read whatever the language: a credential written in a file, the files\' size', () => {
    expect(ruleOf(run, 'security.hardcoded-credential').flatMap((f) => f.locations.map((l) => l.file))).toEqual(['src/main.rs']);
    expect(run.rulesRun).toEqual(expect.arrayContaining(['security.hardcoded-credential', 'docs.missing-readme', 'devex.no-tests', 'architecture.oversized-module']));
  });

  it('scores no dimension all of whose rules read code, and divides nothing over lines it did not read', () => {
    expect(run.coverage.dimensions.ai).toEqual({ run: 0, total: run.coverage.dimensions.ai.total });
    expect(run.coverage.productLines).toBe(0);
  });

  it('cannot be said to pass its gate, whatever is open', () => {
    const verdict = evaluateGate({ opportunities: [], coverage: run.coverage });
    expect(verdict.verdict).toBe('fail');
    expect(verdict.reasons).toEqual([`None of the project's 2 source files was read (Java 1, Rust 1; ${PRODUCT.name} reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components), so it cannot be said to pass.`]);
  });
});

describe('a project in a language nobody lists', () => {
  const PROOF = { 'src/main.rt': 'fn main() requires { true } ensures { true } {\n}\n', 'src/lib.rt': 'fn half(n: u32) -> u32 { n / 2 }\n', 'proofs/main.antt': 'theorem halves : True := by trivial\n', 'README.md': '# proved\n', 'Makefile': 'all:\n\tbuild\n', 'data/table.csv': 'a,b\n1,2\n' };
  const KINDS = '3 files are of kinds it does not know (.rt 2, .antt 1)';

  it('is said to hold files of kinds that are not known, and cannot be said to pass its gate', async () => {
    const run = await analyzeProject(await repository(PROOF));
    expect(run.coverage.code).toEqual({ files: 0, read: 0, unread: {}, unknown: { '.rt': 2, '.antt': 1 } });
    expect(new Set(forCode(run).map((skip) => skip.reason))).toEqual(new Set([`no code in a language ${PRODUCT.name} reads was found (it reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components; ${KINDS})`]));
    const verdict = evaluateGate({ opportunities: [], coverage: run.coverage });
    expect(verdict.verdict).toBe('fail');
    expect(verdict.reasons).toEqual([`No code ${PRODUCT.name} knows was found, and ${KINDS}: nothing was judged, so it cannot be said to pass.`]);
  });

  it('says nothing of such files beside code it knows: what notes or data are called is no sign of code', async () => {
    const run = await analyzeProject(await repository({ ...PROOF, 'src/app.ts': 'export const a = 1;\n' }));
    expect(run.coverage.code).toEqual({ files: 1, read: 1, unread: {} });
    expect(evaluateGate({ opportunities: [], coverage: run.coverage }).verdict).toBe('pass');
  });

  it('is named by its language where GitHub\'s table has it, and by its extension where several share one', async () => {
    const run = await analyzeProject(await repository({ 'src/main.nim': 'echo "hello"\n', 'src/solve.f90': 'program solve\nend program\n', 'src/App.fs': 'let main = 0\n', 'infra/main.tf': 'resource "x" "y" {}\n', 'api/v1.proto': 'syntax = "proto3";\n' }));
    // Infrastructure and an interface's description are no code a rule was written for
    expect(run.coverage.code).toEqual({ files: 3, read: 0, unread: { Nim: 1, Fortran: 1, '.fs': 1 } });
    expect(evaluateGate({ opportunities: [], coverage: run.coverage }).reasons.join()).toContain('None of the project\'s 3 source files was read (.fs 1, Fortran 1, Nim 1;');
  });
});

describe('a project whose code is all where scripts, examples or tests are kept', () => {
  it.each([
    ['a console program in bin/', { 'bin/main.ml': 'let () = print_endline "hello"\n', 'dune-project': '(lang dune 3.0)\n' }, { files: 1, read: 0, unread: { '.ml': 1 } }],
    ['a repository of examples', { 'examples/one.rs': 'fn main() {}\n', 'examples/two.rs': 'fn main() {}\n', 'tests/one.rs': '#[test]\nfn a() {}\n' }, { files: 2, read: 0, unread: { rust: 2 } }],
    ['a suite of tests', { 'tests/one_test.exs': 'assert 1 + 1 == 2\n', 'README.md': '# suite\n' }, { files: 1, read: 0, unread: { elixir: 1 } }],
  ])('has it as its code: %s was not read, and cannot be said to pass', async (_, files, code) => {
    const run = await analyzeProject(await repository(files));
    expect(run.coverage.code).toEqual(code);
    const verdict = evaluateGate({ opportunities: [], coverage: run.coverage });
    expect(verdict.verdict).toBe('fail');
    expect(verdict.reasons.join()).toContain('source file');
  });

  it('is read like any other where its language is', async () => {
    const run = await analyzeProject(await repository({ 'scripts/report.py': 'import json\n\nprint(json.dumps({}))\n', 'README.md': '# report\n' }));
    expect(run.coverage.code).toEqual({ files: 1, read: 1, unread: {} });
    expect(run.coverage.productLines).toBeGreaterThan(0);
    expect(evaluateGate({ opportunities: [], coverage: run.coverage }).verdict).toBe('pass');
  });

  it('is not what a script beside its source is: those say nothing of what was not read of the product', async () => {
    const run = await analyzeProject(await repository({ 'src/app.ts': 'export const a = 1;\n', 'scripts/clean.pl': 'print "clean";\n' }));
    expect(run.coverage.code).toEqual({ files: 1, read: 1, unread: {} });
  });
});

describe('a repository with no code at all', () => {
  it('says the rules that read code did not run, and passes its gate: there is no source it left unread', async () => {
    const run = await analyzeProject(await repository({ 'README.md': '# notes\n', 'docs/guide.md': '# guide\n', 'deploy/values.yaml': 'replicas: 2\n' }));
    expect(new Set(forCode(run).map((skip) => skip.reason))).toEqual(new Set([`no code in a language ${PRODUCT.name} reads was found (it reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components)`]));
    expect(run.coverage.code).toEqual({ files: 0, read: 0, unread: {} });
    expect(evaluateGate({ opportunities: [], coverage: run.coverage }).verdict).toBe('pass');
  });
});

describe('a file named as code', () => {
  it('is read when its bytes are text, a NUL among them, and is what its bytes are when they are not', async () => {
    const root = await repository({
      'package.json': JSON.stringify({ name: 'bytes', version: '1.0.0', private: true }),
      // a separator no name contains, written as it is and not as an escape: two files of a real project hold one
      'src/key.ts': `export function key(a: string, b: string): string {\n  return \`\${a}\0\${b}\`;\n}\nexport function run(input: string): unknown {\n  return eval(input);\n}\n`,
      'src/tool.py': `SEP = "\0"\n\ndef run(text):\n    return eval(text)\n`,
      // the cut at 8,000 bytes falls inside a character
      'src/long.ts': `export const a = "\0${'é'.repeat(5000)}";\n`,
    });
    // a video ends in .ts too, and a file written by another tool can be in another encoding
    await writeFile(join(root, 'src/clip.ts'), Buffer.concat([Buffer.from([0x47, 0x40, 0x00, 0x10, 0x00, 0xff, 0xc1, 0x00]), Buffer.alloc(9000, 0xfe)]));
    await writeFile(join(root, 'src/wide.ts'), Buffer.from('\ufeffexport const wide = 1;\n', 'utf16le'));
    const run = await analyzeProject(root);

    const role = (path: string): string | undefined => run.facts.files.find((f) => f.path === path)?.role;
    expect(run.facts.files.filter((f) => f.parsed).map((f) => f.path).sort()).toEqual(['src/key.ts', 'src/long.ts', 'src/tool.py']);
    expect(ruleOf(run, 'security.dynamic-code-evaluation').flatMap((f) => f.locations.map((l) => `${l.file}:${l.start_line}`)).sort()).toEqual(['src/key.ts:5', 'src/tool.py:4']);
    expect(role('src/clip.ts')).toBe('asset');
    expect(role('src/wide.ts')).toBe('source');
    expect(run.coverage.code).toEqual({ files: 4, read: 3, unread: { typescript: 1 } });
    expect(run.coverage.unreadable).toEqual({ count: 1, files: [{ file: 'src/wide.ts', reason: 'it is written in UTF-16, and only UTF-8 is read' }] });
  });
});

describe('a project of which some code is read and some is not', () => {
  let run: AnalysisRun;
  const advisories: AdvisoryFact[] = [
    { id: 'GHSA-aaaa-bbbb-cccc', aliases: [], ecosystem: 'npm', package: 'vue', version: '3.4.0', severity: 'high', summary: 'Something is wrong', url: 'https://osv.dev/vulnerability/GHSA-aaaa-bbbb-cccc', ranges: [{ introduced: '0' }] },
  ];
  const source: AdvisorySource = { name: 'stub', lookup: async (packages) => packages.flatMap((p) => advisories.filter((a) => a.package === p.name && a.version === p.version)) };

  beforeAll(async () => {
    run = await analyzeProject(await repository({
      'package.json': JSON.stringify({ name: 'mixed', version: '1.0.0', private: true, scripts: { start: 'node src/server.js' }, dependencies: { express: '^4.19.0', vue: '^3.4.0' } }, null, 2),
      'package-lock.json': JSON.stringify({ name: 'mixed', lockfileVersion: 3, packages: { '': { name: 'mixed', version: '1.0.0' }, 'node_modules/express': { version: '4.19.0' }, 'node_modules/vue': { version: '3.4.0' } } }, null, 2),
      'README.md': '# mixed\n',
      'openapi.yaml': 'openapi: 3.0.0\ninfo: { title: mixed, version: 1.0.0 }\npaths:\n  /run:\n    post: { responses: { "200": { description: ok } } }\n  /users:\n    get: { responses: { "200": { description: ok } } }\n',
      'src/server.ts': "import express from 'express';\nimport { exec } from 'node:child_process';\nimport { helper } from './helper';\n\nconst app = express();\napp.post('/run', (req, res) => {\n  exec('ls ' + req.query.dir, () => res.send(helper()));\n});\napp.listen(3000);\n",
      // `onlyTheViewUsesIt` is imported by the Vue file alone, which is over the size code is read at (4 MB): no file that was read uses it
      'src/helper.ts': "export function helper(): string { return 'ok'; }\nexport function onlyTheViewUsesIt(): number { return 1; }\n",
      'web/App.vue': `<script setup lang="ts">\nimport { ref } from 'vue';\nimport { onlyTheViewUsesIt } from '../src/helper';\nconst html = ref(String(onlyTheViewUsesIt()));\n</script>\n<template><div v-html="html" @click="go"></div><img src="a.png">${'<p>row</p>\n'.repeat(400_000)}</template>\n`,
      'svc/src/main.rs': RUST,
      'svc/App.java': JAVA,
      'tests/helper.test.ts': "import { helper } from '../src/helper';\ntest('helper', () => { expect(helper()).toBe('ok'); });\n",
    }), { vulnerabilities: source });
  });

  it('says how much of the source the rules that read code read, on every surface that says what was checked', () => {
    expect(run.coverage.code).toEqual({ files: 5, read: 2, unread: { java: 1, rust: 1, vue: 1 } });
    expect(run.coverage.complete).toBe(false);
    const said = `3 of 5 source files were not read by the rules that read code (Java 1, Rust 1, Vue 1; ${PRODUCT.name} reads TypeScript, JavaScript, Python and Go, and the script of Vue, Svelte and Astro components)`;
    expect(unreadCode(run.coverage)).toBe(said);
    expect(describeCoverage(run.coverage)).toContain(said);
    // the one in a language that is read is named, with why it was not
    expect(run.coverage.unreadable).toEqual({ count: 1, files: [{ file: 'web/App.vue', reason: 'it is over the 4 MB code is read at' }] });
    expect(evaluateGate({ opportunities: [], coverage: run.coverage })).toMatchObject({ verdict: 'pass', notes: expect.arrayContaining([`${said}: the gate says nothing about them.`]) });
  });

  it('judges the code it read as before, over the lines it read', () => {
    expect(ruleOf(run, 'security.shell-command-from-input').flatMap((f) => f.locations.map((l) => l.file))).toEqual(['src/server.ts']);
    const read = run.facts.files.filter((f) => f.role === 'source' && f.parsed);
    expect(read.map((f) => f.path).sort()).toEqual(['src/helper.ts', 'src/server.ts']);
    expect(run.coverage.productLines).toBe(read.reduce((n, f) => n + f.lines, 0));
  });

  it('reports nothing a rule that reads code would have to have read an unread file to know', () => {
    const unread = new Set(run.facts.files.filter((f) => !f.parsed).map((f) => f.path));
    const reported = run.findings.filter((f) => READS_CODE.has(String(f.metadata?.['rule_id'])))
      .flatMap((f) => f.locations.map((l) => `${String(f.metadata?.['rule_id'])} at ${l.file}`))
      .filter((at) => unread.has(at.split(' at ')[1]!) && !at.endsWith('package.json') && !at.endsWith('openapi.yaml'));
    expect(reported).toEqual([]);
  });

  it('does not say nothing uses what an unread file may use: an export, a dependency, a described route', () => {
    // the export only the Vue file imports
    expect(ruleOf(run, 'architecture.unused-export')).toEqual([]);
    expect(forCode(run)).toEqual([{ ruleId: 'architecture.unused-export', needId: 'code.importers.npm', state: 'unavailable', reason: '1 file that can import what the rule reports was not read (Vue 1)' }]);
    // the dependency only the Vue file imports
    expect(ruleOf(run, 'dependency.unused-runtime-dependency')).toEqual([]);
    // the route only the Rust service registers
    expect(ruleOf(run, 'api.spec-drift')).toEqual([]);
    expect(run.coverage.notAssessed).toEqual([
      { ruleId: 'api.spec-drift', files: ['openapi.yaml'], reason: 'routes may be registered in source files that were not read (Java 1, Rust 1, Vue 1), so an operation they describe is not said to have no route' },
      { ruleId: 'dependency.unused-runtime-dependency', files: ['package.json'], reason: 'files of the package that may import its dependencies were not read (Vue 1)' },
    ]);
  });

  it('does not call a vulnerable package unused when the code that may import it was not read', () => {
    const [vue] = ruleOf(run, 'dependency.known-vulnerability');
    expect(vue?.description).toContain('Here, whether the product imports it is not known: 1 source file that may was not read.');
    expect(vue?.severity).toBe('high');
    expect(vue?.metadata?.['data']).toMatchObject({ package: 'vue', reach: 'unread' });
  });
});

describe('a rule says what it reads', () => {
  it('every rule either needs code that was read or is given no fact that comes from reading code', () => {
    // The compiler holds the second half (`RepositoryFacts`); this holds that the split covers every rule and is not empty on either side
    const repository = allRules().filter((rule) => rule.reads === 'repository').map((rule) => rule.id);
    expect(repository.length).toBeGreaterThan(0);
    expect(READS_CODE.size + repository.length).toBe(allRules().length);
    expect(repository.filter((id) => READS_CODE.has(id))).toEqual([]);
  });
});

describe('what a rule waits for is the code that could hold what it reports', () => {
  const PACKAGE = JSON.stringify({ name: 'service', version: '1.0.0', private: true, scripts: { start: 'node src/server.js' } }, null, 2);
  const SERVER = "import { helper } from './helper';\n\nconsole.log(helper());\n";
  // `neverUsed` is imported by nothing
  const HELPER = "export function helper(): string { return 'ok'; }\nexport function neverUsed(): number { return 1; }\n";
  const unusedExports = (run: AnalysisRun) => ruleOf(run, 'architecture.unused-export').map((f) => f.description);

  it('says a TypeScript export is unused where a Python file was not read: Python does not import it', async () => {
    const line = 'value = compute(first_argument, second_argument)\n';
    const run = await analyzeProject(await repository({
      'package.json': PACKAGE, 'src/server.ts': SERVER, 'src/helper.ts': HELPER,
      // past the size code is read up to
      'jobs/table.py': line.repeat(Math.ceil(4_100_000 / line.length)),
    }));
    expect(run.coverage.code).toMatchObject({ files: 3, read: 2, unread: { python: 1 } });
    expect(forCode(run)).toEqual([]);
    expect(unusedExports(run)).toEqual([expect.stringContaining('`neverUsed`')]);
  });

  it('does not count a bundle the project serves as source it left unread', async () => {
    const run = await analyzeProject(await repository({
      'package.json': PACKAGE, 'src/server.ts': SERVER, 'src/helper.ts': HELPER,
      // a library copied in as one file: 1.3 MB in two lines, named like any module
      'src/static/viewer-1.81.0.js': `${'a=b(c,d);'.repeat(150_000)}\n${'e=f(g,h);'.repeat(10)}`,
    }));
    expect(run.facts.files.find((f) => f.path === 'src/static/viewer-1.81.0.js')?.role).toBe('generated');
    expect(run.coverage.code).toEqual({ files: 2, read: 2, unread: {} });
    expect(forCode(run)).toEqual([]);
    expect(unusedExports(run)).toEqual([expect.stringContaining('`neverUsed`')]);
  });

  it('reads a module a person wrote that is larger than a megabyte, and reports what is in it', async () => {
    // What is under test is the file's size, so its megabyte is in what costs little to read: 500 functions, each
    // explained at length, and few statements. (Tens of thousands of statements took 2.6 s here and ran past the
    // tests' 30 s on a loaded CI machine.)
    const explained = `    \"\"\"${'Explains what the step does, at the length a real module does. '.repeat(40)}\"\"\"`;
    const filler = Array.from({ length: 500 }, (_, i) => `def step_${i}(value):\n${explained}\n    return value + ${i}\n`).join('\n');
    const source = `import subprocess\nfrom flask import Flask, request\n\napp = Flask(__name__)\n\n${filler}\n@app.route('/run', methods=['POST'])\ndef run():\n    return subprocess.check_output('ls ' + request.args['dir'], shell=True)\n`;
    expect(source.length).toBeGreaterThan(1_000_000);
    const run = await analyzeProject(await repository({ 'requirements.txt': 'flask==3.0.0\n', 'app/server.py': source }));
    expect(run.coverage.code).toEqual({ files: 1, read: 1, unread: {} });
    expect(run.coverage.productLines).toBe(source.split('\n').length);
    expect(ruleOf(run, 'security.shell-command-from-input').flatMap((f) => f.locations.map((l) => l.file))).toEqual(['app/server.py']);
    // the largest file of all is the one the size rule is for
    expect(ruleOf(run, 'architecture.oversized-module').flatMap((f) => f.locations.map((l) => l.file))).toEqual(['app/server.py']);
  });
});
