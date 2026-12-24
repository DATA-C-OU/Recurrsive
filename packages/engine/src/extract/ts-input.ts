/**
 * What code does with the request body it reads (TypeScript and
 * JavaScript), read from the syntax: the names it gives the body and what
 * it takes from it, and whether anything says what one of them may be. The
 * question python-input.ts answers for Python, answered the same way: a
 * check counts when it is on the body or on what the code took from it, not
 * when it is on anything at all.
 */

import ts from 'typescript';
import type { HttpFramework, SymbolFact } from '@recurrsive/core';
import { calleeRef } from './ts-calls.js';
import { REQUEST, isBodyRead, readsRequestBody } from './ts-routes.js';
import { FORMATS_READ, isFormatReaderPackage, isRuntimeModule, packageNameOf } from './frameworks.js';
import { EITHER_OPERATORS, FLAG_OPERATORS, bindingNames, constantOf, declarationOf, functionAround, moduleOf, rootIdentifier, unwrap } from './ts-syntax.js';

/** Reading a format gives a value, not a checked one: `JSON.parse(body)` validates nothing. */
const FORMAT_READERS = new Set(['JSON', 'qs', 'querystring', 'url', 'URL', 'cookie', 'Buffer', 'Number', 'Date', 'Intl', 'Math', 'path', 'yaml', 'YAML']);

/**
 * Whether what a method is called on reads a format: one of the runtime's
 * own readers by its name (`JSON`, `Date`, `path`), or a name bound to the
 * runtime's module or to a package that reads one (`marked` of `marked`),
 * whatever the file calls it.
 */
export function readsAFormat(receiver: ts.Expression): boolean {
  let root = unwrap(receiver);
  while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root) || ts.isCallExpression(root)) root = unwrap(root.expression);
  if (!ts.isIdentifier(root)) return false;
  if (FORMAT_READERS.has(root.text)) return true;
  const binding = declarationOf(root);
  const spec = binding && moduleOf(binding);
  return spec !== undefined && (isRuntimeModule(spec) || isFormatReaderPackage(packageNameOf(spec)));
}

/** What a schema's own check is called (`schema.parse(x)`, `schema.safeParse(x)`, `schema.validate(x)`). */
const SCHEMA_CHECKS = new Set(['parse', 'safeParse', 'parseAsync', 'safeParseAsync', 'validate', 'validateAsync', 'validateSync']);
/** A function named for checking what a request sends (`validateBody(req)`, h3's `readValidatedBody(event, check)`). */
const REQUEST_CHECK = /^(validate[A-Z]\w*|readValidatedBody|getValidatedQuery|getValidatedRouterParams)$/;

/**
 * Whether code calls a schema's own check or a function named for checking
 * a request, whatever it is given. A format's reader does not count
 * (`Date.parse`, `path.parse`, `marked.parse`), nor does a call named for
 * asserting something (`assertSignedIn(req)` says who asks, not what was
 * sent): that one counts when it is given the body, which
 * {@link checksWhatItReads} reads.
 */
export function checksInput(code: ts.Node): boolean {
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found || ts.isTypeNode(n)) return;
    if (ts.isCallExpression(n) && (REQUEST_CHECK.test(calledName(unwrap(n.expression)) ?? '') || isSchemaCheck(n))) found = true;
    if (!found) ts.forEachChild(n, visit);
  };
  visit(code);
  return found;
}
/** What a function that reads a format is called, whoever wrote it: what it gives is still what was sent. */
const READS_FORMAT = new RegExp(`^(?:safe)?(?:parse|decode)(?:${FORMATS_READ})$`, 'i');
/** What a function that checks its input is called, whoever wrote it, but for one that reads a format. */
const CHECK_NAME = /^(?:(safe)?(parse|validate|assert|check|decode|coerce|ensure|verify|sanitize)(?!Int\b|Float\b)|reject\w*(?:inject|invalid|unsafe|malform|unknown|escalat|travers|oversiz|disallow))/i;
/** A function that answers yes or no about a value (`isEmail(x)`, `validator.isUUID(x)`, `Number.isInteger(n)`), but for whether it is there at all, or who asks. */
const QUESTION = /^is(?!Empty|Nil|Null|Undefined|Defined|Blank|Auth|Admin|Logged|Owner|Staff)[A-Z]/;
/** Functions that give a value one kind, whatever it was: what they give is still the body, and they refuse nothing, so they check nothing. */
const KIND_FUNCTIONS = new Set(['Number', 'parseInt', 'parseFloat', 'BigInt', 'String', 'Boolean']);
/** A getter named for the kind it gives, which refuses another (`parser.getString('email')`). */
const KIND_GETTER = /^get(String|Number|Boolean|Int|Integer|Float|BigInt|Date|Array|Object)$/;

/** How many times the names are read again for what was taken from what was taken (`const { email } = data` after `const data = await request.json()`). */
const PASSES = 4;

/** Whether a function is named for checking what it is handed. */
const isNamedCheck = (name: string): boolean => CHECK_NAME.test(name) && !READS_FORMAT.test(name);

/** The name a call is made by: `parse` in `schema.parse(x)` and in `parse(x)`. */
const calledName = (callee: ts.Expression): string | undefined => (ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined);

/** A name used as a value: not the name of a property read from something else, a key, or the name something is being given (what is written in a type is never walked). */
function isValueUse(id: ts.Identifier): boolean {
  const parent = id.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.name !== id;
  if (ts.isPropertyAssignment(parent)) return parent.name !== id;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) return parent.left !== id;
  if (ts.isVariableDeclaration(parent) || ts.isBindingElement(parent) || ts.isParameter(parent) || ts.isFunctionLike(parent) || ts.isClassLike(parent)) return false;
  return !ts.isImportSpecifier(parent) && !ts.isImportClause(parent) && !ts.isExportSpecifier(parent);
}

/** What a use of a value comes to: it is taken for something, only asked about, or given a name (whose own uses say). */
type Use = 'taken' | 'asked' | 'named';

/** What carries a value on unchanged, or to what is read from it or called on it: `(x)`, `await x`, `x.email`, `x.get('a')`. */
function carriedBy(n: ts.Node, p: ts.Node): boolean {
  if (ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isNonNullExpression(p) || ts.isAwaitExpression(p) || ts.isSatisfiesExpression(p)) return true;
  if (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) return p.expression === n;
  if (ts.isConditionalExpression(p)) return p.condition !== n;
  return ts.isBinaryExpression(p) && EITHER_OPERATORS.has(p.operatorToken.kind);
}

/** Where a condition is asked: `if (x)`, `while (x)`, `x ? a : b`, `switch (x)`, `!x`, `typeof x`. */
function askedBy(n: ts.Node, p: ts.Node): boolean {
  if (ts.isIfStatement(p) || ts.isWhileStatement(p) || ts.isDoStatement(p) || ts.isSwitchStatement(p)) return p.expression === n;
  if (ts.isConditionalExpression(p)) return p.condition === n;
  if (ts.isPrefixUnaryExpression(p)) return p.operator === ts.SyntaxKind.ExclamationToken;
  return ts.isTypeOfExpression(p) || (ts.isBinaryExpression(p) && FLAG_OPERATORS.has(p.operatorToken.kind));
}

/** A function that gives a text back tidied (`validator.trim(x)`, `normalizeEmail(x)`, `escape(x)`): it refuses nothing, and what it gives is still what was sent. */
const TIDIES = /^(?:[lr]?trim|(?:un)?escape|normalize\w*|strip\w*|toLowerCase|toUpperCase|toString)$/;
/** A function that gives a value back as an object of a class (class-transformer's): what checks the object checks what was sent. */
const TO_CLASS = /^plainTo(?:Class|Instance)(?:FromExist)?$/;
/** What a call whose result is still what it was handed is made on: a format's reader (`JSON.parse`), `Object.fromEntries`, `Array.from`. */
const CARRIERS = new Set([...FORMAT_READERS, 'Object', 'Array']);

/**
 * Whether a call's result is still the body it was handed: a wrapper made
 * around it (`new URLSearchParams(text)`), a format read from it
 * (`JSON.parse(text)`, `Object.fromEntries(form)`), a kind it is given
 * (`String(x)`), a class it is made an object of (`plainToClass(Cat, body)`),
 * a check it went through (`schema.parse(body)`). Any other call the body is
 * handed to has taken it.
 */
function passesOn(call: ts.CallExpression | ts.NewExpression): boolean {
  if (ts.isNewExpression(call)) return true;
  const name = calledName(call.expression);
  if (name === undefined) return false;
  if (CHECK_NAME.test(name) || READS_FORMAT.test(name) || TIDIES.test(name) || TO_CLASS.test(name)) return true;
  return ts.isIdentifier(call.expression) ? KIND_FUNCTIONS.has(name) || name === 'structuredClone' : CARRIERS.has(rootIdentifier(call.expression) ?? '');
}

/** What only waits for a promise to settle, and does nothing with what it gives: `.catch(…)`, `.finally(…)`. */
function settles(p: ts.Node): boolean {
  const access = ts.isCallExpression(p) ? p.expression : p;
  return ts.isPropertyAccessExpression(access) && ['catch', 'finally'].includes(access.name.text);
}

/**
 * What code does with a value where it stands. Asking about it takes
 * nothing (`if (!id)`, `decision === 'approve'`, `typeof title`); giving it
 * a name defers to the name's uses; a call it is handed to has taken it,
 * unless the call's result is still the body; and a statement made of
 * something done with it has taken it (`await new User(body).save()`),
 * where a read made for nothing has not (`await request.text()` to drain
 * the request).
 */
function useOf(value: ts.Node): Use {
  let n = value;
  let untouched = true;
  for (;;) {
    const p = n.parent;
    const call = ts.isCallExpression(p) || ts.isNewExpression(p);
    if (call && p.expression !== n && !passesOn(p)) return 'taken';
    if (ts.isVariableDeclaration(p)) return p.initializer === n ? 'named' : 'taken';
    if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken) return p.right === n && ts.isIdentifier(p.left) ? 'named' : 'taken';
    if (askedBy(n, p)) return 'asked';
    if (ts.isExpressionStatement(p)) return untouched ? 'asked' : 'taken';
    if (!call && !carriedBy(n, p)) return 'taken';
    if ((call || ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) && !settles(p)) untouched = false;
    n = p;
  }
}

/**
 * What a piece of code calls the request's body and what it takes from it.
 * A name is the body's when it is bound to a read of the body, to a name
 * that is, or to what is read from one or still is one (`formData.get('title')`,
 * `data.email`, `Object.fromEntries(formData)`, `new Parser(data)`); what a
 * function the body was handed to gives back is not the body.
 */
class BodyNames {
  private readonly names: Set<string>;

  /**
   * @param isRead Where the code has the value before it gives it a name: a read of the request's body, or the place a function is handed one.
   * @param given Names the value already has (a function's parameter).
   */
  constructor(code: ts.Node, private readonly isRead: (node: ts.Node) => boolean, given: Iterable<string> = []) {
    this.names = new Set(given);
    for (let pass = 0, before = -1; pass < PASSES && before !== this.names.size; pass++) {
      before = this.names.size;
      this.read(code);
    }
  }

  private read(node: ts.Node): void {
    if (ts.isTypeNode(node)) return;
    if (ts.isVariableDeclaration(node) && node.initializer && this.from(node.initializer)) for (const name of bindingNames(node.name)) this.names.add(name);
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left) && this.from(node.right)) this.names.add(node.left.text);
    ts.forEachChild(node, (child) => this.read(child));
  }

  /** Whether a node is the body where the code has it: a read of it, or a use of a name the code gave it or what it took from it. */
  isBody(node: ts.Node): boolean {
    return this.isRead(node) || (ts.isIdentifier(node) && this.names.has(node.text) && isValueUse(node));
  }

  /** Whether a value is the body or taken from it. */
  from(value: ts.Expression): boolean {
    const e = unwrap(value);
    if (ts.isIdentifier(e)) return this.names.has(e.text);
    if (this.isRead(e)) return true;
    if (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) return this.from(e.expression);
    if (ts.isCallExpression(e) || ts.isNewExpression(e)) return (ts.isPropertyAccessExpression(e.expression) && this.from(e.expression.expression)) || (passesOn(e) && (e.arguments ?? []).some((a) => this.from(a)));
    if (ts.isBinaryExpression(e)) return this.from(e.left) || this.from(e.right);
    if (ts.isConditionalExpression(e)) return this.from(e.whenTrue) || this.from(e.whenFalse);
    return false;
  }

  /** Whether an expression holds the body or what was taken from it, anywhere in it (`{ ...req.body, id }`, `{ email, password }`). */
  mentions(value: ts.Node): boolean {
    let found = false;
    const visit = (n: ts.Node): void => {
      if (found || ts.isTypeNode(n)) return;
      if (this.isRead(n) || (ts.isIdentifier(n) && this.names.has(n.text) && isValueUse(n))) found = true;
      else ts.forEachChild(n, visit);
    };
    visit(value);
    return found;
  }
}

/** The request's body as a handler's code has it: what it reads, and the parameters it is given it in. */
const requestBody = (code: ts.Node, framework: HttpFramework, given: readonly string[] = []): BodyNames => new BodyNames(code, (node) => isBodyRead(node, framework), given);

/**
 * Whether code takes something from the request's body: it reads the body,
 * and uses it, or what it took from it, for more than asking about it. A
 * handler that only asks (`if (form.get('decision') === 'approve')`) takes
 * nothing a check could be made on.
 */
export function takesFromBody(code: ts.Node, framework: HttpFramework): boolean {
  if (!readsRequestBody(code, framework)) return false;
  const body = requestBody(code, framework);
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found || ts.isTypeNode(n)) return;
    if (ts.isDecorator(n) ? isBodyRead(n, framework) : body.isBody(n) && useOf(n) === 'taken') found = true;
    else ts.forEachChild(n, visit);
  };
  visit(code);
  return found;
}

/**
 * Whether what a check says goes unheard: one that refuses nothing itself
 * and only answers (`schema.safeParse(body)`), whose answer is dropped where
 * it stands, or kept under a name nothing uses.
 */
function goesUnheard(call: ts.CallExpression): boolean {
  if (!/^safe[A-Z]/.test(calledName(unwrap(call.expression)) ?? '')) return false;
  let at: ts.Node = call;
  while (ts.isAwaitExpression(at.parent) || ts.isParenthesizedExpression(at.parent) || ts.isVoidExpression(at.parent)) at = at.parent;
  if (ts.isExpressionStatement(at.parent)) return true;
  if (!ts.isVariableDeclaration(at.parent)) return false;
  const kept = at.parent;
  const names = new Set(bindingNames(kept.name));
  let isUsed = false;
  const visit = (n: ts.Node): void => {
    if (isUsed || n === kept) return;
    if (ts.isIdentifier(n) && names.has(n.text) && isValueUse(n)) isUsed = true;
    else ts.forEachChild(n, visit);
  };
  visit(functionAround(kept) ?? kept.getSourceFile());
  return !isUsed;
}

/** Whether a call says what the body, or something taken from it, may be. */
function isCheckOf(call: ts.CallExpression, body: BodyNames): boolean {
  const name = calledName(call.expression);
  if (name === undefined) return false;
  const receiver = ts.isPropertyAccessExpression(call.expression) ? call.expression.expression : undefined;
  // `parse(Schema, req.body)`, `parseWithZod(formData, …)`, `validate({ email, password })`
  if (isNamedCheck(name) && !goesUnheard(call) && !(receiver && readsAFormat(receiver)) && call.arguments.some((a) => body.mentions(a))) return true;
  // `Array.isArray(body.items)`, `validator.isEmail(email)`
  const first = call.arguments[0];
  if (first && body.from(first) && QUESTION.test(name)) return true;
  // `parser.getString('email')`
  return receiver !== undefined && KIND_GETTER.test(name) && body.from(receiver);
}

/**
 * Whether code says what the request body it reads may be: it hands the
 * body, or what it took from it, to something named for checking
 * (`parse(Schema, req.body)`, `parseWithZod(formData, …)`,
 * `assertShape(body)`), or asks what kind a value is (`typeof title ===
 * 'string'`, `file instanceof File`, `Array.isArray(body.items)`,
 * `validator.isEmail(email)`, `parser.getString('email')`). Handing the body to anything else
 * (`db.insert(req.body)`) checks nothing, nor does a conversion that
 * refuses nothing (`parseInt(body.n, 10)`), and a check in a function the
 * code calls is not followed.
 */
export function checksWhatItReads(code: ts.Node, framework: HttpFramework): boolean {
  return checks(code, requestBody(code, framework));
}

/** Whether code says what a value it has, or something it took from it, may be. */
function checks(code: ts.Node, value: BodyNames): boolean {
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found || ts.isTypeNode(n)) return;
    if (ts.isCallExpression(n) && isCheckOf(n, value)) found = true;
    else if (ts.isTypeOfExpression(n) && value.from(n.expression)) found = true;
    else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && value.from(n.left)) found = true;
    else ts.forEachChild(n, visit);
  };
  visit(code);
  return found;
}

// ── One call further ─────────────────────────────────────────────────────

/** How many calls a handler's body is followed into, and how many properties of a parameter a function is read for. */
const MAX_HANDED = 16;
const MAX_PROPERTIES = 12;

/** A call the body is handed to: what is called, as the file names it, and where in its arguments the body is. */
export interface HandedTo {
  to: string;
  argument: number;
  /** The body is a property of an object written in place there (`receive({ id, body: await request.json() })`). */
  property?: string;
}

/**
 * The calls a handler hands the request's body to, whole or as a part of
 * it (`submit(review, await request.json())`, `create(locals, body)`,
 * `receive({ secret, body })`): a function of the project that checks what
 * it is handed there checks the body, one call from the handler.
 */
export function handsBodyTo(code: ts.Node, framework: HttpFramework, given: readonly string[] = []): HandedTo[] {
  if (!readsRequestBody(code, framework)) return [];
  const body = requestBody(code, framework, given);
  const handed: HandedTo[] = [];
  const visit = (n: ts.Node): void => {
    if (handed.length >= MAX_HANDED || ts.isTypeNode(n)) return;
    const to = ts.isCallExpression(n) ? calleeRef(n.expression) : undefined;
    if (ts.isCallExpression(n) && to !== undefined) {
      n.arguments.forEach((argument, at) => {
        const value = unwrap(argument);
        if (body.from(value)) handed.push({ to, argument: at });
        else if (ts.isObjectLiteralExpression(value)) {
          for (const property of value.properties) {
            const name = property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : undefined;
            const held = ts.isPropertyAssignment(property) ? property.initializer : ts.isShorthandPropertyAssignment(property) ? property.name : undefined;
            if (name !== undefined && held && body.from(held)) handed.push({ to, argument: at, property: name });
          }
        }
      });
    }
    ts.forEachChild(n, visit);
  };
  visit(code);
  return handed.slice(0, MAX_HANDED);
}

const NAMES_REQUEST = new RegExp(`\\b(${[...REQUEST].join('|')})\\b`);
/** The request itself: by the name code gives it, or as the context it comes in has it (`ctx.request`, `c.req`). */
const isRequest = (n: ts.Node): boolean =>
  ts.isIdentifier(n) ? REQUEST.has(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) : ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && /^req(uest)?$/.test(n.name.text);

/** A part of the request read by a name the code is given: `req[part]`, which may be the body. */
const isPartAsTold = (n: ts.Node): boolean => ts.isElementAccessExpression(n) && isRequest(n.expression) && ts.isIdentifier(unwrap(n.argumentExpression));

/** The whole request handed on, or what a function makes of the whole of it (`pick(req, parts)`): the body may be in it, and so may a token or an address. */
const isWholeHanded = (n: ts.Node): boolean =>
  isRequest(n) ? ts.isCallExpression(n.parent) && n.parent.expression !== n : ts.isCallExpression(n) && n.arguments.some(isRequest) && !ts.isExpressionStatement(n.parent);

/** Whether a call is a schema's own check (`schema.parse(x)`), and not a format's reader (`path.parse(x)`). */
function isSchemaCheck(call: ts.CallExpression): boolean {
  const callee = unwrap(call.expression);
  return ts.isPropertyAccessExpression(callee) && SCHEMA_CHECKS.has(callee.name.text) && !readsAFormat(callee.expression) && !goesUnheard(call);
}

/**
 * Whether a schema is handed the whole request (`schema.parse(ctx.request)`,
 * `schema.validate(pick(req, parts))`). Only a schema's check says that what
 * was sent is meant: what else is asked of a request (`verify(tokenOf(req))`,
 * `typeof fieldOf(req)`) is as likely who sent it.
 */
function checksTheWhole(code: ts.Node): boolean {
  const whole = new BodyNames(code, isWholeHanded);
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found || ts.isTypeNode(n)) return;
    if (ts.isCallExpression(n) && isSchemaCheck(n) && n.arguments.some((a) => whole.mentions(a))) found = true;
    else ts.forEachChild(n, visit);
  };
  visit(code);
  return found;
}

/** Whether a value is the body as it was sent: a read of it, or a name given to one, and not something taken from it. */
function isBodyItself(value: ts.Expression, framework: HttpFramework): boolean {
  const e = unwrap(value);
  if (!ts.isIdentifier(e)) return isBodyRead(e, framework);
  const kept = constantOf(e);
  return kept !== undefined && isBodyRead(kept, framework);
}

/**
 * Whether a schema is asked of the whole body, and somebody listens to the
 * answer (`if (!Cat.safeParse(req.body).success) return refuse()`): what does
 * only that takes nothing from the body, and has checked it. A check of one
 * value of it (`safeParse(req.body.token)`) says nothing of the others.
 */
function asksOfTheBody(code: ts.Node, framework: HttpFramework): boolean {
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found || ts.isTypeNode(n)) return;
    if (ts.isCallExpression(n) && isSchemaCheck(n) && n.arguments.some((a) => isBodyItself(a, framework))) found = true;
    else ts.forEachChild(n, visit);
  };
  visit(code);
  return found;
}

/** Whether code writes the word that names the body: a text, a property or a key (`['params', 'query', 'body']`). */
function namesTheBody(code: ts.Node): boolean {
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found || ts.isTypeNode(n)) return;
    if ((ts.isStringLiteralLike(n) || ts.isIdentifier(n)) && n.text === 'body') found = true;
    else ts.forEachChild(n, visit);
  };
  visit(code);
  return found;
}

/** What a function does with the body of a request, when it takes something from one: read for every function, since what answers a route is often written in another file than registers it. */
export function takesBodyOf(fn: ts.Node, framework: HttpFramework): Pick<SymbolFact, 'takesBody'> {
  if (!takesFromBody(fn, framework)) {
    if (readsRequestBody(fn, framework) && asksOfTheBody(fn, framework)) return { takesBody: { checked: true } };
    // Most functions are handed no request
    if (!NAMES_REQUEST.test(fn.getSourceFile().text.slice(fn.pos, fn.end)) || !(checks(fn, new BodyNames(fn, isPartAsTold)) || checksTheWhole(fn))) return {};
    return { takesBody: { checked: true, ...(namesTheBody(fn) ? {} : { asTold: true as const }) } };
  }
  const checked = checksInput(fn) || checksWhatItReads(fn, framework);
  const handedTo = checked ? [] : handsBodyTo(fn, framework);
  return { takesBody: { checked, ...(handedTo.length > 0 ? { handedTo } : {}) } };
}

/** A parameter a function checks, and the properties of it the checks are made through when it is an object of several values. */
export interface CheckedParameter {
  parameter: number;
  properties?: string[];
}

/** The properties a function reads of a parameter it calls `name`: `name.x`, and what it takes apart with `const { x } = name`. */
function propertiesRead(code: ts.Node, name: string): Map<string, string[]> {
  const read = new Map<string, string[]>();
  const add = (property: string, local?: string): void => {
    const locals = read.get(property) ?? [];
    if (local !== undefined) locals.push(local);
    if (read.size < MAX_PROPERTIES || read.has(property)) read.set(property, locals);
  };
  const visit = (n: ts.Node): void => {
    if (ts.isTypeNode(n)) return;
    if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) add(n.name.text);
    else if (ts.isVariableDeclaration(n) && ts.isObjectBindingPattern(n.name) && n.initializer && ts.isIdentifier(unwrap(n.initializer)) && (unwrap(n.initializer) as ts.Identifier).text === name) {
      for (const element of n.name.elements) {
        const property = element.propertyName ?? element.name;
        if (ts.isIdentifier(property) && ts.isIdentifier(element.name)) add(property.text, element.name.text);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(code);
  return read;
}

/**
 * The parameters a function checks: for each, whether its code says what
 * the value it is handed there, or something it took from it, may be
 * (`schema.safeParse(body)`, `typeof input.id === 'string'`), by the same
 * reading a handler's own code is given. For a parameter that is an object
 * of several values, the properties the checks are made through, so that a
 * caller that hands the body in as one of them is not taken for checked by
 * a check of another.
 */
export function checkedParameters(fn: ts.FunctionLikeDeclaration): CheckedParameter[] {
  const code = fn.body;
  if (!code || fn.parameters.length === 0) return [];
  const never = (): boolean => false;
  const all = fn.parameters.flatMap((p) => bindingNames(p.name));
  // Most functions check nothing they are handed: one reading says so
  if (all.length === 0 || !checks(code, new BodyNames(code, never, all))) return [];
  const checked: CheckedParameter[] = [];
  fn.parameters.forEach((parameter, at) => {
    const names = bindingNames(parameter.name);
    if (names.length === 0 || !checks(code, new BodyNames(code, never, names))) return;
    const through: string[] = [];
    if (ts.isObjectBindingPattern(parameter.name)) {
      // `({ secret, body })`: each value by the property it is handed under
      for (const element of parameter.name.elements) {
        const property = element.propertyName ?? element.name;
        if (ts.isIdentifier(property) && ts.isIdentifier(element.name) && checks(code, new BodyNames(code, never, [element.name.text]))) through.push(property.text);
      }
    } else if (ts.isIdentifier(parameter.name)) {
      const name = parameter.name.text;
      for (const [property, locals] of propertiesRead(code, name)) {
        const isProperty = (n: ts.Node): boolean => ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name && n.name.text === property;
        if (checks(code, new BodyNames(code, isProperty, locals))) through.push(property);
      }
    }
    checked.push({ parameter: at, ...(through.length > 0 ? { properties: through } : {}) });
  });
  return checked;
}
