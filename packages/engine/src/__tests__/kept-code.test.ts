/**
 * An analysis keeps the code its results point at: a real project, read by
 * the real pipeline.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PRODUCT, codeAt, placesWithCode, whyNoCode, type CodeExcerpt } from '#core';
import { casesOf } from '#opportunities';
import { analyzeProject, keepRun, readStoredCode, type AnalysisRun } from '../index.js';

let root = '';
let run: AnalysisRun;
const PASSWORD = ['Sup3r', 'S3cret', 'Value'].join('-');

async function write(files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), text);
  }
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'kept-code-'));
  await write({
    'package.json': JSON.stringify({ name: 'shop', dependencies: { express: '4.18.2', pg: '8.11.0' } }),
    'src/server.js': [
      "const express = require('express');",
      "const { Pool } = require('pg');",
      'const app = express();',
      'const pool = new Pool();',
      '',
      "app.get('/search', async (req, res) => {",
      '  // by name',
      "  const found = await pool.query(`select * from items where name = '${req.query.q}'`);",
      '  res.json(found.rows);',
      '});',
      '',
      'app.listen(3000);',
      '',
    ].join('\r\n'), // as Windows writes it: no line ends with what is not part of it
    'src/config.js': `// for the demo: ${PASSWORD}\nmodule.exports = { dbPassword: '${PASSWORD}' };\n`,
  });
  run = await analyzeProject(root, { gitHistory: false });
});

afterAll(async () => rm(root, { recursive: true, force: true }));

const cases = (rule: string, of = run) => casesOf(of.opportunities.find((o) => o.tags?.[0] === rule)!, of.findings, { kept: of.code });
const text = (code: CodeExcerpt | undefined): string => (code?.lines ?? []).map((l) => `${l.n} ${l.text}`).join('\n');

describe('the code an analysis keeps', () => {
  it('is what a case shows: what is wrong, and the lines there', () => {
    const { cases: found, case_count: count, code_note: note } = cases('security.sql-built-from-input');
    expect(count).toBe(1);
    expect(note).toBeNull();
    expect(found[0]!.statement).toBe("1 query in src/server.js is written with request data: ``pool.query(`select * from items where name = '${req.query.q}'`)``.");
    expect(found[0]!.locations[0]).toMatchObject({ file: 'src/server.js', start_line: 8 });
    expect(text(found[0]!.locations[0]!.code)).toBe([
      '5 ', "6 app.get('/search', async (req, res) => {", '7   // by name', "8   const found = await pool.query(`select * from items where name = '${req.query.q}'`);",
      '9   res.json(found.rows);', '10 });', '11 ',
    ].join('\n'));
  });

  it('shows no credential, on its own line or beside it', () => {
    const code = text(cases('security.hardcoded-credential').cases[0]!.locations[0]!.code);
    expect(code).toBe("1 // for the demo: Sup3… (18 chars)\n2 module.exports = { dbPassword: 'Sup3… (18 chars)' };");
    expect(JSON.stringify(run.code)).not.toContain(PASSWORD);
  });

  it('names a file that is missing, and has nothing to show of it', async () => {
    // a rule that says what is not there points at where it would be
    const missing = run.findings.flatMap((f) => f.locations).filter((l) => l.file === 'README.md');
    expect(missing.length).toBeGreaterThan(0);
    expect(run.code.absent).toContain('README.md');
    expect(whyNoCode(placesWithCode(missing, { kept: run.code }), run.code)).toBeNull();
  });

  it('is the same every time, and survives being stored', async () => {
    const again = await analyzeProject(root, { gitHistory: false });
    expect(again.code).toEqual(run.code);
    const out = join(root, PRODUCT.folder);
    await keepRun(out, { id: 'a-run', run, opportunities: run.opportunities, outcomes: [], graph: { entities: 0, relationships: 0 } });
    expect(await readStoredCode(out)).toEqual(run.code);
    await writeFile(join(out, 'code.json'), '{"files": 3}');
    expect(await readStoredCode(out)).toBeNull();
    expect(await readStoredCode(join(root, 'nowhere'))).toBeNull();
    await rm(out, { recursive: true });
  });

  it('is not kept where the project or the workspace says no, and each says who did', async () => {
    const place = { file: 'src/server.js', start_line: 8 };
    const workspace = await analyzeProject(root, { gitHistory: false, keepCode: false });
    expect(workspace.code).toMatchObject({ files: {}, off: 'workspace' });
    await write({ [`${PRODUCT.folder}/config.json`]: JSON.stringify({ output: { code: false } }) });
    // Either no is enough: a workspace that keeps code does not keep this project's
    const repository = await analyzeProject(root, { gitHistory: false, keepCode: true });
    expect(repository.code).toMatchObject({ files: {}, off: 'repository' });
    expect(codeAt(repository.code, place)).toBeNull();
    expect(cases('security.sql-built-from-input', repository).code_note).toMatch(/configuration says so/);
    await rm(join(root, PRODUCT.folder), { recursive: true });
  });
});
