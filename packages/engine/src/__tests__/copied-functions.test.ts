/**
 * "The same function written in several files", from the files on disk to
 * what is said: which copies are reported, how those the same files share
 * are said together, and what is no copy though it reads like one.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyzeProject } from '../pipeline.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((r) => rm(r, { recursive: true, force: true }))); });

async function copiesIn(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'recurrsive-copies-'));
  roots.push(root);
  for (const [path, content] of Object.entries({ 'package.json': '{ "name": "shop", "private": true }', ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const { findings } = await analyzeProject(root, { gitHistory: false, vulnerabilities: false });
  return findings.filter((f) => f.metadata?.['rule_id'] === 'architecture.copied-function').map((f) => ({ says: f.description, at: f.locations.map((l) => `${l.file}:${l.start_line}`), severity: f.severity }));
}

const PARSE = `(text: string): Date | null {
  const [day, month, year] = text.split('/').map((part) => Number(part));
  if (!day || !month || !year) return null;
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1) {
    return null;
  }
  return date;
}
`;
const FORMAT = `(date: Date, long = false): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = long ? date.getFullYear() : date.getFullYear() % 100;
  if (Number.isNaN(date.getTime())) {
    return 'no date';
  }
  return [day, month, year].join('/');
}
`;

describe('copied functions', () => {
  it('is said once for the files that share them, whatever each calls it, and which exports it already', async () => {
    expect(await copiesIn({ 'src/orders.ts': `export function parseDate${PARSE}`, 'src/refunds.ts': `// The day a refund is due\nfunction dueOn${PARSE.replace('  const date', '  // months count from 0\n  const date')}\nexport const due = dueOn;\n` })).toEqual([
      { says: expect.stringContaining('`parseDate` (9 lines) is written the same in src/orders.ts and src/refunds.ts; it is exported by src/orders.ts already.'), at: ['src/orders.ts:1', 'src/refunds.ts:2'], severity: 'low' },
    ]);
    const two = `function parseDate${PARSE}\nfunction showDate${FORMAT}\nexport const again = (t: string) => showDate(parseDate(t)!);\n`;
    const [shared, ...others] = await copiesIn({ 'src/a.ts': two, 'src/b.ts': two, 'src/c.ts': two });
    expect(others).toEqual([]);
    expect(shared!.says).toMatch(/`(showDate|parseDate)` \(9 lines\) and `(showDate|parseDate)` \(9 lines\) are written the same in src\/a\.ts, src\/b\.ts and src\/c\.ts\./);
    expect(shared!.at).toHaveLength(6);
  });

  it('is not said of tests, of short ones, of one file, nor of two that differ by a word', async () => {
    const code = `export function parseDate${PARSE}`;
    expect(await copiesIn({ 'src/a.ts': code, 'src/a.test.ts': `import { it } from 'vitest';\n${code}it('reads', () => {});\n` })).toEqual([]);
    const short = 'export function clamp(n: number, low: number, high: number): number {\n  return Math.min(Math.max(n, low), high);\n}\n';
    expect(await copiesIn({ 'src/a.ts': short, 'src/b.ts': short })).toEqual([]);
    expect(await copiesIn({ 'src/a.ts': `${code}export class Dates {\n  parse${PARSE}}\n` })).toEqual([]);
    expect(await copiesIn({ 'src/a.ts': code, 'src/b.ts': code.replace("split('/')", "split('.')") })).toEqual([]);
  });

  it('a function inside a copy is said with it, not beside it', async () => {
    const outer = `export function dates(texts: string[]) {\n  const parse = ${PARSE.replace('Date | null {', 'Date | null => {').replace(/\n}\n$/, '\n};\n')}  return texts.map(parse);\n}\n`;
    const found = await copiesIn({ 'src/a.ts': outer, 'src/b.ts': outer });
    expect(found.map((f) => f.at)).toEqual([['src/a.ts:1', 'src/b.ts:1']]);
  });

  it('in Go, the same words in two packages are no copy when what they call there is not the same', async () => {
    const find = 'func Find(db *sql.DB, id string) (string, error) {\n\tvar name string\n\trow := db.QueryRow("SELECT name FROM items WHERE id = "+placeholder(1), id)\n\tif err := row.Scan(&name); err != nil {\n\t\treturn "", fmt.Errorf("find %s: %w", id, err)\n\t}\n\tif name == "" {\n\t\treturn "", errors.New("no name")\n\t}\n\treturn name, nil\n}\n';
    const store = (dir: string, sign: string) => ({
      [`${dir}/items.go`]: `package ${dir}\n\nimport (\n\t"database/sql"\n\t"errors"\n\t"fmt"\n)\n\n${find}`,
      [`${dir}/sql.go`]: `package ${dir}\n\nimport "strconv"\n\nfunc placeholder(n int) string {\n\treturn ${sign}\n}\n`,
    });
    expect(await copiesIn({ 'go.mod': 'module example.com/shop\n\ngo 1.24\n', ...store('mysql', 'strconv.Quote("?")[1:2]'), ...store('postgres', '"$" + strconv.Itoa(n)') })).toEqual([]);
    expect((await copiesIn({ 'go.mod': 'module example.com/shop\n\ngo 1.24\n', ...store('mysql', 'strconv.Itoa(n)'), ...store('sqlite', 'strconv.Itoa(n)') })).map((f) => f.at)).toEqual([['mysql/items.go:9', 'sqlite/items.go:9']]);
  });
});
