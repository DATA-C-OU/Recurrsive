/**
 * Loops that await: whether their iterations depend on one another, which
 * is what decides if awaiting them one at a time costs anything. And loops
 * that wait: whether one bounded by a count of tries says when it ran out.
 */

import ts from 'typescript';
import { bindingNames, rootIdentifier } from './ts-syntax.js';

/** A name that holds one connection or transaction: its queries run one at a time, in order, whatever the caller does. */
export const SHARED_CONNECTION = /^(client|conn|connection|db|tx|trx|transaction|session|em|manager|queryRunner)$/i;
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

/** The names an iteration binds: the loop's own variables and what its body declares. */
function boundBy(loop: ts.IterationStatement): Set<string> {
  const local = new Set<string>();
  const collect = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n)) for (const id of bindingNames(n.name)) local.add(id);
    ts.forEachChild(n, collect);
  };
  if ((ts.isForOfStatement(loop) || ts.isForInStatement(loop) || ts.isForStatement(loop)) && loop.initializer) collect(loop.initializer);
  collect(loop.statement);
  return local;
}

/**
 * Whether a loop awaits work of its iterations: an await whose value is
 * used, or that is given something the iteration binds (`await save(row)`).
 * An await that takes nothing from the iteration and gives nothing back
 * (`await sleep(50)`, `await turn()`, `await limiter.acquire()`) is a wait
 * between iterations: the loop paces itself, and waits run together would
 * not be waits. An await inside a callback runs elsewhere.
 */
export function awaitsIterationWork(loop: ts.IterationStatement): boolean {
  const bound = boundBy(loop);
  const mentions = (n: ts.Node): boolean =>
    (ts.isIdentifier(n) && bound.has(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n))
    || (!ts.isFunctionLike(n) && (ts.forEachChild(n, mentions) ?? false));
  const works = (n: ts.Node): boolean => {
    if (ts.isFunctionLike(n)) return false;
    if (ts.isAwaitExpression(n) && (!ts.isExpressionStatement(n.parent) || mentions(n.expression))) return true;
    return ts.forEachChild(n, works) ?? false;
  };
  return works(loop.statement);
}

/**
 * True when no iteration depends on the previous one: the body has no
 * break/return/continue and yields nothing, assigns no variable declared outside the loop and
 * changes no outer collection in place (array `.push` of results is
 * allowed), its awaited calls do not share one connection or transaction
 * (a client, a `tx`, the connection a transaction callback was handed:
 * their queries run in order anyway), and it does not already batch with
 * `Promise.all`.
 */
export function iterationsIndependent(loop: ts.IterationStatement): boolean {
  const local = boundBy(loop);
  let independent = true;
  const check = (n: ts.Node): void => {
    if (!independent || ts.isFunctionLike(n)) return;
    // A loop that yields hands each result to its consumer in order, when the consumer asks: a generator is not a batch
    if (ts.isBreakStatement(n) || ts.isContinueStatement(n) || ts.isReturnStatement(n) || ts.isYieldExpression(n)) {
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

/** Packages that put a question to the person at the terminal. */
const PROMPTS = /^(?:prompts|inquirer|enquirer|@inquirer\/.+|@clack\/(?:prompts|core)|@topcli\/prompts)$/;
const READLINE = /^(?:node:)?readline(?:\/promises)?$/;
/** An editor's own questions: a box or a list that waits for its person. */
const EDITOR_QUESTION = /^show(?:InputBox|QuickPick|OpenDialog|SaveDialog)$/;

/** How a file asks a person: whether it reads lines from the terminal, and the names it has from a package of prompts. */
interface Asking { readsLines: boolean; prompts: ReadonlySet<string> }

function askingOf(sf: ts.SourceFile): Asking {
  const prompts = new Set<string>();
  let readsLines = false;
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
    if (READLINE.test(s.moduleSpecifier.text)) readsLines = true;
    if (!PROMPTS.test(s.moduleSpecifier.text) || !s.importClause) continue;
    const { name, namedBindings } = s.importClause;
    if (name) prompts.add(name.text);
    if (namedBindings && ts.isNamespaceImport(namedBindings)) prompts.add(namedBindings.name.text);
    else if (namedBindings) for (const e of namedBindings.elements) prompts.add(e.name.text);
  }
  return { readsLines, prompts };
}

/** The function a name is given in a file, wherever in it: `function ask() {}`, `const ask = async () => {}`, a method `ask() {}`. */
function functionNamed(sf: ts.SourceFile, name: string): ts.Node | undefined {
  const look = (n: ts.Node): ts.Node | undefined => {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name && ts.isIdentifier(n.name) && n.name.text === name) return n;
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer && ts.isFunctionLike(n.initializer)) return n.initializer;
    return ts.forEachChild(n, look);
  };
  return look(sf);
}

/**
 * Whether a loop puts a question to a person, itself or by a function of its
 * file: there is one of them, and one place to answer at, so the questions
 * wait their turn whatever else could run together.
 */
export function asksAPerson(loop: ts.IterationStatement): boolean {
  const sf = loop.getSourceFile();
  const { readsLines, prompts } = askingOf(sf);
  const asks = (call: ts.CallExpression): boolean => {
    const on = call.expression;
    if (ts.isPropertyAccessExpression(on) && (EDITOR_QUESTION.test(on.name.text) || (readsLines && on.name.text === 'question'))) return true;
    const root = rootIdentifier(on);
    return root !== undefined && prompts.has(root);
  };
  // A question is often wrapped in a promise made by hand: what a function holds counts wherever it is written in it
  const holdsQuestion = (n: ts.Node): boolean => (ts.isCallExpression(n) && asks(n)) || (ts.forEachChild(n, holdsQuestion) ?? false);
  const awaited = (n: ts.Node): boolean => {
    if (ts.isFunctionLike(n)) return false;
    if (ts.isAwaitExpression(n) && ts.isCallExpression(n.expression)) {
      const on = n.expression.expression;
      const name = ts.isIdentifier(on) ? on.text : ts.isPropertyAccessExpression(on) && on.expression.kind === ts.SyntaxKind.ThisKeyword ? on.name.text : undefined;
      const its = name === undefined ? undefined : functionNamed(sf, name);
      if (asks(n.expression) || (its && holdsQuestion(its))) return true;
    }
    return ts.forEachChild(n, awaited) ?? false;
  };
  return awaited(loop.statement);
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

/**
 * Whether a loop goes through a list, one item or some of them at a time
 * (`for (let i = 0; i < rows.length; i += 50) { send(rows.slice(i, i + 50)) … }`),
 * with a pause between them: it ends when the list does, and waits for
 * nothing. A list of pauses alone (`await sleep(DELAYS[i])`) is a count of tries.
 */
export function goesThroughAList(condition: ts.Expression, counter: string, body: ts.Statement): boolean {
  let list: string | undefined;
  const look = (n: ts.Node): void => {
    if (ts.isBinaryExpression(n) && ts.isIdentifier(n.left) && n.left.text === counter && ts.isPropertyAccessExpression(n.right) && n.right.name.text === 'length') list = n.right.expression.getText();
    ts.forEachChild(n, look);
  };
  look(condition);
  if (list === undefined) return false;
  const takes = (n: ts.Node): boolean => {
    if (ts.isCallExpression(n) && /(^|\.)(setTimeout|sleep|delay|wait|pause|backoff|waitForTimeout)$/.test(n.expression.getText())) return false;
    if (ts.isElementAccessExpression(n) && n.expression.getText() === list && new RegExp(`\\b${counter}\\b`).test(n.argumentExpression.getText())) return true;
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'slice' && n.expression.expression.getText() === list) return true;
    return ts.forEachChild(n, (child) => takes(child) || undefined) ?? false;
  };
  return takes(body);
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
  // A warning or an error written to a log is said, to whoever runs it
  if (ts.isExpressionStatement(statement) && /^(?:[\w$]+\.)*(?:warn|warning|error|fatal)\(/.test(statement.expression.getText())) return true;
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
