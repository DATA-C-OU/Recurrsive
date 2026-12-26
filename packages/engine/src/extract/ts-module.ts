/**
 * What a TypeScript or JavaScript module takes from others and gives to
 * them: the imports a compiler drops, the names each import takes, what a
 * re-export passes on, and the module's own exports with whether it uses
 * them itself. Syntax only, as the rest of the extractor.
 */

import { addUnder } from '@recurrsive/core';
import ts from 'typescript';
import type { ExportFact, ExportKind } from '@recurrsive/core';
import { safeMarkupOf } from './ts-markup.js';
import { bindingNames, hasModifier, isCallback, isWrittenText } from './ts-syntax.js';

/** Whether an identifier is read as a value: not a type, not a property's or declaration's name. */
function isValueReference(id: ts.Identifier): boolean {
  const parent = id.parent;
  if ((ts.isPropertyAccessExpression(parent) && parent.name === id) || (ts.isQualifiedName(parent) && parent.right === id)) return false;
  if ((ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent)
    || ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent) || ts.isEnumMember(parent)
    || ts.isGetAccessor(parent) || ts.isSetAccessor(parent) || ts.isJsxAttribute(parent)) && parent.name === id) return false;
  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent) || ts.isExportSpecifier(parent)) return false;
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return false;
  for (let n: ts.Node = id; n.parent && !ts.isSourceFile(n); n = n.parent) {
    const p = n.parent;
    // class A extends B: B is read at run time; implements and interface extends are types
    if (ts.isHeritageClause(p)) return p.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(p.parent);
    if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return false;
    if (ts.isInterfaceDeclaration(p) || ts.isTypeAliasDeclaration(p)) return false;
    if (ts.isExpressionStatement(p) || ts.isBlock(p)) return true;
  }
  return true;
}

/**
 * The import declarations a TypeScript compiler drops: every binding they
 * bring in is used only as a type (or not at all), so the module is never
 * loaded at run time. Babel, SWC and esbuild drop the same ones. Plain
 * JavaScript keeps every import.
 */
export function erasedImports(sf: ts.SourceFile, path: string): Set<ts.ImportDeclaration> {
  if (!/\.[cm]?tsx?$/.test(path)) return new Set();
  const { erasable, bindings } = erasableImports(sf);
  if (bindings.size === 0) return erasable;
  const visit = (node: ts.Node): void => {
    for (const decl of importsKeptBy(node, bindings)) erasable.delete(decl);
    ts.forEachChild(node, visit);
  };
  for (const st of sf.statements) if (!ts.isImportDeclaration(st)) visit(st);
  return erasable;
}

/**
 * The imports that may be erased, and the value bindings each brings in by local name. A side-effect
 * import and `import {} from` are kept as written; `import type` (and a type-only element) brings in
 * no value.
 */
function erasableImports(sf: ts.SourceFile): { erasable: Set<ts.ImportDeclaration>; bindings: Map<string, ts.ImportDeclaration> } {
  const erasable = new Set<ts.ImportDeclaration>();
  const bindings = new Map<string, ts.ImportDeclaration>();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st)) continue;
    const clause = st.importClause;
    if (!clause || clause.isTypeOnly) continue;
    const nb = clause.namedBindings;
    const named = nb && ts.isNamedImports(nb) ? nb.elements : undefined;
    const names = [
      ...(clause.name ? [clause.name.text] : []),
      ...(nb && ts.isNamespaceImport(nb) ? [nb.name.text] : []),
      ...(named ?? []).filter((el) => !el.isTypeOnly).map((el) => el.name.text),
    ];
    if (names.length === 0 && !named?.length) continue;
    erasable.add(st);
    for (const name of names) bindings.set(name, st);
  }
  return { erasable, bindings };
}

/**
 * The imports a node keeps at run time: JSX compiles to calls on its factory (React.createElement,
 * h) and keeps that import; a value reference keeps its binding's; `export { A }` of an imported
 * binding re-exports it (TypeScript cannot tell here whether A is a type), while `export { A } from
 * './x'` names another module's A, not this one's.
 */
function importsKeptBy(node: ts.Node, bindings: ReadonlyMap<string, ts.ImportDeclaration>): ts.ImportDeclaration[] {
  const of = (name: string): ts.ImportDeclaration[] => {
    const decl = bindings.get(name);
    return decl ? [decl] : [];
  };
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return [...of('React'), ...of('h')];
  if (ts.isIdentifier(node)) return isValueReference(node) ? of(node.text) : [];
  if (ts.isShorthandPropertyAssignment(node)) return of(node.name.text);
  if (ts.isExportSpecifier(node)) {
    const id = node.propertyName ?? node.name;
    const local = !node.isTypeOnly && !node.parent.parent.isTypeOnly && !node.parent.parent.moduleSpecifier;
    return local && ts.isIdentifier(id) ? of(id.text) : [];
  }
  return [];
}

/** The names an import takes from its module, as the module exports them: `default`, each named import's own name, `*` for the whole module. None for an import made for its effect. */
export function importedNames(node: ts.ImportDeclaration): string[] {
  const clause = node.importClause;
  if (!clause) return [];
  const names: string[] = [];
  if (clause.name) names.push('default');
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamespaceImport(bindings)) names.push('*');
  if (bindings && ts.isNamedImports(bindings)) for (const el of bindings.elements) names.push((el.propertyName ?? el.name).text);
  return names;
}

/**
 * The names an import declaration gives what it takes, as this file's name →
 * the name the module exports it under (`import { a as b }` is `{ b: 'a' }`,
 * `import x` is `{ x: 'default' }`, `import * as ns` is `{ ns: '*' }`). Names
 * imported only as types are bound too: a declared type says what a value is.
 */
export function importBindings(node: ts.ImportDeclaration): Record<string, string> {
  const clause = node.importClause;
  const bindings: Record<string, string> = {};
  if (!clause) return bindings;
  if (clause.name) bindings[clause.name.text] = 'default';
  const named = clause.namedBindings;
  if (named && ts.isNamespaceImport(named)) bindings[named.name.text] = '*';
  if (named && ts.isNamedImports(named)) for (const el of named.elements) bindings[el.name.text] = (el.propertyName ?? el.name).text;
  return bindings;
}

/**
 * The names a `require('x')` or an awaited `import('x')` is kept under:
 * `const m = require('x')` is `{ m: '*' }`, `const { a, b: c } = await
 * import('x')` is `{ a: 'a', c: 'b' }`. None when it is not kept in a
 * declaration, or when an `import('x')` is kept as the promise it gives.
 */
export function loadBindings(call: ts.CallExpression): Record<string, string> {
  let node: ts.Node = call;
  let awaited = false;
  while (ts.isAwaitExpression(node.parent) || ts.isParenthesizedExpression(node.parent)) {
    awaited ||= ts.isAwaitExpression(node.parent);
    node = node.parent;
  }
  const parent = node.parent;
  if (!ts.isVariableDeclaration(parent) || parent.initializer !== node) return {};
  if (call.expression.kind === ts.SyntaxKind.ImportKeyword && !awaited) return {};
  if (ts.isIdentifier(parent.name)) return { [parent.name.text]: '*' };
  const bindings: Record<string, string> = {};
  if (!ts.isObjectBindingPattern(parent.name)) return bindings;
  for (const el of parent.name.elements) {
    const taken = el.propertyName ?? el.name;
    if (!el.dotDotDotToken && ts.isIdentifier(el.name) && ts.isIdentifier(taken)) bindings[el.name.text] = taken.text;
  }
  return bindings;
}

/** What an `export … from` passes on: the name it is exported under here → the name it has in the module it comes from (`*` for all of it). */
export function reexportedNames(node: ts.ExportDeclaration): Record<string, string> {
  const clause = node.exportClause;
  if (!clause) return { '*': '*' }; // export * from
  if (ts.isNamespaceExport(clause)) return { [clause.name.text]: '*' }; // export * as ns from
  return Object.fromEntries(clause.elements.map((el) => [el.name.text, (el.propertyName ?? el.name).text]));
}

/** What a top-level declaration is, for an export of it. */
function exportKindOf(node: ts.Node): ExportKind {
  if (ts.isFunctionDeclaration(node)) return 'function';
  if (ts.isClassDeclaration(node)) return 'class';
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return 'type';
  if (ts.isVariableDeclaration(node) && node.initializer) {
    let init: ts.Expression = node.initializer;
    while (ts.isParenthesizedExpression(init) || ts.isAsExpression(init) || ts.isSatisfiesExpression(init)) init = init.expression;
    if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) return 'function';
    if (ts.isClassExpression(init)) return 'class';
  }
  return 'value';
}

/**
 * The names a `require('x')` or `import('x')` call takes from the module,
 * where the code says so at the call: `(await import('x')).name`,
 * `require('x').name`, `const { a, b: c } = await import('x')`. Anything
 * else (the module kept in a variable, passed on, spread) takes all of it.
 */
export function takenFrom(call: ts.CallExpression): string[] {
  let node: ts.Node = call;
  let awaited = false;
  while (ts.isAwaitExpression(node.parent) || ts.isParenthesizedExpression(node.parent)) {
    awaited ||= ts.isAwaitExpression(node.parent);
    node = node.parent;
  }
  // `import('x')` gives a promise: what is read from it before an await is the promise's, not the module's
  if (call.expression.kind === ts.SyntaxKind.ImportKeyword && !awaited) return ['*'];
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) return [parent.name.text];
  if (ts.isVariableDeclaration(parent) && parent.initializer === node && ts.isObjectBindingPattern(parent.name)) {
    const names: string[] = [];
    for (const el of parent.name.elements) {
      const name = el.propertyName ?? el.name;
      if (el.dotDotDotToken || !ts.isIdentifier(name)) return ['*'];
      names.push(name.text);
    }
    return names;
  }
  return ['*'];
}

/** What a module's own statements declare and export, before anything is known about use. */
interface ModuleNames {
  /** Each top-level name: what it is, and the node that declares it. */
  locals: Map<string, { kind: ExportKind; node: ts.Node }>;
  /** Each export: the name it has outside, the local name behind it when there is one, and where it is written. */
  exported: Array<{ name: string; local?: string; kind?: ExportKind; node: ts.Node }>;
  /** The names exported so far, for asking whether one is without reading the list. */
  exportedNames: Set<string>;
  /** Statements whose identifiers are not uses: `export { a }`, `export default a`. */
  exportStatements: ts.Node[];
}

/** Records one export of a module. */
function exportAs(into: ModuleNames, entry: ModuleNames['exported'][number]): void {
  into.exported.push(entry);
  into.exportedNames.add(entry.name);
}

type NamedDeclaration = ts.FunctionDeclaration | ts.ClassDeclaration | ts.InterfaceDeclaration | ts.TypeAliasDeclaration | ts.EnumDeclaration | ts.ModuleDeclaration;

const isNamedDeclaration = (st: ts.Statement): st is NamedDeclaration =>
  ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st) || ts.isModuleDeclaration(st);

/** `export const a = …, { b, c } = …`: every name the statement binds. */
function variableNames(st: ts.VariableStatement, into: ModuleNames): void {
  const isExport = hasModifier(st, ts.SyntaxKind.ExportKeyword);
  for (const d of st.declarationList.declarations) {
    const kind = ts.isIdentifier(d.name) ? exportKindOf(d) : 'value';
    for (const name of bindingNames(d.name)) {
      into.locals.set(name, { kind, node: d });
      if (isExport) exportAs(into, { name, local: name, kind, node: d });
    }
  }
}

/** `export function f`, `export default class`, `export interface I`… */
function declarationName(st: NamedDeclaration, into: ModuleNames): void {
  const name = st.name && ts.isIdentifier(st.name) ? st.name.text : undefined;
  const kind = exportKindOf(st);
  // The first declaration of a name is the one kept: an overload's signatures come before its body
  if (name && !into.locals.has(name)) into.locals.set(name, { kind, node: st });
  if (!hasModifier(st, ts.SyntaxKind.ExportKeyword)) return;
  const outside = hasModifier(st, ts.SyntaxKind.DefaultKeyword) ? 'default' : name;
  if (!outside || into.exportedNames.has(outside)) return;
  exportAs(into, { name: outside, ...(name ? { local: name } : {}), kind, node: st });
}

/** `export default <expression>;` and `export = <expression>`. */
function assignedExport(st: ts.ExportAssignment, into: ModuleNames): void {
  into.exportStatements.push(st);
  const local = ts.isIdentifier(st.expression) ? st.expression.text : undefined;
  exportAs(into, { name: 'default', ...(local ? { local } : { kind: 'value' as const }), node: st });
}

/** `export { a, b as c }` of the module's own names (`export … from` is an import, read elsewhere). */
function listedExports(st: ts.ExportDeclaration, into: ModuleNames): void {
  if (st.moduleSpecifier || !st.exportClause || !ts.isNamedExports(st.exportClause)) return;
  into.exportStatements.push(st);
  for (const el of st.exportClause.elements) {
    exportAs(into, { name: el.name.text, local: (el.propertyName ?? el.name).text, ...(st.isTypeOnly || el.isTypeOnly ? { kind: 'type' as const } : {}), node: el });
  }
}

function moduleNames(sf: ts.SourceFile): ModuleNames {
  const names: ModuleNames = { locals: new Map(), exported: [], exportedNames: new Set(), exportStatements: [] };
  for (const st of sf.statements) {
    if (ts.isVariableStatement(st)) variableNames(st, names);
    else if (isNamedDeclaration(st)) declarationName(st, names);
    else if (ts.isExportAssignment(st)) assignedExport(st, names);
    else if (ts.isExportDeclaration(st)) listedExports(st, names);
  }
  return names;
}

/** Where each of the given names is written in the file. */
function positionsOf(sf: ts.SourceFile, names: ReadonlySet<string>): Map<string, number[]> {
  const written = new Map<string, number[]>();
  if (names.size === 0) return written;
  const walk = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && names.has(node.text)) addUnder(written, node.text, node.getStart(sf));
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return written;
}

/**
 * The names a module exports from its own code, and whether its own code
 * uses each of them: an identifier of that name outside the declaration
 * itself and outside the statements that export it. (A name used only inside
 * its own body, as a recursive function's is, is not used.) Use is told by
 * name: another binding of the same name elsewhere in the module counts as
 * one, so what reads this errs towards "used".
 */
export function exportsOf(sf: ts.SourceFile, path: string): ExportFact[] {
  const { locals, exported, exportStatements } = moduleNames(sf);
  if (exported.length === 0) return [];
  const written = positionsOf(sf, new Set(exported.flatMap((e) => (e.local ? [e.local] : []))));
  const inside = (pos: number, node: ts.Node): boolean => pos >= node.getStart(sf) && pos < node.getEnd();
  // An overloaded function is declared several times under one name: all of them are its declaration
  const declared = new Map<string, ts.Statement[]>();
  for (const st of sf.statements) if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) addUnder(declared, st.name.text, st);
  // The statements that export stand one after another in the file: the one a place is in, if any, is the last that starts at or before it
  const exporting = exportStatements.map((st) => ({ from: st.getStart(sf), to: st.getEnd() }));
  const inExportStatement = (pos: number): boolean => {
    let low = 0;
    let high = exporting.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (exporting[mid]!.from <= pos) low = mid + 1;
      else high = mid;
    }
    return low > 0 && pos < exporting[low - 1]!.to;
  };

  return exported.map((e) => {
    const local = e.local ? locals.get(e.local) : undefined;
    const own = [...(local ? [local.node] : []), ...(e.local ? declared.get(e.local) ?? [] : [])];
    const usedLocally = !!e.local && (written.get(e.local) ?? []).some((pos) => !inExportStatement(pos) && !own.some((node) => inside(pos, node)));
    const at = sf.getLineAndCharacterOfPosition((local?.node ?? e.node).getStart(sf));
    return {
      file: path,
      name: e.name,
      kind: e.kind ?? local?.kind ?? 'value',
      loc: { file: path, line: at.line + 1, column: at.character + 1 },
      usedLocally,
      ...(e.local ? { local: e.local } : {}),
      ...textKept(local?.node ?? e.node),
    };
  });
}

/** Whether an export is a constant that is text written in the code, or a function that gives safe markup, and the names other files give that takes. */
function textKept(node: ts.Node): Pick<ExportFact, 'written' | 'safeMarkup'> {
  const value = ts.isExportAssignment(node) ? node.expression
    : ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.parent.flags & ts.NodeFlags.Const ? node.initializer : undefined;
  const fn = ts.isFunctionDeclaration(node) ? node : isCallback(value) ? value : undefined;
  const safeMarkup = fn && safeMarkupOf(fn);
  if (safeMarkup) return { safeMarkup };
  const elsewhere = new Set<string>();
  return value && isWrittenText(value, elsewhere) ? { written: [...elsewhere].sort() } : {};
}
