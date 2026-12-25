/**
 * Functions written more than once: which product files hold the same code,
 * told by the fingerprint each function was read with (its parameters, its
 * body and what the names in it stand for, without comments, layout or its
 * own name).
 */

import { posix } from 'node:path';
import { addUnder, inTextOrder } from '@recurrsive/core';
import type { FactLocation, SymbolFact } from '@recurrsive/core';

/** The names, values and signs a function has at least, and the lines, for its copies to be worth a word: a short one written twice says nothing. */
const TOKENS_AT_LEAST = 50;
const LINES_AT_LEAST = 8;

/** Functions that the same files hold copies of. */
export interface SharedCopies {
  /** The files, in text order: two or more. */
  files: string[];
  /** Each function once, as each of the files has it (in the files' order), the longest first. */
  functions: SymbolFact[][];
}

const lastLine = (l: FactLocation): number => l.endLine ?? l.line;
const isInside = (inner: SymbolFact, outer: SymbolFact): boolean =>
  inner !== outer && inner.loc.file === outer.loc.file && inner.loc.line >= outer.loc.line && lastLine(inner.loc) <= lastLine(outer.loc);

/** The functions written the same in several of the files asked about, by the files that share them. */
export function copiedFunctions(symbols: readonly SymbolFact[], isAsked: (file: string) => boolean): SharedCopies[] {
  // What a function calls of its package that another file declares: the same text calls another function in another package
  const ofPackage = new Map<string, string>();
  const packageOf = (s: SymbolFact): string => posix.dirname(s.loc.file);
  if (symbols.some((s) => s.written?.calls)) for (const s of symbols) if (s.written && s.kind === 'function') ofPackage.set(`${packageOf(s)}\n${s.name}`, s.written.hash);
  const codeOf = (s: SymbolFact): string => [s.written!.hash, ...(s.written!.calls ?? []).map((name) => ofPackage.get(`${packageOf(s)}\n${name}`) ?? '')].join(' ');

  const byCode = new Map<string, SymbolFact[]>();
  for (const s of symbols) if (s.written && s.written.tokens >= TOKENS_AT_LEAST && s.lineCount >= LINES_AT_LEAST && isAsked(s.loc.file)) addUnder(byCode, codeOf(s), s);
  const copied = [...byCode.values()]
    // In one file twice, it counts once here: what several files share is what no reader of one of them sees
    .map((all) => [...new Map(all.map((s) => [s.loc.file, s])).values()].sort((a, b) => inTextOrder(a.loc.file, b.loc.file)))
    .filter((copies) => copies.length > 1)
    .sort((a, b) => b[0]!.written!.tokens - a[0]!.written!.tokens || inTextOrder(a[0]!.qualifiedName, b[0]!.qualifiedName));

  // A function written inside one that is a copy is a copy with it, and is not said twice
  const said: SymbolFact[][] = [];
  for (const copies of copied) if (!said.some((outer) => copies.every((s) => outer.some((o) => isInside(s, o))))) said.push(copies);

  const byFiles = new Map<string, SymbolFact[][]>();
  for (const copies of said) addUnder(byFiles, copies.map((s) => s.loc.file).join('\n'), copies);
  return [...byFiles].map(([files, functions]) => ({ files: files.split('\n'), functions })).sort((a, b) => inTextOrder(a.files.join('\n'), b.files.join('\n')));
}
