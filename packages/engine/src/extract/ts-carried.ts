/**
 * What an expression carries: request input read in the file, and what the
 * function it stands in was handed. One reading for both, so that a value is
 * followed by the same rules inside a function and from one to the next.
 *
 * A name is what the language binds it to where it is written, not what it
 * is spelled: two variables called `url` are two values. Text carries what
 * is written into it (templates, `+`, the methods of strings and lists); a
 * number, a flag, one of the file's own literals, a value escaped for where
 * it goes, or what is looked up in a table by a key carries nothing. What a
 * call gives back is said to have come through that call, for the rules to
 * ask the function it reaches.
 */

import ts from 'typescript';
import { ANY_ITEM, appendAll } from '@recurrsive/core';
import type { CarriedValue } from '@recurrsive/core';
import { LOOKS_UP, MOST_CALLS, NONE, asText, inside, isFree, limitedAt, made, moved, propertyOf, put, together, without, writtenInOrder } from './carried-values.js';
import type { Limit } from './carried-values.js';
import { ASSERTS, Said } from './conditions.js';
import type { Check } from './conditions.js';
import { Held } from './held.js';
import { calleeRef } from './ts-calls.js';
import { TsConditions, placeOf } from './ts-conditions.js';
import { TsFlow } from './ts-flow.js';
import { NAMES_ADDRESS, addressAt, handedTo } from './ts-handed.js';
import { propName } from './ts-options.js';
import { EITHER_OPERATORS, bindingNames, chainText, concatenated, declarationOf, isCallback, stringValue, templatePieces, unwrap } from './ts-syntax.js';
import { givesOnlyAnAnswer, returnsOf } from './ts-text.js';

/** Reads of the request. Generic names (`params`, `query`) alone are not sources. */
const INPUT_NAME = /\b(req|request)\.(body|query|params|headers|cookies|payload|url|originalUrl|raw)\b|\b(req|request)\.(json|formData|text|param|header)\(|\bctx\.(request|query|params)\b|\bc\.req\.|\bevent\.(body|queryStringParameters|pathParameters)\b|\b(searchParams|formData|query)\.get\(|\buserInput\b/;

/** Functions of h3 (Nuxt, Nitro) that read the request they are handed as `event`. */
const EVENT_READER = /^(getQuery|getValidatedQuery|readBody|readValidatedBody|readRawBody|readFormData|getRouterParams?|getValidatedRouterParams|getHeaders?|getRequestHeaders?|getCookie)$/;

/** The request's own address: the server's, whatever the request asked for. What its query says is the request's to choose. */
const OWN_ADDRESS = /\b(req|request)\.(url|originalUrl)\b(?!.*\b(searchParams|query)\b)/;
/** Functions that give the text they are handed, written another way. */
const REWRITES = new Set([
  'String', 'encodeURIComponent', 'encodeURI', 'decodeURIComponent', 'decodeURI', 'unescape', 'structuredClone',
  'JSON.stringify', 'JSON.parse', 'Object.freeze', 'Object.assign', 'Object.entries', 'Object.keys', 'Object.values', 'Object.fromEntries',
  'Array.from', 'Promise.resolve', 'Promise.all', 'use', 'React.use', 'Buffer.from', 'path.join', 'path.posix.join', 'path.resolve', 'path.normalize', 'posix.join',
]);
/** Methods that give what they are handed once it has been checked against a schema. */
const CHECKS_SHAPE = new Set(['parse', 'parseAsync', 'safeParse', 'safeParseAsync', 'validate', 'validateSync', 'validateAsync', 'cast']);
/** Of those, the ones that give the value under a name of their own (`.data`, `.value`). */
const WRAPS_CHECKED = /^safeParse|^validate/;
/** A function that writes a value so that it cannot end where it stands, by its name: `escapeIdentifier`, `quoteIdent`, `mysql.escape`, `DOMPurify.sanitize`. */
const ESCAPES = /^(escape|quote)([A-Z_]|$)|(^|\.)purify\.sanitize$|DOMPurify\.sanitize$/;
/** Methods that put what they are handed into the text or the list they are called on. */
const WRITES_IN = new Set(['concat', 'replace', 'replaceAll', 'padStart', 'padEnd', 'with', 'toSpliced']);
/** Methods of a list that give one of its items. */
const GIVES_ITEM = new Set(['at', 'find', 'findLast', 'pop', 'shift']);
/** Methods that give fewer of the same, or the same in another order: of a list, its items are still its items. */
const GIVES_SAME = new Set(['filter', 'slice', 'reverse', 'sort', 'flat', 'toSorted', 'toReversed']);
/** Methods that take a text apart: a list of its pieces. */
const TAKES_APART = new Set(['split', 'match', 'matchAll']);
/** Methods of a list whose callback is handed each item; `reduce` hands it second. */
export const HANDS_ITEMS: ReadonlySet<string> = new Set(['map', 'forEach', 'filter', 'find', 'findLast', 'findIndex', 'some', 'every', 'flatMap', 'reduce']);
/** What holds a value under a name: a variable, a parameter, or a name of either's pattern. */
type Variable = ts.VariableDeclaration | ts.ParameterDeclaration | ts.BindingElement;

/** The variable or parameter a name is, where it is written; undefined for anything else it may name (an import, a function, a class). */
function variableOf(name: ts.Identifier): Variable | undefined {
  const binding = declarationOf(name);
  return binding && (ts.isVariableDeclaration(binding) || ts.isParameter(binding) || ts.isBindingElement(binding)) ? binding : undefined;
}

/** The declaration a name of a pattern belongs to: the variable or the parameter destructured. */
function ownerOf(variable: Variable): ts.VariableDeclaration | ts.ParameterDeclaration {
  let owner: ts.Node = variable;
  while (ts.isBindingElement(owner)) owner = owner.parent.parent;
  return owner as ts.VariableDeclaration | ts.ParameterDeclaration;
}

/** Whether what a chain starts from is a request the code makes, or the answer to one: `const request = await fetch(url)`, `new Request(url)`. */
function madeHere(chain: ts.Expression): boolean {
  let x = unwrap(chain);
  while (ts.isPropertyAccessExpression(x) || ts.isCallExpression(x)) x = unwrap(x.expression);
  const variable = ts.isIdentifier(x) ? variableOf(x) : undefined;
  const value = variable && ts.isVariableDeclaration(variable) && variable.initializer ? unwrap(variable.initializer) : undefined;
  return value !== undefined && (ts.isNewExpression(value) || (ts.isCallExpression(value) && /^(fetch|\$fetch|axios)\b/.test(chainText(value.expression) ?? '')));
}

/** Whether one of the calls of a chain is handed a function written in place: `req.body.columns.filter((c) => …).join()`. */
function handsCallback(chain: ts.Expression): boolean {
  for (let x = unwrap(chain); ts.isPropertyAccessExpression(x) || ts.isCallExpression(x); x = unwrap(x.expression)) if (ts.isCallExpression(x) && x.arguments.some(isCallback)) return true;
  return false;
}

/** A type whose values are never text someone chose: a number, a flag, a date, one of the words it lists. */
function neverText(type: ts.TypeNode | undefined): boolean {
  if (!type) return false;
  if (ts.isParenthesizedTypeNode(type)) return neverText(type.type);
  if (ts.isUnionTypeNode(type)) return type.types.every(neverText);
  if (ts.isArrayTypeNode(type)) return neverText(type.elementType);
  if (ts.isTypeReferenceNode(type)) return ts.isIdentifier(type.typeName) && type.typeName.text === 'Date';
  return ts.isLiteralTypeNode(type) || [ts.SyntaxKind.NumberKeyword, ts.SyntaxKind.BooleanKeyword, ts.SyntaxKind.BigIntKeyword, ts.SyntaxKind.UndefinedKeyword].includes(type.kind);
}

/** The members a type gives its objects: written in place, or by an interface or an alias of the file. */
function membersOf(type: ts.TypeNode | undefined, sf: ts.SourceFile): readonly ts.TypeElement[] {
  if (!type) return [];
  if (ts.isTypeLiteralNode(type)) return type.members;
  if (ts.isIntersectionTypeNode(type)) return type.types.flatMap((t) => [...membersOf(t, sf)]);
  if (!ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return [];
  const name = type.typeName.text;
  for (const st of sf.statements) {
    if (ts.isInterfaceDeclaration(st) && st.name.text === name) return st.members;
    if (ts.isTypeAliasDeclaration(st) && st.name.text === name) return ts.isTypeReferenceNode(st.type) ? [] : membersOf(st.type, sf);
  }
  return [];
}

/** The declared type of one property of a type, when the file says it. */
const memberType = (type: ts.TypeNode | undefined, property: string, sf: ts.SourceFile): ts.TypeNode | undefined => {
  const member = membersOf(type, sf).find((m): m is ts.PropertySignature => ts.isPropertySignature(m) && propName(m.name) === property);
  return member?.type;
};

/** The function whose code a node stands in, or the file. */
function functionAround(node: ts.Node): ts.Node {
  let at = node.parent;
  while (at.parent && !ts.isFunctionLike(at)) at = at.parent;
  return at;
}

/** One part of the request as it is read (`req.query.sort`), or an item of a list being gone through. */
interface Part {
  part: string;
}
type Kept = Variable | Part;

/** The request, or a part of it as it was sent. */
const SENT: readonly CarriedValue[] = [{ leads: true, itself: true }];

/** What a part of the request holds before anything is checked of it: what was sent, or the server's own address. */
const partOf = ({ part }: Part): readonly CarriedValue[] => (OWN_ADDRESS.test(part) ? [{ itself: true }] : SENT);

/** The condition a variable was declared with, and keeps. */
function conditionOf(name: ts.Identifier): ts.Expression | undefined {
  const variable = variableOf(name);
  const value = variable && ts.isVariableDeclaration(variable) && ts.isIdentifier(variable.name) && variable.initializer ? unwrap(variable.initializer) : undefined;
  return value && (ts.isBinaryExpression(value) || ts.isPrefixUnaryExpression(value) || ts.isCallExpression(value)) ? value : undefined;
}

/** What somebody else wrote, at these paths of an object ('' for all of it). */
const written = (paths: readonly string[]): readonly CarriedValue[] => paths.map((under) => ({ leads: true, itself: true, ...(under === '' ? {} : { under }) }));

export class Carried {
  private readonly held = new Held<Kept>((name) => ('part' in name ? partOf(name) : this.atFirst(name)));
  private readonly conditions: TsConditions;
  private readonly said: Said<ts.Expression>;
  private readonly flow: TsFlow;
  /** What was read of an expression: each is read once, however many calls it is nested in. */
  private readonly read = new Map<ts.Node, readonly CarriedValue[]>();
  /** The functions the call graph counts on their own, with the name it knows them by. */
  private readonly functions = new Map<ts.Node, string>();
  /** The parts of the request a check was made of, by how they are read. */
  private readonly checkedParts = new Map<string, Part>();
  /** The items of the lists being gone through, by the variable each round gives one. */
  private readonly rounds = new Map<Variable, Part>();

  /** Whether the file says any of the names a request is read by: most files read none, and are not asked at each of their calls. */
  private readonly namesRequest: boolean;
  /** The file has a word that reads the address a page is at. */
  private readonly namesAddress: boolean;

  constructor(private readonly sf: ts.SourceFile, private readonly deep = MOST_CALLS) {
    this.conditions = new TsConditions({ of: (e) => this.of(e), conditionOf });
    this.said = new Said(this.conditions);
    this.flow = new TsFlow(this.held, {
      when: (condition, is) => this.said.when(condition, is), know: (checks) => this.know(checks),
      roundStarts: (loop) => this.roundStarts(loop), roundEnds: (loop) => this.roundEnds(loop),
    });
    this.namesRequest = /\b(req|request|ctx|c|event|searchParams|formData|query|userInput)\b/.test(sf.text);
    this.namesAddress = NAMES_ADDRESS.test(sf.text);
  }

  /** A function the call graph counts on its own is entered: its parameters are values it was handed. */
  entered(fn: ts.Node, name: string): void {
    this.functions.set(fn, name);
  }

  /** A node is entered, before what is in it is read. */
  enter(node: ts.Node): void {
    this.flow.enter(node);
  }

  /** A node is left: all that is in it has been read. `invariant(SORTS.includes(sort))` comes back only when that holds. */
  leave(node: ts.Node): void {
    if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && ASSERTS.test(chainText(node.expression.expression) ?? '')) {
      for (const a of node.expression.arguments) this.know(this.said.when(a, true));
    }
    this.flow.leave(node);
  }

  /** The values an expression carries. */
  of(node: ts.Node | undefined): readonly CarriedValue[] {
    if (!node) return NONE;
    if (ts.isJsxExpression(node)) return this.of(node.expression);
    if (!ts.isExpression(node)) return NONE;
    const x = unwrap(node);
    if (ts.isIdentifier(x)) return this.ofName(x);
    const known = this.read.get(x);
    if (known) return known;
    const values = this.readOf(x);
    this.read.set(x, values);
    return values;
  }

  /** Whether request input is anywhere in what an expression gives. */
  readsInput(node: ts.Node | undefined): boolean {
    return this.of(node).some((v) => !v.parameter);
  }

  /** The values that can end the text an expression gives and write what they like after it: not those a pattern matched whole. */
  freeInText(node: ts.Node | undefined): CarriedValue[] {
    return this.inText(node).filter((v) => !v.shaped);
  }

  /** The values in an expression's text: not those an object it gives holds under a name. */
  inText(node: ts.Node | undefined): CarriedValue[] {
    return asText(this.of(node));
  }

  /** The variables that were ever given request input: few in most files, and asked about at each function. */
  private readonly gotInput = new Set<Variable>();

  /** A variable holds these values from here on. */
  private gives(variable: Variable, values: readonly CarriedValue[]): void {
    if (values.some((v) => !v.parameter)) this.gotInput.add(variable);
    this.held.give(variable, values);
  }

  /** The names around a function that hold request input. */
  namesHoldingInput(fn: ts.Node): string[] {
    const names: string[] = [];
    for (const binding of this.gotInput) {
      if (!this.held.of(binding).some((v) => !v.parameter)) continue;
      const scope = functionAround(binding);
      let at: ts.Node | undefined = fn.parent;
      while (at && at !== scope) at = at.parent;
      if (at) appendAll(names, bindingNames(binding.name));
    }
    return names;
  }

  // ── What an expression carries ───────────────────────────────────────────

  private readOf(x: ts.Expression): readonly CarriedValue[] {
    if (this.readsRequest(x)) return this.ofRequest(x);
    const address = this.namesAddress ? addressAt(x) : [];
    if (address.length > 0) return written(address);
    if (ts.isPropertyAccessExpression(x)) return x.name.text === 'length' ? NONE : this.ofProperty(x.expression, x.name.text);
    // What is read by a key is what the object holds, not the key
    if (ts.isElementAccessExpression(x)) return this.ofProperty(x.expression, stringValue(x.argumentExpression) ?? (ts.isNumericLiteral(x.argumentExpression) ? x.argumentExpression.text : undefined));
    if (ts.isConditionalExpression(x)) return together([this.guarded(x.whenTrue), this.guarded(x.whenFalse)]);
    if (ts.isBinaryExpression(x)) return this.ofOperation(x);
    if (ts.isTemplateExpression(x)) return this.ofText(templatePieces(x));
    if (ts.isCallExpression(x)) return this.ofCall(x);
    if (ts.isNewExpression(x)) return this.ofNew(x);
    if (ts.isTaggedTemplateExpression(x)) return ts.isTemplateExpression(x.template) ? this.through(x.tag, x.template.templateSpans.map((s) => s.expression)) : NONE;
    if (ts.isObjectLiteralExpression(x)) return this.ofObject(x);
    if (ts.isArrayLiteralExpression(x)) return this.ofList(x);
    if (ts.isSpreadElement(x)) return this.of(x.expression);
    return NONE; // a literal, a flag, a function, a class
  }

  /** Whether an expression is itself a read of the request (`req.body`, `await request.json()`, `searchParams.get('q')`). */
  private readsRequest(x: ts.Expression): boolean {
    if (!this.namesRequest || (!ts.isPropertyAccessExpression(x) && !ts.isCallExpression(x))) return false;
    // What a callback makes of each item is read as it is of any list
    if (handsCallback(x)) return false;
    const text = chainText(x);
    if (ts.isCallExpression(x) && ts.isIdentifier(x.expression) && EVENT_READER.test(x.expression.text)) {
      const event = x.arguments[0];
      return event !== undefined && ts.isIdentifier(event) && event.text === 'event';
    }
    if (text === undefined || !INPUT_NAME.test(text) || madeHere(x)) return false;
    return !(ts.isPropertyAccessExpression(x) && x.name.text === 'length') && !(ts.isCallExpression(x) && givesOnlyAnAnswer(unwrap(x.expression)));
  }

  /** A part of an expression, read where what guards it is known (`SORTS.includes(sort) ? sort : 'id'`). */
  private guarded(part: ts.Expression): readonly CarriedValue[] {
    return this.flow.reading(part, () => this.of(part));
  }

  /** What is read of the request: as it was sent, unless it was checked where it is read the same way. */
  private ofRequest(x: ts.Expression): readonly CarriedValue[] {
    const text = chainText(x) ?? '';
    const part = this.checkedParts.get(text);
    return part ? this.held.of(part) : partOf({ part: text });
  }

  private ofName(name: ts.Identifier): readonly CarriedValue[] {
    if (name.text === 'userInput') return [{ leads: true, itself: true }];
    const variable = variableOf(name);
    return variable ? this.held.of(variable) : NONE;
  }

  /** What a variable holds before the walk gives it anything: what a parameter is handed, or what it is declared with further on. */
  private atFirst(variable: Variable): readonly CarriedValue[] {
    const values = this.declaredWith(variable);
    if (values.some((v) => !v.parameter)) this.gotInput.add(variable);
    return values;
  }

  private declaredWith(variable: Variable): readonly CarriedValue[] {
    const owner = ownerOf(variable);
    if (ts.isParameter(owner)) return this.ofParameter(owner, variable as ts.ParameterDeclaration | ts.BindingElement);
    if (!owner.initializer) return NONE;
    return ts.isBindingElement(variable) ? this.taken(this.of(owner.initializer), variable, owner.type) : this.of(owner.initializer);
  }

  /** What a function is handed as a parameter (or a name its pattern gives): its own value, or an item of the list its callback runs over. */
  private ofParameter(parameter: ts.ParameterDeclaration, binding: ts.ParameterDeclaration | ts.BindingElement): readonly CarriedValue[] {
    const fn = parameter.parent;
    const at = fn.parameters.indexOf(parameter);
    // What a framework hands it is the caller's to write
    const handed = handedTo(parameter);
    if (handed) {
      const values = handed.typed && neverText(parameter.type) ? NONE : written(handed.holds);
      return ts.isParameter(binding) ? values : this.taken(values, binding, handed.typed ? parameter.type : undefined);
    }
    const own = this.functions.get(fn);
    const whole: readonly CarriedValue[] = own === undefined ? this.itemsHanded(fn, at)
      : parameter.dotDotDotToken || neverText(parameter.type) || neverTextByDefault(parameter.initializer) ? NONE
        : [{ parameter: { of: own, at }, leads: true, itself: true }];
    return ts.isParameter(binding) ? whole : this.taken(whole, binding, parameter.type);
  }

  /** What a name of a destructuring pattern is given of the value destructured. */
  private taken(whole: readonly CarriedValue[], element: ts.BindingElement, type?: ts.TypeNode): readonly CarriedValue[] {
    const pattern = element.parent;
    const outer = ts.isBindingElement(pattern.parent) ? this.taken(whole, pattern.parent, type) : whole;
    if (outer.length === 0) return outer;
    const named = (e: ts.BindingElement): string | undefined => (e.propertyName ? propName(e.propertyName) : ts.isIdentifier(e.name) ? e.name.text : undefined);
    if (ts.isArrayBindingPattern(pattern)) {
      const at = pattern.elements.indexOf(element);
      if (!element.dotDotDotToken) return propertyOf(outer, String(at));
      // `[first, ...rest]`: what stood before is not in the rest, whose positions start again
      return moved(outer.filter((v) => { const first = v.under?.split('.', 1)[0]; return first === undefined || first === ANY_ITEM || Number(first) >= at; }));
    }
    if (element.dotDotDotToken) {
      return without(outer, pattern.elements.filter((e) => e !== element).map(named).filter((n) => n !== undefined));
    }
    const property = named(element);
    if (neverTextByDefault(element.initializer)) return NONE;
    if (property !== undefined && !ts.isBindingElement(pattern.parent) && neverText(memberType(type, property, this.sf))) return NONE;
    return propertyOf(outer, property);
  }

  /** What a function written in place is called with: each item of the list it is handed to (`cols.map((c) => …)`), or what the promise before it gives. */
  private itemsHanded(fn: ts.Node, at: number): readonly CarriedValue[] {
    const call = fn.parent;
    if (!call || !ts.isCallExpression(call) || call.arguments[0] !== fn || !ts.isPropertyAccessExpression(call.expression)) return NONE;
    const method = call.expression.name.text;
    if (method === 'then') return at === 0 ? this.of(call.expression.expression) : NONE;
    if (!HANDS_ITEMS.has(method) || at !== (method === 'reduce' ? 1 : 0)) return NONE;
    return propertyOf(this.of(call.expression.expression), ANY_ITEM);
  }

  private ofProperty(object: ts.Expression, name: string | undefined): readonly CarriedValue[] {
    const x = unwrap(object);
    const variable = ts.isIdentifier(x) && name !== undefined ? variableOf(x) : undefined;
    return variable && ts.isParameter(variable) && handedTo(variable)?.typed !== false && neverText(memberType(variable.type, name!, this.sf)) ? NONE : propertyOf(this.of(x), name);
  }

  private ofOperation(x: ts.BinaryExpression): readonly CarriedValue[] {
    const operator = x.operatorToken.kind;
    if (operator === ts.SyntaxKind.PlusToken) return this.ofText(concatenated(x));
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.CommaToken || operator === ts.SyntaxKind.EqualsToken) return this.guarded(x.right);
    return EITHER_OPERATORS.has(operator) ? together([this.of(x.left), this.guarded(x.right)]) : NONE;
  }

  /** What is written into a text, piece by piece. */
  private ofText(pieces: ReadonlyArray<string | ts.Expression>): readonly CarriedValue[] {
    return writtenInOrder(pieces.map((piece) => {
      const written = typeof piece === 'string' ? piece : stringValue(piece);
      if (written !== undefined) return written;
      const value = piece as ts.Expression;
      // `${url.protocol}//${host}`: a scheme, whatever it is
      return { values: this.of(value), scheme: ts.isPropertyAccessExpression(value) && value.name.text === 'protocol' };
    }));
  }

  /** A list written out: each item at its position, until a list spread into it makes the positions after it unknown. */
  private ofList(x: ts.ArrayLiteralExpression): readonly CarriedValue[] {
    const spread = x.elements.findIndex(ts.isSpreadElement);
    return together(x.elements.map((e, i) => {
      if (ts.isSpreadElement(e)) return i === 0 && x.elements.length === 1 ? this.of(e.expression) : moved(this.of(e.expression));
      return this.of(e).flatMap((v) => put(v, spread >= 0 && i > spread ? ANY_ITEM : String(i)));
    }));
  }

  private ofObject(x: ts.ObjectLiteralExpression): readonly CarriedValue[] {
    let values: readonly CarriedValue[] = [];
    for (const p of x.properties) {
      if (ts.isSpreadAssignment(p)) { values = [...values, ...this.of(p.expression)]; continue; }
      const name = p.name && propName(p.name);
      // Written after a spread, it takes the place of what the spread put there
      if (name !== undefined) values = without(values, [name]);
      const value = ts.isPropertyAssignment(p) ? this.of(p.initializer) : ts.isShorthandPropertyAssignment(p) ? this.ofName(p.name) : NONE;
      values = [...values, ...value.flatMap((v) => put(v, name ?? ANY_ITEM))];
    }
    return together([values]);
  }

  private ofNew(x: ts.NewExpression): readonly CarriedValue[] {
    const args = x.arguments ?? [];
    const name = ts.isIdentifier(x.expression) ? x.expression.text : undefined;
    // A path keeps the base's host; an address given in its place does not
    if (name === 'URL' || name === 'Request') return together(args.slice(0, name === 'URL' ? 2 : 1).map((a) => this.inText(a).map((v) => made(v))));
    if (name === 'Date' || name === 'RegExp') return NONE;
    if (name === 'Set' || name === 'Array') return together(args.map((a) => this.of(a)));
    return together(args.map((a) => this.of(a).filter((v) => !v.parameter).map((v) => inside(v))));
  }

  private ofCall(x: ts.CallExpression): readonly CarriedValue[] {
    const callee = unwrap(x.expression);
    if (givesOnlyAnAnswer(callee)) return NONE;
    const text = chainText(callee);
    if ((ts.isPropertyAccessExpression(callee) && ESCAPES.test(callee.name.text)) || (text !== undefined && ESCAPES.test(text))) return NONE;
    if (LOOKS_UP.test(ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : '')) return NONE;
    if (text !== undefined && REWRITES.has(text)) return this.rewritten(text, x.arguments);
    if (!ts.isPropertyAccessExpression(callee)) return together([this.through(callee, x.arguments), this.readBy(callee)]);
    const given = x.arguments[0];
    if (CHECKS_SHAPE.has(callee.name.text) && given && x.arguments.length <= 3) return this.of(given).map((v) => (WRAPS_CHECKED.test(callee.name.text) ? made(v) : v));
    return this.ofMethod(callee, x.arguments);
  }

  /** A second reading of the file, of what its functions read of the request themselves: asked before the walk has come to them, it must leave nothing behind here. It follows one call less, so what it says does not depend on who asked first. */
  private ahead: Carried | undefined;

  /** The request input a function of the file reads itself and gives back (`const target = () => searchParams.get('url')`). */
  private readBy(callee: ts.Expression): readonly CarriedValue[] {
    const binding = this.deep > 0 && ts.isIdentifier(callee) ? declarationOf(callee) : undefined;
    const fn = binding && (ts.isFunctionDeclaration(binding) ? binding : ts.isVariableDeclaration(binding) && isCallback(binding.initializer) ? binding.initializer : undefined);
    return fn ? (this.ahead ??= new Carried(this.sf, this.deep - 1)).returnedBy(fn) : NONE;
  }

  private returnedBy(fn: ts.FunctionLikeDeclaration): readonly CarriedValue[] {
    let values = this.read.get(fn);
    if (!values) {
      this.read.set(fn, NONE); // one that gives back what it gives itself says nothing more
      this.read.set(fn, values = together(returnsOf(fn).map((r) => this.of(r).filter((v) => !v.parameter))));
    }
    return values;
  }

  /** `path.join(base, name)` is written like a text, one after the other; the others give what they are handed. */
  private rewritten(name: string, args: readonly ts.Expression[]): readonly CarriedValue[] {
    if (name === 'Object.assign' || name === 'Object.freeze' || name === 'structuredClone' || name === 'Promise.resolve' || name === 'Promise.all' || name === 'use' || name === 'React.use' || name === 'Array.from') return together(args.map((a) => this.of(a)));
    // All that is in an object is in what it is written as
    if (name === 'JSON.stringify') return together(args.slice(0, 1).map((a) => this.of(a).map((v) => inside(v))));
    if (name.startsWith('Object.')) return together(args.map((a) => this.of(a).filter((v) => v.under === undefined).flatMap((v) => put(made(v), ANY_ITEM))));
    return together(args.map((a, i) => this.inText(a).map((v) => made(v, i === 0 && v.leads === true))));
  }

  /** What a method gives: what it is called on, with what it writes in; an item of it; its pieces; what a callback makes of each item. */
  private ofMethod(callee: ts.PropertyAccessExpression, args: readonly ts.Expression[]): readonly CarriedValue[] {
    const method = callee.name.text;
    const receiver = this.of(callee.expression);
    if (GIVES_ITEM.has(method)) return propertyOf(receiver, ANY_ITEM);
    const callback = args[0];
    if (GIVES_SAME.has(method)) {
      const said = method === 'filter' && callback ? this.conditions.itemSaid(callback, true) : undefined;
      return said ? limitedAt(moved(receiver), ANY_ITEM, said.limit) : moved(receiver);
    }
    if ((method === 'map' || method === 'flatMap') && isCallback(callback)) return together(returnsOf(callback).map((r) => this.of(r).flatMap((v) => put(v, ANY_ITEM))));
    if (TAKES_APART.has(method)) return asText(receiver).flatMap((v) => put(made(v), ANY_ITEM));
    // The items of a list a function was handed, one after the other
    if (method === 'join') return asText(receiver.flatMap((v) => (v.under === undefined && v.itself && !v.through ? [...propertyOf([v], ANY_ITEM)] : [v]))).map((v) => made(v));
    if (WRITES_IN.has(method)) return together([moved(receiver), ...args.map((a) => moved(this.of(a)).map((v) => (v.under === undefined ? made(v, false) : v)))]);
    // Looked up by a key: what the map holds, not the key
    if (receiver.length > 0 || (method === 'get' && args.length === 1)) return asText(receiver).map((v) => made(v));
    return this.through(callee, args);
  }

  /** What a call gives back, for all that is known here: each value it was handed, through it. */
  private through(callee: ts.Expression, args: readonly ts.Expression[]): readonly CarriedValue[] {
    const to = calleeRef(callee) ?? '';
    return together(args.map((a, at) => this.of(a).flatMap((v): CarriedValue[] => {
      const { under: property, except: _except, ...value } = v;
      if ((v.through?.length ?? 0) >= MOST_CALLS) return v.parameter ? [] : [made(value)];
      return [{ ...value, itself: true, through: [...(v.through ?? []), { to, at, ...(property !== undefined ? { property } : {}) }] }];
    })));
  }

  // ── What a name holds from here on ───────────────────────────────────────

  /** `const x = …`, `const { a, b: c } = …`: each name holds what it is given. */
  declared(node: ts.VariableDeclaration): void {
    if (!node.initializer) return;
    const values = this.of(node.initializer);
    if (ts.isIdentifier(node.name)) this.gives(node, values);
    else this.holdPattern(node.name, values, node.type);
  }

  private holdPattern(pattern: ts.BindingPattern, values: readonly CarriedValue[], type?: ts.TypeNode): void {
    for (const e of pattern.elements) {
      if (ts.isOmittedExpression(e)) continue;
      if (ts.isIdentifier(e.name)) this.gives(e, this.taken(values, e, type));
      else this.holdPattern(e.name, values, type);
    }
  }

  /** `x = …` and `x += …`: what is given takes the place of what the name held, or is added to it. `x.a.b = …` puts it at that path. */
  assigned(node: ts.BinaryExpression): void {
    const operator = node.operatorToken.kind;
    const adds = operator === ts.SyntaxKind.PlusEqualsToken;
    const replaces = operator === ts.SyntaxKind.EqualsToken;
    if (!replaces && !adds && operator !== ts.SyntaxKind.BarBarEqualsToken && operator !== ts.SyntaxKind.QuestionQuestionEqualsToken) return;
    let target: ts.Expression = node.left;
    const names: string[] = [];
    while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) {
      names.unshift(ts.isPropertyAccessExpression(target) ? target.name.text : stringValue(target.argumentExpression) ?? ANY_ITEM);
      target = target.expression;
    }
    const variable = ts.isIdentifier(target) ? variableOf(target) : undefined;
    if (!variable) return;
    const values = this.of(node.right);
    const held = this.held.of(variable);
    if (names.length === 0) this.gives(variable, replaces ? values : together([held, adds ? asText(values).map((v) => made(v, false)) : values]));
    else if (held.length > 0 || values.length > 0) {
      const given = names.reduceRight<readonly CarriedValue[]>((all, name) => all.flatMap((v) => put(v, name)), adds ? asText(values).map((v) => made(v, false)) : values);
      this.gives(variable, together([replaces && !names.includes(ANY_ITEM) ? without(held, [names.join('.')]) : held, given]));
    }
  }

  /** `for (const tool of tools)`: each item of a list is what the list holds; `for (const name in filter)`: each name is one of the object's. */
  iterated(node: ts.ForOfStatement | ts.ForInStatement): void {
    if (!ts.isVariableDeclarationList(node.initializer)) return;
    const over = this.of(node.expression);
    const items = ts.isForOfStatement(node) ? propertyOf(over, ANY_ITEM) : over.filter((v) => v.under === undefined).map((v) => made(v));
    if (items.length === 0) return;
    for (const d of node.initializer.declarations) {
      if (ts.isIdentifier(d.name)) this.gives(d, items);
      else this.holdPattern(d.name, items);
    }
  }

  /** `list.push(x)`: the list holds x. */
  appended(list: ts.Identifier, args: readonly ts.Expression[]): void {
    const variable = variableOf(list);
    const values = together(args.map((a) => (ts.isSpreadElement(a) ? this.of(a.expression) : this.of(a).flatMap((v) => put(v, ANY_ITEM)))));
    if (variable && values.length > 0) this.gives(variable, together([this.held.of(variable), values]));
  }

  // ── What is checked ──────────────────────────────────────────────────────

  /** What checks say of what variables hold, or of a part of the request, is known from here on. */
  private know(checks: ReadonlyArray<Check<ts.Expression>>): void {
    for (const { value, limit, items } of checks) {
      const x = unwrap(value);
      if (this.readsRequest(x)) { this.limitPart(chainText(x)!, items ? ANY_ITEM : '', limit); continue; }
      const place = placeOf(x, items);
      const variable = place && variableOf(place.name);
      if (!variable) continue;
      this.limit(variable, place.path, limit);
      const round = place.path === '' ? this.rounds.get(variable) : undefined;
      if (round) this.limit(round, '', limit);
    }
  }

  private limit(name: Kept, path: string, limit: Limit): void {
    const values = this.held.of(name);
    if (values.length > 0) this.held.give(name, limitedAt(values, path, limit));
  }

  /** `if (!SORTS.includes(req.query.sort)) return`: what is known of a part of the request wherever it is read the same way. */
  private limitPart(text: string, path: string, limit: Limit): void {
    let part = this.checkedParts.get(text);
    if (!part) this.checkedParts.set(text, part = { part: text });
    this.held.give(part, limitedAt(this.held.of(part), path, limit));
  }

  /** The variable each round of a loop gives an item of a list. */
  private itemOf(loop: ts.IterationStatement): ts.VariableDeclaration | undefined {
    const declared = ts.isForOfStatement(loop) && ts.isVariableDeclarationList(loop.initializer) ? loop.initializer.declarations[0] : undefined;
    return declared && ts.isIdentifier(declared.name) ? declared : undefined;
  }

  /** `for (const column of columns)` starts a round: what is found of each item by its end is known of all of them after the loop. */
  private roundStarts(loop: ts.IterationStatement): void {
    const item = this.itemOf(loop);
    if (!item) return;
    const round: Part = { part: 'an item' };
    this.rounds.set(item, round);
    this.held.give(round, SENT);
  }

  private roundEnds(loop: ts.IterationStatement): (() => void) | undefined {
    const item = this.itemOf(loop);
    const round = item && this.rounds.get(item);
    if (!round) return undefined;
    const found = this.held.of(round);
    if (found.length === 0 || found.some((v) => !v.shaped)) return undefined;
    return () => this.know([{ value: (loop as ts.ForOfStatement).expression, limit: found.some(isFree) ? 'shaped' : 'listed', items: true }]);
  }
}

/** Whether a default says a parameter is a number or a flag (`limit = 20`, `desc = false`). */
const neverTextByDefault = (e: ts.Expression | undefined): boolean => e !== undefined && (ts.isNumericLiteral(e) || e.kind === ts.SyntaxKind.TrueKeyword || e.kind === ts.SyntaxKind.FalseKeyword);
