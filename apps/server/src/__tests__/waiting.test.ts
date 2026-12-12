/**
 * The server's tests wait by the clock (`helpers/eventually.ts`), never by a
 * count of tries: a counted wait ran out under the whole build's load while
 * an analysis was still running, and the test went on as if it had finished.
 * This guard reads every test file of the server for a loop that sleeps.
 */

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const HERE = __dirname;

function testFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? testFiles(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []);
}

/** Each `for`/`while` loop in `source` whose statement (one line, or its block) sleeps, as `file:line`. */
function sleepingLoops(file: string, source: string): string[] {
  const lines = source.split('\n');
  const found: string[] = [];
  lines.forEach((line, i) => {
    const loop = /^(\s*)(for|while)\s*\(/.exec(line);
    if (!loop) return;
    let statement = line;
    if (line.trimEnd().endsWith('{')) {
      const indent = loop[1]!;
      for (let j = i + 1; j < lines.length && !lines[j]!.startsWith(`${indent}}`); j++) statement += `\n${lines[j]}`;
    }
    if (/setTimeout\(|\bsleep\(/.test(statement)) found.push(`${file}:${i + 1}`);
  });
  return found;
}

describe('waiting in the server\'s tests', () => {
  it('is by the clock, through one helper: no test loops and sleeps', () => {
    const offenders = testFiles(HERE)
      .filter((f) => !f.endsWith(join('helpers', 'eventually.ts')))
      .flatMap((f) => sleepingLoops(f.slice(HERE.length + 1), readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('finds a counted wait, in one line or a block', () => {
    expect(sleepingLoops('a.ts', 'for (let i = 0; i < 9 && busy(); i++) await new Promise((r) => setTimeout(r, 5));')).toEqual(['a.ts:1']);
    expect(sleepingLoops('b.ts', 'x();\n  for (let i = 0; i < 9; i++) {\n    if (done()) return;\n    await new Promise((r) => setTimeout(r, 5));\n  }\n')).toEqual(['b.ts:2']);
    expect(sleepingLoops('c.ts', 'for (const x of xs) expect(x).toBe(1);')).toEqual([]);
  });
});
