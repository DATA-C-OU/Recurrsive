/**
 * How the options of a call are read from the object literal that sets them.
 * One reading for every rule that asks whether an option is set (a timeout, a
 * signal, a limit on a model's answer, a schema on a route): an option written
 * as nothing is not set, what a spread adds is read when it is written where it
 * stands, and an option only one branch sets is set partly.
 */

import ts from 'typescript';
import type { Presence } from '@recurrsive/core';
import { unwrap } from './ts-syntax.js';

/** The name a property is written under, when it is written as one (not computed). */
export function propName(name: ts.PropertyName | ts.BindingName | undefined): string | undefined {
  if (!name) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isPrivateIdentifier(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return undefined;
}

/** Whether a value is written as nothing: `undefined`, `null`, `void 0`, or a condition between two of them. */
function isNothing(e: ts.Expression): boolean {
  const x = unwrap(e);
  if (ts.isConditionalExpression(x)) return isNothing(x.whenTrue) && isNothing(x.whenFalse);
  return x.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(x) && x.text === 'undefined') || ts.isVoidExpression(x);
}

/**
 * Whether a value is there on one branch of a condition and nothing on the other
 * (`big ? 4096 : null`). A condition that asks about the value itself (`max ? max
 * : undefined`) hands on what it was given, which is not this.
 */
export function onOneBranchOnly(e: ts.Expression): boolean {
  const x = unwrap(e);
  if (!ts.isConditionalExpression(x) || isNothing(x.whenTrue) === isNothing(x.whenFalse)) return false;
  const value = unwrap(isNothing(x.whenTrue) ? x.whenFalse : x.whenTrue);
  return !x.condition.getText().includes(value.getText());
}

/** What an object literal says about the options it sets. */
export interface Written {
  /** Each option some path sets, with the value written for it. One written as nothing is not here. */
  set: Map<string, ts.Expression>;
  /** The options only one branch of a spread sets. */
  partly: Set<string>;
  /** It spreads something that is not written where it stands, so not every option can be read. */
  unread: boolean;
}

/**
 * What a spread may add, one reading per branch, when it is written where it
 * stands: `...{ a }`, `...(c ? { a } : {})`, `...(c && { a })`. Undefined when it
 * spreads something that is read elsewhere.
 */
function spreadBranches(e: ts.Expression): Written[] | undefined {
  const x = unwrap(e);
  if (ts.isObjectLiteralExpression(x)) return [written(x)];
  if (isNothing(x)) return [written(undefined)];
  if (ts.isConditionalExpression(x)) {
    const whenTrue = spreadBranches(x.whenTrue);
    const whenFalse = spreadBranches(x.whenFalse);
    return whenTrue && whenFalse ? [...whenTrue, ...whenFalse] : undefined;
  }
  if (ts.isBinaryExpression(x) && x.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    const then = spreadBranches(x.right);
    return then ? [...then, written(undefined)] : undefined;
  }
  return undefined;
}

/**
 * The options an object literal sets, read as they are written. One written as
 * nothing (`signal: undefined`, `max_tokens: null`) is not set. What a spread
 * adds is read when it is written there: an option every branch sets is set, one
 * only some branch sets is set partly.
 */
export function written(node: ts.Node | undefined): Written {
  const out: Written = { set: new Map(), partly: new Set(), unread: false };
  if (!node || !ts.isObjectLiteralExpression(node)) return out;
  const settle = (name: string, value: ts.Expression | undefined): void => {
    out.partly.delete(name);
    if (value) out.set.set(name, value);
    else out.set.delete(name);
  };
  for (const p of node.properties) {
    if (ts.isPropertyAssignment(p)) {
      const n = propName(p.name);
      if (n) settle(n, isNothing(p.initializer) ? undefined : p.initializer);
    } else if (ts.isShorthandPropertyAssignment(p)) {
      settle(p.name.text, p.name);
    } else if (ts.isSpreadAssignment(p)) {
      const branches = spreadBranches(p.expression);
      if (!branches) { out.unread = true; continue; }
      if (branches.some((b) => b.unread)) out.unread = true;
      for (const name of new Set(branches.flatMap((b) => [...b.set.keys()]))) {
        const value = branches.find((b) => b.set.has(name))!.set.get(name)!;
        const always = branches.every((b) => b.set.has(name) && !b.partly.has(name));
        const wasSet = out.set.has(name) && !out.partly.has(name);
        out.set.set(name, value);
        if (always || wasSet) out.partly.delete(name);
        else out.partly.add(name);
      }
    }
  }
  return out;
}

/** The options an object literal sets on some path (see `written`). */
export function objectProps(node: ts.Node | undefined): Map<string, ts.Expression> {
  return written(node).set;
}

/**
 * Whether the options of a call set one of these names: `present` when every
 * path does, `absent` when none does, `unknown` when only a branch of a spread
 * does, a spread hides what it adds, or the options are not written in the call.
 */
export function optionPresence(options: ts.Node | undefined, names: string[]): Presence {
  if (!options) return 'absent';
  if (!ts.isObjectLiteralExpression(options)) return 'unknown';
  const w = written(options);
  if (names.some((n) => w.set.has(n) && !w.partly.has(n))) return 'present';
  return w.unread || names.some((n) => w.set.has(n)) ? 'unknown' : 'absent';
}
