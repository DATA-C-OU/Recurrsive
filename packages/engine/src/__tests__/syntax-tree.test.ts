/**
 * The plain tree the readers of Python and Go read is the parser's tree, node
 * for node: the same types, places and text, the same children in the same
 * order, and the same child for every field the grammar names. Compared on
 * code that uses every one of those fields (fixtures/python-constructs and
 * fixtures/go-constructs: the test fails when a grammar names a field they do
 * not use) and on text
 * that is hard to get right: characters outside ASCII and beyond the basic
 * plane, tabs, Windows line ends, an empty file, a file the parser cannot
 * make sense of.
 *
 * One answer differs, on purpose: asked for a field, the parser sometimes
 * answers with a node further down (a `match` statement's `alternative` is a
 * case inside its block). The plain tree answers with a child or with
 * nothing.
 */

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { extractPython } from '../extract/python.js';
import { plainTree, type SyntaxNode, type TreeCursor } from '../extract/syntax-tree.js';

interface NativeNode {
  type: string;
  text: string;
  startIndex: number;
  endIndex: number;
  startPosition: { row: number; column: number };
  endPosition: { row: number; column: number };
  children: NativeNode[];
  namedChildren: NativeNode[];
  childForFieldName(name: string): NativeNode | null;
}
const require = createRequire(import.meta.url);
const Parser = require('tree-sitter') as new () => { setLanguage(language: unknown): void; parse(input: string): { rootNode: NativeNode; walk(): TreeCursor } };
interface Language {
  name: string;
  extension: string;
  grammar: { nodeTypeInfo: Array<{ fields?: Record<string, unknown> }> };
  /** Every field the grammar names, on any kind of node. */
  fields: string[];
  /** Where the parser answers a field from further down, and the plain tree with nothing (this file's header). */
  fromFurtherDown: string[];
}
const language = (name: string, extension: string, fromFurtherDown: string[]): Language => {
  const grammar = require(`tree-sitter-${extension === '.py' ? 'python' : 'go'}`) as Language['grammar'];
  return { name, extension, grammar, fromFurtherDown, fields: [...new Set(grammar.nodeTypeInfo.flatMap((kind) => Object.keys(kind.fields ?? {})))].sort() };
};
const PYTHON = language('Python', '.py', ['match_statement.alternative']);
const GO = language('Go', '.go', []);

function parse(source: string, { grammar }: Language): { rootNode: NativeNode; walk(): TreeCursor } {
  const parser = new Parser();
  parser.setLanguage(grammar);
  return parser.parse(source);
}

const sameNode = (a: NativeNode, b: NativeNode | SyntaxNode): boolean => a.type === b.type && a.startIndex === b.startIndex && a.endIndex === b.endIndex;

interface Comparison {
  /** Where the plain tree and the parser's differ; nothing when they are the same. */
  differences: string[];
  /** The fields some node of the text has. */
  fieldsMet: Set<string>;
  /** `type.field` wherever the parser answered a field with a node that is not a child. */
  answeredFromFurtherDown: Set<string>;
}

function compare(source: string, of: Language): Comparison {
  const tree = parse(source, of);
  const found: Comparison = { differences: [], fieldsMet: new Set(), answeredFromFurtherDown: new Set() };
  const same = (native: NativeNode, plain: SyntaxNode, at: string): void => {
    if (found.differences.length >= 5) return;
    const shown = (n: NativeNode | SyntaxNode) => [n.type, n.startIndex, n.endIndex, n.startPosition.row, n.startPosition.column, n.endPosition.row, n.endPosition.column, n.text, n.children.length, n.namedChildren.length].join('|');
    if (shown(native) !== shown(plain)) found.differences.push(`${at}: ${shown(native).slice(0, 120)} / ${shown(plain).slice(0, 120)}`);
    for (const field of of.fields) {
      const a = native.childForFieldName(field);
      const b = plain.childForFieldName(field);
      if (!a && !b) continue;
      found.fieldsMet.add(field);
      if (a && !native.children.some((child) => sameNode(a, child))) {
        found.answeredFromFurtherDown.add(`${native.type}.${field}`);
        if (b) found.differences.push(`${at}.${field}: the parser answers from further down, the plain tree with ${b.type}`);
      } else if (!a || !b || !sameNode(a, b)) found.differences.push(`${at}.${field}: ${a?.type ?? 'none'} / ${b?.type ?? 'none'}`);
    }
    native.namedChildren.forEach((child, i) => { if (!plain.namedChildren[i] || !sameNode(child, plain.namedChildren[i])) found.differences.push(`${at}: named child ${i}`); });
    native.children.forEach((child, i) => { if (plain.children[i]) same(child, plain.children[i], `${at}/${child.type}`); });
  };
  same(tree.rootNode, plainTree(tree, source), 'module');
  return found;
}

function filesUnder(dir: string, extension: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path, extension);
    return name.endsWith(extension) ? [path] : [];
  });
}
const fixtures = (of: Language) => filesUnder(resolve(__dirname, 'fixtures'), of.extension).map((path) => ({ path, source: readFileSync(path, 'utf8') }));

describe('the plain tree of a file', () => {
  it.each([PYTHON, GO])('is the parser\'s tree on $name that uses every field the grammar names', (of) => {
    const met = new Set<string>();
    const fromFurtherDown = new Set<string>();
    for (const { path, source } of fixtures(of)) {
      const compared = compare(source, of);
      expect(compared.differences, path).toEqual([]);
      compared.fieldsMet.forEach((field) => met.add(field));
      compared.answeredFromFurtherDown.forEach((where) => fromFurtherDown.add(where));
    }
    expect(of.fields.length).toBeGreaterThan(20);
    expect(of.fields.filter((field) => !met.has(field)), 'fields of the grammar no fixture uses').toEqual([]);
    expect([...fromFurtherDown]).toEqual(of.fromFurtherDown);
  });

  it.each([
    ['characters outside ASCII, in names, strings and comments', 'café = "naïve – señor"  # commentaire à côté\n\ndef größe(straße):\n    return straße + "ß"\n'],
    ['characters beyond the basic plane', 'label = "🚀 launch 🧪"\n\nasync def 𝒻(x):\n    return await g("𝄞", x)\n'],
    ['tabs', 'class A:\n\tdef m(self, x):\n\t\tif x:\n\t\t\treturn\tx\n'],
    ['Windows line ends', 'import os\r\n\r\ndef f(a, b=1, *c, **d):\r\n    return os.path.join(a, b)\r\n'],
    ['an empty file', ''],
    ['a file with no line end', 'x = 1'],
    ['what the parser cannot make sense of', 'def broken(:\n    return ]\n\nclass\n'],
    ['decorators, a walrus, a with, a comprehension and a lambda', '@app.route("/x", methods=["POST"])\nasync def f(request):\n    with open(p) as h, lock:\n        if (n := len(h.read())) > 1:\n            return [g(y) for y in range(n) if y]\n    return (lambda z: z)(1)\n'],
    ['a node with more children than a short list holds', `call(${Array.from({ length: 40 }, (_, i) => `k${i}=${i}`).join(', ')})\nvalues = [${Array.from({ length: 40 }, (_, i) => i).join(', ')}]\n`],
  ])('is the parser\'s tree of Python for %s', (_what, source) => {
    expect(compare(source, PYTHON).differences).toEqual([]);
  });

  it.each([
    ['characters outside ASCII and beyond the basic plane', 'package größe\n\n// 🚀 à côté\nvar café = "naïve 🧪 – señor" + `𝄞`\n\nfunc é(ß string) string { return ß + "🚀" }\n'],
    ['tabs, Windows line ends and no line end', 'package a\r\n\r\nfunc f() {\r\n\tif x {\r\n\t\treturn\r\n\t}\r\n}'],
    ['an empty file', ''],
    ['what the parser cannot make sense of', 'package a\nfunc broken( {\n return ]\n}\nfunc (\n'],
  ])('is the parser\'s tree of Go for %s', (_what, source) => {
    expect(compare(source, GO).differences).toEqual([]);
  });

  it.each([PYTHON, GO])('holds each node of $name once: a field\'s child is one of the children, and a child\'s parent is the node', (of) => {
    let fieldsSeen = 0;
    const notItself: string[] = [];
    const check = (node: SyntaxNode, file: string): void => {
      for (const field of of.fields) {
        const child = node.childForFieldName(field);
        if (!child) continue;
        fieldsSeen++;
        if (!node.children.includes(child)) notItself.push(`${file}: ${node.type}.${field} at ${node.startIndex}`);
      }
      for (const child of node.namedChildren) if (!node.children.includes(child)) notItself.push(`${file}: a named child of ${node.type} at ${child.startIndex}`);
      for (const child of node.children) {
        if (child.parent !== node) notItself.push(`${file}: the parent of ${child.type} at ${child.startIndex}`);
        check(child, file);
      }
    };
    for (const { path, source } of fixtures(of)) check(plainTree(parse(source, of), source), path);
    expect(fieldsSeen).toBeGreaterThan(300);
    expect(notItself).toEqual([]);
  });
});

describe('a Python file read again', () => {
  // What the parser's own nodes got wrong on some runs: a try's body met again among its children
  const source = [
    'import os',
    '',
    'def load(name):',
    '    try:',
    '        from fast_json import loads',
    '        import fast_yaml',
    '        def inner(x):',
    '            return loads(x)',
    '    except ImportError:',
    '        loads = None',
    '    else:',
    '        import fast_extra',
    '    finally:',
    '        os.environ.get("LOADER_MODE")',
    '    return loads',
    '',
  ].join('\n');

  it('reads what a try holds once', () => {
    const facts = extractPython('pkg/load.py', source);
    expect(facts.imports.map((i) => i.specifier).sort()).toEqual(['fast_extra', 'fast_json', 'fast_yaml', 'os']);
    expect(facts.symbols.map((s) => s.name).sort()).toEqual(['inner', 'load']);
    expect(facts.envVars.map((e) => e.name)).toEqual(['LOADER_MODE']);
  });

  it('gives the same facts every time', () => {
    const first = JSON.stringify(extractPython('pkg/load.py', source));
    for (let again = 0; again < 20; again++) expect(JSON.stringify(extractPython('pkg/load.py', source))).toBe(first);
  });
});
