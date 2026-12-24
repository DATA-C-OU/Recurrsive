/**
 * What functions are called: the name a function of a Go file is known by
 * (`Server.Create`, `routes.<anonymous@12>`), and what a call, or a function
 * handed over, names, as the call graph follows it: with the type of what a
 * method is called on (`Server.Create` for `s.Create`), and with the file's
 * own name for a package (`store.Open`).
 */

import { BUILT_IN, type GoScopes } from './go-scopes.js';
import { lastName, listedIn, operandOf, receiverOf, unwrapped } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

export class GoNames {
  private readonly known = new Map<SyntaxNode, string>();

  constructor(private readonly path: string, readonly scopes: GoScopes) {}

  /** A function's qualified name in its file. One with no name has its line, or the name of the variable it is given to. */
  ofFunction(fn: SyntaxNode): string {
    let name = this.known.get(fn);
    if (name === undefined) this.known.set(fn, name = this.read(fn));
    return name;
  }

  private read(fn: SyntaxNode): string {
    const own = fn.childForFieldName('name')?.text;
    if (fn.type === 'function_declaration') return own!;
    if (fn.type === 'method_declaration') return `${receiverOf(fn).type ?? ''}.${own!}`;
    let outer = fn.parent;
    while (outer && outer.type !== 'function_declaration' && outer.type !== 'method_declaration' && outer.type !== 'func_literal') outer = outer.parent;
    const name = givenName(fn) ?? `<anonymous@${fn.startPosition.row + 1}>`;
    return outer ? `${this.ofFunction(outer)}.${name}` : name;
  }

  /** What a call calls, or a function handed over is; undefined for what the language gives every file, and for a function in a variable nobody can say. */
  named(callee: SyntaxNode): string | undefined {
    const { scopes } = this;
    if (callee.type === 'func_literal') return `${this.path}#${this.ofFunction(callee)}`;
    if (callee.type === 'identifier') {
      const given = scopes.givenTo(callee);
      if (!given) return scopes.top.get(callee.text)?.type === 'type_spec' || BUILT_IN.has(callee.text) ? undefined : callee.text;
      const value = given.value && unwrapped(given.value);
      return value?.type === 'func_literal' ? `${this.path}#${this.ofFunction(value)}` : undefined;
    }
    const operand = operandOf(callee);
    if (!operand) return undefined;
    const method = lastName(callee) ?? '';
    if (scopes.packageOf(operand) !== undefined) return `${operand.text}.${method}`;
    const type = scopes.typeOf(operand);
    return type === undefined ? `.${method}` : `${scopes.written(type)}.${method}`;
  }
}

/** The name of the variable a function written in place is given to: `handle := func(…) { … }`. */
function givenName(fn: SyntaxNode): string | undefined {
  const values = fn.parent;
  const st = values?.parent;
  if (values?.type !== 'expression_list' || (st?.type !== 'short_var_declaration' && st?.type !== 'var_spec')) return undefined;
  const names = st.type === 'var_spec' ? st.childrenForFieldName('name').filter((n) => n.type !== ',') : listedIn(st.childForFieldName('left'));
  const name = names[listedIn(values).indexOf(fn)]?.text;
  return name === '_' ? undefined : name;
}
