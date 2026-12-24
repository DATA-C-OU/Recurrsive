/** What the conditions of a Go file say of its values, for ./conditions.ts: the checks that are known, and how they are written. */

import type { CarriedValue } from '@recurrsive/core';
import { WHOLE_HOST, isFree, isFromElsewhere, isPlainPattern } from './carried-values.js';
import type { Check, Conditions } from './conditions.js';
import type { Given, GoScopes } from './go-scopes.js';
import { argumentsOf, calleeOf, lastName, operandOf, stringValue, unwrapped } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

/** Functions that give no error, or an address, only of a text they could read: one of digits, a moment, an identifier. By the argument they read. */
const READS_PLAIN: ReadonlyArray<readonly [RegExp, number]> = [
  [/^strconv\.(Atoi|Parse(Int|Uint|Bool|Float))$/, 0], [/^time\.ParseDuration$/, 0], [/^time\.Parse(InLocation)?$/, 1], [/^net\.ParseIP$/, 0], [/^net\/netip\.ParseAddr(Port)?$/, 0],
  [/(^|[/.])(uuid|ulid|ksuid|xid)\.(Parse|ParseStrict|FromString|Validate)$/, 0], [/\.ObjectIDFromHex$/, 0],
];

/** What the conditions ask of the names of a file. */
export interface GoNamesHeld {
  of(e: SyntaxNode): readonly CarriedValue[];
  /** The text an expression is, written in place or kept under a name. */
  textOf(e: SyntaxNode): string | undefined;
  /** What is called, as the call graph names it. */
  named(callee: SyntaxNode): string | undefined;
}

/** Whether a text a pattern finds is all of it: `^` starts it and `$` ends it. */
const isWhole = (pattern: string | undefined): boolean => pattern !== undefined && /^(\(\?\w+\))?(\^|\\A)/.test(pattern) && /(\$|\\z)$/.test(pattern);

export class GoConditions implements Conditions<SyntaxNode> {
  constructor(private readonly names: GoNamesHeld, private readonly scopes: GoScopes) {}

  text(node: SyntaxNode): string {
    return node.text;
  }

  within(condition: SyntaxNode): { node: SyntaxNode; negated: boolean } | undefined {
    if (condition.type === 'parenthesized_expression') return condition.namedChildren[0] && { node: condition.namedChildren[0], negated: false };
    if (condition.type === 'unary_expression' && condition.childForFieldName('operator')?.type === '!') return { node: condition.childForFieldName('operand')!, negated: true };
    if (condition.type !== 'identifier') return undefined;
    // `ok := slices.Contains(SORTS, sort)`, `_, ok := columns[sort]`
    const given = this.givenOnce(condition);
    const value = given?.value && unwrapped(given.value);
    const asks = value && (given.at === 0 ? value.type === 'binary_expression' || value.type === 'unary_expression' || value.type === 'call_expression' : value.type === 'index_expression' || value.type === 'call_expression');
    return asks ? { node: value, negated: false } : undefined;
  }

  joined(condition: SyntaxNode): { left: SyntaxNode; right: SyntaxNode; both: boolean } | undefined {
    if (condition.type !== 'binary_expression') return undefined;
    const operator = condition.childForFieldName('operator')?.type;
    if (operator !== '&&' && operator !== '||') return undefined;
    return { left: condition.childForFieldName('left')!, right: condition.childForFieldName('right')!, both: operator === '&&' };
  }

  /**
   * What a check says of a value. One found in a list or a table of the
   * code's own (`slices.Contains(SORTS, sort)`, `columns[sort]`), or found
   * to be a text the code writes, is one of those; one a pattern matched
   * whole, or that could be read as a number or an identifier, has nothing
   * in it that could end the text it is written into; an address found to
   * start with the project's own goes there. What a function of the project
   * says, by a flag or by giving no error, is asked of that function.
   */
  said(n: SyntaxNode): ReadonlyArray<Check<SyntaxNode>> {
    if (n.type === 'binary_expression') return this.byComparison(n);
    if (n.type === 'index_expression') return this.byTable(n);
    return n.type === 'call_expression' ? this.byCall(n) : [];
  }

  /** What is known of values when a function that was handed them gives no error: `if err := validName(name); err != nil { return }`. */
  withoutError(call: SyntaxNode): ReadonlyArray<Check<SyntaxNode>> {
    const callee = calleeOf(call);
    const args = argumentsOf(call);
    const by = this.scopes.packageFunction(callee) ?? '';
    const plain = READS_PLAIN.find(([pattern]) => pattern.test(by));
    if (plain) return args[plain[1]] ? [{ value: args[plain[1]]!, limit: 'shaped' }] : [];
    return this.byFunction(callee, args);
  }

  /** What is known of values where an error a name holds is none: `return err` of one that a check gave. */
  whenNil(error: SyntaxNode): ReadonlyArray<Check<SyntaxNode>> {
    return this.byNil(error, false);
  }

  /** The one value a name holds where it is used, when only one can reach it. */
  private givenOnce(name: SyntaxNode): Given | undefined {
    const held = this.scopes.heldBy(name);
    return held.length === 1 && !held[0]!.of && !held[0]!.parameter ? held[0] : undefined;
  }

  private byComparison(n: SyntaxNode): ReadonlyArray<Check<SyntaxNode>> {
    const operator = n.childForFieldName('operator')?.type;
    if (operator !== '==' && operator !== '!=') return [];
    const [left, right] = [unwrapped(n.childForFieldName('left')!), unwrapped(n.childForFieldName('right')!)];
    const negated = operator === '!=';
    if (right.type === 'nil') return this.byNil(left, negated);
    if (stringValue(right) !== undefined) return [{ value: left, limit: 'listed', negated }];
    return stringValue(left) !== undefined ? [{ value: right, limit: 'listed', negated }] : [];
  }

  /** `err == nil` of a call that says so of what it was handed; `net.ParseIP(host) != nil`. */
  private byNil(asked: SyntaxNode, negated: boolean): ReadonlyArray<Check<SyntaxNode>> {
    const given = asked.type === 'identifier' ? this.givenOnce(asked) : undefined;
    const call = asked.type === 'call_expression' ? asked : given?.value && unwrapped(given.value);
    if (call?.type !== 'call_expression') return [];
    // What is asked is the address that was read, not the error: there when it could be
    const isAddress = this.scopes.packageFunction(calleeOf(call)) === 'net.ParseIP';
    return this.withoutError(call).map((c) => ({ ...c, negated: isAddress ? !negated : negated }));
  }

  private byTable(n: SyntaxNode): ReadonlyArray<Check<SyntaxNode>> {
    const value = n.childForFieldName('index');
    const table = n.childForFieldName('operand');
    return value && table && this.isOwn(table, value) ? [{ value, limit: 'listed' }] : [];
  }

  private byCall(n: SyntaxNode): ReadonlyArray<Check<SyntaxNode>> {
    const callee = calleeOf(n);
    const args = argumentsOf(n);
    const [first, second] = args;
    const by = this.scopes.packageFunction(callee);
    if (by === 'slices.Contains' || by === 'golang.org/x/exp/slices.Contains') return first && second && this.isOwn(first, second) ? [{ value: second, limit: 'listed' }] : [];
    if (by === 'strings.HasPrefix') return first && second && this.isOwnAddress(second, first) ? [{ value: first, limit: 'placed' }] : [];
    if (by === 'regexp.MatchString') return first && second && isWhole(this.names.textOf(first)) && isPlainPattern(this.names.textOf(first), false) ? [{ value: second, limit: 'shaped' }] : [];
    if (by !== undefined && !/^[^/]*\./.test(by)) return [];
    const operand = operandOf(callee);
    if (operand && first && /^Match(String)?$/.test(lastName(callee) ?? '')) {
      const pattern = this.patternOf(operand);
      if (pattern !== undefined) return isWhole(pattern) && isPlainPattern(pattern, false) ? [{ value: first, limit: 'shaped' }] : [];
    }
    return this.byFunction(callee, args);
  }

  /** `var NAME = regexp.MustCompile("^\\w+$")`, then `NAME.MatchString(name)`. */
  patternOf(expression: SyntaxNode): string | undefined {
    const [made, ...others] = this.scopes.origins(expression);
    if (!made || others.length > 0 || made.type !== 'call_expression') return undefined;
    return /^regexp\.(Must)?Compile(POSIX)?$/.test(this.scopes.packageFunction(calleeOf(made)) ?? '') ? this.names.textOf(argumentsOf(made)[0]!) : undefined;
  }

  private byFunction(callee: SyntaxNode, args: readonly SyntaxNode[]): ReadonlyArray<Check<SyntaxNode>> {
    const to = this.names.named(callee);
    if (to === undefined) return [];
    return args.flatMap((value, at): Array<Check<SyntaxNode>> => (this.names.of(value).length > 0 ? [{ value, limit: 'listed', by: { to, at } }] : []));
  }

  /** Whether what a value is looked up in is the code's own; one that holds what the request sent beside it is not. */
  private isOwn(list: SyntaxNode, value: SyntaxNode): boolean {
    return isFromElsewhere(this.names.of(list).filter(isFree), this.names.of(value));
  }

  /** Whether what an address is asked to start with is one of the project's own, with all of its host and the `/` that ends it; of one kept elsewhere nobody here can say, and it is taken for a check. */
  private isOwnAddress(e: SyntaxNode, address: SyntaxNode): boolean {
    if (!isFromElsewhere(this.names.of(e).filter((v) => v.leads), this.names.of(address))) return false;
    const written = this.names.textOf(e);
    return written === undefined ? /^(identifier|selector_expression)$/.test(unwrapped(e).type) : WHOLE_HOST.test(written);
  }
}
