/**
 * What a Python function returns that carries nothing it was handed (see
 * `SymbolFact.ownText`; ./ts-text.ts reads it in TypeScript): a helper that
 * writes one placeholder for each value, or looks a sort key up in its own
 * table. Read apart from what a function gives back, and more warily:
 * whatever touches a value handed in is taken to hold it.
 */

import type { SymbolFact } from '@recurrsive/core';
import { ANSWERS, ASKS, ESCAPES, GIVES_NAMED, NUMBER_FORMAT } from './python-names.js';
import { functionAround, lastName, namesOf, positional, strValue, unwrapped } from './python-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';
import { ownName, parametersOf } from './python-types.js';

/** The value itself, not one of its parts. */
const WHOLE = '';
const NEVER_TEXT = new Set(['integer', 'float', 'true', 'false', 'none', 'comparison_operator', 'not_operator', 'unary_operator', 'lambda']);

/** A value handed on from one name to the next against the order they are written in takes a pass for each. */
const MOST_PASSES = 8;

/** The names of a function that hold something it was handed. */
class Handed {
  private readonly names: Set<string>;

  /** @param own - What the function calls the object it is called on, when what that holds is not asked about. */
  constructor(fn: SyntaxNode, private readonly nodes: readonly SyntaxNode[], own?: string) {
    this.names = new Set(parametersOf(fn).map((p) => p.name).filter((name) => name !== own));
    for (const p of fn.childForFieldName('parameters')?.namedChildren ?? []) if (/_splat_pattern$/.test(p.type)) this.names.add(p.namedChildren[0]?.text ?? '');
  }

  /** Follows what was handed in through the names it is given to, until no other name is; false when that takes more passes than a function a person wrote needs. */
  follow(): boolean {
    for (let pass = 0; pass < MOST_PASSES; pass++) {
      const before = this.names.size;
      for (const n of this.nodes) this.read(n);
      if (this.names.size === before) return true;
    }
    return false;
  }

  private hold(target: SyntaxNode | null | undefined): void {
    if (!target) return;
    let at = unwrapped(target);
    while (at.type === 'attribute' || at.type === 'subscript' || at.type === 'call') at = unwrapped(at.childForFieldName({ attribute: 'object', subscript: 'value', call: 'function' }[at.type])!);
    for (const name of namesOf(at)) this.names.add(name);
  }

  private read(n: SyntaxNode): void {
    if (n.type === 'assignment' || n.type === 'augmented_assignment') { if (this.carries(n.childForFieldName('right'))) this.hold(n.childForFieldName('left')); }
    else if (n.type === 'for_statement' || n.type === 'for_in_clause') { if (this.carries(n.childForFieldName('right'))) this.hold(n.childForFieldName('left')); }
    else if (n.type === 'as_pattern') { if (this.carries(n.namedChildren[0])) this.hold(n.childForFieldName('alias')?.namedChildren[0]); }
    else if (n.type === 'named_expression') { if (this.carries(n.childForFieldName('value'))) this.hold(n.childForFieldName('name')); }
    else if (n.type === 'call') this.called(n);
  }

  /** What is handed to a call may be kept by what it is called on, and by whatever else it is handed. */
  private called(call: SyntaxNode): void {
    const callee = unwrapped(call.childForFieldName('function')!);
    if (this.onlyAsks(callee)) return;
    const args = argumentNodes(call);
    if (!args.some((a) => this.carries(a))) return;
    // A table is asked for what it holds under a key, and keeps nothing of it
    if (callee.type === 'attribute' && GIVES_NAMED.has(lastName(callee) ?? '') && lastName(callee) !== 'setdefault') return;
    if (callee.type === 'attribute') this.hold(callee.childForFieldName('object'));
    for (const a of args) this.hold(a.type === 'keyword_argument' ? a.childForFieldName('value') : a);
  }

  private onlyAsks(callee: SyntaxNode): boolean {
    const name = lastName(callee) ?? '';
    return ANSWERS.has(name) || ESCAPES.test(name) || (callee.type === 'attribute' && ASKS.has(name));
  }

  /** Whether any of what the function was handed is in what an expression gives. */
  carries(e: SyntaxNode | null | undefined): boolean {
    if (!e) return false;
    const x = unwrapped(e);
    switch (x.type) {
      case 'identifier':
        return this.names.has(x.text);
      case 'attribute':
        return this.carries(x.childForFieldName('object'));
      case 'subscript': // what is read by a key is what the object holds, not the key
        return this.carries(x.childForFieldName('value'));
      case 'conditional_expression':
        return this.carries(x.namedChildren[0]) || this.carries(x.namedChildren[2]);
      case 'interpolation':
        return !NUMBER_FORMAT.test(x.childForFieldName('format_specifier')?.text ?? 's') && this.carries(x.childForFieldName('expression') ?? x.namedChildren[0]);
      case 'keyword_argument':
        return this.carries(x.childForFieldName('value'));
      case 'call':
        return this.callCarries(x);
      default:
        return !NEVER_TEXT.has(x.type) && x.namedChildren.some((c) => c.type !== 'if_clause' && c.type !== 'for_in_clause' && this.carries(c));
    }
  }

  private callCarries(call: SyntaxNode): boolean {
    const callee = unwrapped(call.childForFieldName('function')!);
    if (this.onlyAsks(callee)) return false;
    const object = callee.type === 'attribute' ? callee.childForFieldName('object') : callee;
    // Looked up by a key: what the table holds, or the default
    if (callee.type === 'attribute' && GIVES_NAMED.has(lastName(callee) ?? '')) return this.carries(object) || positional(call).slice(1).some((a) => this.carries(a));
    return this.carries(object) || argumentNodes(call).some((a) => this.carries(a));
  }
}

/** Every argument of a call, those handed over by name as they are written. */
function argumentNodes(call: SyntaxNode): readonly SyntaxNode[] {
  const args = call.childForFieldName('arguments');
  return args?.type === 'generator_expression' ? [args] : args?.namedChildren ?? [];
}

const valuesOf = (e: SyntaxNode): SyntaxNode[] => {
  const x = unwrapped(e);
  if (x.type === 'conditional_expression') return [...valuesOf(x.namedChildren[0]!), ...valuesOf(x.namedChildren[2]!)];
  return x.type === 'none' ? [] : [x];
};

const isWrittenInParts = (x: SyntaxNode): boolean => ['dictionary', 'tuple', 'list', 'expression_list'].includes(x.type);

/** What an object or a list written in place holds, by name or position; a part whose name is not written may be any. */
function partsOf(x: SyntaxNode): Map<string, SyntaxNode | undefined> {
  const parts = new Map<string, SyntaxNode | undefined>();
  for (const [i, c] of x.namedChildren.entries()) {
    if (x.type !== 'dictionary') {
      if (c.type === 'list_splat') break;
      parts.set(String(i), c);
      continue;
    }
    const name = c.type === 'pair' ? strValue(c.childForFieldName('key')) : undefined;
    if (name !== undefined) parts.set(name, c.childForFieldName('value') ?? undefined);
    else for (const known of parts.keys()) parts.set(known, undefined);
  }
  return parts;
}

/** The parts of what a function returns that carry nothing it was handed, in every return: names, positions, or an empty name for the value itself; undefined when there are none. */
export function ownTextOf(fn: SyntaxNode): Pick<SymbolFact, 'ownText' | 'readsSelf'> | undefined {
  if (parametersOf(fn).length === 0 || functionAround(fn).type === 'function_definition') return undefined;
  const nodes: SyntaxNode[] = [];
  const collect = (n: SyntaxNode): void => {
    if (n.type === 'function_definition' || n.type === 'class_definition') return;
    nodes.push(n);
    n.namedChildren.forEach(collect);
  };
  fn.childForFieldName('body')?.namedChildren.forEach(collect);
  if (nodes.some((n) => n.type === 'yield')) return undefined;
  const values = nodes.filter((n) => n.type === 'return_statement').flatMap((n) => (n.namedChildren[0] ? valuesOf(n.namedChildren[0]) : []));
  if (!values.some((v) => !NEVER_TEXT.has(v.type))) return undefined;
  const own = ownName(fn);
  const ownText = ownBeside(new Handed(fn, nodes), values);
  if (ownText || own === undefined) return ownText && { ownText };
  // `return self.server.url`: nothing of the arguments, and of the object nobody here can say
  const beside = ownBeside(new Handed(fn, nodes, own), values);
  return beside && { ownText: beside, readsSelf: true };
}

const ownBeside = (handed: Handed, values: readonly SyntaxNode[]): string[] | undefined => (ownIn(values, handed) && handed.follow() ? ownIn(values, handed) : undefined);

function ownIn(values: readonly SyntaxNode[], handed: Handed): string[] | undefined {
  if (!values.some(isWrittenInParts)) return values.some((v) => handed.carries(v)) ? undefined : [WHOLE];
  const own = new Map<string, boolean>();
  for (const value of values) {
    if (!isWrittenInParts(value)) return undefined;
    for (const [name, part] of partsOf(value)) own.set(name, (own.get(name) ?? true) && part !== undefined && !handed.carries(part));
  }
  const names = [...own].filter(([, its]) => its).map(([name]) => name);
  return names.length > 0 ? names : undefined;
}
