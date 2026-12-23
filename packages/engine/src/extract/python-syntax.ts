/**
 * Reading a Python syntax tree: what several readers of a file ask of a node
 * (its code without what is not code, a string's value, a call's arguments).
 */

import type { ArgumentPlace } from '@recurrsive/core';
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

/** The arguments a call hands over by their place. `sum(x for x in xs)` hands over one: the parser gives the generator in place of a list of arguments. */
export function positional(call: PyNode): PyNode[] {
  const args = call.childForFieldName('arguments');
  if (args?.type === 'generator_expression') return [args];
  return (args?.namedChildren ?? []).filter((a) => a.type !== 'keyword_argument' && a.type !== 'comment');
}

/** An argument of a call: its position or its name, and the value. One after a list spread over the parameters is at no known place, and is left out. */
export function argumentsOf(call: PyNode): Array<{ at: ArgumentPlace; value: PyNode }> {
  const args = positional(call);
  const spread = args.findIndex((a) => a.type === 'list_splat' || a.type === 'dictionary_splat');
  return [
    ...args.slice(0, spread < 0 ? undefined : spread).map((value, at) => ({ at, value })),
    ...[...keywordArguments(call)].map(([at, value]) => ({ at, value })),
  ];
}

/**
 * What a call names, as `CallFact.to` writes it: `name`, `a.b.name`, with
 * `this` for what a method calls its own object or class; `.name` when what
 * it is called on is not a plain chain of names (a call's result, an item).
 * Undefined for what no name can be read from, and for what a class inherits
 * (`super().save()`), which is not the class's own.
 */
export function chainOf(callee: PyNode): string | undefined {
  if (callee.type === 'identifier') return callee.text;
  if (callee.type !== 'attribute') return undefined;
  const names: string[] = [];
  let at: PyNode = callee;
  while (at.type === 'attribute') {
    names.unshift(at.childForFieldName('attribute')?.text ?? '');
    at = at.childForFieldName('object')!;
  }
  if (at.type === 'call' && at.childForFieldName('function')?.text === 'super') return undefined;
  if (at.type !== 'identifier') return `.${names[names.length - 1]}`;
  return [at.text === 'self' || at.text === 'cls' ? 'this' : at.text, ...names].join('.');
}
