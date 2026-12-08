/**
 * What a call says about HTTP routes: whether it registers one or makes a
 * request, and whether a handler checks the body it is given.
 */

import ts from 'typescript';
import { codeText } from './ts-code-text.js';
import { rootIdentifier, unwrap } from './ts-syntax.js';

/** Where a handler reads the request's body, in the frameworks the extractor knows. */
export const BODY_READ = /\b(req|request|ctx|c|context)\.(body|rawBody)\b|\.req\.(json|parseBody|formData|valid)\s*\(|\b(request|req)\.(json|formData|text)\s*\(|@Body\(/;

/** Reading a format gives a value, not a checked one: `JSON.parse(body)` validates nothing. */
const FORMAT_READERS = new Set(['JSON', 'qs', 'querystring', 'url', 'URL', 'cookie', 'Buffer', 'Number', 'Date', 'path', 'yaml', 'YAML']);
/** What a function that checks its input is called, whoever wrote it. */
const CHECK_NAME = /^(safe)?(parse|validate|assert|check|decode|coerce|ensure|verify|sanitize)(?!Int\b|Float\b)/i;

/** Whether code calls a schema's own check (`schema.parse(x)`, `validateBody(x)`), a format's reader not counting. */
export function checksInput(code: string): boolean {
  const withoutFormats = code.replace(/\b(JSON|qs|querystring|url|URL|cookie|yaml|YAML)\.parse\s*\(/g, '(');
  return /\.(safeParse|parse|parseAsync|validate)\s*\(|\bvalidate[A-Z]\w*\s*\(|assert[A-Z]\w*\s*\(/.test(withoutFormats);
}

/**
 * Whether a handler hands the request's body to something that checks it:
 * `parse(Schema, req.body)`, `validate(req.body, rules)`, `assertShape(req.body)`,
 * a function as much as a method. What says so is the callee's name and that
 * the body is among its arguments; handing the body to anything else
 * (`db.insert(req.body)`) checks nothing.
 */
export function handsBodyToACheck(handler: ts.Node, sf: ts.SourceFile): boolean {
  let found = false;
  const visit = (n: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(n)) {
      const callee = n.expression;
      const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
      const receiver = ts.isPropertyAccessExpression(callee) ? rootIdentifier(callee) : undefined;
      if (name && CHECK_NAME.test(name) && !(receiver && FORMAT_READERS.has(receiver)) && n.arguments.some((a) => BODY_READ.test(codeText(a, sf)))) {
        found = true;
        return;
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(handler);
  return found;
}

/**
 * Whether `x.post('/path', …)` registers a route or makes a request, however
 * the receiver is named. A registration passes what handles the request: a
 * function, or a reference or a call that gives one. A client's call passes
 * data (an object, an array, a string, a number), or passes a name and has
 * its answer used as an answer is: awaited, returned, or given a `.then`.
 */
export function registersRoute(call: ts.CallExpression): boolean {
  const last = unwrap(call.arguments[call.arguments.length - 1]!);
  if (ts.isArrowFunction(last) || ts.isFunctionExpression(last)) return true;
  if (!ts.isIdentifier(last) && !ts.isPropertyAccessExpression(last) && !ts.isCallExpression(last)) return false;
  let whole: ts.Node = call;
  while (ts.isParenthesizedExpression(whole.parent) || ts.isAsExpression(whole.parent) || ts.isNonNullExpression(whole.parent) || ts.isSatisfiesExpression(whole.parent)) whole = whole.parent;
  const parent = whole.parent;
  if (ts.isAwaitExpression(parent) || ts.isReturnStatement(parent)) return false;
  if (ts.isArrowFunction(parent) && parent.body === whole) return false;
  return !(ts.isPropertyAccessExpression(parent) && ['then', 'catch', 'finally'].includes(parent.name.text));
}
