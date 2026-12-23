/** What the conditions of a TypeScript or JavaScript file say of its values, for ./conditions.ts: the checks that are known, and how they are written. */

import ts from 'typescript';
import { ANY_ITEM } from '@recurrsive/core';
import type { CarriedValue } from '@recurrsive/core';
import { WHOLE_HOST, isFree, isFromElsewhere, letsAnyThrough } from './carried-values.js';
import { Said } from './conditions.js';
import type { Check, Conditions } from './conditions.js';
import { chainText, concatenated, constantOf, isCallback, stringValue, templatePieces, unwrap } from './ts-syntax.js';

/** A pattern that must match from the first character to the last (with `m`, a line of it is enough). */
const WHOLE_PATTERN = /^\/\^[^]*(?<!\\)\$\/(?![a-z]*m)/;
/** A pattern for an address of a host it names: `/^https:\/\/([a-z]+\.)?example\.com\//`. */
const HOST_PATTERN = /^\/\^https?\??:\\\/\\\/[^]*?\\\.[a-z]{2,}(\\\/|\((\?:)?\\\/|\$)/i;

const { SyntaxKind } = ts;
const EQUALS: ReadonlySet<ts.SyntaxKind> = new Set([SyntaxKind.EqualsEqualsEqualsToken, SyntaxKind.EqualsEqualsToken]);
const DIFFERS: ReadonlySet<ts.SyntaxKind> = new Set([SyntaxKind.ExclamationEqualsEqualsToken, SyntaxKind.ExclamationEqualsToken]);

/** What a condition asks of the values of a file. */
export interface Names {
  of(e: ts.Expression): readonly CarriedValue[];
  /** The condition a variable was declared with (`const known = SORTS.includes(sort)`). */
  conditionOf(name: ts.Identifier): ts.Expression | undefined;
}

export class TsConditions implements Conditions<ts.Expression> {
  constructor(private readonly names: Names) {}

  text(node: ts.Expression): string {
    return node.getText();
  }

  within(condition: ts.Expression): { node: ts.Expression; negated: boolean } | undefined {
    const x = unwrap(condition);
    if (x !== condition) return { node: x, negated: false };
    if (ts.isPrefixUnaryExpression(x) && x.operator === SyntaxKind.ExclamationToken) return { node: x.operand, negated: true };
    const kept = ts.isIdentifier(x) ? this.names.conditionOf(x) : undefined;
    return kept && { node: kept, negated: false };
  }

  joined(condition: ts.Expression): { left: ts.Expression; right: ts.Expression; both: boolean } | undefined {
    if (!ts.isBinaryExpression(condition)) return undefined;
    const both = condition.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken;
    return both || condition.operatorToken.kind === SyntaxKind.BarBarToken ? { left: condition.left, right: condition.right, both } : undefined;
  }

  /**
   * What a check says of a value. One looked up in a list of what is allowed
   * (`SORTS.includes(sort)`, `sort in COLUMNS`), or found to be a text the
   * code writes (`sort === 'name'`), is one of those; one matched whole by a
   * pattern of plain characters (`/^\w+$/.test(name)`) has none that could
   * end the text it is written into; an address found to start with the
   * project's own goes there. `fields.every((f) => FIELDS.has(f))` says it
   * of every item.
   */
  said(condition: ts.Expression): ReadonlyArray<Check<ts.Expression>> {
    const said = ts.isBinaryExpression(condition) ? this.byOperator(condition) : ts.isCallExpression(condition) ? this.byCall(condition) : undefined;
    return said ? [said] : [];
  }

  private byOperator({ left, operatorToken: { kind }, right }: ts.BinaryExpression): Check<ts.Expression> | undefined {
    if (kind === SyntaxKind.InKeyword) return this.isOwn(right, left) ? { value: left, limit: 'listed' } : undefined;
    const negated = DIFFERS.has(kind);
    if (negated || EQUALS.has(kind)) {
      if (stringValue(right) !== undefined) return { value: left, limit: 'listed', negated };
      if (stringValue(left) !== undefined) return { value: right, limit: 'listed', negated };
    }
    // `SORTS.indexOf(sort) === -1`
    const asked = unwrap(left);
    if (!ts.isCallExpression(asked) || !ts.isPropertyAccessExpression(asked.expression) || asked.expression.name.text !== 'indexOf' || !asked.arguments[0] || !this.isOwn(asked.expression.expression, asked.arguments[0])) return undefined;
    const found = right.getText();
    const missing = (found === '-1' && EQUALS.has(kind)) || (found === '0' && kind === SyntaxKind.LessThanToken);
    const there = (found === '-1' && (negated || kind === SyntaxKind.GreaterThanToken)) || (found === '0' && kind === SyntaxKind.GreaterThanEqualsToken);
    return missing || there ? { value: asked.arguments[0], limit: 'listed', negated: missing } : undefined;
  }

  /** Whether what a value is looked up in is the code's own: a list, a table, a set it holds. What was found in it is one of its items. One that holds what the request sent beside it is not. */
  private isOwn(list: ts.Expression, value: ts.Expression): boolean {
    return isFromElsewhere(this.names.of(list).filter(isFree), this.names.of(value));
  }

  private byCall(call: ts.CallExpression): Check<ts.Expression> | undefined {
    const [first, second] = call.arguments;
    if (!first || !ts.isPropertyAccessExpression(call.expression)) return undefined;
    const { expression: object, name: { text: name } } = call.expression;
    switch (name) {
      case 'includes':
      case 'has':
        return this.isOwn(object, first) ? { value: first, limit: 'listed' } : undefined;
      case 'hasOwn':
        return second && { value: second, limit: 'listed' };
      case 'test':
        return isPlainPattern(object) ? { value: first, limit: 'shaped' } : namesHost(object) ? { value: first, limit: 'placed' } : undefined;
      case 'match':
        return isPlainPattern(first) ? { value: object, limit: 'shaped' } : undefined;
      case 'startsWith':
        return this.isOwnAddress(first, object) ? { value: object, limit: 'placed' } : undefined;
      case 'every':
      case 'some':
        return this.ofEach(object, first, name === 'every');
      default:
        return undefined;
    }
  }

  private readonly ofItem = new Said<ts.Expression>(this);

  /** What a function written in place says of the item it is handed, when it says so of each: `(f) => FIELDS.has(f)`. */
  itemSaid(callback: ts.Expression, is: boolean): Check<ts.Expression> | undefined {
    if (!isCallback(callback) || ts.isBlock(callback.body)) return undefined;
    const item = callback.parameters[0]?.name;
    return item && ts.isIdentifier(item) ? this.ofItem.when(callback.body, is).find((c) => !c.items && unwrap(c.value).getText() === item.text) : undefined;
  }

  private ofEach(list: ts.Expression, callback: ts.Expression, all: boolean): Check<ts.Expression> | undefined {
    const said = this.itemSaid(callback, all);
    return said && { value: list, limit: said.limit, items: true, negated: !all };
  }

  /**
   * Whether what an address is asked to start with is one of the project's
   * own, with all of its host: written so, or a value from elsewhere than
   * the address asked about (neither the request nor the same argument),
   * followed by the `/` that ends it. Of a value kept elsewhere
   * (`startsWith(API_URL)`) nobody here can say whether it ends there: it is
   * taken for a check.
   */
  private isOwnAddress(e: ts.Expression, address: ts.Expression): boolean {
    const x = unwrap(e);
    const asked = this.names.of(address);
    if (!isFromElsewhere(this.names.of(x).filter((v) => v.leads), asked)) return false;
    const written = stringValue(ts.isIdentifier(x) ? constantOf(x) : x);
    if (written !== undefined) return WHOLE_HOST.test(written);
    const pieces = ts.isTemplateExpression(x) ? templatePieces(x) : ts.isBinaryExpression(x) ? concatenated(x) : [x];
    const start = pieces.map((p) => (typeof p === 'string' ? p : stringValue(p) ?? '\0')).join('').replace(/^https?:\/\//i, '');
    // `${base}/`: something, then the slash; `https://` alone names no host
    return pieces.length === 1 ? ts.isIdentifier(x) || ts.isPropertyAccessExpression(x) : /^[^/?#]*\0[^/?#]*\//.test(start);
  }
}

/** The pattern an expression is, written in place or kept in a constant of the file, as it is written. */
function patternText(e: ts.Expression): string | undefined {
  const x = unwrap(e);
  const pattern = ts.isIdentifier(x) ? constantOf(x) : x;
  return pattern?.kind === SyntaxKind.RegularExpressionLiteral ? pattern.getText() : undefined;
}

/** Whether a pattern says what every character of a text may be: anchored at both ends, and with nothing in it that lets any character through. */
function isPlainPattern(e: ts.Expression): boolean {
  const text = patternText(e);
  return text !== undefined && WHOLE_PATTERN.test(text) && !letsAnyThrough(text);
}

/** Whether a pattern names the host of the addresses it lets through, with nothing in it that lets any character stand before the host's own name ends. */
function namesHost(e: ts.Expression): boolean {
  const host = HOST_PATTERN.exec(patternText(e) ?? '');
  return host !== null && !letsAnyThrough(host[0].replace(/^\/\^/, ''));
}

/** Methods of a text that give it written another way: a check of `sort.toLowerCase()` asks the same of `sort`, but for its case. */
const SAME_TEXT = new Set(['trim', 'toLowerCase', 'toUpperCase', 'toString', 'normalize']);

/** Where in what a variable holds an expression stands (`body.sort`, `filters['name']`, `order.toLowerCase()`): the variable's name, and the path. */
export function placeOf(e: ts.Expression, items = false): { name: ts.Identifier; path: string } | undefined {
  const names: string[] = items ? [ANY_ITEM] : [];
  let x = unwrap(e);
  for (;;) {
    if (ts.isIdentifier(x)) return { name: x, path: names.reverse().join('.') };
    if (ts.isPropertyAccessExpression(x)) names.push(x.name.text);
    else if (ts.isElementAccessExpression(x)) {
      const key = stringValue(x.argumentExpression) ?? (ts.isNumericLiteral(x.argumentExpression) ? x.argumentExpression.text : undefined);
      if (key === undefined) return undefined;
      names.push(key);
    } else if (ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression) && SAME_TEXT.has(x.expression.name.text)) { x = unwrap(x.expression.expression); continue; }
    else if (ts.isCallExpression(x) && /^(String|Object\.keys)$/.test(chainText(x.expression) ?? '') && x.arguments[0]) { x = unwrap(x.arguments[0]); continue; }
    else return undefined;
    x = unwrap(x.expression);
  }
}
