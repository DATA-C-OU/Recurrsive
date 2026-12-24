/**
 * What a request is made to pass through, as TypeScript and JavaScript
 * write it: a middleware, a hook, a guard, a pipe, or a list of them. One
 * reading, wherever they are given: to a route, to a path, to a router, to
 * an application. It says which each is, and nothing of what each does: a
 * function of the project is read where it is written, once every file is
 * (./passes.ts), and who asks about a package's knows the package.
 */

import ts from 'typescript';
import type { FactLocation, KeptStepsFact, PassedFact } from '@recurrsive/core';
import { packageNameOf } from './frameworks.js';
import { calleeRef } from './ts-calls.js';
import { objectProps } from './ts-options.js';
import { madeInPlace, makerModule, routerFramework } from './ts-routes.js';
import { armOf, constantOf, isCallback, isModuleItself, keptAs, rootNameOf, stringValue, unwrap } from './ts-syntax.js';

/** What reading the steps of a file takes from the reader of the file. */
export interface StepReader {
  loc(node: ts.Node): FactLocation;
  /** A function written in place is a step: its name is known when it is entered. Whether it runs there, or is only kept under a name. */
  inPlace(fn: ts.ArrowFunction | ts.FunctionExpression, step: PassedFact, runs: boolean): void;
}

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

/** The package an expression starts from: loaded there, or what made the variable it is called on (`const auth = new Auth(); auth.required()`). */
function packageOf(e: ts.Expression, loaded: string | undefined): string | undefined {
  const root = ts.isPropertyAccessExpression(e) || ts.isCallExpression(e) ? rootNameOf(e) : undefined;
  const spec = loaded ?? (root && constantOf(root) ? makerModule(root) : undefined);
  return spec === undefined || /^[./#~@]\//.test(spec) || spec.startsWith('.') ? undefined : packageNameOf(spec);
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
 * could be and has no name anybody could follow is one nobody read.
 */
export function stepsOf(given: readonly ts.Expression[], reader: StepReader, followed = 0): PassedFact[] {
  return given.flatMap((one): PassedFact[] => {
    const e = unwrap(ts.isSpreadElement(one) ? one.expression : one);
    if (ts.isObjectLiteralExpression(e) || ts.isLiteralExpression(e) || ts.isTemplateExpression(e)) return [];
    if (ts.isArrayLiteralExpression(e)) return stepsOf(e.elements, reader, followed);
    if (isCallback(e)) {
      if (handlesErrors(e)) return [];
      const step: PassedFact = { name: '', loc: reader.loc(e) };
      reader.inPlace(e, step, true);
      return [step];
    }
    // One of two, or one or none: which is decided when the code runs
    const branches = ts.isConditionalExpression(e) ? [e.whenTrue, e.whenFalse] : ts.isBinaryExpression(e) ? [e.left, e.right] : undefined;
    if (branches) return stepsOf(branches.filter((b) => !isPlainCondition(b)), reader, followed).map((step) => Object.assign(step, { maybe: true as const }));
    if (isRouter(e) || e.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(e) && e.text === 'undefined')) return [];
    // A name the file gives what a call makes, or a list, is followed to it
    const kept = ts.isIdentifier(e) && followed < MOST_FOLLOWED ? constantOf(e) : undefined;
    const value = kept && unwrap(kept);
    if (value && !loadedThere(value) && (ts.isCallExpression(value) || ts.isArrayLiteralExpression(value) || ts.isIdentifier(value))) return stepsOf([value], reader, followed + 1);
    const made = ts.isCallExpression(e) || ts.isNewExpression(e) ? e : undefined;
    // What wraps a function written in place runs it: the function is a step, and so is what wraps it
    const inside = (made?.arguments ?? []).filter(isCallback).flatMap((fn) => stepsOf([fn], reader, followed));
    const loaded = loadedThere(e);
    const from = packageOf(e, loaded?.spec);
    const words = made ? wordsOf(made) : [];
    const handed = (made?.arguments ?? []).flatMap((a) => (ts.isIdentifier(unwrap(a)) || ts.isPropertyAccessExpression(unwrap(a)) ? calleeRef(a) ?? [] : [])).slice(0, MOST_KEPT);
    const step: PassedFact = {
      name: loaded ? `${loaded.member}${made && loaded.member !== '' ? '()' : ''}` : nameOf(e),
      ...(from !== undefined ? { package: from } : loaded ? { loads: loaded.spec } : {}),
      ...(words.length > 0 ? { with: words } : {}),
      ...(handed.length > 0 ? { given: handed.map((name) => followable(name, e)) } : {}),
      loc: reader.loc(e),
    };
    return [step, ...inside];
  });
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
  const names = [...keptAs(node), ...keptInObject(node)];
  if (names.length === 0 || loadedThere(node) !== undefined) return [];
  // Whether what is kept is ever passed through, only another file says: a function written in it is nothing's step yet
  const steps = stepsOf([node], { loc: (n) => reader.loc(n), inPlace: () => undefined });
  return steps.length > 0 ? names.map((name) => ({ name, steps, loc: reader.loc(node) })) : [];
}

/** The names a member of an object kept under a name is reached by: `validators.create`, or `create` of a module that is the object. */
function keptInObject(node: ts.Expression): string[] {
  const property = node.parent;
  if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) return [];
  const member = property.name.text;
  const owner = property.parent;
  const isModule = ts.isBinaryExpression(owner.parent) && isModuleItself(owner.parent.left);
  return isModule ? [member] : keptAs(owner).map((name) => `${name}.${member}`);
}
