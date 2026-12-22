/**
 * Reading a Python syntax tree: what several readers of a file ask of a node
 * (its code without what is not code, a string's value, a call's arguments).
 */

import type { PyNode } from './python-tree.js';

/**
 * The code of a node, with everything that is not code blanked: what its
 * strings say (docstrings included) and its comments. The Python reading of
 * `codeText` in ./typescript.ts: a rule that asks what code does reads this,
 * and one that also reads the values the code is written with keeps the
 * `literals` (then only comments are blanked).
 */
export function pythonCodeText(node: PyNode, keep: 'code' | 'literals' = 'code'): string {
  const spans: Array<[from: number, to: number]> = [];
  const collect = (n: PyNode): void => {
    if (n.type === 'comment' || (keep === 'code' && n.type === 'string_content')) spans.push([n.startIndex, n.endIndex]);
    else for (const child of n.children) collect(child);
  };
  collect(node);
  const text = node.text;
  const base = node.startIndex;
  let code = '';
  let at = 0;
  for (const [from, to] of spans) {
    code += text.slice(at, from - base) + ' '.repeat(to - from);
    at = to - base;
  }
  return code + text.slice(at);
}

export function strValue(n: PyNode | null | undefined): string | undefined {
  if (!n || n.type !== 'string') return undefined;
  if (n.namedChildren.some((c) => c.type === 'interpolation')) return undefined;
  const content = n.namedChildren.find((c) => c.type === 'string_content');
  return content ? content.text : n.text.replace(/^[rbuRBU]*("""|'''|"|')/, '').replace(/("""|'''|"|')$/, '');
}

/** Every keyword argument as written, `None` included. */
export function keywordArguments(call: PyNode): Map<string, PyNode> {
  const out = new Map<string, PyNode>();
  const args = call.childForFieldName('arguments');
  for (const a of args?.namedChildren ?? []) {
    if (a.type === 'keyword_argument') {
      const name = a.childForFieldName('name')?.text;
      const value = a.childForFieldName('value');
      if (name && value) out.set(name, value);
    }
  }
  return out;
}

export function positional(call: PyNode): PyNode[] {
  return (call.childForFieldName('arguments')?.namedChildren ?? []).filter((a) => a.type !== 'keyword_argument' && a.type !== 'comment');
}
