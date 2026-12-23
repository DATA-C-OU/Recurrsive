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
import { ANY_ITEM, appendAll, isItem, leftAfterReading } from '@recurrsive/core';
import type { CarriedValue } from '@recurrsive/core';
import { calleeRef } from './ts-calls.js';
import { whereHolds } from './ts-holds.js';
import type { Stretch } from './ts-holds.js';
import { propName } from './ts-options.js';
import { EITHER_OPERATORS, bindingNames, chainText, constantOf, declarationOf, isCallback, placeholderSpans, stringValue, unwrap } from './ts-syntax.js';
import { givesOnlyAnAnswer, returnsOf } from './ts-text.js';

/** Reads of the request. Generic names (`params`, `query`) alone are not sources. */
const INPUT_NAME = /\b(req|request)\.(body|query|params|headers|cookies|payload|url|originalUrl|raw)\b|\b(req|request)\.(json|formData|text|param|header)\(|\bctx\.(request|query|params)\b|\bc\.req\.|\bevent\.(body|queryStringParameters|pathParameters)\b|\b(searchParams|formData|query)\.get\(|\buserInput\b/;

/** Functions of h3 (Nuxt, Nitro) that read the request they are handed as `event`. */
const EVENT_READER = /^(getQuery|getValidatedQuery|readBody|readValidatedBody|readRawBody|readFormData|getRouterParams?|getValidatedRouterParams|getHeaders?|getRequestHeaders?|getCookie)$/;

/** The request's own address: the server's, whatever the request asked for. What its query says is the request's to choose. */
const OWN_ADDRESS = /\b(req|request)\.(url|originalUrl)\b(?!.*\b(searchParams|query)\b)/;
/** The part of an address whose values the request chooses freely. */
const QUERY_PART = new Set(['searchParams', 'query']);

/** What is written before a value that still decides a URL's host: nothing, a scheme, the start of the host itself. */
const BEFORE_HOST = /^\s*(https?:?)?(\/\/[^/?#]*)?$/i;

/** Functions that give the text they are handed, written another way. */
const REWRITES = new Set([
  'String', 'encodeURIComponent', 'encodeURI', 'decodeURIComponent', 'decodeURI', 'unescape', 'structuredClone',
  'JSON.stringify', 'JSON.parse', 'Object.freeze', 'Object.assign', 'Object.entries', 'Object.keys', 'Object.values', 'Object.fromEntries',
  'Array.from', 'Promise.resolve', 'Promise.all', 'Buffer.from', 'path.join', 'path.posix.join', 'path.resolve', 'path.normalize', 'posix.join',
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
/** A list a value is checked against, by how it is named: `ALLOWED_SORTS`, `validColumns`, `KNOWN`. */
const NAMES_A_LIST = /^[A-Z][A-Z0-9_]+$|allow|valid|permit|support|known|sortable|white_?list/i;
/** And one that names what is refused: `BLOCKED_HOSTS`, `invalidNames`. */
const NAMES_REFUSALS = /invalid|disallow|unsupport|unknown|forbid|block|deny|denied|reserved|banned|black_?list/i;
/** A pattern that must match from the first character to the last (with `m`, a line of it is enough). */
const WHOLE_PATTERN = /^\/\^.*\$\/[a-ln-z]*$/s;
/** What lets any character through: `.`, `\S`, `\W`, `\D`, a list of what is left out (`[^/]`). */
const ANY_CHARACTER = /\\[SWD]|\[\^|(^|[^\\])\.(?![^[\]]*\])/;

/** An address written with the whole of its host: what starts with it goes there and nowhere else. One without the `/` after the host does not say so (`https://api.example.com` starts `https://api.example.com.evil.net` too). */
const WHOLE_HOST = /^https?:\/\/[^/?#]+\//i;
/** A pattern for an address of a host it names: `/^https:\/\/([a-z]+\.)?example\.com\//`. */
const HOST_PATTERN = /^\/\^https?\??:\\\/\\\/[^]*?\\\.[a-z]{2,}(\\\/|\((\?:)?\\\/|\$)/i;

/** What a check says of a value: it is one of a list, a pattern of plain characters matched all of it, or it is an address of a host the check names. */
type Limit = 'listed' | 'shaped' | 'placed';

/** More values than this in one expression: those past it are left out, the request's own kept first. */
const MOST_VALUES = 16;
/** A value deeper than this in an object is not followed: past it, nothing hands the object on by name. */
const MOST_NAMES = 4;
/** More calls than this between a value and where it is used, and it is not followed further. */
const MOST_CALLS = 4;

const NONE: readonly CarriedValue[] = [];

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

/** What a value is, whichever way it came: two entries of one value differ only in the calls between. */
const keyOf = (v: CarriedValue): string => JSON.stringify([v.parameter ?? 0, v.under ?? 0, v.through ?? 0, v.shaped ?? false, v.leads ?? false, v.itself ?? false, v.except ?? 0]);

/** Several expressions' values together, each once. */
function together(lists: ReadonlyArray<readonly CarriedValue[]>): readonly CarriedValue[] {
  const some = lists.filter((l) => l.length > 0);
  return some.length < 2 && (some[0]?.length ?? 0) < 2 ? some[0] ?? NONE : distinctValues(some.flat());
}

/** Values, each once, and no more than an expression is read to carry. */
export function distinctValues(values: readonly CarriedValue[]): CarriedValue[] {
  const seen = new Set<string>();
  const out: CarriedValue[] = [];
  for (const v of values) {
    const key = keyOf(v);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out.length <= MOST_VALUES ? out : [...out.filter((v) => !v.parameter), ...out.filter((v) => v.parameter)].slice(0, MOST_VALUES);
}

/** A value something was made of: no longer the value itself. */
function made(v: CarriedValue, leads = v.leads === true): CarriedValue {
  const { itself: _itself, except: _except, leads: _leads, ...rest } = v;
  return leads ? { ...rest, leads: true } : rest;
}

/** A path inside another (`options` and `url`: `options.url`); false for one too deep to follow. */
function deeper(path: string | undefined, name: string | undefined): string | undefined | false {
  if (path === undefined || name === undefined) return path ?? name;
  const all = `${path}.${name}`;
  return all.split('.').length <= MOST_NAMES && all;
}

/** A value put into an object under a name, or into a list. */
function put(v: CarriedValue, name: string): CarriedValue[] {
  const under = deeper(name, v.under);
  return under === false || under === undefined ? [] : [{ ...v, under }];
}

/** The same values, of a list whose items may have moved: at no known position. */
function moved(values: readonly CarriedValue[]): CarriedValue[] {
  return values.map((v) => {
    const [first, ...rest] = v.under?.split('.') ?? [];
    return first !== undefined && first !== ANY_ITEM && isItem(first) ? { ...v, under: [ANY_ITEM, ...rest].join('.') } : v;
  });
}

/** What is read at a name of what carries `values`: a property, or an item of a list; `name` is undefined when it cannot be read here. */
function propertyOf(values: readonly CarriedValue[], name: string | undefined): readonly CarriedValue[] {
  return values.flatMap((v): CarriedValue[] => {
    if (v.under !== undefined) {
      const left = leftAfterReading(v.under, name ?? ANY_ITEM);
      if (left === undefined) return [];
      const { under: _under, ...rest } = v;
      return [left === '' ? rest : { ...rest, under: left }];
    }
    if (name !== undefined && v.except?.includes(name)) return [];
    const { except: _except, ...value } = v;
    const last = v.through?.[v.through.length - 1];
    if (v.itself && name !== undefined && last) {
      const gives = deeper(last.gives, name);
      return gives === false || gives === undefined ? [] : [{ ...value, through: [...v.through!.slice(0, -1), { ...last, gives }] }];
    }
    if (v.itself && name !== undefined && v.parameter) {
      const property = deeper(v.parameter.property, name);
      return property === false || property === undefined ? [] : [{ ...value, parameter: { ...v.parameter, property } }];
    }
    return [made(v, v.leads === true || (!v.parameter && name !== undefined && QUERY_PART.has(name)))];
  });
}

/** What of these is in a text made of the expression: what it is, or the items of a list, which are written one after the other. */
function asText(values: readonly CarriedValue[]): CarriedValue[] {
  return values.flatMap((v): CarriedValue[] => {
    if (v.under === undefined) return [v];
    if (!isItem(v.under)) return [];
    const { under: _under, ...rest } = v;
    return [rest];
  });
}

/** Whether what a chain starts from is a request the code makes, or the answer to one: `const request = await fetch(url)`, `new Request(url)`. */
function madeHere(chain: ts.Expression): boolean {
  let x = unwrap(chain);
  while (ts.isPropertyAccessExpression(x) || ts.isCallExpression(x)) x = unwrap(x.expression);
  const variable = ts.isIdentifier(x) ? variableOf(x) : undefined;
  const value = variable && ts.isVariableDeclaration(variable) && variable.initializer ? unwrap(variable.initializer) : undefined;
  return value !== undefined && (ts.isNewExpression(value) || (ts.isCallExpression(value) && /^(fetch|\$fetch|axios)\b/.test(chainText(value.expression) ?? '')));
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

/** An assignment that always runs, and before what follows it: a statement of the function's own, in no branch or loop. */
function alwaysRuns(node: ts.BinaryExpression, declared: Variable): boolean {
  const statement = node.parent;
  if (!ts.isExpressionStatement(statement) || !ts.isBlock(statement.parent)) return false;
  const fn = statement.parent.parent;
  return ts.isFunctionLike(fn) && functionAround(declared) === fn;
}

export class Carried {
  /** What each variable holds now, where the walk stands. */
  private readonly held = new Map<Variable, readonly CarriedValue[]>();
  /** What was read of an expression: each is read once, however many calls it is nested in. */
  private readonly read = new Map<ts.Node, readonly CarriedValue[]>();
  /** The functions the call graph counts on their own, with the name it knows them by. */
  private readonly functions = new Map<ts.Node, string>();
  /** What was checked of each variable, or of a property of it, and where in the file that is known to hold. */
  private readonly limited = new Map<Variable, Array<Stretch & { property: string; limit: Limit }>>();

  /** Whether the file says any of the names a request is read by: most files read none, and are not asked at each of their calls. */
  private readonly namesRequest: boolean;

  constructor(private readonly sf: ts.SourceFile) {
    this.namesRequest = /\b(req|request|ctx|c|event|searchParams|formData|query|userInput)\b/.test(sf.text);
  }

  /** A function the call graph counts on its own is entered: its parameters are values it was handed. */
  entered(fn: ts.Node, name: string): void {
    this.functions.set(fn, name);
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

  /** The names around a function that hold request input. */
  namesHoldingInput(fn: ts.Node): string[] {
    const names: string[] = [];
    for (const [binding, values] of this.held) {
      if (!values.some((v) => !v.parameter)) continue;
      const scope = functionAround(binding);
      let at: ts.Node | undefined = fn.parent;
      while (at && at !== scope) at = at.parent;
      if (at) appendAll(names, bindingNames(binding.name));
    }
    return names;
  }

  // ── What an expression carries ───────────────────────────────────────────

  private readOf(x: ts.Expression): readonly CarriedValue[] {
    if (this.readsRequest(x)) return OWN_ADDRESS.test(chainText(x) ?? '') ? [{ itself: true }] : [{ leads: true, itself: true }];
    if (ts.isPropertyAccessExpression(x)) return x.name.text === 'length' ? NONE : this.ofProperty(x.expression, x.name.text);
    // What is read by a key is what the object holds, not the key
    if (ts.isElementAccessExpression(x)) return this.ofProperty(x.expression, stringValue(x.argumentExpression) ?? (ts.isNumericLiteral(x.argumentExpression) ? x.argumentExpression.text : undefined));
    if (ts.isConditionalExpression(x)) {
      this.checkedIn(x.condition);
      return together([this.of(x.whenTrue), this.of(x.whenFalse)]);
    }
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
    const text = chainText(x);
    if (ts.isCallExpression(x) && ts.isIdentifier(x.expression) && EVENT_READER.test(x.expression.text)) {
      const event = x.arguments[0];
      return event !== undefined && ts.isIdentifier(event) && event.text === 'event';
    }
    if (text === undefined || !INPUT_NAME.test(text) || madeHere(x)) return false;
    return !(ts.isPropertyAccessExpression(x) && x.name.text === 'length') && !(ts.isCallExpression(x) && givesOnlyAnAnswer(unwrap(x.expression)));
  }

  private ofName(name: ts.Identifier): readonly CarriedValue[] {
    if (name.text === 'userInput') return [{ leads: true, itself: true }];
    const variable = variableOf(name);
    return variable ? this.within(variable, '', this.holds(variable), name) : NONE;
  }

  /** What is left of what a variable (or a property of it) holds where it has been checked. */
  private within(variable: Variable, property: string, values: readonly CarriedValue[], use: ts.Node): readonly CarriedValue[] {
    const checks = this.limited.get(variable);
    if (!checks || values.length === 0) return values;
    const at = use.getStart(this.sf);
    const limits = new Set(checks.filter((c) => c.property === property && at >= c.from && at < c.to).map((c) => c.limit));
    if (limits.size === 0) return values;
    if (limits.has('listed')) return NONE;
    return values.map(({ leads, ...v }) => ({ ...v, ...(limits.has('shaped') ? { shaped: true as const } : {}), ...(leads && !limits.has('placed') ? { leads } : {}) }));
  }

  /** What a variable holds: what was last given to it, what a parameter is handed, or, for one the walk has not come to yet, what it is declared with. */
  private holds(variable: Variable): readonly CarriedValue[] {
    const known = this.held.get(variable);
    if (known) return known;
    const owner = ownerOf(variable);
    this.held.set(variable, NONE); // one declared with itself holds nothing more
    const values = ts.isParameter(owner) ? this.ofParameter(owner, variable as ts.ParameterDeclaration | ts.BindingElement)
      : !owner.initializer ? NONE
        : ts.isBindingElement(variable) ? this.taken(this.of(owner.initializer), variable, owner.type) : this.of(owner.initializer);
    this.held.set(variable, values);
    return values;
  }

  /** What a function is handed as a parameter (or a name its pattern gives): its own value, or an item of the list its callback runs over. */
  private ofParameter(parameter: ts.ParameterDeclaration, binding: ts.ParameterDeclaration | ts.BindingElement): readonly CarriedValue[] {
    const fn = parameter.parent;
    const at = fn.parameters.indexOf(parameter);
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
    if (!variable || name === undefined) return propertyOf(this.of(x), name);
    if (ts.isParameter(variable) && neverText(memberType(variable.type, name, this.sf))) return NONE;
    return this.within(variable, name, propertyOf(this.of(x), name), x);
  }

  private ofOperation(x: ts.BinaryExpression): readonly CarriedValue[] {
    const operator = x.operatorToken.kind;
    if (operator === ts.SyntaxKind.PlusToken) return this.ofText(concatenated(x));
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken) this.checkedIn(x.left);
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.CommaToken || operator === ts.SyntaxKind.EqualsToken) return this.of(x.right);
    return EITHER_OPERATORS.has(operator) ? together([this.of(x.left), this.of(x.right)]) : NONE;
  }

  /** What is written into a text, piece by piece: only what nothing stands before leads it. */
  private ofText(pieces: ReadonlyArray<string | ts.Expression>): readonly CarriedValue[] {
    let before = '';
    let first = true;
    const lists: Array<readonly CarriedValue[]> = [];
    for (const piece of pieces) {
      if (typeof piece === 'string') { before += piece; continue; }
      const written = stringValue(piece);
      if (written !== undefined) { before += written; continue; }
      // `${url.protocol}//${host}`: a scheme, whatever it is
      if (first && ts.isPropertyAccessExpression(piece) && piece.name.text === 'protocol') { before += 'https:'; continue; }
      const leads = first ? BEFORE_HOST.test(before) : /:\/\/$/.test(before);
      lists.push(asText(this.of(piece)).map((v) => made(v, leads && v.leads === true)));
      first = false;
      before = '';
    }
    return together(lists);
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
    if (text !== undefined && REWRITES.has(text)) return this.rewritten(text, x.arguments);
    if (!ts.isPropertyAccessExpression(callee)) return together([this.through(callee, x.arguments), this.readBy(callee)]);
    const given = x.arguments[0];
    if (CHECKS_SHAPE.has(callee.name.text) && given && x.arguments.length <= 3) return this.of(given).map((v) => (WRAPS_CHECKED.test(callee.name.text) ? made(v) : v));
    return this.ofMethod(callee, x.arguments);
  }

  /** A second reading of the file, of what its functions read of the request themselves: asked before the walk has come to them, it must leave nothing behind here. */
  private ahead: Carried | undefined;

  /** The request input a function of the file reads itself and gives back (`const target = () => searchParams.get('url')`). */
  private readBy(callee: ts.Expression): readonly CarriedValue[] {
    const binding = ts.isIdentifier(callee) ? declarationOf(callee) : undefined;
    const fn = binding && (ts.isFunctionDeclaration(binding) ? binding : ts.isVariableDeclaration(binding) && isCallback(binding.initializer) ? binding.initializer : undefined);
    if (!fn) return NONE;
    const reader = this.ahead ??= new Carried(this.sf);
    reader.ahead = reader;
    return reader.returnedBy(fn);
  }

  /** How many functions, each giving back what the next one gives, are being read. */
  private following = 0;

  private returnedBy(fn: ts.FunctionLikeDeclaration): readonly CarriedValue[] {
    const known = this.read.get(fn);
    if (known) return known;
    if (this.following >= MOST_CALLS) return NONE;
    this.read.set(fn, NONE); // one that gives back what it gives itself says nothing more
    this.following += 1;
    const values = together(returnsOf(fn).map((r) => this.of(r).filter((v) => !v.parameter)));
    this.following -= 1;
    this.read.set(fn, values);
    return values;
  }

  /** `path.join(base, name)` is written like a text, one after the other; the others give what they are handed. */
  private rewritten(name: string, args: readonly ts.Expression[]): readonly CarriedValue[] {
    if (name === 'Object.assign' || name === 'Object.freeze' || name === 'structuredClone' || name === 'Promise.resolve' || name === 'Promise.all' || name === 'Array.from') return together(args.map((a) => this.of(a)));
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
    if (GIVES_SAME.has(method)) return moved(receiver);
    const callback = args[0];
    if ((method === 'map' || method === 'flatMap') && isCallback(callback)) return together(returnsOf(callback).map((r) => this.of(r).flatMap((v) => put(v, ANY_ITEM))));
    if (TAKES_APART.has(method)) return asText(receiver).flatMap((v) => put(made(v), ANY_ITEM));
    // The items of a list a function was handed, one after the other
    if (method === 'join') return asText(receiver.flatMap((v) => (v.under === undefined && v.itself && v.parameter ? [...propertyOf([v], ANY_ITEM)] : [v]))).map((v) => made(v));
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
    if (ts.isIdentifier(node.name)) this.held.set(node, values);
    else this.holdPattern(node.name, values, node.type);
  }

  private holdPattern(pattern: ts.BindingPattern, values: readonly CarriedValue[], type?: ts.TypeNode): void {
    for (const e of pattern.elements) {
      if (ts.isOmittedExpression(e)) continue;
      if (ts.isIdentifier(e.name)) this.held.set(e, this.taken(values, e, type));
      else this.holdPattern(e.name, values, type);
    }
  }

  /** `x = …` and `x += …`: what is given is added to what the name held, or takes its place when the assignment always runs. `x.a.b = …` puts it at that path. */
  assigned(node: ts.BinaryExpression): void {
    const operator = node.operatorToken.kind;
    const adds = operator === ts.SyntaxKind.PlusEqualsToken;
    if (operator !== ts.SyntaxKind.EqualsToken && !adds && operator !== ts.SyntaxKind.BarBarEqualsToken && operator !== ts.SyntaxKind.QuestionQuestionEqualsToken) return;
    let target: ts.Expression = node.left;
    const names: string[] = [];
    while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) {
      names.push(ts.isPropertyAccessExpression(target) ? target.name.text : stringValue(target.argumentExpression) ?? ANY_ITEM);
      target = target.expression;
    }
    const variable = ts.isIdentifier(target) ? variableOf(target) : undefined;
    if (!variable) return;
    const values = this.of(node.right);
    if (names.length === 0 && operator === ts.SyntaxKind.EqualsToken && alwaysRuns(node, variable)) {
      this.held.set(variable, values);
    } else if (values.length > 0) {
      const given = names.length > 0 ? names.reduce<readonly CarriedValue[]>((all, name) => all.flatMap((v) => put(v, name)), values) : adds ? asText(values).map((v) => made(v, false)) : values;
      this.held.set(variable, together([this.holds(variable), given]));
    }
  }

  /** `for (const tool of tools)`: each item of a list is what the list holds; `for (const name in filter)`: each name is one of the object's. */
  iterated(node: ts.ForOfStatement | ts.ForInStatement): void {
    if (!ts.isVariableDeclarationList(node.initializer)) return;
    const over = this.of(node.expression);
    const items = ts.isForOfStatement(node) ? propertyOf(over, ANY_ITEM) : over.filter((v) => v.under === undefined).map((v) => made(v));
    if (items.length === 0) return;
    for (const d of node.initializer.declarations) {
      if (ts.isIdentifier(d.name)) this.held.set(d, items);
      else this.holdPattern(d.name, items);
    }
  }

  /** `list.push(x)`: the list holds x. */
  appended(list: ts.Identifier, args: readonly ts.Expression[]): void {
    const variable = variableOf(list);
    const values = together(args.map((a) => (ts.isSpreadElement(a) ? this.of(a.expression) : this.of(a).flatMap((v) => put(v, ANY_ITEM)))));
    if (variable && values.length > 0) this.held.set(variable, together([this.holds(variable), values]));
  }

  /**
   * What a check says of a value, where it is known to hold ({@link whereHolds}).
   * One looked up in a list of what is allowed (`if (!SORTS.includes(sort))
   * return`, `if (!(sort in COLUMNS)) throw`) is one of them;
   * one matched whole by a pattern of plain characters (`/^\w+$/.test(name)`)
   * has none that could end the text it is written into; an address found to
   * start with the project's own (`if (!next.startsWith(`${API}/`)) throw`)
   * goes there.
   */
  checked(node: ts.CallExpression | ts.BinaryExpression): void {
    let value: ts.Expression | undefined;
    let limit: Limit = 'listed';
    if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind === ts.SyntaxKind.InKeyword && isAllowList(node.right)) value = node.left;
    } else if (ts.isPropertyAccessExpression(node.expression) && node.arguments.length > 0) {
      const { expression: list, name } = node.expression;
      if ((name.text === 'includes' || name.text === 'has') && isAllowList(list)) value = node.arguments[0];
      else if (name.text === 'hasOwn' && node.arguments.length === 2) value = node.arguments[1];
      else if (name.text === 'test' && isPlainPattern(list)) [value, limit] = [node.arguments[0], 'shaped'];
      else if (name.text === 'test' && namesHost(list)) [value, limit] = [node.arguments[0], 'placed'];
      else if (name.text === 'startsWith' && this.isOwnAddress(node.arguments[0]!, list)) [value, limit] = [list, 'placed'];
    }
    const x = value && unwrap(value);
    if (!x) return;
    const property = ts.isPropertyAccessExpression(x) ? x.name.text : '';
    const name = ts.isPropertyAccessExpression(x) ? unwrap(x.expression) : x;
    const variable = ts.isIdentifier(name) ? variableOf(name) : undefined;
    if (!variable) return;
    const checks = this.limited.get(variable) ?? [];
    for (const stretch of whereHolds(node)) checks.push({ ...stretch, property, limit });
    this.limited.set(variable, checks);
  }

  /**
   * Whether what an address is asked to start with is one of the project's
   * own, with all of its host: written so, or a value from elsewhere than
   * the address asked about (neither the request nor the same argument),
   * followed by the `/` that ends it. Of a value kept elsewhere
   * (`startsWith(API_URL)`) nobody here can say whether it ends there: it is
   * taken for a check.
   */
  private isOwnAddress(e: ts.Expression, address: ts.Expression): boolean {
    const x = unwrap(e);
    const asked = this.of(address);
    if (this.of(x).some((v) => v.leads && (!v.parameter || asked.some((a) => a.parameter?.of === v.parameter!.of && a.parameter.at === v.parameter!.at)))) return false;
    const written = stringValue(ts.isIdentifier(x) ? constantOf(x) : x);
    if (written !== undefined) return WHOLE_HOST.test(written);
    const pieces = ts.isTemplateExpression(x) ? templatePieces(x) : ts.isBinaryExpression(x) ? concatenated(x) : [x];
    const start = pieces.map((p) => (typeof p === 'string' ? p : stringValue(p) ?? '\0')).join('').replace(/^https?:\/\//i, '');
    // `${base}/`: something, then the slash; `https://` alone names no host
    return pieces.length === 1 ? ts.isIdentifier(x) || ts.isPropertyAccessExpression(x) : /^[^/?#]*\0[^/?#]*\//.test(start);
  }

  /** The checks a condition makes, before what it guards is read (`SORTS.includes(sort) ? sort : 'id'`). */
  private checkedIn(condition: ts.Node): void {
    if (ts.isFunctionLike(condition)) return;
    if (ts.isCallExpression(condition) || ts.isBinaryExpression(condition)) this.checked(condition);
    ts.forEachChild(condition, (child) => this.checkedIn(child));
  }
}

/** A value somewhere in something made of an object, in no place that can be named. */
function inside(v: CarriedValue): CarriedValue {
  const { under: _under, ...rest } = made(v);
  return rest;
}

/** What is left of an object when these properties are taken out of it, or written over. */
function without(values: readonly CarriedValue[], names: readonly string[]): readonly CarriedValue[] {
  if (names.length === 0) return values;
  return values.flatMap((v): CarriedValue[] => {
    if (v.under === undefined) return [{ ...v, except: [...(v.except ?? []), ...names] }];
    return names.some((n) => v.under === n || v.under!.startsWith(`${n}.`)) ? [] : [v];
  });
}

/** Whether a default says a parameter is a number or a flag (`limit = 20`, `desc = false`). */
const neverTextByDefault = (e: ts.Expression | undefined): boolean => e !== undefined && (ts.isNumericLiteral(e) || e.kind === ts.SyntaxKind.TrueKeyword || e.kind === ts.SyntaxKind.FalseKeyword);

/** Whether what a value is looked up in is a list of what is allowed: written in place, a constant of the file, or named as one. */
function isAllowList(e: ts.Expression): boolean {
  const x = unwrap(e);
  if (ts.isArrayLiteralExpression(x) || ts.isObjectLiteralExpression(x)) return true;
  if (ts.isCallExpression(x)) return /^Object\.(keys|values)$/.test(chainText(x.expression) ?? '') && x.arguments[0] !== undefined && isAllowList(x.arguments[0]);
  if (ts.isNewExpression(x)) return x.arguments?.[0] !== undefined && isAllowList(x.arguments[0]);
  if (ts.isPropertyAccessExpression(x)) return NAMES_A_LIST.test(x.name.text) && !NAMES_REFUSALS.test(x.name.text);
  if (!ts.isIdentifier(x) || NAMES_REFUSALS.test(x.text)) return false;
  const value = constantOf(x);
  return NAMES_A_LIST.test(x.text) || (value !== undefined && !ts.isIdentifier(value) && isAllowList(value));
}

/** Whether a pattern says what every character of a text may be: anchored at both ends, and with nothing in it that lets any character through. */
function isPlainPattern(e: ts.Expression): boolean {
  const x = unwrap(e);
  const pattern = ts.isIdentifier(x) ? constantOf(x) : x;
  if (pattern?.kind !== ts.SyntaxKind.RegularExpressionLiteral) return false;
  const text = pattern.getText();
  return WHOLE_PATTERN.test(text) && !ANY_CHARACTER.test(text);
}

/** Whether a pattern names the host of the addresses it lets through, with nothing in it that lets any character stand before the host's own name ends. */
function namesHost(e: ts.Expression): boolean {
  const x = unwrap(e);
  const pattern = ts.isIdentifier(x) ? constantOf(x) : x;
  if (pattern?.kind !== ts.SyntaxKind.RegularExpressionLiteral) return false;
  const host = HOST_PATTERN.exec(pattern.getText());
  return host !== null && !ANY_CHARACTER.test(host[0].replace(/^\/\^/, ''));
}

/** A template's text and what is written into it, in order; a placeholder's number (`$${n}`) is text of its own. */
function templatePieces(x: ts.TemplateExpression): Array<string | ts.Expression> {
  const placeholders = placeholderSpans(x);
  return [x.head.text, ...x.templateSpans.flatMap((s) => [placeholders.has(s.expression) ? '0' : s.expression, s.literal.text])];
}

/** The operands of `a + b + c`, in order. */
function concatenated(x: ts.BinaryExpression): ts.Expression[] {
  const pieces: ts.Expression[] = [];
  let at: ts.Expression = x;
  while (ts.isBinaryExpression(at) && at.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    pieces.push(unwrap(at.right));
    at = unwrap(at.left);
  }
  pieces.push(at);
  return pieces.reverse();
}
