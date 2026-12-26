"use client";

/**
 * @module Colored
 *
 * Lines of code in their language's colors, once the grammars are loaded, and
 * in one color until then. What every block of code on a page is drawn with.
 */

import { useEffect, useState } from 'react';
import { codeLanguageOf } from '@/lib/code-language';
import type { CodeKind, CodePiece } from '@/lib/highlight';

/** A line to color, and what it is known by among the lines of its block. */
export interface LineToColor {
  n: number;
  text: string;
}

const COLOR: Record<CodeKind, string> = {
  keyword: 'text-code-keyword',
  string: 'text-code-string',
  number: 'text-code-number',
  comment: 'text-code-comment',
  name: 'text-code-name',
};

/**
 * Each line's colored pieces by its number; none until the grammars are
 * loaded, or for a language without one. Each stretch is read on its own, so
 * a string cut in one does not color the next. `stretches` keeps its identity
 * between renders.
 */
export function useColors(stretches: ReadonlyArray<readonly LineToColor[]>, file: string): ReadonlyMap<number, CodePiece[]> {
  const [colors, setColors] = useState<ReadonlyMap<number, CodePiece[]>>(new Map());
  useEffect(() => {
    const language = codeLanguageOf(file);
    if (!language) return;
    let shown = true;
    void import('@/lib/highlight').then(({ highlightLines }) => {
      if (!shown) return;
      setColors(new Map(stretches.flatMap((lines) => {
        const pieces = highlightLines(lines.map((l) => l.text), language);
        return lines.map((l, i): [number, CodePiece[]] => [l.n, pieces[i] ?? [{ text: l.text }]]);
      })));
    }, () => undefined); // the grammars could not be loaded: the code is there, in one color
    return () => {
      shown = false;
    };
  }, [stretches, file]);
  return colors;
}

/** One line's text, in its colors when they are known. */
export function Colored({ line, colors }: { line: LineToColor; colors: ReadonlyMap<number, CodePiece[]> }) {
  return (
    <>
      {(colors.get(line.n) ?? [{ text: line.text }]).map((piece, i) => (piece.kind ? <span key={i} className={COLOR[piece.kind]}>{piece.text}</span> : piece.text))}
      {line.text === '' && ' '}
    </>
  );
}
