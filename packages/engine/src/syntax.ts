/**
 * Whether a file reads as what it is: code its language's parser takes, or a
 * configuration its format's does. Asked of a file before and after a change
 * that nobody has run: a rule finds nothing in code that no longer parses,
 * and that is no fix.
 */

import { posix } from 'node:path';
import { load as loadYaml } from 'js-yaml';
import ts from 'typescript';
import { isWhole } from './extract/tree-parser.js';

const throwsNot = (read: () => unknown): boolean => {
  try {
    read();
    return true;
  } catch {
    return false;
  }
};

const READERS: ReadonlyArray<readonly [RegExp, (path: string, content: string) => boolean]> = [
  // Its own parser, as `tsc` reads one file: the syntax, and nothing of the types
  [/^\.[cm]?[jt]sx?$/, (path, content) => (ts.transpileModule(content, { fileName: path, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext } }).diagnostics ?? []).length === 0],
  [/^\.pyi?$/, (_path, content) => isWhole('python', content)],
  [/^\.go$/, (_path, content) => isWhole('go', content)],
  [/^\.json$/, (_path, content) => throwsNot(() => JSON.parse(content))],
  [/^\.ya?ml$/, (_path, content) => throwsNot(() => loadYaml(content))],
];

/** Whether a file parses; undefined for what nothing here reads. */
export function parses(path: string, content: string): boolean | undefined {
  const extension = posix.extname(path).toLowerCase();
  return READERS.find(([of]) => of.test(extension))?.[1](path, content);
}
