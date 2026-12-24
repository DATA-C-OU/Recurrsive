/**
 * What a request is made to pass through, as TypeScript and JavaScript
 * write it: a middleware, a hook, a guard, a pipe, or a list of them. One
 * reading, wherever they are given: to a route, to a path, to a router, to
 * an application. It says which each is, and nothing of what each does: a
 * function of the project is read where it is written, once every file is
 * (./passes.ts), and who asks about a package's knows the package.
 */

import ts from 'typescript';
import type { FactLocation, KeptStepsFact, PassedFact, SymbolFact } from '@recurrsive/core';
import { packageNameOf } from './frameworks.js';
import { calleeRef } from './ts-calls.js';
import { objectProps } from './ts-options.js';
import { lastOf, madeInPlace, makerModule, routerFramework } from './ts-routes.js';
import { MOST_PASSED } from './passes.js';
import { armOf, bindingNames, constantOf, declarationOf, initialOf, isCallback, isModuleItself, keptAs, moduleOf, returnedFrom, rootNameOf, stringValue, unwrap } from './ts-syntax.js';

/** What reading the steps of a file takes from the reader of the file. */
export interface StepReader {
  loc(node: ts.Node): FactLocation;
  /** A function written in place is a step: its name is known when it is entered. Whether it runs there, or is only kept under a name. */
  inPlace(fn: ts.ArrowFunction | ts.FunctionExpression, step: PassedFact, runs: boolean): void;
  /** What is left to be read of the steps of the whole file. */
  left: { inFile: number };
  /** What is read runs once, to set the server up: a function written there (a callback for when it listens, a plugin) is nothing a request passes. */
  once?: true;
  /** What is read runs before every route of the router, and is written for none of them. */
  forEvery?: true;
}

/** What is read of the steps of one file, each time a list of them is given: what is past it is said not to have been read. */
export const MOST_IN_A_FILE = 50_000;

/** How many names one is followed through where they are written (`const checkCat = validate(CatSchema)`). */
const MOST_FOLLOWED = 4;
/** Words and functions kept of what makes a step. */
const MOST_KEPT = 12;

/** A function that takes the error first runs when something failed, not before what answers (`(err, req, res, next) => …`, Express). */
const handlesErrors = (fn: ts.ArrowFunction | ts.FunctionExpression): boolean => fn.parameters.length === 4;

/** The name of the class a node is written in. */
function classAround(node: ts.Node): string | undefined {
  for (let at: ts.Node | undefined = node; at; at = at.parent) if (ts.isClassLike(at)) return at.name?.text ?? (ts.isVariableDeclaration(at.parent) && ts.isIdentifier(at.parent.name) ? at.parent.name.text : undefined);
  return undefined;
}

/** A name as another file could follow it: what is the object's own by the class it is written in (`this.check` → `App.check`). */
export function followable(name: string, at: ts.Node): string {
  if (!name.startsWith('this.')) return name;
  const cls = classAround(at);
  return cls === undefined ? name : `${cls}${name.slice('this'.length)}`;
}

/** What of a module is used where it is loaded (`require('cors')()`, `require('./checks').cat`): the module, and the names after it. */
function loadedThere(e: ts.Expression): { spec: string; member: string } | undefined {
  const members: string[] = [];
  let at = unwrap(e);
  for (;;) {
    const spec = ts.isCallExpression(at) && ts.isIdentifier(at.expression) && at.expression.text === 'require' ? stringValue(at.arguments[0]) : undefined;
    if (spec !== undefined) return { spec, member: members.join('.') };
    if (ts.isPropertyAccessExpression(at)) members.unshift(at.name.text);
    else if (!ts.isCallExpression(at)) return undefined;
    at = unwrap(at.expression);
  }
}

/** Whether what is given is a router, which is mounted there and is itself nothing a request passes through (`users`, Koa's `users.routes()`). */
function isRouter(e: ts.Expression): boolean {
  if (ts.isIdentifier(e)) return routerFramework(e) !== undefined;
  if (madeInPlace(e)) return true;
  return ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && /^(routes|middleware|allowedMethods)$/.test(e.expression.name.text) && routerFramework(e.expression.expression) === 'koa';
}

/** Whether a module is the project's own, by how it is asked for (`./checks`, `~/checks`, `@/checks`). */
const isOwnModule = (spec: string): boolean => spec.startsWith('.') || /^[/#~@]\//.test(spec);

/** The package an expression starts from: loaded there, or what made the variable it is called on (`const auth = new Auth(); auth.required()`). */
function packageOf(e: ts.Expression, loaded: string | undefined): string | undefined {
  const root = ts.isPropertyAccessExpression(e) || ts.isCallExpression(e) ? rootNameOf(e) : undefined;
  const spec = loaded ?? (root && constantOf(root) ? makerModule(root) : undefined);
  return spec === undefined || isOwnModule(spec) ? undefined : packageNameOf(spec);
}

/** What a call to a package's function makes (`csrfSync({ … })`), when it is one. */
function madeByPackage(e: ts.Expression | undefined): ts.Expression | undefined {
  if (!e || !(ts.isCallExpression(e) || ts.isNewExpression(e))) return undefined;
  const root = rootNameOf(e);
  const binding = root && declarationOf(root);
  const spec = loadedThere(e)?.spec ?? (binding && moduleOf(binding));
  return spec === undefined || isOwnModule(spec) ? undefined : e;
}

/** The call a name is taken out of (`const { protect } = csrfSync({ … })`), when it is a package's function that is called: what it gives is the package's. */
function takenOutOf(name: ts.Identifier): ts.Expression | undefined {
  const binding = declarationOf(name);
  if (!binding || !ts.isBindingElement(binding) || moduleOf(binding) !== undefined) return undefined;
  let owner: ts.Node = binding;
  while (ts.isBindingElement(owner)) owner = owner.parent.parent;
  return ts.isVariableDeclaration(owner) ? madeByPackage(initialOf(owner)) : undefined;
}

/**
 * Whether what a package makes there is told nothing, so it does the same
 * wherever it is put: it starts from what the file loads, not from what
 * something made (`const v = new Validator(spec)`), and no call in it is
 * given anything (`flash()`, `passport.initialize()`). What is only named
 * (`checkCat`) may have been told where the package makes it.
 */
function isToldNothing(e: ts.Expression): boolean {
  let at = unwrap(e);
  for (let isMade = false; ;) {
    const binding = ts.isIdentifier(at) ? declarationOf(at) : undefined;
    const spec = ts.isCallExpression(at) && ts.isIdentifier(at.expression) && at.expression.text === 'require' ? stringValue(at.arguments[0]) : binding && moduleOf(binding);
    if (spec !== undefined) return isMade && !isOwnModule(spec);
    if (ts.isCallExpression(at) || ts.isNewExpression(at)) {
      if (at.arguments !== undefined && at.arguments.length > 0) return false;
      isMade = true;
    } else if (!ts.isPropertyAccessExpression(at)) return false;
    at = unwrap(at.expression);
  }
}

/** The words a call is made with: its texts, and the names in its objects. */
function wordsOf(made: ts.CallExpression | ts.NewExpression): string[] {
  return (made.arguments ?? []).flatMap((a) => {
    const text = stringValue(a);
    return text !== undefined ? [text] : [...objectProps(a).keys()];
  }).slice(0, MOST_KEPT);
}

/** What a step is called, as its file names it: a chain's by what the chain starts from (`body('name').isString()` is `body()`). */
function nameOf(e: ts.Expression): string {
  const made = ts.isCallExpression(e) || ts.isNewExpression(e);
  const ref = calleeRef(made ? e.expression : e);
  if (ref !== undefined && !ref.startsWith('.')) return `${followable(ref, e)}${made ? '()' : ''}`;
  const root = rootNameOf(e);
  return root ? `${root.text}()` : '';
}

/**
 * The steps a list of things given to run first is made of. What is no
 * function, nor could be one (options, a path, nothing), is no step; what
 * could be and has no name anybody could follow is one nobody read, and so
 * is the rest of a list longer than anybody writes.
 */
export function stepsOf(given: readonly ts.Expression[], reader: StepReader): PassedFact[] {
  const reading = new ListReading(reader);
  reading.read(given, 0);
  return reading.steps;
}

/** The steps of what is called once to set a server up, which may put anything first: that itself, not what it is given. */
export const setUpBy = (what: ts.Expression, reader: StepReader): PassedFact[] => stepsOf([what], { ...reader, once: true });

/** One list of steps as it is read, with the lists it is made of. */
class ListReading {
  readonly steps: PassedFact[] = [];
  /** Of the list and of those in it: more than a way to a route holds is never asked for. */
  private left = MOST_PASSED;

  constructor(private readonly reader: StepReader) {}

  /** Reads each thing given, in order, until the list is longer than is read. */
  read(given: readonly ts.Expression[], followed: number): void {
    for (const one of given) {
      if (this.left < 0) return;
      if (this.left-- === 0 || this.reader.left.inFile-- <= 0) {
        this.left = -1;
        this.steps.push({ name: '', loc: this.reader.loc(one) });
        return;
      }
      this.one(unwrap(ts.isSpreadElement(one) ? one.expression : one), followed);
    }
  }

  private one(e: ts.Expression, followed: number): void {
    if (ts.isObjectLiteralExpression(e) || ts.isLiteralExpression(e) || ts.isTemplateExpression(e)) return;
    if (ts.isArrayLiteralExpression(e)) return this.read(e.elements, followed);
    if (isCallback(e)) {
      if (handlesErrors(e) || this.reader.once) return;
      const step: PassedFact = { name: '', loc: this.reader.loc(e) };
      this.reader.inPlace(e, step, true);
      this.steps.push(step);
      return;
    }
    // One of two, or one or none: which is decided when the code runs
    const branches = ts.isConditionalExpression(e) ? [e.whenTrue, e.whenFalse] : ts.isBinaryExpression(e) ? [e.left, e.right] : undefined;
    if (branches) {
      const from = this.steps.length;
      this.read(branches.filter((b) => !isPlainCondition(b)), followed);
      for (const step of this.steps.slice(from)) step.maybe = true;
      return;
    }
    if (isRouter(e) || e.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(e) && e.text === 'undefined')) return;
    // A name the file gives what a call makes, or a list, is followed to it
    const kept = ts.isIdentifier(e) && followed < MOST_FOLLOWED ? constantOf(e) : undefined;
    const value = kept && unwrap(kept);
    if (value && !loadedThere(value) && (ts.isCallExpression(value) || ts.isArrayLiteralExpression(value) || ts.isIdentifier(value))) return this.read([value], followed + 1);
    this.steps.push(this.named((ts.isIdentifier(e) && takenOutOf(e)) || e));
    // What wraps a function written in place runs it: the function is a step, and so is what wraps it
    if (ts.isCallExpression(e) || ts.isNewExpression(e)) this.read((e.arguments ?? []).filter(isCallback), followed);
  }

  /** What is given by a name, or made by a call. */
  private named(e: ts.Expression): PassedFact {
    const made = ts.isCallExpression(e) || ts.isNewExpression(e) ? e : undefined;
    const loaded = loadedThere(e);
    const from = packageOf(e, loaded?.spec);
    const words = made ? wordsOf(made) : [];
    const handed = (made?.arguments ?? []).flatMap((a) => (ts.isIdentifier(unwrap(a)) || ts.isPropertyAccessExpression(unwrap(a)) ? calleeRef(a) ?? [] : [])).slice(0, MOST_KEPT);
    return {
      name: loaded ? `${loaded.member}${made && loaded.member !== '' ? '()' : ''}` : nameOf(e),
      ...(from !== undefined ? { package: from } : loaded ? { loads: loaded.spec } : {}),
      ...(this.reader.forEvery && isToldNothing(e) ? { toldNothing: true as const } : {}),
      ...(words.length > 0 ? { with: words } : {}),
      ...(handed.length > 0 ? { given: handed.map((name) => followable(name, e)) } : {}),
      loc: this.reader.loc(e),
    };
  }
}

// ── What hands a request on ──────────────────────────────────────────────

/**
 * Whether a function calls its last parameter to hand on what it is given:
 * with nothing, or by handing it to what does (`check(req, res, next)`).
 * Called with something it says what went wrong (`next(err)`,
 * `.catch(next)`), but for Express's `next('route')`. The second of two is
 * a response where a request comes first (`show(req, res)`), and is handed
 * around as one: only its name says that it is `next` there.
 */
function callsNext(fn: ts.FunctionLikeDeclaration): boolean {
  const last = fn.parameters.length === 2 || fn.parameters.length === 3 ? fn.parameters[fn.parameters.length - 1]! : undefined;
  if (!last || !ts.isIdentifier(last.name) || !fn.body) return false;
  const next = last.name.text;
  const isNext = fn.parameters.length === 3 || /^_?next$/i.test(next);
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found || ts.isTypeNode(n)) return;
    if (ts.isIdentifier(n) && n.text === next && handsOver(n, isNext) && declarationOf(n) === last) found = true;
    else ts.forEachChild(n, visit);
  };
  visit(fn.body);
  return found;
}

/** Whether a name is called with nothing where it stands, or, when it is known for what is called so, handed to a call that may do it. */
function handsOver(name: ts.Identifier, isNext: boolean): boolean {
  const call = name.parent;
  if (!ts.isCallExpression(call)) return false;
  if (call.expression === name) return call.arguments.length === 0 || stringValue(call.arguments[0]) === 'route';
  if (!isNext) return false;
  const on = unwrap(call.expression);
  // `.catch(next)` and `.then(answer, next)` hand it what went wrong
  return !(ts.isPropertyAccessExpression(on) && (on.name.text === 'catch' || (on.name.text === 'then' && call.arguments[1] === name)));
}

/** A function a name or an expression is, where the file writes it. */
function functionOf(e: ts.Expression): ts.FunctionLikeDeclaration | undefined {
  const x = unwrap(e);
  if (isCallback(x)) return x;
  const binding = ts.isIdentifier(x) ? declarationOf(x) : undefined;
  if (binding && ts.isFunctionDeclaration(binding)) return binding;
  const value = binding && ts.isVariableDeclaration(binding) ? initialOf(binding) : undefined;
  return isCallback(value) ? value : undefined;
}

/** Whether a function hands the request it is given on, or what it makes does ({@link SymbolFact.handsOn}). */
export function handsOn(fn: ts.FunctionLikeDeclaration): Pick<SymbolFact, 'handsOn'> {
  if (callsNext(fn)) return { handsOn: true };
  const given = returnedFrom(fn).flatMap((e) => functionOf(e) ?? []);
  return given.length > 0 ? { handsOn: given.some(callsNext) } : {};
}

/** What answers a route, by the name of a `const` that keeps it, or as the last of a list. */
function answersAs(handler: ts.Expression): ts.Expression {
  let e = unwrap(handler);
  for (let i = 0; i < MOST_FOLLOWED; i++) {
    const next: ts.Expression | undefined = ts.isArrayLiteralExpression(e) ? lastOf(e) : ts.isIdentifier(e) && !functionOf(e) ? constantOf(e) : undefined;
    if (!next) break;
    e = unwrap(next);
  }
  return e;
}

/**
 * What answers a route, as something the requests of later routes pass:
 * nothing when the file shows that it hands none on. A function in the
 * hands of a call that wraps it is the one that does, or does not.
 */
export function mayHandOn(handler: ts.Expression, reader: StepReader): PassedFact[] {
  const e = answersAs(handler);
  const itself = functionOf(e);
  const written = itself ? [itself] : ts.isCallExpression(e) ? e.arguments.flatMap((a) => functionOf(a) ?? []) : [];
  if (written.length > 0 && !written.some(callsNext)) return [];
  // It answers its own route: that it is a step as well makes no other hook of it
  return stepsOf([handler], { ...reader, inPlace: (fn, step) => reader.inPlace(fn, step, false) });
}

/** What only asks something, and is never run itself: the left of `isProduction && limit`. */
function isPlainCondition(e: ts.Expression): boolean {
  const x = unwrap(e);
  const parent = x.parent;
  return ts.isPrefixUnaryExpression(x) || ts.isTypeOfExpression(x) || (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && parent.left === e);
}

/** Whether a node is written in one arm of a condition: what it registers may not be there. */
export const isConditional = (n: ts.Node): boolean => armOf(n) !== undefined;

/**
 * What a module's top level keeps under a name to be passed through where
 * another file says: what a call makes, a list, or an object that holds
 * such (`export const validators = { create: [...], update: validate(Cat) }`).
 */
export function keptSteps(node: ts.CallExpression | ts.ArrayLiteralExpression, reader: StepReader): KeptStepsFact[] {
  const names = [...keptAs(node), ...keptInObject(node), ...takenOut(node)];
  if (names.length === 0 || loadedThere(node) !== undefined) return [];
  // Whether what is kept is ever passed through, only another file says: a function written in it is nothing's step yet
  const steps = stepsOf([node], { ...reader, inPlace: () => undefined });
  return steps.length > 0 ? names.map((name) => ({ name, steps, loc: reader.loc(node) })) : [];
}

/** The names what a package's function makes is taken out under (`const { protect } = csrfSync({ … })`). */
const takenOut = (node: ts.Expression): string[] => (
  ts.isVariableDeclaration(node.parent) && !ts.isIdentifier(node.parent.name) && madeByPackage(node) ? bindingNames(node.parent.name) : []);

/** The names a member of an object kept under a name is reached by: `validators.create`, or `create` of a module that is the object. */
function keptInObject(node: ts.Expression): string[] {
  const property = node.parent;
  if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) return [];
  const member = property.name.text;
  const owner = property.parent;
  const isModule = ts.isBinaryExpression(owner.parent) && isModuleItself(owner.parent.left);
  return isModule ? [member] : keptAs(owner).map((name) => `${name}.${member}`);
}
