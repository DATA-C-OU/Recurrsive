#!/usr/bin/env node
/**
 * Which code answers each of the questions that a kept result raises when the
 * product is upgraded: would the same code make the same findings, read the
 * same facts of a file, say the same of where a project stands. The answer is
 * a hash of the modules that can change it, and of no other: a release that
 * words a report differently has not analyzed anything differently.
 *
 * The modules are found, not listed: from the module that gives the answer,
 * every name it imports is followed to the module that declares it, through
 * whatever re-exports it. A type is no code. Comments are left out.
 *
 *   node scripts/made-by.mjs        (part of the build) writes dist/made-by.json
 */

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { PRODUCT } from '../../core/src/product.ts';

const { join, relative } = posix; // as TypeScript names files, on every system
const PACKAGES = resolve(fileURLToPath(new URL('../..', import.meta.url))).replaceAll('\\', '/');

/** Each question, and the module whose answer is kept. */
export const QUESTIONS = {
  findings: 'engine/src/pipeline.ts',
  facts: 'engine/src/file-reader.ts',
  standing: 'engine/src/inbox.ts',
};

/** What the code is read with: another version of one may read a file another way. */
const PARSERS = ['typescript', 'tree-sitter', 'tree-sitter-python', 'tree-sitter-go'];
const require = createRequire(import.meta.url);
const parsers = () => PARSERS.map((name) => `${name}@${require(`${name}/package.json`).version}`).join('\n');

/** The workspace's packages the engine is built from, itself first. */
function packagesOf(name = 'engine', found = new Set()) {
  if (found.has(name)) return found;
  found.add(name);
  const { dependencies = {} } = JSON.parse(readFileSync(join(PACKAGES, name, 'package.json'), 'utf8'));
  for (const dependency of Object.keys(dependencies)) {
    const [, own] = new RegExp(`^${PRODUCT.scope}/(.+)$`).exec(dependency) ?? [];
    if (own && existsSync(join(PACKAGES, own, 'src'))) packagesOf(own, found);
  }
  return found;
}

/** The program of those packages, read from their sources. */
function programOf(names) {
  const roots = names.flatMap((name) => {
    const src = join(PACKAGES, name, 'src');
    return readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts') && !/(^|[\\/])__tests__[\\/]/.test(file)).map((file) => join(src, file));
  });
  return ts.createProgram(roots, {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, resolveJsonModule: true, skipLibCheck: true, noEmit: true,
    baseUrl: PACKAGES, paths: Object.fromEntries(names.map((name) => [`#${name}`, [`${name}/src/index.ts`]])),
  });
}

/** Every module reached from one, itself included: by the names it imports, each followed to where it is declared. */
function reachedFrom(entry, program) {
  const checker = program.getTypeChecker();
  const ours = (file) => file.startsWith(`${PACKAGES}/`) && !file.includes('/node_modules/');
  const reached = new Set();
  const left = [];
  const reach = (file) => { if (ours(file) && !reached.has(file)) { reached.add(file); left.push(file); } };
  const declared = (symbol, at) => {
    const real = symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
    if (!real?.declarations) throw new Error(`${relative(PACKAGES, at)}: "${symbol?.name ?? '?'}" is imported from a module that cannot be read`);
    if (real.flags & ts.SymbolFlags.Value) for (const declaration of real.declarations) reach(declaration.getSourceFile().fileName);
  };
  /** All a module gives: `import * as x`, `export *`, `import('./x')`. */
  const everything = (specifier) => {
    const module = checker.getSymbolAtLocation(specifier);
    if (!module?.valueDeclaration || !ours(module.valueDeclaration.getSourceFile().fileName)) return;
    reach(module.valueDeclaration.getSourceFile().fileName);
    for (const exported of checker.getExportsOfModule(module)) declared(exported, specifier.getSourceFile().fileName);
  };
  /** Whether a module is one of the packages': what is imported from another is not followed. */
  const follows = (specifier) => /^[.#]/.test(specifier.text);
  reach(join(PACKAGES, entry));
  while (left.length > 0) {
    const source = program.getSourceFile(left.pop());
    const visit = (node) => {
      if (ts.isImportDeclaration(node) && follows(node.moduleSpecifier)) {
        const clause = node.importClause;
        const bindings = clause?.namedBindings;
        if (!clause || (bindings && ts.isNamespaceImport(bindings) && !clause.isTypeOnly)) everything(node.moduleSpecifier);
        if (clause?.name && !clause.isTypeOnly) declared(checker.getSymbolAtLocation(clause.name), source.fileName);
        if (bindings && ts.isNamedImports(bindings) && !clause.isTypeOnly) for (const name of bindings.elements) if (!name.isTypeOnly) declared(checker.getSymbolAtLocation(name.name), source.fileName);
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly && follows(node.moduleSpecifier)) {
        if (node.exportClause && ts.isNamedExports(node.exportClause)) for (const name of node.exportClause.elements) declared(checker.getSymbolAtLocation(name.name), source.fileName);
        else everything(node.moduleSpecifier);
      } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(node.arguments[0]) && follows(node.arguments[0])) {
        everything(node.arguments[0]);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return [...reached].sort();
}

/** The files behind each question, found once: a program is read to follow the names. */
let files;
function filesBehind() {
  if (!files) {
    const program = programOf([...packagesOf()]);
    files = Object.entries(QUESTIONS).map(([question, entry]) => [question, reachedFrom(entry, program)]);
  }
  return files;
}

/** What a module does: its code without types and comments. */
const codeOf = (file, text) => (file.endsWith('.json') ? text : ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true } }).outputText);

/**
 * The version of the code behind each question, and the modules it is made of (from `packages/`).
 *
 * @param read - The text of a module; its file, when not given.
 */
export function madeBy(read = (_module, file) => readFileSync(file, 'utf8')) {
  const code = new Map();
  return Object.fromEntries(filesBehind().map(([question, reached]) => {
    const hash = createHash('sha256').update(parsers());
    const modules = reached.map((file) => {
      const module = relative(PACKAGES, file);
      if (!code.has(module)) code.set(module, codeOf(file, read(module, file)));
      hash.update(`\0${module}\0${code.get(module)}`);
      return module;
    });
    return [question, { version: hash.digest('hex').slice(0, 16), modules }];
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const versions = Object.fromEntries(Object.entries(madeBy()).map(([question, { version }]) => [question, version]));
  writeFileSync(join(PACKAGES, 'engine/dist/made-by.json'), `${JSON.stringify(versions, null, 1)}\n`);
}
