/**
 * What a function's code is, whoever wrote it down and however it is laid
 * out: a fingerprint of its parameters and its body, without comments, line
 * breaks, trailing commas or the kind of quotes, and of what the names in it
 * stand for in its own file. Two functions with one fingerprint are one
 * function written twice, whatever each is called.
 *
 * What the names stand for matters as much as the text: a dozen queries that
 * each say `runQuery({ postgres: () => relational(…args) })` read the same,
 * and each means the `relational` of its own file. A name declared in the
 * file is read as what it is declared as; one that is imported, as the module
 * it comes from.
 */

import { createHash } from 'node:crypto';
import ts from 'typescript';
import type { SymbolFact } from '@recurrsive/core';
import { BUILT_IN } from './go-scopes.js';
import type { SyntaxNode } from './syntax-tree.js';

type Written = Pick<SymbolFact, 'written'>;

/** The names, values and signs of some code, and which of the names stand for something outside it. */
interface Said {
  words: string[];
  names: Set<string>;
}

class Saying implements Said {
  readonly words: string[] = [];
  readonly names = new Set<string>();

  /** A keyword or a sign; those that a layout adds or leaves out say nothing. */
  sign(text: string): void {
    if (text !== ',' && text !== ';') this.words.push(text);
  }

  /** What stands between names and values: keywords and signs, with the comments that may be there. */
  between(text: string): void {
    for (const [word] of text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ').matchAll(/[\w$]+|[^\s\w$]/g)) this.sign(word);
  }

  name(text: string): void {
    this.words.push(text);
    this.names.add(text);
  }
}

/** What a file says at its top: the code of each thing it declares, and the module each imported name is from. */
interface Module {
  declared: Map<string, () => Said>;
  imported: Map<string, string>;
}

/** The functions of one file, each told by its code. */
export class WrittenCode {
  private readonly told = new Map<string, string>();
  private readonly telling = new Set<string>();

  constructor(private readonly module: Module) {}

  /** What a name of the file stands for; nothing for one it neither declares nor imports. */
  private standsFor(name: string): string | undefined {
    const from = this.module.imported.get(name);
    if (from !== undefined) return from;
    const declared = this.module.declared.get(name);
    if (!declared) return undefined;
    const known = this.told.get(name);
    if (known !== undefined) return known;
    if (this.telling.has(name)) return 'itself'; // two that call each other
    this.telling.add(name);
    const told = this.hashOf(declared());
    this.telling.delete(name);
    this.told.set(name, told);
    return told;
  }

  private hashOf({ words, names }: Said, itself?: string): string {
    const hash = createHash('sha256');
    for (const word of words) hash.update(word).update('\0');
    for (const name of [...names].sort()) {
      const stands = name === itself ? 'itself' : this.standsFor(name);
      if (stands !== undefined) hash.update(`\n${name === itself ? '' : name}=${stands}`);
    }
    return hash.digest('hex').slice(0, 16);
  }

  /** A function by its name in the file (what it calls itself by, where it does). @param called - The names it calls, where some may be declared in another file. */
  fact(said: Said, name: string, called: ReadonlySet<string> = new Set()): Written {
    const calls = [...called].filter((c) => c !== name && !this.module.imported.has(c) && !this.module.declared.has(c)).sort();
    return { written: { hash: this.hashOf(said, name), tokens: said.words.length, ...(calls.length > 0 ? { calls } : {}) } };
  }
}

/** The last part of a module's address: one module is reached by many (`./dates`, `@/lib/dates`, `../../lib/dates.js`). */
const moduleName = (address: string): string => address.replace(/\.[cm]?[jt]sx?$/, '').replace(/\/index$/, '').split('/').at(-1) ?? address;

// ── TypeScript and JavaScript ────────────────────────────────────────────

/** Whether a name is asked of something else (`a.name`, `{ name: 1 }`, `<a name="">`), and so stands for nothing by itself. */
function isOfAnother(node: ts.Identifier): boolean {
  const { parent } = node;
  return (ts.isPropertyAccessExpression(parent) && parent.name === node) || (ts.isPropertyAssignment(parent) && parent.name === node)
    || ts.isJsxAttribute(parent) || ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent) || (ts.isBindingElement(parent) && parent.propertyName === node);
}

function readTs(nodes: ReadonlyArray<ts.Node | undefined>, sf: ts.SourceFile): Said {
  const said = new Saying();
  const read = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) { said.words.push(JSON.stringify(node.text)); return; }
    if (ts.isJsxText(node)) { const text = node.text.replace(/\s+/g, ' ').trim(); if (text) said.words.push(text); return; }
    if (ts.isIdentifier(node)) { if (isOfAnother(node)) said.words.push(node.text); else said.name(node.text); return; }
    if (ts.isPrivateIdentifier(node) || ts.isLiteralExpression(node) || ts.isTemplateLiteralToken(node)) { said.words.push(node.getText(sf)); return; }
    let at = node.getStart(sf);
    ts.forEachChild(node, (child) => {
      const start = child.getStart(sf);
      if (start > at) said.between(sf.text.slice(at, start));
      read(child);
      at = child.end;
    });
    if (node.end > at) said.between(sf.text.slice(at, node.end));
  };
  for (const node of nodes) if (node) { read(node); said.sign('|'); }
  return said;
}

/** The names an import statement binds, each with the module it is from and what it is called there. */
function importedTs({ importClause, moduleSpecifier }: ts.ImportDeclaration): Array<[string, string]> {
  const from = moduleName((moduleSpecifier as ts.StringLiteral).text);
  const { name, namedBindings } = importClause ?? {};
  const itself: Array<[string, string]> = name ? [[name.text, `${from}#default`]] : [];
  if (!namedBindings) return itself;
  if (ts.isNamespaceImport(namedBindings)) return [...itself, [namedBindings.name.text, `${from}#*`]];
  return [...itself, ...namedBindings.elements.map((e): [string, string] => [e.name.text, `${from}#${(e.propertyName ?? e.name).text}`])];
}

/** The names a statement declares at the top of a module, each with the code that says what it is. */
function declaredTs(st: ts.Statement): Array<[string, Array<ts.Node | undefined>]> {
  if (ts.isFunctionDeclaration(st)) return st.name ? [[st.name.text, [...st.parameters, st.body]]] : [];
  if (ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) return st.name ? [[st.name.text, [st]]] : [];
  if (!ts.isVariableStatement(st)) return [];
  return st.declarationList.declarations.flatMap(({ name, initializer }) => (ts.isIdentifier(name) ? [[name.text, [initializer]] as [string, Array<ts.Node | undefined>]] : []));
}

/** What the top of a module declares and imports. */
export function moduleOfTs(sf: ts.SourceFile): WrittenCode {
  return new WrittenCode({
    imported: new Map(sf.statements.filter(ts.isImportDeclaration).flatMap(importedTs)),
    declared: new Map(sf.statements.flatMap(declaredTs).map(([name, code]) => [name, () => readTs(code, sf)])),
  });
}

/** A function of TypeScript or JavaScript; nothing for what has no body. */
export function writtenTs(fn: ts.Node, name: string, module: WrittenCode, sf: ts.SourceFile): Written {
  if (!ts.isFunctionLike(fn) || !('body' in fn) || !fn.body) return {};
  const modifiers = ts.canHaveModifiers(fn) ? (ts.getModifiers(fn) ?? []) : [];
  return module.fact(readTs([...modifiers.filter((m) => m.kind === ts.SyntaxKind.AsyncKeyword), ...fn.parameters, fn.body as ts.Node], sf), name);
}

// ── Python and Go ────────────────────────────────────────────────────────

/** The text a Python function begins with to say what it does: a comment, in its language. */
const isDocstring = (n: SyntaxNode): boolean => n.type === 'expression_statement' && n.parent?.type === 'block' && n.parent.namedChildren[0] === n && n.namedChildren.length === 1 && n.namedChildren[0]!.type === 'string';

/** A name that stands for something by itself: not an attribute (`a.name`), nor the name of an argument (`f(name=1)`). */
const isOwnName = (n: SyntaxNode): boolean => (n.type === 'identifier' || n.type === 'type_identifier' || n.type === 'package_identifier')
  && !(n.parent?.type === 'attribute' && n.parent.childForFieldName('attribute') === n) && !(n.parent?.type === 'keyword_argument' && n.parent.childForFieldName('name') === n);

function readTree(nodes: ReadonlyArray<SyntaxNode | null>): Said {
  const said = new Saying();
  const read = (node: SyntaxNode): void => {
    if (node.type === 'comment' || isDocstring(node)) return;
    if (isOwnName(node)) return said.name(node.text);
    if (node.children.length === 0) { const text = node.text.trim(); if (text) said.sign(text); return; }
    // Python says where a block ends by its layout alone
    const block = node.type === 'block';
    if (block) said.sign('{');
    let at = node.startIndex;
    for (const child of node.children) {
      // What the grammar names no node for: the text of a string, in some
      const skipped = child.startIndex > at ? node.text.slice(at - node.startIndex, child.startIndex - node.startIndex).trim() : '';
      if (skipped) said.words.push(skipped);
      read(child);
      at = child.endIndex;
    }
    if (block) said.sign('}');
  };
  for (const node of nodes) if (node) { read(node); said.sign('|'); }
  return said;
}

/** The names an import statement of Python binds, each with where it is from. */
function importedPython(st: SyntaxNode): Array<[string, string]> {
  const module = st.childForFieldName('module_name'); // `from module import …`
  return st.namedChildren.filter((n) => n !== module && (n.type === 'dotted_name' || n.type === 'aliased_import')).map((n): [string, string] => {
    const name = n.childForFieldName('name')?.text ?? n.text;
    const bound = n.childForFieldName('alias')?.text ?? name;
    return module ? [bound, `${module.text.split('.').at(-1)}#${name}`] : [bound.split('.')[0]!, name];
  });
}

/** The name a statement declares at the top of a Python module, with the code that says what it is. */
function declaredPython(top: SyntaxNode): Array<[string, Array<SyntaxNode | null>]> {
  const st = (top.type === 'decorated_definition' ? top.childForFieldName('definition') : null) ?? top;
  if (st.type === 'function_definition' || st.type === 'class_definition') return [[st.childForFieldName('name')!.text, [st.childForFieldName('parameters'), st.childForFieldName('superclasses'), st.childForFieldName('body')]]];
  const assigned = st.type === 'expression_statement' && st.namedChildren[0]?.type === 'assignment' ? st.namedChildren[0] : null;
  const name = assigned?.childForFieldName('left');
  return name?.type === 'identifier' ? [[name.text, [assigned!.childForFieldName('right')]]] : [];
}

/** What the top of a Python module declares and imports. */
export function moduleOfPython(root: SyntaxNode): WrittenCode {
  return new WrittenCode({
    imported: new Map(root.namedChildren.filter((st) => st.type === 'import_from_statement' || st.type === 'import_statement').flatMap(importedPython)),
    declared: new Map(root.namedChildren.flatMap(declaredPython).map(([name, code]) => [name, () => readTree(code)])),
  });
}

/** The specs of a Go declaration, in parentheses or not. */
const specsIn = (n: SyntaxNode): SyntaxNode[] => n.namedChildren.flatMap((c) => (c.type.endsWith('_spec_list') ? specsIn(c) : c.type.endsWith('_spec') ? [c] : []));

/** The names a statement declares at the top of a Go file, each with the code that says what it is. */
function declaredGo(st: SyntaxNode): Array<[string, Array<SyntaxNode | null>]> {
  if (st.type === 'function_declaration') return [[st.childForFieldName('name')!.text, [st.childForFieldName('parameters'), st.childForFieldName('body')]]];
  if (!/^(const|var|type)_declaration$/.test(st.type)) return [];
  return specsIn(st).flatMap((spec) => { const name = spec.childForFieldName('name'); return name ? [[name.text, [spec.childForFieldName('type'), spec.childForFieldName('value')]] as [string, Array<SyntaxNode | null>]] : []; });
}

/** What a Go file declares and imports; what the rest of its package declares is asked where the package is known. */
export function moduleOfGo(root: SyntaxNode): WrittenCode {
  const imports = root.namedChildren.filter((st) => st.type === 'import_declaration').flatMap(specsIn);
  return new WrittenCode({
    imported: new Map(imports.map((spec): [string, string] => { const path = spec.childForFieldName('path')?.text.slice(1, -1) ?? ''; return [spec.childForFieldName('name')?.text ?? path.split('/').at(-1)!, path]; })),
    declared: new Map(root.namedChildren.flatMap(declaredGo).map(([name, code]) => [name, () => readTree(code)])),
  });
}

/** A function of Python. */
export function writtenPython(fn: SyntaxNode, name: string, module: WrittenCode): Written {
  return module.fact(readTree([fn.children[0]?.type === 'async' ? fn.children[0] : null, fn.childForFieldName('parameters'), fn.childForFieldName('body')]), name);
}

/** The functions some code of Go calls by their name alone: its package's. */
function calledBy(node: SyntaxNode, names = new Set<string>()): Set<string> {
  const callee = node.type === 'call_expression' ? node.childForFieldName('function') : null;
  if (callee?.type === 'identifier' && !BUILT_IN.has(callee.text)) names.add(callee.text);
  for (const child of node.namedChildren) calledBy(child, names);
  return names;
}

/** A function of Go; nothing for one written elsewhere (in assembly). */
export function writtenGo(fn: SyntaxNode, name: string, module: WrittenCode): Written {
  const body = fn.childForFieldName('body');
  return body ? module.fact(readTree([fn.childForFieldName('parameters'), body]), name, calledBy(body)) : {};
}
