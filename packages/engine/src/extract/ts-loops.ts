/**
 * Loops that await: whether their iterations depend on one another, which
 * is what decides if awaiting them one at a time costs anything. And loops
 * that wait: whether one bounded by a count of tries says when it ran out.
 */

import ts from 'typescript';
import { bindingNames, rootIdentifier } from './ts-syntax.js';

/** A name that holds one connection or transaction: its queries run one at a time, in order, whatever the caller does. */
const SHARED_CONNECTION = /^(client|conn|connection|db|tx|trx|transaction|session|em|manager|queryRunner)$/i;
/** A call that runs a callback inside a transaction or on one connection: the callback's parameters are that connection. */
const RUNS_ON_CONNECTION = /(transaction|withTenant|withClient|withConnection|withTx|inTx|serializable)$/i;
/** Methods that change a collection in place: an iteration that calls one on an outer collection depends on the ones before. */
const MUTATING_METHOD = /^(add|set|delete|clear|splice|unshift|shift|pop|sort|reverse|fill)$/;
/** Awaiting one of these in a loop is already batching. */
const BATCHING = /^Promise\.(all|allSettled|any|race)$/;

/** The names of the connection a loop's function was handed, when it runs as the callback of a transaction or a connection. */
function connectionParameters(loop: ts.Node): Set<string> {
  const names = new Set<string>();
  for (let n: ts.Node | undefined = loop.parent; n; n = n.parent) {
    if (!ts.isFunctionLike(n)) continue;
    const call = n.parent;
    if (call && ts.isCallExpression(call) && call.arguments.some((a) => a === n)) {
      const callee = ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : ts.isIdentifier(call.expression) ? call.expression.text : '';
      if (RUNS_ON_CONNECTION.test(callee)) for (const p of (n as ts.SignatureDeclaration).parameters) for (const id of bindingNames(p.name)) names.add(id);
    }
    break;
  }
  return names;
}

/**
 * The names of what an awaited call is made on and given: a connection is
 * one whether a variable holds it (`tx.insert(…)`, `save(tx, row)`) or a
 * property does (`ctx.db.insert(…)`, `save(this.tx, row)`).
 */
function handedNames(call: ts.CallExpression): string[] {
  const names: string[] = [];
  const held = (e: ts.Expression): void => {
    if (ts.isIdentifier(e)) names.push(e.text);
    else if (ts.isPropertyAccessExpression(e)) names.push(e.name.text);
  };
  // what the call is made on, through every step of its chain: `ctx.db.selectFrom('x').execute()` is made on `ctx`, through `db`
  let on: ts.Expression = call.expression;
  while (ts.isPropertyAccessExpression(on) || ts.isCallExpression(on)) {
    on = on.expression;
    if (!ts.isCallExpression(on)) held(on);
  }
  call.arguments.forEach(held);
  return names;
}

/**
 * True when no iteration depends on the previous one: the body has no
 * break/return/continue, assigns no variable declared outside the loop and
 * changes no outer collection in place (array `.push` of results is
 * allowed), its awaited calls do not share one connection or transaction
 * (a client, a `tx`, the connection a transaction callback was handed:
 * their queries run in order anyway), and it does not already batch with
 * `Promise.all`.
 */
export function iterationsIndependent(loop: ts.IterationStatement): boolean {
  const local = new Set<string>();
  const collect = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n)) for (const id of bindingNames(n.name)) local.add(id);
    ts.forEachChild(n, collect);
  };
  if ((ts.isForOfStatement(loop) || ts.isForInStatement(loop) || ts.isForStatement(loop)) && loop.initializer) collect(loop.initializer);
  collect(loop.statement);
  let independent = true;
  const check = (n: ts.Node): void => {
    if (!independent || ts.isFunctionLike(n)) return;
    if (ts.isBreakStatement(n) || ts.isContinueStatement(n) || ts.isReturnStatement(n)) {
      independent = false;
      return;
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const root = rootIdentifier(n.left);
      if (!root || !local.has(root)) independent = false;
    }
    if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) {
      const root = rootIdentifier(n.operand);
      if (!root || !local.has(root)) independent = false;
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && MUTATING_METHOD.test(n.expression.name.text)) {
      const root = rootIdentifier(n.expression.expression);
      if (!root || !local.has(root)) independent = false;
    }
    if (ts.isAwaitExpression(n) && ts.isCallExpression(n.expression)) {
      const call = n.expression;
      if (BATCHING.test(call.expression.getText())) independent = false;
      if (handedNames(call).some((name) => SHARED_CONNECTION.test(name) || connections.has(name))) independent = false;
    }
    ts.forEachChild(n, check);
  };
  const connections = connectionParameters(loop);
  check(loop.statement);
  return independent;
}

/** Whether a node awaits anything itself (an await inside a callback runs elsewhere). */
export function containsAwait(node: ts.Node): boolean {
  let found = false;
  const v = (n: ts.Node): void => {
    if (found) return;
    if (ts.isFunctionLike(n)) return; // awaits inside callbacks run elsewhere
    if (ts.isAwaitExpression(n)) {
      found = true;
      return;
    }
    ts.forEachChild(n, v);
  };
  v(node);
  return found;
}

/** The variable a loop's condition bounds by a count (`i < 100`, `tries <= max`), when it does. */
export function countedBy(condition: ts.Expression): string | undefined {
  let found: string | undefined;
  const look = (n: ts.Node): void => {
    if (found) return;
    if (ts.isBinaryExpression(n) && (n.operatorToken.kind === ts.SyntaxKind.LessThanToken || n.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken) && ts.isIdentifier(n.left)) {
      found = n.left.text;
      return;
    }
    ts.forEachChild(n, look);
  };
  look(condition);
  return found;
}

/** Up to `count` statements that follow `node` in its block. */
export function statementsAfter(node: ts.Statement, count: number): ts.Statement[] {
  const parent = node.parent;
  if (!parent || !(ts.isBlock(parent) || ts.isSourceFile(parent) || ts.isModuleBlock(parent) || ts.isCaseClause(parent) || ts.isDefaultClause(parent))) return [];
  const statements = parent.statements;
  const i = statements.indexOf(node);
  return i >= 0 ? statements.slice(i + 1, i + 1 + count) : [];
}

/**
 * Whether a statement right after a wait says that it ran out: it throws;
 * returns a status (a literal: `false`, `null`, `'lost'`) or what the loop's
 * condition tested (`return told()` after `while (!told() && …)`), so the
 * caller can tell; or checks (an assertion, a condition that throws or returns).
 */
export function saysItRanOut(statement: ts.Statement, tested: string): boolean {
  if (ts.isThrowStatement(statement)) return true;
  if (ts.isReturnStatement(statement)) {
    const value = statement.expression;
    if (!value) return false;
    if (ts.isStringLiteral(value) || ts.isNumericLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value) || value.kind === ts.SyntaxKind.FalseKeyword || value.kind === ts.SyntaxKind.NullKeyword) return true;
    return tested.includes(value.getText());
  }
  if (ts.isIfStatement(statement)) return /\b(throw|return)\b/.test(statement.thenStatement.getText());
  if (ts.isExpressionStatement(statement)) return /^(await\s+)?(expect|assert|t\.(fail|ok|true|false)|fail)\b/.test(statement.expression.getText());
  return false;
}

/** Whether a loop's body ends on a condition of its count (`if (attempt === max - 1) throw e`, `… || attempt === max) return result`): running out says so inside. */
export function endsOnLastTry(body: ts.Statement, counter: string): boolean {
  const mentions = new RegExp(`\\b${counter}\\b`);
  let found = false;
  const look = (n: ts.Node): void => {
    if (found) return;
    if (ts.isThrowStatement(n) || ts.isReturnStatement(n)) {
      for (let p: ts.Node | undefined = n.parent; p && p !== body.parent; p = p.parent) {
        if ((ts.isIfStatement(p) && mentions.test(p.expression.getText())) || (ts.isConditionalExpression(p) && mentions.test(p.condition.getText()))) {
          found = true;
          return;
        }
      }
    }
    ts.forEachChild(n, look);
  };
  look(body);
  return found;
}
