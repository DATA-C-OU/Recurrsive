/** What the conditions of a Python file say of its values, for ./conditions.ts: the checks that are known, and how they are written. */

import type { CarriedValue } from '@recurrsive/core';
import { WHOLE_HOST, isFree, isFromElsewhere, isPlainPattern } from './carried-values.js';
import { Said } from './conditions.js';
import type { Check, Conditions } from './conditions.js';
import { COMPREHENSIONS, isText, lastName, operandsOf, positional, strValue, unwrapped } from './python-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

/** Methods that find a value to be made of plain characters: none of them can end the text it is written into. */
const FINDS_PLAIN = new Set(['isdigit', 'isalnum', 'isalpha', 'isnumeric', 'isdecimal', 'isidentifier']);
/** Functions that give the items they are handed, in another list. */
const LISTS_AGAIN = new Set(['set', 'frozenset', 'list', 'tuple', 'dict', 'sorted']);

/** Whether an expression is a set as it is written (`set(fields)`, `body.keys()`): only of one do `-` and `<=` ask what is in it. */
function isSet(e: SyntaxNode): boolean {
  const x = unwrapped(e);
  return x.type === 'set' || x.type === 'set_comprehension' || (x.type === 'call' && /^(set|frozenset|keys)$/.test(lastName(x.childForFieldName('function')!) ?? ''));
}

/** What the conditions ask of the names of a file. */
export interface Names {
  of(e: SyntaxNode): readonly CarriedValue[];
  /** What a name of the file's top level is given there. */
  declaredAtTop(name: string): SyntaxNode | undefined;
  /** The text an expression is, written in place or kept under a name. */
  textOf(e: SyntaxNode): string | undefined;
  /** The condition a name keeps (`known = sort in SORTS`). */
  conditionOf(name: SyntaxNode): SyntaxNode | undefined;
}

export class PythonConditions implements Conditions<SyntaxNode> {
  constructor(private readonly names: Names) {}

  text(node: SyntaxNode): string {
    return node.text;
  }

  within(condition: SyntaxNode): { node: SyntaxNode; negated: boolean } | undefined {
    const inner = condition.namedChildren[0];
    if (condition.type === 'parenthesized_expression') return inner && { node: inner, negated: false };
    if (condition.type === 'not_operator') return inner && { node: inner, negated: true };
    const kept = condition.type === 'identifier' ? this.names.conditionOf(condition) : undefined;
    return kept && { node: kept, negated: false };
  }

  joined(condition: SyntaxNode): { left: SyntaxNode; right: SyntaxNode; both: boolean } | undefined {
    if (condition.type !== 'boolean_operator') return undefined;
    const [left, right] = [condition.childForFieldName('left'), condition.childForFieldName('right')];
    return left && right ? { left, right, both: condition.childForFieldName('operator')?.type === 'and' } : undefined;
  }

  /**
   * What a check says of a value. One looked up in a list of what is allowed
   * (`sort in SORTS`), or found to be a text the code writes (`sort ==
   * "name"`), is one of those; one found to be of plain characters
   * (`name.isidentifier()`, `re.fullmatch(r"\w+", name)`) has none that could
   * end the text it is written into; an address found to start with the
   * project's own goes there. `all(f in COLUMNS for f in fields)`, or nothing
   * left of `set(fields) - COLUMNS`, says it of every item.
   */
  said(n: SyntaxNode): ReadonlyArray<Check<SyntaxNode>> {
    const said = n.type === 'comparison_operator' ? this.byComparison(n) : n.type === 'call' ? this.byCall(n) : n.type === 'binary_operator' ? this.byDifference(n) : undefined;
    return said ? [said] : [];
  }

  private byComparison(n: SyntaxNode): Check<SyntaxNode> | undefined {
    const [value, other] = n.namedChildren;
    if (!value || !other || n.namedChildren.length !== 2) return undefined;
    for (const { type } of n.children) {
      if (type === 'in' || type === 'not in') return this.isOwn(other, value) ? { value, limit: 'listed', negated: type === 'not in' } : undefined;
      if (type === '==' || type === '!=') return isText(other) ? { value, limit: 'listed', negated: type === '!=' } : isText(value) ? { value: other, limit: 'listed', negated: type === '!=' } : undefined;
      // Sets: `set(fields) <= COLUMNS`
      if (type === '<=' || type === '<') return isSet(value) && this.isOwn(other, value) ? { value, limit: 'listed', items: true } : undefined;
      if (type === '>=' || type === '>') return isSet(other) && this.isOwn(value, other) ? { value: other, limit: 'listed', items: true } : undefined;
    }
    return undefined;
  }

  /** `if set(fields) - COLUMNS: raise`: what is left is what is not allowed. */
  private byDifference(n: SyntaxNode): Check<SyntaxNode> | undefined {
    const [value, list] = [n.childForFieldName('left'), n.childForFieldName('right')];
    return n.childForFieldName('operator')?.type === '-' && value && list && isSet(value) && this.isOwn(list, value) ? { value, limit: 'listed', items: true, negated: true } : undefined;
  }

  private byCall(n: SyntaxNode): Check<SyntaxNode> | undefined {
    const callee = unwrapped(n.childForFieldName('function')!);
    const name = lastName(callee) ?? '';
    const [first, second] = positional(n);
    if (callee.type !== 'attribute') {
      if (name === 'hasattr' && second) return { value: second, limit: 'shaped' };
      return first && (name === 'all' || name === 'any') ? this.ofEach(unwrapped(first), name === 'all') : name === 'bool' && first ? this.said(unwrapped(first))[0] : undefined;
    }
    const object = callee.childForFieldName('object')!;
    if (FINDS_PLAIN.has(name)) return { value: object, limit: 'shaped' };
    if (!first) return undefined;
    if (name === 'issubset' || name === 'difference') return this.isOwn(first, object) ? { value: object, limit: 'listed', items: true, negated: name === 'difference' } : undefined;
    if (name === 'issuperset') return this.isOwn(object, first) ? { value: first, limit: 'listed', items: true } : undefined;
    if (name === 'startswith') return this.isOwnAddress(first, object) ? { value: object, limit: 'placed' } : undefined;
    return name === 'fullmatch' || name === 'match' ? this.byPattern(object, name === 'fullmatch', first, second) : undefined;
  }

  private byPattern(object: SyntaxNode, whole: boolean, first: SyntaxNode, second: SyntaxNode | undefined): Check<SyntaxNode> | undefined {
    if (object.text === 're') return second && isPlainPattern(this.names.textOf(first), whole) ? { value: second, limit: 'shaped' } : undefined;
    // `NAME = re.compile(r"^\w+$")`, then `NAME.match(name)`
    const made = object.type === 'identifier' ? this.names.declaredAtTop(object.text) : undefined;
    const pattern = made?.type === 'call' && /(^|\.)compile$/.test(made.childForFieldName('function')!.text) ? positional(made)[0] : undefined;
    return pattern && isPlainPattern(this.names.textOf(pattern), whole) ? { value: first, limit: 'shaped' } : undefined;
  }

  private readonly ofItem = new Said<SyntaxNode>(this);

  /** `all(f in COLUMNS for f in fields)`, `any(f not in COLUMNS for f in fields)`: what is asked of each is known of every item when all said so, or none said the opposite. */
  private ofEach(over: SyntaxNode, all: boolean): Check<SyntaxNode> | undefined {
    const loop = COMPREHENSIONS.has(over.type) ? over.namedChildren.find((c) => c.type === 'for_in_clause') : undefined;
    const item = loop?.childForFieldName('left');
    const list = loop?.childForFieldName('right');
    const body = over.childForFieldName('body');
    if (item?.type !== 'identifier' || !list || !body || over.namedChildren.some((c) => c.type === 'if_clause')) return undefined;
    const said = this.ofItem.when(body, all).find((c) => !c.items && unwrapped(c.value).text === item.text);
    return said && { value: list, limit: said.limit, items: true, negated: !all };
  }

  /**
   * Whether what a value is looked up in is the code's own: a list written in
   * place, a constant, a table's columns, what a function of the project
   * gives (`model.all_keys()`). What was found in it is one of its items. One
   * that holds what the request sent beside it is not.
   */
  private isOwn(list: SyntaxNode, value: SyntaxNode): boolean {
    return isFromElsewhere(this.names.of(list).filter(isFree), this.names.of(value));
  }

  /** Whether what an address is asked to start with is one of the project's own, with all of its host and the `/` that ends it; of one kept elsewhere nobody here can say, and it is taken for a check. */
  private isOwnAddress(e: SyntaxNode, address: SyntaxNode): boolean {
    const x = unwrapped(e);
    const asked = this.names.of(address);
    if (!isFromElsewhere(this.names.of(x).filter((v) => v.leads), asked)) return false;
    const written = this.names.textOf(x);
    if (written !== undefined) return WHOLE_HOST.test(written);
    if (x.type === 'identifier' || x.type === 'attribute') return true;
    const start = operandsOf(x, '+').map((o) => this.withGaps(o)).join('').replace(/^https?:\/\//i, '');
    return /^[^/?#]*\0[^/?#]*\//.test(start);
  }

  /** A text as it is written, with a gap where a value is put into it. */
  private withGaps(e: SyntaxNode): string {
    if (e.type === 'concatenated_string') return e.namedChildren.map((c) => this.withGaps(c)).join('');
    if (e.type !== 'string') return '\0';
    return e.namedChildren.map((c) => (c.type === 'string_content' ? c.text : c.type === 'interpolation' ? '\0' : '')).join('');
  }
}

/** Where in what a name holds an expression stands (`body.sort`, `filters["name"]`, `order.lower()`): the name, and the path. */
export function placeOf(e: SyntaxNode, items = false): { name: SyntaxNode; path: string } | undefined {
  const names: string[] = items ? ['[]'] : [];
  let x = unwrapped(e);
  for (;;) {
    if (x.type === 'identifier') return { name: x, path: names.reverse().join('.') };
    if (x.type === 'attribute' || x.type === 'subscript') {
      const key = x.type === 'attribute' ? x.childForFieldName('attribute')?.text : keyOf(x.childForFieldName('subscript'));
      if (key === undefined) return undefined;
      names.push(key);
      x = unwrapped(x.childForFieldName(x.type === 'attribute' ? 'object' : 'value')!);
    } else if (x.type === 'named_expression') x = x.childForFieldName('name')!;
    else if (x.type === 'call') {
      const same = sameAs(x);
      if (!same) return undefined;
      if (same.name !== undefined) names.push(same.name);
      x = unwrapped(same.of);
    } else return undefined;
  }
}

/** What a subscript reads, when it is written: a name, or a position. */
export const keyOf = (key: SyntaxNode | null): string | undefined => strValue(key) ?? (key?.type === 'integer' ? key.text : undefined);

/** Methods of a text that give it written another way: a check of `sort.lower()` asks the same of `sort`, but for its case. */
const SAME_TEXT = new Set(['strip', 'lstrip', 'rstrip', 'lower', 'upper', 'casefold', 'title', 'capitalize', 'decode', 'encode', 'keys']);

/** What a call gives the text, or the items, of: `sort.lower()`, `set(fields)`; or a value of by its name: `body.get("sort")`. */
function sameAs(call: SyntaxNode): { of: SyntaxNode; name?: string } | undefined {
  const callee = unwrapped(call.childForFieldName('function')!);
  const [first] = positional(call);
  if (callee.type === 'identifier') return first && (LISTS_AGAIN.has(callee.text) || callee.text === 'str') ? { of: first } : undefined;
  if (callee.type !== 'attribute') return undefined;
  const object = callee.childForFieldName('object')!;
  const name = lastName(callee) ?? '';
  if (name === 'get') { const key = strValue(first); return key === undefined ? undefined : { of: object, name: key }; }
  return SAME_TEXT.has(name) ? { of: object } : undefined;
}
