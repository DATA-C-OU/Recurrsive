/**
 * A function is told by what its code is and what the names in it stand for:
 * the same when it was copied and laid out again, commented or renamed;
 * another when a word of it differs, or when the same words mean something
 * else in another file. The rule of copied functions rests on it.
 */

import { describe, expect, it } from 'vitest';
import type { SymbolFact } from '@recurrsive/core';
import { extractGo } from '../extract/go.js';
import { extractPython } from '../extract/python.js';
import { extractTypeScript } from '../extract/typescript.js';

type Read = (path: string, content: string) => { symbols: SymbolFact[] };
const hash = (read: Read, content: string, name: string, path: string) => read(path, content).symbols.find((s) => s.name === name)?.written?.hash;

describe('TypeScript and JavaScript', () => {
  const of = (content: string, name = 'total', path = 'src/a.tsx') => hash(extractTypeScript, content, name, path);
  const TOTAL = "export function total(items: Item[], rate = 1): number {\n  // The sum\n  let sum = 0;\n  for (const item of items) sum += item.price * rate;\n  return round(sum, 'up');\n}\n";

  it('the same, however it is laid out, commented, quoted and called', () => {
    expect(of(TOTAL)).toMatch(/^[0-9a-f]{16}$/);
    expect(of('const sumOf = (items: Item[], rate = 1): number => {\n  let sum = 0; /* start */\n  for (const item of items)\n    sum += item.price * rate;\n  return round(\n    sum,\n    "up",\n  )\n};\n', 'sumOf', 'lib/b.ts')).toBe(of(TOTAL));
  });

  it('another when a name, a value, a sign or a text differs, or it is async', () => {
    for (const [from, to] of [['item.price', 'item.cost'], ['let sum = 0', 'let sum = 1'], ['* rate', '/ rate'], ["'up'", "'up '"], ['export function', 'export async function']] as const) {
      expect(of(TOTAL.replace(from, to)), `${from} → ${to}`).not.toBe(of(TOTAL));
    }
    const said = (text: string) => of(`export const Note = () => <p className="note">${text}</p>;`, 'Note');
    expect(said('Saved')).not.toBe(said('Lost'));
    expect(said('Saved')).toBe(said('\n    Saved\n  '));
    const quoted = (text: string) => of(`export const say = (n: number) => \`${text} \${n}\`;`, 'say');
    expect(quoted('a // b')).not.toBe(quoted('a // c')); // in a text, what looks like a comment is not one
  });

  it('another when what it calls, by the same name, is another function of its own file or comes from another module', () => {
    const run = (own: string) => of(`${own}\nexport function get(id: string) {\n  return query({ all: () => fetchAll(id) });\n}\n`, 'get');
    expect(run('function fetchAll(id: string) { return db.users(id); }')).not.toBe(run('function fetchAll(id: string) { return db.orders(id); }'));
    expect(run('function fetchAll(id: string) { return db.users(id); }')).toBe(run('// moved\nfunction fetchAll(id: string) {\n  return db.users(id)\n}'));
    expect(run("import { fetchAll } from './postgres';")).not.toBe(run("import { fetchAll } from './mysql';"));
    expect(run("import { fetchAll } from './postgres';")).toBe(run("import { fetchAll } from '@/db/postgres.js';")); // one module, by two addresses
    expect(run('const fetchAll = (id: string) => helper(id);\nconst helper = (id: string) => id + 1;')).not.toBe(run('const fetchAll = (id: string) => helper(id);\nconst helper = (id: string) => id + 2;'));
    // A property of that name is not that function
    expect(of('const size = 1;\nexport const f = (a: Box) => a.size;', 'f')).toBe(of('const size = 2;\nexport const f = (a: Box) => a.size;', 'f'));
  });

  it('two that call each other are read to the end, and one that calls itself is itself under any name', () => {
    expect(of('function even(n: number): boolean { return n === 0 || odd(n - 1); }\nfunction odd(n: number): boolean { return n !== 0 && even(n - 1); }', 'even')).toBeDefined();
    expect(of('function walk(n: Node): void { n.children.forEach((c) => walk(c)); }', 'walk')).toBe(of('function walk(n: Node): void { n.children.forEach((c) => walk(c)); }', 'walk', 'b.ts'));
  });
});

describe('Python', () => {
  const of = (content: string, name = 'total') => hash(extractPython, content, name, 'app/a.py');
  const TOTAL = 'def total(items, rate=1):\n    total = 0\n    for item in items:\n        total += item.price * rate\n    return clean(total, "up")\n';

  it('the same without its docstring, comments and layout; another when a line moves out of a block', () => {
    expect(of(`${TOTAL.replace('    total = 0\n', '    """The sum."""\n    # start\n    total = 0\n').replace('clean(total, "up")', 'clean(\n        total,\n        "up",\n    )')}`)).toBe(of(TOTAL));
    const kept = (line: string) => of(`def keep(xs):\n    for x in xs:\n        save(x)\n${line}`, 'keep');
    expect(kept('        flush(x)\n')).not.toBe(kept('    flush(x)\n'));
    expect(of(TOTAL.replace('"up"', '"down"'))).not.toBe(of(TOTAL));
  });

  it('another when its helper is, or comes from another module', () => {
    expect(of(`def clean(n, how):\n    return n\n\n${TOTAL}`)).not.toBe(of(`def clean(n, how):\n    return round(n)\n\n${TOTAL}`));
    expect(of(`from .money import clean\n\n${TOTAL}`)).not.toBe(of(`from .weights import clean\n\n${TOTAL}`));
    expect(of(`from .money import clean\n\n${TOTAL}`)).toBe(of(`from shop.money import clean\n\n${TOTAL}`));
  });
});

describe('Go', () => {
  const read: Read = (path, content) => extractGo(path, `package store\n\n${content}`);
  const of = (content: string, name = 'Find') => hash(read, content, name, 'store/a.go');
  const FIND = 'func (d *DB) Find(id string) (*Item, error) {\n\t// one\n\trow := d.db.QueryRow("SELECT * FROM items WHERE id = "+placeholder(1), id)\n\treturn scan(row)\n}\n';

  it('the same for another receiver; another when its text, its import or a helper of its file is', () => {
    expect(of(FIND.replace('*DB', '*Store').replace('\t// one\n', ''))).toBe(of(FIND));
    expect(of(FIND.replace('FROM items', 'FROM orders'))).not.toBe(of(FIND));
    const helped = (sign: string) => of(`${FIND}\nfunc placeholder(n int) string {\n\treturn "${sign}"\n}\n`);
    expect(helped('?')).not.toBe(helped('$1'));
    const imported = (path: string) => of(`import "${path}"\n\nfunc Find(id string) string {\n\treturn text.Clean(id)\n}\n`);
    expect(imported('example.com/a/text')).not.toBe(imported('example.com/b/text'));
  });

  it('names what it calls that its file does not declare: another file of the package does', () => {
    expect(read('store/a.go', FIND).symbols.find((s) => s.name === 'Find')?.written?.calls).toEqual(['placeholder', 'scan']);
    expect(read('store/a.go', 'func size(xs []int) int {\n\treturn len(xs)\n}\n').symbols[0]!.written).not.toHaveProperty('calls');
  });
});
