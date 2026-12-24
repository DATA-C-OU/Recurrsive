/**
 * Reading a Python syntax tree: what several readers of a file ask of a node
 * (its code without what is not code, a string's value, a call's arguments).
 */

import type { ArgumentPlace } from '@recurrsive/core';
import type { SyntaxNode } from './syntax-tree.js';

/**
 * The code of a node, with everything that is not code blanked: what its
 * strings say (docstrings included) and its comments. The Python reading of
 * `codeText` in ./typescript.ts: a rule that asks what code does reads this,
 * and one that also reads the values the code is written with keeps the
 * `literals` (then only comments are blanked).
 */
export function pythonCodeText(node: SyntaxNode, keep: 'code' | 'literals' = 'code'): string {
  const spans: Array<[from: number, to: number]> = [];
  const collect = (n: SyntaxNode): void => {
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

export function strValue(n: SyntaxNode | null | undefined): string | undefined {
  if (!n || n.type !== 'string') return undefined;
  if (n.namedChildren.some((c) => c.type === 'interpolation')) return undefined;
  const content = n.namedChildren.find((c) => c.type === 'string_content');
  return content ? content.text : n.text.replace(/^[rbuRBU]*("""|'''|"|')/, '').replace(/("""|'''|"|')$/, '');
}

/** Every keyword argument as written, `None` included. */
export function keywordArguments(call: SyntaxNode): Map<string, SyntaxNode> {
  const out = new Map<string, SyntaxNode>();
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
export function positional(call: SyntaxNode): SyntaxNode[] {
  const args = call.childForFieldName('arguments');
  if (args?.type === 'generator_expression') return [args];
  return (args?.namedChildren ?? []).filter((a) => a.type !== 'keyword_argument' && a.type !== 'comment');
}

/** An argument of a call: its position or its name, and the value. One after a list spread over the parameters is at no known place, and is left out. */
export function argumentsOf(call: SyntaxNode): Array<{ at: ArgumentPlace; value: SyntaxNode }> {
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
export function chainOf(callee: SyntaxNode): string | undefined {
  if (callee.type === 'identifier') return callee.text;
  if (callee.type !== 'attribute') return undefined;
  const names: string[] = [];
  let at: SyntaxNode = callee;
  while (at.type === 'attribute') {
    names.unshift(at.childForFieldName('attribute')?.text ?? '');
    at = at.childForFieldName('object')!;
  }
  if (at.type === 'call' && at.childForFieldName('function')?.text === 'super') return undefined;
  if (at.type !== 'identifier') return `.${names[names.length - 1]}`;
  return [at.text === 'self' || at.text === 'cls' ? 'this' : at.text, ...names].join('.');
}

/** The expression a node is, without the brackets and the `await` around it. */
export function unwrapped(node: SyntaxNode): SyntaxNode {
  let x = node;
  while ((x.type === 'parenthesized_expression' || x.type === 'await') && x.namedChildren[0]) x = x.namedChildren[0];
  return x;
}

/** The name of a function being called, past what it is reached through: `quote` of `shlex.quote`. */
export const lastName = (callee: SyntaxNode): string | undefined => (callee.type === 'identifier' ? callee.text : callee.type === 'attribute' ? callee.childForFieldName('attribute')?.text : undefined);

/** The function a node stands in, or its file. */
export function functionAround(node: SyntaxNode): SyntaxNode {
  let at = node.parent ?? node;
  while (at.parent && at.type !== 'function_definition' && at.type !== 'lambda') at = at.parent;
  return at;
}

export const COMPREHENSIONS: ReadonlySet<string> = new Set(['list_comprehension', 'set_comprehension', 'generator_expression', 'dictionary_comprehension']);
export const LISTS: ReadonlySet<string> = new Set(['list', 'tuple', 'set', 'expression_list', 'pattern_list', 'tuple_pattern', 'list_pattern']);

/** Whether an expression is a text written in place, nothing put into it. */
export const isText = (e: SyntaxNode): boolean => e.type === 'string' && !e.namedChildren.some((c) => c.type === 'interpolation');

/** The operands of `a + b + c`, in order. */
export function operandsOf(x: SyntaxNode, operator: string): SyntaxNode[] {
  const pieces: SyntaxNode[] = [];
  let at = unwrapped(x);
  while (at.type === 'binary_operator' && at.childForFieldName('operator')?.type === operator) {
    pieces.push(unwrapped(at.childForFieldName('right')!));
    at = unwrapped(at.childForFieldName('left')!);
  }
  pieces.push(at);
  return pieces.reverse();
}

/** The names a target gives a value to: `a`, `(a, b)`, `a, *rest`. */
export function namesOf(target: SyntaxNode | null | undefined): string[] {
  if (!target) return [];
  if (target.type === 'identifier') return [target.text];
  return LISTS.has(target.type) || target.type === 'list_splat_pattern' || target.type === 'as_pattern_target' ? target.namedChildren.flatMap(namesOf) : [];
}

/**
 * The arm of the nearest `if` or `match` a node is written in, as that statement's
 * place and the arm's number; undefined for a node in none.
 */
export function armOf(n: SyntaxNode): string | undefined {
  for (let at = n; at.parent; at = at.parent) {
    const above = at.parent;
    if (above.type === 'case_clause') return `${above.startIndex}`;
    if (above.type !== 'if_statement') continue;
    if (at.type === 'block') return `${above.startIndex}:0`;
    if (at.type === 'elif_clause' || at.type === 'else_clause') return `${above.startIndex}:${above.namedChildren.filter((c) => c.type === 'elif_clause' || c.type === 'else_clause').indexOf(at) + 1}`;
    // the condition itself is in no arm
    return undefined;
  }
  return undefined;
}

/** The names of a function's parameters, in order. */
export function parameterNames(fn: SyntaxNode): string[] {
  return (fn.childForFieldName('parameters')?.namedChildren ?? []).flatMap((p) => {
    if (p.type === 'identifier') return [p.text];
    const name = p.childForFieldName('name') ?? p.namedChildren.find((c) => c.type === 'identifier');
    return name && (p.type === 'typed_parameter' || p.type === 'default_parameter' || p.type === 'typed_default_parameter') ? [name.text] : [];
  });
}
