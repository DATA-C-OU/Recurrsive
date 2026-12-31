/**
 * HTML a program writes into a page as it stands: where it goes, and whether
 * anything in it was left as somebody else wrote it. What a sanitizer or an
 * escape gives back holds nothing that runs; that is what the rule about
 * HTML asks for, so what was done as it asks is no longer what it finds.
 */

import ts from 'typescript';
import { objectProps } from './ts-options.js';
import { givenTo, takenFrom } from './ts-sinks.js';
import { chainText, constantOf, declarationOf, givenByImport, isCallback, isWrittenText, returnedFrom, stringValue, unwrap } from './ts-syntax.js';

/** Libraries that take out of HTML what runs, or write text so that it is no HTML. */
const MAKES_SAFE = /^(dompurify|isomorphic-dompurify|sanitize-html|xss|insane|escape-html|html-escaper|he|entities|lodash\.escape|@types\/dompurify)$/;
/** Libraries that write the text they are given into markup of their own, escaped: code with its colors, formulas. */
const WRITES_ESCAPED = /^(highlight\.js(\/.*)?|prismjs|shiki(\/.*)?|katex)$/;
/** What undoes it. */
const UNDOES = /decode|unescape/i;
/** Functions that do either, by the name everybody gives them: `sanitize`, `sanitizeHtml`, `DOMPurify.sanitize`, `escapeHTML`, `_.escape`. */
const NAMED_SAFE = /^(sanitize|purify|escape)(_?(html|markup|svg|xml|entities))?$/i;
/** Calls that give a number, or text without a `<`. */
const GIVES_NO_MARKUP = /^(Number|parseInt|parseFloat|encodeURI|encodeURIComponent|Math\.\w+)$/;
/** A setting of the deployment, read where the program runs: a name under `process.env`, or under `import.meta.env`. */
const FROM_SETTINGS = /^(process\.env|import\.meta\.env)\.\w+$/;
/** Methods that give the same text again. */
const GIVES_SAME_TEXT = new Set(['trim', 'trimStart', 'trimEnd', 'toString', 'valueOf']);

/** Whether a call replaces every `<` in a text: `.replace(/</g, '\\u003c')`, `.replaceAll('<', '&lt;')`. */
function replacesTags(method: string, [what]: readonly ts.Expression[]): boolean {
  if (!what || (method !== 'replace' && method !== 'replaceAll')) return false;
  if (ts.isRegularExpressionLiteral(what)) return /^\/(<|\[[^\]^]*<[^\]]*\])\/[a-z]*g/.test(what.text);
  return method === 'replaceAll' && stringValue(what) === '<';
}

/** A pattern that finds what an escape wrote, to put the character back: `&lt;`, `&#60;`, `\u003c`. */
const FINDS_ESCAPED = /&(lt|#0*60|#x0*3c)\b|\\u003c/i;

/**
 * Whether a call replaces something else in a text and leaves it as safe as
 * it was: the second step of an escape written out (`.replace(/</g, '&lt;')
 * .replace(/>/g, '&gt;')`), a line break made a `<br>`. What it puts in is
 * asked like any other value; what puts a `<` back where an escape took one
 * out is not this.
 */
function replacesElsewhere(method: string, [what, by]: readonly ts.Expression[], reading: Reading): boolean {
  if (!what || !by || (method !== 'replace' && method !== 'replaceAll')) return false;
  const found = ts.isRegularExpressionLiteral(what) ? what.text : stringValue(what);
  return found !== undefined && !FINDS_ESCAPED.test(found) && safe(by, reading);
}

/** The function a name of this file stands for: declared, or kept by a `const`. */
function functionOf(name: ts.Identifier): ts.FunctionLikeDeclaration | undefined {
  const binding = declarationOf(name);
  if (binding && ts.isFunctionDeclaration(binding)) return binding;
  const kept = constantOf(name);
  const value = kept && unwrap(kept);
  return value && isCallback(value) ? value : undefined;
}

/** What one reading of a value goes by: the names of other files that would settle it, and the bindings asked of already. */
interface Reading { elsewhere: Set<string> | undefined; asked: ReadonlySet<ts.Node> }

/** Whether every one of a function's answers is safe markup; one that gives none is not known to. */
function givesSafe(fn: ts.FunctionLikeDeclaration, { elsewhere, asked }: Reading): boolean {
  if (asked.has(fn)) return false;
  const answers = returnedFrom(fn);
  return answers.length > 0 && answers.every((a) => safe(a, { elsewhere, asked: new Set([...asked, fn]) }));
}

function safeCall(x: ts.CallExpression, reading: Reading): boolean {
  const callee = unwrap(x.expression);
  const name = chainText(callee) ?? '';
  if (GIVES_NO_MARKUP.test(name)) return true;
  // React's: the value its callback made
  const [callback] = x.arguments;
  if (/^(React\.)?useMemo$/.test(name)) return callback !== undefined && isCallback(callback) && givesSafe(callback, reading);
  if (ts.isPropertyAccessExpression(callee)) {
    const method = callee.name.text;
    if (replacesTags(method, x.arguments)) return true;
    if (GIVES_SAME_TEXT.has(method) || replacesElsewhere(method, x.arguments, reading)) return safe(callee.expression, reading);
  }
  const root = rootOf(callee);
  const from = root && takenFrom(root);
  const last = from && from.exported !== '*' && root === callee ? from.exported : name.split('.').at(-1)!;
  if (from && !UNDOES.test(last) && (MAKES_SAFE.test(from.module) || WRITES_ESCAPED.test(from.module))) return true;
  if (NAMED_SAFE.test(last)) return true;
  if (!ts.isIdentifier(callee) && !from) return false;
  const own = ts.isIdentifier(callee) ? functionOf(callee) : undefined;
  if (own) return givesSafe(own, reading);
  const given = reading.elsewhere && givenByImport(callee);
  if (given !== undefined) reading.elsewhere?.add(`${given}()`);
  return given !== undefined;
}

/** The name a chain of properties and calls starts from. */
function rootOf(e: ts.Expression): ts.Identifier | undefined {
  let at = unwrap(e);
  while (ts.isPropertyAccessExpression(at) || ts.isCallExpression(at)) at = unwrap(at.expression);
  return ts.isIdentifier(at) ? at : undefined;
}

function safe(e: ts.Expression, reading: Reading): boolean {
  const x = unwrap(e);
  // Asked of on its own first: what it adds to the names is wanted only where it holds
  const names = reading.elsewhere && new Set<string>();
  if (isWrittenText(x, names)) { for (const n of names ?? []) reading.elsewhere?.add(n); return true; }
  const part = (p: ts.Expression): boolean => safe(p, reading);
  if (ts.isTemplateExpression(x)) return x.templateSpans.every((s) => part(s.expression));
  if (ts.isBinaryExpression(x)) {
    return [ts.SyntaxKind.PlusToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(x.operatorToken.kind)
      // Of `a && b`, `a` is what is asked
      && (x.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || part(x.left)) && part(x.right);
  }
  if (ts.isConditionalExpression(x)) return part(x.whenTrue) && part(x.whenFalse);
  if (ts.isCallExpression(x)) return safeCall(x, reading);
  // What the deployment's own settings hold is whoever runs it's to write, and no visitor's
  if (FROM_SETTINGS.test(chainText(x) ?? '')) return true;
  // `hljs.highlight(code).value`; a length is a number
  if (ts.isPropertyAccessExpression(x)) return x.name.text === 'length' || (x.name.text === 'value' && part(x.expression) && ts.isCallExpression(unwrap(x.expression)));
  if (!ts.isIdentifier(x)) return false;
  if (x.text === 'undefined') return true;
  const binding = declarationOf(x);
  if (!binding) return false;
  if (reading.asked.has(binding)) return true;
  const given = givenTo(binding, x.getSourceFile());
  return given !== undefined && given.length > 0 && given.every((g) => safe(g, { ...reading, asked: new Set([...reading.asked, binding]) }));
}

/**
 * Whether HTML holds nothing somebody else could have written into it as
 * markup: text of the program's own, and what a sanitizer or an escape made
 * of the rest, wherever in the file it was made.
 *
 * @param elsewhere - Takes the names other files give that it is made with: a constant by its name, a function's answer as `render()`.
 */
export const isSafeMarkup = (e: ts.Expression, elsewhere?: Set<string>): boolean => safe(e, { elsewhere, asked: new Set() });

/** Whether a function gives safe markup and nothing else, and the names of other files that takes; undefined when it does not. */
export function safeMarkupOf(fn: ts.FunctionLikeDeclaration): string[] | undefined {
  const elsewhere = new Set<string>();
  return givesSafe(fn, { elsewhere, asked: new Set() }) ? [...elsewhere].sort() : undefined;
}

/** What `dangerouslySetInnerHTML` is handed: the `__html` of the object written there, kept under a name, or made by a function of the file. */
export function markupHanded(value: ts.Expression): ts.Expression[] | undefined {
  const x = unwrap(value);
  const inPlace = objectProps(x).get('__html');
  if (inPlace) return [inPlace];
  const kept = ts.isIdentifier(x) ? constantOf(x) : undefined;
  if (kept) return markupHanded(kept);
  if (!ts.isCallExpression(x)) return undefined;
  const callee = unwrap(x.expression);
  const memo = /^(React\.)?useMemo$/.test(chainText(callee) ?? '') ? x.arguments[0] : undefined;
  const fn = memo ? (isCallback(memo) ? memo : undefined) : ts.isIdentifier(callee) ? functionOf(callee) : undefined;
  const made = fn ? returnedFrom(fn).map((r) => objectProps(r).get('__html')) : [];
  return made.length > 0 && made.every((m) => m !== undefined) ? made : undefined;
}

/** The element an `innerHTML` is of, where the file makes it: `const css = document.createElement('style')`. */
export function elementMade(target: ts.Expression): string | undefined {
  const x = unwrap(target);
  const made = ts.isIdentifier(x) ? constantOf(x) : x;
  const call = made && unwrap(made);
  if (!call || !ts.isCallExpression(call)) return undefined;
  const callee = chainText(call.expression) ?? '';
  if (/(^|\.)createElement$/.test(callee)) return stringValue(call.arguments[0])?.toLowerCase();
  // `head.appendChild(document.createElement('style'))` gives the element it was handed
  const [handed] = call.arguments;
  return handed !== undefined && /\.(appendChild|insertBefore|replaceChild)$/.test(callee) ? elementMade(handed) : undefined;
}
