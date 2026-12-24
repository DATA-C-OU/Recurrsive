/**
 * The packages a file loads by a name worked out as it runs
 * (`require(DRIVERS[kind])`, `import(name)`, a loader made with
 * `new Function`), or asks only the place of (`require.resolve('x')`). No
 * import names them; the names are among the file's own strings.
 */

import ts from 'typescript';
import type { PackageNamedFact } from '@recurrsive/core';
import { isPackageName, packageNameOf } from './frameworks.js';
import { chainText, stringValue } from './ts-syntax.js';

/** What text must hold for its code to load a module by a value: asked first, so that only such a file is walked once more. */
const MAY_LOAD_BY_VALUE = /\b(?:require|import)\s*\(\s*[^"'`\s)]|\b(?:require|import\.meta)\.resolve\b/;

const loadsModules = (callee: ts.Expression): boolean => callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require');

/** Whether a call loads a module, or asks for its place, other than by an import that names it. */
function loadsByValue(node: ts.CallExpression | ts.NewExpression): boolean {
  const callee = node.expression;
  const [first] = node.arguments ?? [];
  if (first && loadsModules(callee)) return stringValue(first) === undefined;
  const name = chainText(callee);
  if (name === 'require.resolve' || name === 'import.meta.resolve') return true;
  // Code given as text is code: `new Function('name', 'return import(name)')` keeps an import from being rewritten
  return (name === 'Function' || name === 'eval') && (node.arguments ?? []).some((a) => MAY_LOAD_BY_VALUE.test(stringValue(a) ?? ''));
}

/** The names a file's strings hold that can be a package's, where the file loads a module by a value; none otherwise. */
export function packagesLoadedByValue(sf: ts.SourceFile, path: string, content: string): PackageNamedFact[] {
  if (!MAY_LOAD_BY_VALUE.test(content)) return [];
  let loads = false;
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) loads ||= loadsByValue(node);
    else if (ts.isStringLiteralLike(node)) {
      const name = packageNameOf(node.text);
      if (isPackageName(name)) names.add(name);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return loads ? [...names].map((name) => ({ file: path, name })) : [];
}
