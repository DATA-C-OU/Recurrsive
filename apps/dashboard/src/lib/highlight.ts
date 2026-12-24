/**
 * Colors for lines of code: each line as the pieces it is drawn from, never
 * as markup. Loaded only by a page that shows code (it holds the grammars).
 */

import { createLowlight } from 'lowlight';
import bash from 'highlight.js/lib/languages/bash';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

const lowlight = createLowlight({ bash, csharp, css, dockerfile, go, ini, java, javascript, json, php, python, ruby, rust, sql, typescript, xml, yaml });

/** What a piece of code is, as far as its color goes. */
export type CodeKind = 'keyword' | 'string' | 'number' | 'comment' | 'name';

/** A piece of a line, and what it is when it has a color of its own. */
export interface CodePiece {
  text: string;
  kind?: CodeKind;
}

/** What the grammars call things, as the few kinds this product colors: more colors than these compete with the line that matters. */
const KINDS: Readonly<Record<string, CodeKind>> = {
  'hljs-keyword': 'keyword', 'hljs-built_in': 'keyword', 'hljs-literal': 'keyword', 'hljs-tag': 'keyword', 'hljs-selector-tag': 'keyword', 'hljs-meta': 'keyword',
  'hljs-string': 'string', 'hljs-regexp': 'string', 'hljs-char': 'string',
  'hljs-number': 'number', 'hljs-comment': 'comment', 'hljs-doctag': 'comment',
  'hljs-title': 'name', 'hljs-attr': 'name', 'hljs-name': 'name', 'hljs-section': 'name', 'hljs-type': 'name',
};

type Node = ReturnType<typeof lowlight.highlight>['children'][number];

/** The lines, each as its pieces, in the language named; as many lines as given, with the same text. */
export function highlightLines(lines: readonly string[], language: string): CodePiece[][] {
  const out: CodePiece[][] = [[]];
  const draw = (node: Node, kind: CodeKind | undefined): void => {
    if (node.type === 'text') {
      node.value.split('\n').forEach((text, i) => {
        if (i > 0) out.push([]);
        if (text !== '') out.at(-1)!.push(kind ? { text, kind } : { text });
      });
    } else if (node.type === 'element') {
      const names = node.properties['className'];
      // What is written inside a string's `${…}` is code again, in no color of the string's
      const own = Array.isArray(names) ? (names.includes('hljs-subst') ? undefined : names.map((n) => KINDS[String(n)]).find((k) => k !== undefined) ?? kind) : kind;
      for (const child of node.children) draw(child, own);
    }
  };
  for (const node of lowlight.highlight(language, lines.join('\n')).children) draw(node, undefined);
  return out;
}
