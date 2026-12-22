/**
 * A TypeScript or JavaScript file parsed for reading, within what a file
 * may be.
 *
 * The walks that read a file go as deep as its syntax is nested, and how
 * deep they can go before the stack runs out depends on what ran before: a
 * second analysis by the same process reads deeper than the first, a worker
 * thread deeper than the main one, a caller that is itself deep less. The
 * same file was read or not by where and when it was read. A file nested
 * deeper than {@link MAX_SOURCE_DEPTH} is refused, the same way everywhere:
 * of 10,663 files of 26 real projects the deepest written by hand has 58
 * levels, and the deepest of all, a minified bundle, 225.
 *
 * And the parser is put back as it was after a file it did not finish. It
 * keeps what it learned of the text it was reading (where no arrow function
 * starts) until a parse ends; one that ran out of stack left it for the
 * next file, whose `(req, res) => …` at those places were then read as
 * expressions in parentheses, and whose routes were lost without a word.
 */

import ts from 'typescript';

export const MAX_SOURCE_DEPTH = 500;

const TOO_DEEP = `its code is nested more than ${MAX_SOURCE_DEPTH} levels deep`;

/** Whether a tree is deeper than `most` levels, found with a list of what is still to visit, never by going down with the stack. */
function deeperThan(root: ts.Node, most: number): boolean {
  const pending: Array<{ node: ts.Node; depth: number }> = [{ node: root, depth: 1 }];
  for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
    const depth = at.depth + 1;
    if (depth > most + 1) return true;
    ts.forEachChild(at.node, (child) => { pending.push({ node: child, depth }); });
  }
  return false;
}

/** How a file is parsed, by its name: with JSX or without, as TypeScript or as JavaScript. */
export function scriptKindOf(path: string): ts.ScriptKind {
  if (/\.tsx$/i.test(path)) return ts.ScriptKind.TSX;
  if (/\.jsx$/i.test(path)) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/i.test(path)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/** The parser forgets a parse it did not finish: a parse that ends leaves nothing behind for the next. */
export function forgetTypeScriptParse(): void {
  try {
    ts.createSourceFile('forgotten.ts', '', ts.ScriptTarget.Latest, false);
  } catch {
    // an empty text parses: nothing to do if the runtime itself has no stack left
  }
}

/**
 * A file's syntax tree, or an error that says the file is nested deeper
 * than a file is read: whether the parser's own descent ran out of stack or
 * the tree it made is deeper than {@link MAX_SOURCE_DEPTH}.
 */
export function parseSource(path: string, content: string, setParentNodes: boolean, kind: ts.ScriptKind): ts.SourceFile {
  let source: ts.SourceFile;
  try {
    source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, setParentNodes, kind);
  } catch (err) {
    forgetTypeScriptParse();
    if (err instanceof RangeError) throw new Error(TOO_DEEP);
    throw err;
  }
  if (deeperThan(source, MAX_SOURCE_DEPTH)) throw new Error(TOO_DEEP);
  return source;
}

/**
 * How deep a configuration written as JSON with comments (a `tsconfig`,
 * Biome's) may nest. Its reader goes down with the stack as the code's
 * does: it ran out at 539 levels on the main thread and at 9,204 in a
 * worker, so the same file was read or not by where it was read. No
 * configuration measured nests a tenth of this.
 */
export const MAX_CONFIG_DEPTH = 100;

/** Whether a text opens more than `most` brackets it has not closed, outside its strings and comments. */
function nestsDeeperThan(text: string, most: number): boolean {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
    } else if (c === '[' || c === '{') {
      if (++depth > most) return true;
    } else if (c === ']' || c === '}') depth--;
  }
  return false;
}

/**
 * What a configuration written as JSON with comments and trailing commas
 * holds (TypeScript's own reader takes both), or an error that says it is
 * nested deeper than {@link MAX_CONFIG_DEPTH}. A text that is not such
 * JSON gives what the reader made of it, as before.
 */
export function parseConfigText(path: string, content: string): unknown {
  if (nestsDeeperThan(content, MAX_CONFIG_DEPTH)) throw new Error(`its data is nested more than ${MAX_CONFIG_DEPTH} levels deep`);
  const config: unknown = ts.parseConfigFileTextToJson(path, content).config;
  return config;
}
