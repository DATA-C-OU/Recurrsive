/**
 * What each function of a TypeScript or JavaScript file reads, writes and
 * hands on, for ./saved-over.ts: a read under a `catch` that answers with an
 * empty value (`try … catch { return [] }`, `read().catch(() => ({}))`), and
 * the writes that replace what is there. Files by Node's, Bun's and Deno's
 * calls and the common helpers; stores by what is awaited of them under a key.
 */

import type { FactLocation, SavedOverFact } from '@recurrsive/core';
import { addUnder, appendAll } from '@recurrsive/core';
import ts from 'typescript';
import { answerOf, beginning, Gives, isBeginning, savedOver, TELLS_APART, type Place, type Said, type Unit } from './saved-over.js';
import { bindingNames, isAssignment, unwrap } from './ts-syntax.js';

/** Calls that give a file's content by its path, their first argument. */
const LOADS = /^(readFile|readFileSync|readJson|readJSON|readJsonSync|readJSONSync|readTextFile|readTextFileSync|readJsonFile|loadJsonFile|loadJsonFileSync)$/;
/** Calls that replace a file's content: the path, then what is written. */
const SAVES = /^(writeFile|writeFileSync|writeJson|writeJSON|writeJsonSync|writeJSONSync|outputFile|outputFileSync|outputJson|outputJSON|outputJsonSync|writeTextFile|writeTextFileSync|writeJsonFile|writeJsonFileSync|writeFileAtomic)$/;
const MOVES = /^(rename|renameSync|move|moveSync)$/;
const STORE_READS: ReadonlySet<string> = new Set(['get', 'getItem', 'getJSON', 'hget', 'hgetall', 'hGet', 'hGetAll', 'read', 'load', 'fetch']);
const STORE_WRITES: ReadonlySet<string> = new Set(['set', 'setItem', 'setJSON', 'hset', 'hSet', 'setex', 'setEx', 'put', 'write', 'save']);
/** Methods that put what they are given into the list or map they are called on. */
const PUTS_IN: ReadonlySet<string> = new Set(['push', 'unshift', 'set', 'add', 'splice']);

type Fn = ts.FunctionLikeDeclaration & { body: ts.Node };
const isFn = (n: ts.Node): n is Fn => ts.isFunctionLike(n) && 'body' in n && n.body !== undefined;

/** Every node under one, functions of a name or a place of their own left to themselves; a callback written in a call is a part of the function it is in. */
function* inside(node: ts.Node, whole = true): Iterable<ts.Node> {
  if (!whole) yield node;
  const waiting = childrenOf(node).reverse();
  for (let n = waiting.pop(); n; n = waiting.pop()) {
    yield n;
    if (!((isFn(n) && !isInCall(n)) || ts.isClassLike(n))) appendAll(waiting, childrenOf(n).reverse());
  }
}

function childrenOf(node: ts.Node): ts.Node[] {
  const children: ts.Node[] = [];
  ts.forEachChild(node, (c) => { children.push(c); });
  return children;
}

/** Every node of a file. */
function* everyNode(sf: ts.SourceFile): Iterable<ts.Node> {
  const waiting: ts.Node[] = [sf];
  for (let n = waiting.pop(); n; n = waiting.pop()) {
    yield n;
    appendAll(waiting, childrenOf(n));
  }
}

const isInCall = (n: ts.Node): boolean => (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && (ts.isCallExpression(n.parent) || ts.isNewExpression(n.parent));

const nameOfCall = (call: ts.CallExpression): string => {
  const callee = unwrap(call.expression);
  return ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : '';
};

/** `this.x` as every method of the class knows it. */
const keptName = (n: ts.Node): string | undefined => (ts.isPropertyAccessExpression(n) && n.expression.kind === ts.SyntaxKind.ThisKeyword ? `this.${n.name.text}` : undefined);

class Reading {
  constructor(private readonly sf: ts.SourceFile) {}

  /** The names an expression is made of: its variables, what the object keeps, and the answers of the calls in it. */
  names(of: ts.Node | undefined | readonly ts.Node[]): string[] {
    const names = new Set<string>();
    const waiting = [of].flat().filter((n) => n !== undefined);
    for (let n = waiting.pop(); n; n = waiting.pop()) {
      if (ts.isIdentifier(n)) { names.add(n.text); continue; }
      const kept = keptName(n);
      if (kept !== undefined) { names.add(kept); continue; }
      if (ts.isPropertyAccessExpression(n)) { waiting.push(n.expression); continue; }
      if (ts.isPropertyAssignment(n)) { waiting.push(n.initializer); continue; }
      if (ts.isShorthandPropertyAssignment(n)) { names.add(n.name.text); continue; }
      if (ts.isTypeNode(n)) continue;
      if (ts.isCallExpression(n)) {
        names.add(answerOf(n.getStart(this.sf)));
        const callee = unwrap(n.expression);
        // what a method is called on is in its answer; a function's own name is not
        if (!ts.isIdentifier(callee) && keptName(callee) === undefined) waiting.push(callee);
        for (const a of n.arguments) waiting.push(a);
        continue;
      }
      ts.forEachChild(n, (c) => { waiting.push(c); });
    }
    return [...names];
  }

  text(n: ts.Expression): string {
    const x = unwrap(n);
    return keptName(x) ?? x.getText(this.sf);
  }

  said(n: ts.Expression): Said {
    return { names: this.names(n), text: this.text(n) };
  }

  /** What a statement gives a value to: `x`, `this.x`, and what an item is put into (`x[k] = v`, `x.k = v`). */
  targets(n: ts.Node): string[] {
    if (ts.isIdentifier(n)) return [n.text];
    const kept = keptName(n);
    if (kept !== undefined) return [kept];
    if (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n) || ts.isNonNullExpression(n) || ts.isParenthesizedExpression(n) || ts.isAsExpression(n)) return this.targets(n.expression);
    if (ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n)) return bindingNames(n);
    return [];
  }
}

/** A value there is nothing in: an empty list, record, map or set, one whose every field is empty or plain, or what the program names as its beginning. */
function isEmpty(n: ts.Expression | undefined, depth = 0): boolean {
  if (!n || depth > 4) return false;
  const x = unwrap(n);
  if (ts.isArrayLiteralExpression(x)) return depth === 0 ? x.elements.length === 0 : x.elements.every((e) => isPlain(e, depth + 1));
  if (ts.isObjectLiteralExpression(x)) {
    return x.properties.every((p) => (ts.isPropertyAssignment(p) && isPlain(p.initializer, depth + 1)) || (ts.isSpreadAssignment(p) && isBeginning(p.expression.getText())));
  }
  if (ts.isNewExpression(x)) return ts.isIdentifier(x.expression) && /^(Map|Set)$/.test(x.expression.text) && (x.arguments?.length ?? 0) === 0;
  if (ts.isCallExpression(x)) return isBeginning(x.expression.getText()) || (/(^|\.)(structuredClone|cloneDeep)$/.test(x.expression.getText()) && isBeginning(x.arguments[0]?.getText() ?? ''));
  return (ts.isIdentifier(x) || ts.isPropertyAccessExpression(x)) && isBeginning(x.getText());
}
const isPlain = (n: ts.Expression, depth: number): boolean => {
  const x = unwrap(n);
  return ts.isLiteralExpression(x) || [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(x.kind) || (ts.isIdentifier(x) && x.text === 'undefined') || isEmpty(x, depth);
};
const isNothing = (n: ts.Expression): boolean => { const x = unwrap(n); return x.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(x) && x.text === 'undefined'); };

/** `??` or `||`: what stands in for a value that is not there. */
const insteadOf = (n: ts.Node): ts.Expression | undefined =>
  ts.isBinaryExpression(n) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(n.operatorToken.kind) ? n.right : undefined;

const lastOf = (block: ts.Node | undefined): ts.Statement | undefined => (block && ts.isBlock(block) ? block.statements.at(-1) : block && ts.isStatement(block) ? block : undefined);
const leaves = (s: ts.Statement | undefined): boolean => s !== undefined && (ts.isReturnStatement(s) || ts.isThrowStatement(s) || ts.isContinueStatement(s) || ts.isBreakStatement(s));
const throwsIn = (block: ts.Node): boolean => { for (const n of inside(block)) if (ts.isThrowStatement(n)) return true; return false; };

/** What a `try` gives names, and what holds when it fails. */
interface Tried {
  gives: Gives;
  given: readonly string[];
  /** The names the handler gives values to, and whether each is an empty one. */
  instead: ReadonlyMap<string, boolean>;
  /** The handler answers whoever called with an empty value. */
  answersEmpty: boolean;
  goesOnAfter: boolean;
}

class FunctionReading {
  private readonly unit: Unit;
  private readonly reading: Reading;
  /** Where each variable was given a value, in order, and whether it was an empty one. */
  private readonly begun = new Map<string, Array<{ at: number; empty: boolean }>>();
  private readonly tries = new Map<ts.TryStatement, Tried>();

  constructor(private readonly sf: ts.SourceFile, private readonly node: ts.Node, name: string, owner: string | undefined, private readonly loc: (n: ts.Node) => FactLocation) {
    this.reading = new Reading(sf);
    const params = isFn(node) ? node.parameters.map((p) => (ts.isIdentifier(p.name) ? p.name.text : '')) : [];
    this.unit = { name, owner, params, gives: new Gives(), reads: [], writes: [], calls: [], returns: [], asked: new Set(), empties: new Set() };
  }

  read(): Unit {
    const { unit, reading } = this;
    const body = isFn(this.node) ? this.node.body : this.node;
    const all = [...inside(body, !ts.isExpression(body))];
    const returns = new Set<string>(ts.isExpression(body) ? reading.names(body) : []);
    const asked = new Set<string>();
    const empties = new Set<string>();
    for (const n of all) {
      this.gives(n);
      const kept = ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && isEmpty(n.right) ? keptName(n.left) : undefined;
      if (kept !== undefined) empties.add(kept);
      if (ts.isReturnStatement(n) && n.expression) for (const name of reading.names(n.expression)) returns.add(name);
      else if (ts.isIfStatement(n) && leaves(lastOf(n.thenStatement))) for (const name of this.empty(n.expression)) asked.add(name);
    }
    unit.returns = [...returns];
    unit.asked = asked;
    unit.empties = empties;
    for (const n of all) if (ts.isCallExpression(n)) this.call(n);
    const direct = [...unit.writes];
    for (const n of all) if (ts.isCallExpression(n)) this.moved(n, direct);
    for (const n of all) if (ts.isCallExpression(n)) this.tried(n);
    return unit;
  }

  /** What a declaration, an assignment, a loop or a call that adds to a list gives names. */
  private gives(n: ts.Node): void {
    const { reading } = this;
    const give = (target: ts.Node, value: ts.Expression): void => {
      const what = reading.said(value);
      const into = ts.isBinaryExpression(n) && (n.operatorToken.kind !== ts.SyntaxKind.EqualsToken || !(ts.isIdentifier(target) || keptName(target) !== undefined));
      for (const name of reading.targets(target)) {
        this.unit.gives.add(name, what, into);
        if (!into) addUnder(this.begun, name, { at: n.getStart(this.sf), empty: isEmpty(value) });
      }
    };
    if (ts.isVariableDeclaration(n) && n.initializer) give(n.name, n.initializer);
    else if (ts.isBinaryExpression(n) && isAssignment(n.operatorToken.kind)) give(n.left, n.right);
    else if (ts.isForOfStatement(n) && ts.isVariableDeclarationList(n.initializer)) {
      for (const d of n.initializer.declarations) for (const name of bindingNames(d.name)) this.unit.gives.add(name, { names: reading.names(n.expression), text: '' });
    } else if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && PUTS_IN.has(n.expression.name.text) && ts.isExpressionStatement(n.parent)) {
      for (const name of reading.targets(n.expression.expression)) this.unit.gives.add(name, { names: reading.names(n.arguments), text: '' }, true);
    } else if (ts.isCallExpression(n) && n.expression.getText(this.sf) === 'Object.assign' && n.arguments[0]) {
      for (const name of reading.targets(n.arguments[0])) this.unit.gives.add(name, { names: reading.names(n.arguments.slice(1)), text: '' }, true);
    }
  }

  private file(path: ts.Expression): Place {
    return { kind: 'file', at: this.reading.text(path), key: [] };
  }

  private store(on: ts.Expression, key: readonly ts.Expression[]): Place {
    return { kind: 'store', at: this.reading.text(on), key: key.map((k) => this.reading.text(k)) };
  }

  /** The object a call is made on, when what it answers is waited for: a store beyond the program, not a map in it. */
  private storeOf(call: ts.CallExpression): ts.Expression | undefined {
    const callee = unwrap(call.expression);
    if (!ts.isPropertyAccessExpression(callee)) return undefined;
    let at: ts.Node = call;
    while (ts.isParenthesizedExpression(at.parent) || ts.isAsExpression(at.parent) || (ts.isPropertyAccessExpression(at.parent) && ['then', 'catch', 'finally'].includes(at.parent.name.text)) || (ts.isCallExpression(at.parent) && at.parent.expression === at)) at = at.parent;
    return ts.isAwaitExpression(at.parent) || ts.isReturnStatement(at.parent) ? callee.expression : undefined;
  }

  private readBy(call: ts.CallExpression): Place | undefined {
    const name = nameOfCall(call);
    const path = call.arguments[0];
    if (LOADS.test(name) && path) return this.file(path);
    if (/^(json|text)$/.test(name) && ts.isPropertyAccessExpression(call.expression) && ts.isCallExpression(call.expression.expression) && call.expression.expression.expression.getText(this.sf) === 'Bun.file' && call.expression.expression.arguments[0]) {
      return this.file(call.expression.expression.arguments[0]);
    }
    const store = STORE_READS.has(name) && path ? this.storeOf(call) : undefined;
    return store ? this.store(store, call.arguments) : undefined;
  }

  private call(call: ts.CallExpression): void {
    const { unit, reading } = this;
    const name = nameOfCall(call);
    const when = this.runsWhen(call);
    const [path, value] = call.arguments;
    const at = call.getStart(this.sf);
    const write = (place: Place, from: readonly string[]): void => { unit.writes.push({ place, from, when, at, loc: this.loc(call) }); };
    if (path && value && (SAVES.test(name) || call.expression.getText(this.sf) === 'Bun.write') && !appends(call.arguments[2])) write(this.file(path), reading.names(value));
    else if (STORE_WRITES.has(name) && call.arguments.length >= 2) {
      const store = this.storeOf(call);
      if (store) write(this.store(store, call.arguments.slice(0, -1)), reading.names(call.arguments.at(-1)));
    }
    const callee = unwrap(call.expression);
    const own = keptName(callee) !== undefined;
    if (!ts.isIdentifier(callee) && !own) return;
    unit.calls.push({ to: name, own, answer: answerOf(at), args: call.arguments.map((a) => reading.said(a)), when, at });
  }

  /** A file written beside another and put in its place is written there. */
  private moved(call: ts.CallExpression, writes: Unit['writes']): void {
    const [from, to] = call.arguments;
    if (!from || !to || !MOVES.test(nameOfCall(call))) return;
    const moved = this.reading.text(from);
    appendAll(this.unit.writes, writes.filter((w) => w.place.kind === 'file' && w.place.at === moved)
      .map((w) => ({ ...w, place: this.file(to), when: [...w.when, ...this.runsWhen(call)] })));
  }

  /** The names that must hold something for a node to run: `if (data.length)` around it, `data && save(data)`. */
  private runsWhen(n: ts.Node): string[] {
    const names: string[] = [];
    for (let at = n; at.parent && at !== this.node; at = at.parent) {
      if (ts.isIfStatement(at.parent) && at.parent.thenStatement === at) appendAll(names, this.holds(at.parent.expression));
      else if (ts.isBinaryExpression(at.parent) && at.parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && at.parent.right === at) appendAll(names, this.holds(at.parent.left));
    }
    return names;
  }

  /** What a condition says is not empty: `data`, `data.length`, `data.size > 0`, `data && more`. */
  private holds(condition: ts.Expression): string[] {
    const x = unwrap(condition);
    if (ts.isBinaryExpression(x)) {
      if (x.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return [...this.holds(x.left), ...this.holds(x.right)];
      if ([ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(x.operatorToken.kind)) return this.sized(x.left);
      return [];
    }
    return ts.isIdentifier(x) || keptName(x) !== undefined ? this.reading.targets(x) : this.sized(x);
  }

  /** `data` of `data.length`, `data.size`, `Object.keys(data).length`. */
  private sized(n: ts.Expression): string[] {
    const x = unwrap(n);
    if (!ts.isPropertyAccessExpression(x) || !/^(length|size)$/.test(x.name.text)) return [];
    const of = unwrap(x.expression);
    return ts.isCallExpression(of) && of.arguments[0] && /^Object\.(keys|values|entries)$/.test(of.expression.getText(this.sf)) ? this.reading.targets(of.arguments[0]) : this.reading.targets(of);
  }

  /** What a condition says is empty: `!data`, `data.length === 0`, `!data || …`. */
  private empty(condition: ts.Expression): string[] {
    const x = unwrap(condition);
    if (ts.isPrefixUnaryExpression(x) && x.operator === ts.SyntaxKind.ExclamationToken) return this.holds(x.operand);
    if (!ts.isBinaryExpression(x)) return [];
    if (x.operatorToken.kind === ts.SyntaxKind.BarBarToken) return [...this.empty(x.left), ...this.empty(x.right)];
    return [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.LessThanToken].includes(x.operatorToken.kind) ? this.sized(x.left) : [];
  }

  /** A read: what stands in its place when it fails, by the `.catch` on it or by the `try` it is in. */
  private tried(call: ts.CallExpression): void {
    const place = this.readBy(call);
    if (!place) return;
    let inTry: ts.TryStatement | undefined;
    for (let at: ts.Node = call; at.parent && at !== this.node; at = at.parent) {
      if (ts.isPropertyAccessExpression(at.parent) && at.parent.name.text === 'catch' && ts.isCallExpression(at.parent.parent) && at.parent.expression === at) {
        this.caught(call, place, at.parent.parent);
        return;
      }
      if (ts.isTryStatement(at.parent) && at.parent.tryBlock === at) { inTry = at.parent; break; }
    }
    if (inTry?.catchClause && !tellsApart(inTry.catchClause.block)) this.readUnder(call, place, inTry, inTry.catchClause);
  }

  /** `read(path).catch(() => [])`, and `(await read(path).catch(() => null)) ?? []`. */
  private caught(call: ts.CallExpression, place: Place, caught: ts.CallExpression): void {
    const handler = caught.arguments[0];
    if (!handler || !(ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) || tellsApart(handler.body)) return;
    const last = lastOf(handler.body);
    const answer = ts.isBlock(handler.body) ? (last && ts.isReturnStatement(last) ? last.expression : undefined) : handler.body;
    let whole: ts.Node = caught;
    while (ts.isParenthesizedExpression(whole.parent) || ts.isAwaitExpression(whole.parent) || ts.isAsExpression(whole.parent)) whole = whole.parent;
    const instead = whole.parent && insteadOf(whole.parent) !== whole ? insteadOf(whole.parent) : undefined;
    if (isEmpty(answer) || ((!answer || isNothing(answer)) && isEmpty(instead))) this.found(call, place, [answerOf(caught.getStart(this.sf))], [], false);
  }

  private readUnder(call: ts.CallExpression, place: Place, t: ts.TryStatement, clause: ts.CatchClause): void {
    const { gives, given, instead, answersEmpty, goesOnAfter } = this.triedAt(t, clause);
    const read = gives.madeOf([answerOf(call.getStart(this.sf))]);
    const answers = answersEmpty && this.answersWith(this.unit.gives.madeOf(read));
    // It goes on: what it was to read, and the handler gives nothing else, is what it was before
    const before = goesOnAfter ? given.filter((name) => read.has(name) && !instead.has(name)) : [];
    const into = [...new Set([...[...instead].flatMap(([name, empty]) => (empty && read.has(name) ? [name] : [])), ...before.filter((name) => this.beganEmpty(name, t))])];
    const unchanged = before.filter((name) => name.startsWith('this.') && !into.includes(name));
    if (into.length > 0 || unchanged.length > 0 || answers) this.found(call, place, into, unchanged, answers);
  }

  /** What a `try` gives names, and what its handler gives them instead: read once, however many reads are in it. */
  private triedAt(t: ts.TryStatement, clause: ts.CatchClause): Tried {
    const known = this.tries.get(t);
    if (known) return known;
    const gives = new Gives();
    const inTry = this.givenIn(t.tryBlock);
    for (const g of inTry) gives.add(g.name, { names: g.names, text: '' });
    const last = lastOf(clause.block);
    const tried: Tried = {
      gives, given: [...new Set(inTry.map((g) => g.name))], instead: new Map(this.givenIn(clause.block).map((g) => [g.name, g.empty])),
      answersEmpty: last !== undefined && ts.isReturnStatement(last) && isEmpty(last.expression), goesOnAfter: !leaves(last),
    };
    this.tries.set(t, tried);
    return tried;
  }

  private answersWith(names: ReadonlySet<string>): boolean {
    return this.unit.returns.some((n) => names.has(n));
  }

  private found(call: ts.CallExpression, place: Place, into: readonly string[], unchanged: readonly string[], answers: boolean): void {
    this.unit.reads.push({ place, into, unchanged, returned: answers || this.answersWith(new Set(into)), at: call.getStart(this.sf), loc: this.loc(call) });
  }

  private givenIn(block: ts.Node): Array<{ name: string; names: readonly string[]; empty: boolean }> {
    const found: Array<{ name: string; names: readonly string[]; empty: boolean }> = [];
    const give = (target: ts.Node, value: ts.Expression): void => {
      const whole = ts.isIdentifier(target) || keptName(target) !== undefined;
      for (const name of this.reading.targets(target)) found.push({ name, names: this.reading.names(value), empty: whole && isEmpty(value) });
    };
    for (const n of inside(block)) {
      if (ts.isVariableDeclaration(n) && n.initializer) give(n.name, n.initializer);
      else if (ts.isBinaryExpression(n) && isAssignment(n.operatorToken.kind)) give(n.left, n.right);
      else if (ts.isForOfStatement(n) && ts.isVariableDeclarationList(n.initializer)) for (const d of n.initializer.declarations) give(d.name, n.expression);
      else if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && PUTS_IN.has(n.expression.name.text)) for (const a of n.arguments) for (const name of this.reading.targets(n.expression.expression)) found.push({ name, names: this.reading.names(a), empty: false });
    }
    return found;
  }

  /** Whether a variable held an empty value before a `try`, last. */
  private beganEmpty(name: string, t: ts.TryStatement): boolean {
    return (this.begun.get(name) ?? []).filter((g) => g.at < t.getStart(this.sf)).at(-1)?.empty === true;
  }
}

/** Whether a write only adds to what is there: `{ flag: 'a' }`. */
const appends = (options: ts.Expression | undefined): boolean => options !== undefined && /\bflags?\s*:\s*['"][ax]/.test(options.getText());

/** Whether a handler asks what failed, keeps the old data aside, or gives up. */
const tellsApart = (handler: ts.Node): boolean => throwsIn(handler) || TELLS_APART.test(handler.getText());

/** A function's name as its file calls it: its own, or the variable or property it is given to. */
function nameOf(fn: Fn): string | undefined {
  if (fn.name && (ts.isIdentifier(fn.name) || ts.isPrivateIdentifier(fn.name))) return fn.name.text;
  if (ts.isConstructorDeclaration(fn)) return 'constructor';
  const { parent } = fn;
  return (ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertyAssignment(parent)) && ts.isIdentifier(parent.name) ? parent.name.text : undefined;
}

// Each looked for from the start of a word or after a dot, so that a word of a megabyte is read once
const READS = /\b(?=\w*(?:[rR]ead|[lL]oad))\w+\s*[<(]|\.(?:get|h[gG]et|json|text|fetch)\w*\s*[<(]/;
const WRITES = /\b(?=\w*(?:[wW]rite|[oO]utput))\w+\s*[<(]|\.(?:set|h[sS]et|put|save)\w*\s*[<(]/;
/** How much of what a `.catch` is on is looked at for a read: the call it begins with. */
const MOST_CHAIN = 4_000;
/** Whether a file has anything to follow: a handler that answers a failure, around or after a call that may read. Most files have none, and are read no further. */
function hasFailedRead(sf: ts.SourceFile): boolean {
  for (const n of everyNode(sf)) {
    if (ts.isTryStatement(n) && n.catchClause !== undefined && !tellsApart(n.catchClause.block) && READS.test(n.tryBlock.getText(sf))) return true;
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'catch' && READS.test(n.expression.expression.getText(sf).slice(0, MOST_CHAIN))) return true;
  }
  return false;
}

/** The reads of a TypeScript or JavaScript file whose failure is taken for nothing there and saved over. */
export function typescriptSavedOver(sf: ts.SourceFile, content: string, loc: (n: ts.Node) => FactLocation): SavedOverFact[] {
  if (!/\bcatch\b/.test(content) || !WRITES.test(content) || !READS.test(content) || !hasFailedRead(sf)) return [];
  const units: Unit[] = [new FunctionReading(sf, sf, '', undefined, loc).read()];
  const waiting: Array<{ n: ts.Node; owner: string | undefined }> = [{ n: sf, owner: undefined }];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const { n, owner } = next;
    if (isFn(n) && !isInCall(n)) units.push(new FunctionReading(sf, n, nameOf(n) ?? '', owner, loc).read());
    const under = ts.isClassLike(n) ? (n.name?.text ?? `class at ${n.pos}`) : isFn(n) && !ts.isArrowFunction(n) ? undefined : owner;
    // What a class begins with is what each object keeps until it is given something else
    const begins = ts.isClassLike(n) ? n.members.flatMap((m) => (ts.isPropertyDeclaration(m) && ts.isIdentifier(m.name) && isEmpty(m.initializer) ? [m.name.text] : [])) : [];
    if (begins.length > 0) units.push(beginning(under, begins));
    for (const c of childrenOf(n).reverse()) waiting.push({ n: c, owner: under });
  }
  return savedOver(units);
}
