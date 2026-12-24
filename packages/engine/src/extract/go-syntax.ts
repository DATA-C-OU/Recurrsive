/**
 * Reading a Go syntax tree: what several readers of a file ask of a node (a
 * string's value, a call's arguments, what a call names, a type's name).
 */

import type { SyntaxNode } from './syntax-tree.js';

/** What an escape in an interpreted string stands for; one of a character's number is left as it is written. */
const ESCAPES: Readonly<Record<string, string>> = { '\\n': '\n', '\\t': '\t', '\\r': '\r', '\\\\': '\\', '\\"': '"' };

/** The text of a string written out (`"/users"`, a raw one between backquotes). */
export function stringValue(e: SyntaxNode | null | undefined): string | undefined {
  if (e?.type === 'raw_string_literal') return e.text.slice(1, -1);
  if (e?.type !== 'interpreted_string_literal') return undefined;
  return e.namedChildren.map((part) => (part.type === 'escape_sequence' ? ESCAPES[part.text] ?? part.text : part.text)).join('');
}

/** The expression a node is, without the brackets around it. */
export function unwrapped(node: SyntaxNode): SyntaxNode {
  let x = node;
  while (x.type === 'parenthesized_expression' && x.namedChildren[0]) x = x.namedChildren[0];
  return x;
}

/** What an expression is of, without the brackets, the address (`&x`) and the pointer (`*x`) around it. */
export function pointedAt(node: SyntaxNode): SyntaxNode {
  let x = unwrapped(node);
  while (x.type === 'unary_expression' && /^[&*]$/.test(x.childForFieldName('operator')?.type ?? '')) x = unwrapped(x.childForFieldName('operand')!);
  return x;
}

/** What is written between a list's commas, without the comments among them. */
export const listedIn = (list: SyntaxNode | null | undefined): SyntaxNode[] => (list?.namedChildren ?? []).filter((c) => c.type !== 'comment');

/** The arguments of a call, in order; one spread over the rest (`handlers...`) is what is spread. */
export function argumentsOf(call: SyntaxNode): SyntaxNode[] {
  return listedIn(call.childForFieldName('arguments')).map((a) => (a.type === 'variadic_argument' ? a.namedChildren[0] ?? a : a));
}

/** The function a call calls, without the types it is given (`Decode[Order](r)`). */
export function calleeOf(call: SyntaxNode): SyntaxNode {
  const callee = unwrapped(call.childForFieldName('function')!);
  if (callee.type === 'type_instantiation_expression') return callee.childForFieldName('type') ?? callee;
  // With one type it reads as an item of a list: `Decode[Order]`
  return callee.type === 'index_expression' ? unwrapped(callee.childForFieldName('operand')!) : callee;
}

/** The name a selector ends with: `Query` of `s.db.Query`; an identifier's own. */
export const lastName = (e: SyntaxNode): string | undefined =>
  (e.type === 'identifier' ? e.text : e.type === 'selector_expression' ? e.childForFieldName('field')?.text : undefined);

/** What a selector is of: `s.db` of `s.db.Query`. */
export const operandOf = (e: SyntaxNode): SyntaxNode | undefined => (e.type === 'selector_expression' ? unwrapped(e.childForFieldName('operand')!) : undefined);

/** What a type names, pointers and type arguments aside: `Server` of `*Server`, `router.Group` of `*router.Group[Event]`. */
export function typeName(type: SyntaxNode | null | undefined): string | undefined {
  let t = type;
  while (t && (t.type === 'pointer_type' || t.type === 'parenthesized_type')) t = t.namedChildren[0];
  if (t?.type === 'generic_type') t = t.childForFieldName('type');
  return t?.type === 'type_identifier' || t?.type === 'qualified_type' ? t.text : undefined;
}

/** What a list or a map holds items of, by its type. */
export function itemType(type: SyntaxNode | null | undefined): SyntaxNode | null {
  let t = type ?? null;
  while (t?.type === 'pointer_type' || t?.type === 'parenthesized_type') t = t.namedChildren[0] ?? null;
  return t?.childForFieldName('element') ?? (t?.type === 'map_type' ? t.childForFieldName('value') : null);
}

const FUNCTIONS: ReadonlySet<string> = new Set(['function_declaration', 'method_declaration', 'func_literal']);
export const isFunction = (n: SyntaxNode): boolean => FUNCTIONS.has(n.type);

/** The function a node stands in; undefined at the top of the file. */
export function functionAround(node: SyntaxNode): SyntaxNode | undefined {
  let at = node.parent;
  while (at && !isFunction(at)) at = at.parent;
  return at ?? undefined;
}

/** The type a method belongs to, and the name its code has for the value it is called on. */
export function receiverOf(method: SyntaxNode): { type?: string; name?: string } {
  const declared = listedIn(method.childForFieldName('receiver'))[0];
  const type = typeName(declared?.childForFieldName('type'));
  const name = declared?.childForFieldName('name')?.text;
  return { ...(type !== undefined ? { type } : {}), ...(name !== undefined ? { name } : {}) };
}

/** A parameter of a function: its name (none when it is not used), its type, and whether it takes any number of values. */
export interface GoParameter { name?: SyntaxNode; type: SyntaxNode; variadic: boolean }

/** What a function is handed, one for each value: `a, b int` is two. */
export function parametersOf(fn: SyntaxNode): GoParameter[] {
  return listedIn(fn.childForFieldName('parameters')).flatMap((p) => {
    const type = p.childForFieldName('type');
    if (!type) return [];
    const names = p.childrenForFieldName('name');
    const variadic = p.type === 'variadic_parameter_declaration';
    return names.length > 0 ? names.map((name) => ({ name, type, variadic })) : [{ type, variadic }];
  });
}

/** The types of what a function gives back, one for each value. */
export function resultsOf(fn: SyntaxNode): SyntaxNode[] {
  const result = fn.childForFieldName('result');
  if (!result) return [];
  if (result.type !== 'parameter_list') return [result];
  return listedIn(result).flatMap((p) => {
    const type = p.childForFieldName('type');
    return type ? Array.from({ length: Math.max(1, p.childrenForFieldName('name').length) }, () => type) : [];
  });
}

/** What a literal writes under a name: `Timeout` of `http.Client{Timeout: 5 * time.Second}`. */
export function keyedValue(literal: SyntaxNode, key: string): SyntaxNode | undefined {
  const body = literal.type === 'literal_value' ? literal : literal.childForFieldName('body');
  for (const element of listedIn(body)) {
    if (element.type === 'keyed_element' && element.childForFieldName('key')?.text === key) return literalElement(element.childForFieldName('value')!);
  }
  return undefined;
}

/** What an element of a literal is, without the node the grammar puts around it. */
export const literalElement = (element: SyntaxNode): SyntaxNode => (element.type === 'literal_element' ? element.namedChildren[0] ?? element : element);

/** How an error is named, where its type is not said. */
export const ERROR_NAME = /^(err|e)$|(^err[A-Z0-9_])|Err$|Error$/;
