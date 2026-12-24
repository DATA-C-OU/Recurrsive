/**
 * What a Python expression carries: request input read in the file, and what
 * the function it stands in was handed. The Python reading of
 * ./ts-carried.ts, over the same operations (./carried-values.ts): a name is
 * what the function or the file it is in last gave it (./held.ts), a text
 * carries what is written into it (an f-string, `%`, `format`, `+`, `join`),
 * and a number, a flag, a value escaped for where it goes, or what is looked
 * up in a table by a key carries nothing. What a call gives back is said to
 * have come through that call, for the rules to ask the function it reaches.
 */

import { ANY_ITEM, ANY_NAME, addUnder, isItem } from '@recurrsive/core';
import type { ArgumentPlace, CarriedValue } from '@recurrsive/core';
import { LOOKS_UP, MOST_CALLS, NONE, asText, inside, isFree, isPlainPattern, limitedAt, made, moved, propertyOf, put, together, without, writtenInOrder } from './carried-values.js';
import type { Limit, Piece } from './carried-values.js';
import { ASSERTS, Said } from './conditions.js';
import type { Check } from './conditions.js';
import { Held } from './held.js';
import { PythonConditions, keyOf, placeOf } from './python-conditions.js';
import { PythonFlow } from './python-flow.js';
import {
  ANSWERS, ASKS, ASKS_OF_TEXT, BINDS, CHECKS_SHAPE, CONVERSION, ESCAPES, GIVES_BACK, GIVES_NAMED, GIVES_SAME, GIVES_TEXT, IS_CLASS, MAKES_PLAIN, NUMBER_FORMAT, PUTS_IN, REPLACEMENT, REWRITES, TAKES_APART,
} from './python-names.js';
import { PythonReceivers } from './python-receivers.js';
import { PythonRequests, SENT } from './python-requests.js';
import { PythonScopes } from './python-scopes.js';
import type { Name } from './python-scopes.js';
import { COMPREHENSIONS, LISTS, argumentsOf, functionAround, keywordArguments, lastName, namesOf, operandsOf, positional, strValue, unwrapped } from './python-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';
import { isPlain, patternOf } from './python-types.js';

type Values = readonly CarriedValue[];

/** What a name holds is kept under: a name of the file, one part of the request as it is read (`request.args["sort"]`), or a round of a loop over a name's items. */
interface Kept extends Partial<Name> {
  text: string;
  /** What it holds before anything is found of it, for what is no name of the file's. */
  sent?: Values;
}

const NUMBERS = new Set(['integer', 'float']);
const CONDITIONS = new Set(['comparison_operator', 'boolean_operator', 'not_operator']);

export class PythonCarried {
  readonly scopes: PythonScopes;
  private readonly receivers: PythonReceivers;
  private readonly requests: PythonRequests;
  private readonly held = new Held<Kept>((name) => this.atFirst(name));
  private readonly said: Said<SyntaxNode>;
  private readonly flow: PythonFlow;
  private readonly read = new Map<SyntaxNode, Values>();
  /** The functions the walk has entered, with the name the call graph knows them by. */
  private readonly functions = new Map<SyntaxNode, string>();
  /** What each function was seen to give back. */
  private readonly returned = new Map<SyntaxNode, Values[]>();
  /** What a name was last given, as it is written. */
  private readonly written = new Map<Name, SyntaxNode>();
  /** The parts of the request a check was made of, by how they are read. */
  private readonly checkedParts = new Map<string, Kept>();
  /** The items of the lists being gone through, by the name each round gives one. */
  private readonly rounds = new Map<Kept, Kept>();

  /**
   * @param importedFrom - The module each name of the file was imported from, as the walk learns them.
   * @param deep - How many functions, each giving back what the next one gives, are followed.
   */
  constructor(private readonly root: SyntaxNode, private readonly importedFrom: ReadonlyMap<string, string>, private readonly deep = MOST_CALLS) {
    this.scopes = new PythonScopes(root);
    this.receivers = new PythonReceivers(this.scopes, (name) => this.givenTo(name), (name) => importedFrom.has(name));
    this.requests = new PythonRequests(this.scopes, importedFrom);
    this.said = new Said(new PythonConditions({
      of: (e) => this.of(e), textOf: (e) => this.textOf(e), declaredAtTop: (name) => this.scopes.declaredAtTop(name),
      conditionOf: (name) => { const given = this.givenTo(name); return given && CONDITIONS.has(unwrapped(given).type) ? given : undefined; },
    }));
    this.flow = new PythonFlow(this.held, {
      when: (condition, is) => this.said.when(condition, is), know: (checks) => this.know(checks),
      roundStarts: (loop) => this.roundStarts(loop), roundEnds: (loop) => this.roundEnds(loop),
    });
  }

  /** The functions that read the request a framework keeps under a name of its own (Flask's `request`): only a request runs them. */
  get onRequests(): ReadonlySet<SyntaxNode> {
    return this.requests.onRequests;
  }

  /** Whether only a request runs a function, as far as its code read so far says ({@link PythonRequests.answers}). */
  answers(fn: SyntaxNode): boolean {
    return this.requests.answers(fn);
  }

  /** A function is entered under the name the call graph knows it by: its parameters are values it was handed. */
  entered(fn: SyntaxNode, name: string): void {
    this.functions.set(fn, name);
  }

  /** What a call names, as the call graph follows it. */
  named(callee: SyntaxNode): string | undefined {
    return this.receivers.named(callee);
  }

  /** The class an expression gives an object of, or what of the file gives it, by the name the file knows it by. */
  classOf(e: SyntaxNode): string | undefined {
    return this.receivers.classOf(e);
  }

  /** The values an expression carries. */
  of(node: SyntaxNode | null | undefined): Values {
    if (!node) return NONE;
    const x = unwrapped(node);
    if (x.type === 'identifier') return this.held.of(this.scopes.nameOf(x));
    const known = this.read.get(x);
    if (known) return known;
    const values = this.asChecked(x, this.readOf(x));
    this.read.set(x, values);
    return values;
  }

  /** The values in an expression's text: not those an object it gives holds under a name. */
  inText(node: SyntaxNode | null | undefined): CarriedValue[] {
    return asText(this.of(node));
  }

  /** The values that can end the text an expression gives and write what they like after it: not those a pattern matched whole. */
  freeInText(node: SyntaxNode | null | undefined): CarriedValue[] {
    return this.inText(node).filter((v) => !v.shaped);
  }

  /** What of what it was handed a function was seen to give back. */
  givenBack(fn: SyntaxNode, name: string): Values {
    return together((this.returned.get(fn) ?? []).map((values) => values.filter((v) => v.parameter?.of === name)));
  }

  /** What a name was last given, as it is written; undefined for one the file gives nothing. */
  givenTo(name: SyntaxNode): SyntaxNode | undefined {
    const kept = this.scopes.nameOf(name);
    return this.written.get(kept) ?? (kept.scope === this.root ? this.scopes.declaredAtTop(name.text) : undefined);
  }

  /** What the objects of a class keep under a name, as a method of it reads it (`self.session`). */
  keptUnder(e: SyntaxNode): { value: SyntaxNode; type: SyntaxNode | null } | undefined {
    return this.receivers.keptUnder(e);
  }

  /** The text a name was last given, or its file keeps under it, as it is written. */
  constant(id: SyntaxNode): SyntaxNode | undefined {
    const value = this.givenTo(id);
    return value?.type === 'string' || value?.type === 'concatenated_string' ? value : undefined;
  }

  /** A text written in the file, in place or under a name. */
  private textOf(e: SyntaxNode): string | undefined {
    const x = unwrapped(e);
    return strValue(x.type === 'identifier' ? this.constant(x) : x);
  }

  // ── The walk ─────────────────────────────────────────────────────────────

  /** A node is entered, before what is in it is read. */
  enter(n: SyntaxNode): void {
    if (n.type === 'for_statement') this.bind(n.childForFieldName('left'), this.itemsOf(n.childForFieldName('right')));
    this.flow.enter(n);
  }

  /** A node is left: all that is in it has been read. */
  leave(n: SyntaxNode): void {
    if (n.type === 'assignment') this.assigned(n);
    else if (n.type === 'augmented_assignment') this.added(n);
    else if (n.type === 'as_pattern') this.kept(n);
    else if (n.type === 'return_statement') addUnder(this.returned, functionAround(n), this.of(n.namedChildren[0]));
    else if (n.type === 'expression_statement' && n.namedChildren[0]?.type === 'call') this.done(n.namedChildren[0]);
    this.flow.leave(n);
  }

  // ── What an expression carries ───────────────────────────────────────────

  private readOf(x: SyntaxNode): Values {
    const input = this.requests.read(x);
    if (input) return input;
    switch (x.type) {
      case 'attribute':
        return propertyOf(this.of(x.childForFieldName('object')), x.childForFieldName('attribute')?.text);
      case 'subscript':
        return this.ofItem(x);
      case 'conditional_expression':
        return together([this.guarded(x.namedChildren[0]), this.guarded(x.namedChildren[2])]);
      case 'boolean_operator': {
        const right = this.guarded(x.childForFieldName('right'));
        return x.childForFieldName('operator')?.type === 'or' ? together([this.of(x.childForFieldName('left')), right]) : right;
      }
      case 'binary_operator':
        return this.ofOperation(x);
      case 'string':
      case 'concatenated_string':
        return writtenInOrder(this.piecesOf(x));
      case 'call':
        return this.ofCall(x);
      case 'dictionary':
        return this.ofObject(x);
      case 'named_expression': {
        const value = this.of(x.childForFieldName('value'));
        this.bind(x.childForFieldName('name'), value);
        return value;
      }
      case 'list_splat':
        return this.of(x.namedChildren[0]);
      default:
        if (LISTS.has(x.type)) return this.ofList(x);
        return COMPREHENSIONS.has(x.type) ? this.ofComprehension(x) : NONE; // a literal, a comparison, a function
    }
  }

  /** A part of an expression, read where what guards it is known (`sort if sort in SORTS else "id"`). */
  private guarded(part: SyntaxNode | null | undefined): Values {
    return part ? this.flow.reading(part, () => this.of(part)) : NONE;
  }

  /** A part of the request that was checked where it is read, read again. */
  private asChecked(x: SyntaxNode, values: Values): Values {
    if (this.checkedParts.size === 0 || values.length === 0) return values;
    const place = placeOf(x);
    const kept = place && this.checkedParts.get(`${place.name.text}.${place.path}`);
    return kept && this.requests.isRequest(place.name) ? this.held.of(kept) : values;
  }

  /** What a name holds before the walk gives it anything. */
  private atFirst(name: Kept): Values {
    const { scope } = name;
    if (!scope) return name.sent ?? NONE;
    if (scope.type === 'function_definition') return this.ofParameter(scope, name.text);
    if (scope.type === 'lambda') return this.ofLambdaName(scope, name.text);
    const loop = COMPREHENSIONS.has(scope.type) ? this.scopes.loopOver(scope, name.text) : undefined;
    return loop ? taken(loop.childForFieldName('left')!, this.itemsOf(loop.childForFieldName('right')), name.text) ?? NONE : NONE;
  }

  /** What a function is handed as a parameter. One another function fills, a number, or a framework's own object carries nothing. */
  private ofParameter(fn: SyntaxNode, name: string): Values {
    const found = this.scopes.parameterOf(fn, name);
    const of = this.functions.get(fn);
    if (!found || found.at < 0 || of === undefined) return NONE;
    const { at, p } = found;
    const declared = (id: string): SyntaxNode | undefined => this.scopes.declaredAtTop(id);
    if (isPlain(p, declared)) return NONE;
    const pattern = patternOf(p, declared);
    return [{ parameter: { of, at }, itself: true, ...(pattern && isPlainPattern(this.textOf(pattern), true) ? { shaped: true } : { leads: true }) }];
  }

  /** What a function written in place is called with: each item of the list it is handed over with (`map(lambda c: …, columns)`). */
  private ofLambdaName(fn: SyntaxNode, name: string): Values {
    const call = fn.parent?.parent;
    if (call?.type !== 'call' || !/^(map|filter)$/.test(call.childForFieldName('function')?.text ?? '')) return NONE;
    const [first, ...lists] = positional(call);
    const at = first === fn ? fn.childForFieldName('parameters')!.namedChildren.findIndex((p) => p.text === name) : -1;
    return this.itemsOf(lists[at] ?? null);
  }

  /** `x['name']`, `x[0]`, `x[1:]`: what is read by a key is what the object holds, not the key. */
  private ofItem(x: SyntaxNode): Values {
    const values = this.of(x.childForFieldName('value'));
    const key = x.childForFieldName('subscript');
    if (key?.type === 'slice') return moved(values);
    const name = keyOf(key);
    return name === undefined ? anyOf(values) : propertyOf(values, name);
  }

  private ofOperation(x: SyntaxNode): Values {
    const left = x.childForFieldName('left')!;
    const right = x.childForFieldName('right')!;
    switch (x.childForFieldName('operator')?.type) {
      case '+': {
        const operands = operandsOf(x, '+');
        if (operands.some((o) => NUMBERS.has(o.type))) return NONE;
        if (operands.some((o) => LISTS.has(o.type))) return together(operands.map((o) => moved(this.of(o))));
        return writtenInOrder(operands.flatMap((o) => this.piecesOf(o)));
      }
      case '%':
        return writtenInOrder(this.formatted(left, right));
      case '/': // pathlib's
        return writtenInOrder([...this.piecesOf(left), '/', ...this.piecesOf(right)]);
      case '*':
        return [left, right].some((o) => o.type === 'string' || LISTS.has(o.type)) ? together([moved(this.of(left)), moved(this.of(right))]) : NONE;
      case '|':
        return together([this.of(left), this.of(right)]);
      default:
        return NONE;
    }
  }

  /** What is written into a text, piece by piece: a text's own, and the values put into it. */
  private piecesOf(node: SyntaxNode): Piece[] {
    const x = unwrapped(node);
    if (x.type === 'concatenated_string') return x.namedChildren.flatMap((c) => this.piecesOf(c));
    if (x.type !== 'string') return [{ values: this.of(x) }];
    return x.namedChildren.flatMap((c): Piece[] => {
      if (c.type === 'string_content') return [c.text];
      if (c.type !== 'interpolation') return [];
      const format = c.childForFieldName('format_specifier');
      return format && NUMBER_FORMAT.test(format.text) ? ['0'] : [{ values: this.of(c.childForFieldName('expression') ?? c.namedChildren[0]) }];
    });
  }

  /** `"… %s … %d" % (name, count)`: each conversion takes a value of the list, or the one it names; a number is no text. */
  private formatted(template: SyntaxNode, given: SyntaxNode): Piece[] {
    const text = this.textOf(template);
    const from = unwrapped(given);
    if (text === undefined) return [...this.piecesOf(template), { values: inOne(this.of(from)) }];
    const items = from.type === 'tuple' ? from.namedChildren : [from];
    let next = 0;
    return cut(text, CONVERSION, ([, name, letter]) => {
      if (letter === '%') return '%';
      const value = name !== undefined ? propertyOf(this.of(from), name) : this.of(items[next++] ?? null);
      return /[sra]/.test(letter!) ? { values: value } : '0';
    });
  }

  /** `"… {} … {name}".format(a, name=b)`. */
  private replaced(template: SyntaxNode, call: SyntaxNode): Piece[] {
    const text = this.textOf(template);
    const args = positional(call);
    const named = keywordArguments(call);
    const spread = args.filter((a) => a.type === 'dictionary_splat' || a.type === 'list_splat');
    const all = (): Values => together([...args, ...named.values()].map((a) => inOne(this.of(a.type === 'dictionary_splat' ? a.namedChildren[0] : a))));
    if (text === undefined) return [...this.piecesOf(template), { values: all() }];
    let next = 0;
    return cut(text, REPLACEMENT, ([whole, field, format]) => {
      if (field === undefined) return whole[0]!;
      const [name = ''] = field.split(/[.[]/, 1);
      const value = name === '' ? args[next++] : /^\d+$/.test(name) ? args[Number(name)] : named.get(name);
      if (format !== undefined && NUMBER_FORMAT.test(format)) return '0';
      return { values: value ? this.of(value) : spread.length > 0 ? all() : NONE };
    });
  }

  /** A list written out: each item at its position, until a list spread into it makes the positions after it unknown. */
  private ofList(x: SyntaxNode): Values {
    const spread = x.namedChildren.findIndex((e) => e.type === 'list_splat');
    return together(x.namedChildren.map((e, i) => {
      if (e.type === 'list_splat') return moved(this.of(e));
      return this.of(e).flatMap((v) => put(v, spread >= 0 && i > spread ? ANY_ITEM : String(i)));
    }));
  }

  private ofObject(x: SyntaxNode): Values {
    return together(x.namedChildren.map((p) => {
      if (p.type === 'dictionary_splat') return this.of(p.namedChildren[0]);
      if (p.type !== 'pair') return NONE;
      return this.of(p.childForFieldName('value')).flatMap((v) => put(v, strValue(p.childForFieldName('key')) ?? ANY_NAME));
    }));
  }

  /** `[f"{c} = ?" for c in fields if c in ALLOWED]`: a list of what the body makes of each item; of an object, going through it gives its names. */
  private ofComprehension(x: SyntaxNode): Values {
    const body = x.childForFieldName('body');
    if (!body) return NONE;
    return this.flow.reading(body, () => (body.type !== 'pair' ? this.of(body).flatMap((v) => put(v, ANY_ITEM))
      : together([this.of(body.childForFieldName('key')).flatMap((v) => put(v, ANY_ITEM)), this.of(body.childForFieldName('value')).flatMap((v) => put(v, ANY_NAME))])));
  }

  /** The items of what a loop runs over. */
  private itemsOf(over: SyntaxNode | null): Values {
    return propertyOf(this.of(over), ANY_ITEM);
  }

  // ── Calls ────────────────────────────────────────────────────────────────

  private ofCall(x: SyntaxNode): Values {
    const callee = unwrapped(x.childForFieldName('function')!);
    const name = lastName(callee);
    const args = positional(x);
    if (name === undefined) return this.through(callee, x);
    const method = callee.type === 'attribute' ? callee.childForFieldName('object')! : undefined;
    const bare = method === undefined || this.namesModule(method);
    if (givesNothingOf(name, bare) || (name === 'join' && this.moduleOf(callee) === 'shlex')) return NONE;
    if (method && ASKS_OF_TEXT.has(name) && this.of(method).length > 0) return NONE;
    if (MAKES_PLAIN.has(name)) return limitedAt(this.inText(args[0]).map((v) => made(v)), '', 'listed');
    if (bare) {
      if (GIVES_BACK.has(name)) return together([...args.map((a) => this.of(a)), ...[...keywordArguments(x)].map(([key, value]) => this.of(value).flatMap((v) => put(v, key)))]);
      if (REWRITES.has(name)) return this.rewritten(name, args);
      const given = this.handedThrough(name, args);
      if (given) return given;
    }
    if (method && CHECKS_SHAPE.has(name) && args.length > 0) return this.shapedAs(method, args[0]!);
    if (method && !bare && !IS_CLASS.test(name)) return this.ofMethod(method, name, x);
    return together([IS_CLASS.test(name) ? this.madeOf(callee, x) : this.through(callee, x), this.readBy(callee)]);
  }

  /** An object made with its fields named (`Filter(term=q, limit=5)`): each holds what it is given. What is handed by position goes through the class. */
  private madeOf(callee: SyntaxNode, call: SyntaxNode): Values {
    const named = [...keywordArguments(call)].flatMap(([name, value]) => this.of(value).flatMap((v) => put(v, name)));
    return together([named, this.through(callee, call, (at) => typeof at === 'number')]);
  }

  /** What was checked against a class (`Page.model_validate(body)`): an object of it, whose fields are what the class says; against anything else, what it was. */
  private shapedAs(schema: SyntaxNode, value: SyntaxNode): Values {
    return IS_CLASS.test(lastName(schema) ?? '') ? this.calledWith(this.of(value), this.named(schema) ?? '', 'self') : this.of(value);
  }

  /** Whether what a function is called on is a module the file imports (`os.path`, `json`), not a value. */
  private namesModule(e: SyntaxNode): boolean {
    let x = e;
    while (x.type === 'attribute') x = x.childForFieldName('object')!;
    return x.type === 'identifier' && x.text !== 'request' && this.importedFrom.has(x.text) && this.of(x).length === 0;
  }

  /** The module a function is called of, or was imported from. */
  private moduleOf(callee: SyntaxNode): string | undefined {
    const from = callee.type === 'attribute' ? callee.childForFieldName('object')! : callee;
    return from.type === 'identifier' ? this.importedFrom.get(from.text) : undefined;
  }

  /** Functions of the language that give the items they are handed in another shape. */
  private handedThrough(name: string, args: readonly SyntaxNode[]): Values | undefined {
    if (name === 'enumerate') return this.itemsOf(args[0] ?? null).flatMap((v) => put(v, '1')).flatMap((v) => put(v, ANY_ITEM));
    if (name === 'zip') return together(args.map((a, i) => this.itemsOf(a).flatMap((v) => put(v, String(i))).flatMap((v) => put(v, ANY_ITEM))));
    if (name === 'map') return args[0] && this.ofEach(args[0], args.slice(1)).flatMap((v) => put(v, ANY_ITEM));
    if (name === 'split') return pieces(this.inText(args[args.length > 1 && args[0]?.type === 'string' ? 1 : 0])); // shlex's, re's
    if (name === 'filter') return args[0] && this.letThrough(args[0], args[1]);
    if (name === 'getattr') return together([propertyOf(this.of(args[0]), strValue(args[1])), this.of(args[2])]);
    if (name === 'vars') return this.of(args[0]);
    if (name === 'dumps') return this.of(args[0]).map((v) => inside(v));
    if (name === 'gather') return together(args.map((e, i) => this.of(e).flatMap((v) => put(v, String(i)))));
    return undefined;
  }

  /** What a function gives of each item of the lists it is handed over with: `map(shlex.quote, names)`, `map(lambda c: f"{c} = ?", columns)`. */
  private ofEach(fn: SyntaxNode, lists: readonly SyntaxNode[]): Values {
    const x = unwrapped(fn);
    if (x.type === 'lambda') return this.of(x.childForFieldName('body'));
    const name = lastName(x);
    const items = together(lists.map((l) => this.itemsOf(l)));
    if (name === undefined || givesNothingOf(name, true)) return NONE;
    return REWRITES.has(name) || GIVES_BACK.has(name) || GIVES_TEXT.has(name) ? items : this.calledWith(items, this.named(x) ?? '', 0);
  }

  /** The items a function lets through: `filter(lambda c: c in ALLOWED, columns)`. */
  private letThrough(fn: SyntaxNode, list: SyntaxNode | undefined): Values {
    const [name] = fn.type === 'lambda' ? fn.childForFieldName('parameters')?.namedChildren ?? [] : [];
    const body = name && fn.childForFieldName('body');
    const said = body ? this.said.when(body, true).find((c) => !c.items && unwrapped(c.value).text === name.text) : undefined;
    const items = moved(this.of(list));
    return said ? limitedAt(items, ANY_ITEM, said.limit) : items;
  }

  /** `os.path.join(base, name)` is written like a text, one after the other; an address joined to another may take its place. */
  private rewritten(name: string, args: readonly SyntaxNode[]): Values {
    const parts = args[0] && unwrapped(args[0]);
    // `urlunsplit((scheme, host, path, query, ""))`: an address, part by part
    if (/^urlun(split|parse)$/.test(name) && parts && LISTS.has(parts.type) && parts.namedChildren.length > 1) {
      const [scheme, host, ...rest] = parts.namedChildren;
      return writtenInOrder([{ values: this.of(scheme), scheme: true }, '//', { values: this.of(host) }, ...rest.flatMap((p): Piece[] => ['/', { values: this.of(p) }])]);
    }
    return together(args.map((a, i) => this.inText(a).map((v) => made(v, (i === 0 || name === 'urljoin') && v.leads === true))));
  }

  /** What a method gives: what it is called on, with what it writes in; a value of it by name; its pieces. */
  private ofMethod(object: SyntaxNode, name: string, call: SyntaxNode): Values {
    const args = positional(call);
    if (name === 'format') return writtenInOrder(this.replaced(object, call));
    if (name === 'join') return this.joined(object, args[0]);
    if (GIVES_NAMED.has(name)) return this.byName(object, args, call);
    const receiver = this.of(object);
    if (GIVES_SAME.has(name) || BINDS.has(name)) return receiver;
    if (name === 'items') return pairsOf(receiver).flatMap((v) => put(v, ANY_ITEM));
    if (name === 'values') return anyOf(receiver).flatMap((v) => put(v, ANY_ITEM));
    if (name === 'keys') return propertyOf(receiver, ANY_ITEM).flatMap((v) => put(v, ANY_ITEM));
    if (TAKES_APART.has(name)) return pieces(asText(receiver));
    if (name === 'replace') return together([asText(receiver).map((v) => made(v)), ...args.slice(1).map((a) => this.inText(a).map((v) => made(v, false)))]);
    if (GIVES_TEXT.has(name) && receiver.length > 0) return asText(receiver).map((v) => made(v));
    const callee = call.childForFieldName('function')!;
    return together([this.calledWith(receiver, this.named(callee) ?? '', 'self'), this.through(callee, call), this.readBy(callee)]);
  }

  /** `" ".join([program, *arguments])`: the items one after the other. Of a list made elsewhere, only an item known to be the first starts the text. */
  private joined(separator: SyntaxNode, list: SyntaxNode | undefined): Values {
    const x = list && unwrapped(list);
    if (x && LISTS.has(x.type) && x.namedChildren.every((c) => c.type !== 'list_splat')) return writtenInOrder(x.namedChildren.flatMap((c, i) => [...(i > 0 ? this.piecesOf(separator) : []), ...this.piecesOf(c)]));
    const starts = (v: CarriedValue): boolean => v.leads === true && v.under?.split('.', 1)[0] === '0';
    return together([this.inText(separator).map((v) => made(v, false)), this.of(x).flatMap((v) => inOne([v]).map((item) => made(item, starts(v))))]);
  }

  /** `body.get("sort", "name")`: what the object holds under the name, or the default. A row asked for by its key (`session.get(Order, id)`) is what was kept, and `type=int` makes a number of it. */
  private byName(object: SyntaxNode, args: readonly SyntaxNode[], call: SyntaxNode): Values {
    const named = keywordArguments(call);
    const type = named.get('type') ?? args[2];
    if ((args[0] && IS_CLASS.test(lastName(args[0]) ?? '')) || (type && ANSWERS.has(lastName(type) ?? ''))) return NONE;
    const key = strValue(args[0]);
    const values = this.of(object);
    return together([key === undefined ? anyOf(values) : propertyOf(values, key), this.of(args[1] ?? named.get('default'))]);
  }

  /** What a call gives back, for all that is known here: each value it was handed, through it. */
  private through(callee: SyntaxNode, call: SyntaxNode, which: (at: ArgumentPlace) => boolean = () => true): Values {
    const to = this.named(callee) ?? '';
    return together(argumentsOf(call).filter(({ at }) => which(at)).map(({ at, value }) => this.calledWith(this.of(value), to, at)));
  }

  /** What a function gives back of values handed to it at a place; `self` is what it is called on. */
  private calledWith(values: Values, to: string, at: ArgumentPlace): CarriedValue[] {
    return values.flatMap((v): CarriedValue[] => {
      const { under: property, except: _except, ...rest } = v;
      if ((v.through?.length ?? 0) >= MOST_CALLS) return v.parameter ? [] : [made(rest)];
      return [{ ...rest, itself: true, through: [...(v.through ?? []), { to, at, ...(property !== undefined ? { property } : {}) }] }];
    });
  }

  /** A second reading of the file, of what its functions read of the request themselves: asked before the walk has come to them, it must leave nothing behind here. It follows one call less, so what it says does not depend on who asked first. */
  private ahead: PythonCarried | undefined;

  /** The request input a function of the file reads itself and gives back (`def term(): return request.args.get("q")`, `self.term()`). */
  private readBy(callee: SyntaxNode): Values {
    const fn = this.deep > 0 ? this.scopes.functionCalled(callee) : undefined;
    if (!fn) return NONE;
    this.ahead ??= new PythonCarried(this.root, this.importedFrom, this.deep - 1);
    const input = this.ahead.inputGivenBy(fn);
    if (input.length > 0 && this.ahead.answers(fn)) this.requests.asked(callee);
    return input;
  }

  private inputGivenBy(fn: SyntaxNode): Values {
    let values = this.read.get(fn);
    if (!values) {
      this.read.set(fn, NONE); // one that gives back what it gives itself says nothing more
      this.walk(fn.childForFieldName('body'));
      this.read.set(fn, values = together((this.returned.get(fn) ?? []).map((l) => l.filter((v) => !v.parameter))));
    }
    return values;
  }

  private walk(n: SyntaxNode | null): void {
    if (!n || n.type === 'function_definition' || n.type === 'class_definition') return;
    this.enter(n);
    for (const c of n.namedChildren) this.walk(c);
    this.leave(n);
  }

  // ── What a name holds from here on ───────────────────────────────────────

  private assigned(n: SyntaxNode): void {
    const right = n.childForFieldName('right');
    const left = n.childForFieldName('left');
    if (!right || !left) return;
    this.requests.named(left, right);
    // `a = b = value`
    const value = right.type === 'assignment' ? lastRight(right) : right;
    this.bind(left, this.of(value));
    if (left.type === 'identifier' && value) this.wrote(left, value);
  }

  private wrote(id: SyntaxNode, value: SyntaxNode): void {
    this.written.set(this.scopes.nameIn(this.scopes.giving(id), id.text), value);
  }

  /** `query += f" AND name = '{name}'"`: what is given is added to what the name held. */
  private added(n: SyntaxNode): void {
    const left = n.childForFieldName('left');
    const right = n.childForFieldName('right');
    if (left?.type !== 'identifier' || !right) return;
    const isList = LISTS.has(unwrapped(right).type);
    const values = isList ? moved(this.of(right)) : this.of(right).map((v) => (v.under === undefined ? made(v, false) : v));
    if (values.length > 0) this.gives(left, together([this.of(left), values]));
  }

  /** `with open(path) as file`: the name holds what the call gives. */
  private kept(n: SyntaxNode): void {
    const target = n.childForFieldName('alias')?.namedChildren[0];
    const value = n.namedChildren[0];
    if (!target || !value || n.parent?.type !== 'with_item') return;
    this.requests.named(target, value);
    this.bind(target, this.of(value));
    if (target.type === 'identifier') this.wrote(target, value);
  }

  /** A name of the function, or the file, code stands in holds these values from here on. */
  private gives(id: SyntaxNode, values: Values): void {
    this.givesName(id, id.text, values);
  }

  private givesName(at: SyntaxNode, text: string, values: Values): void {
    const name = this.scopes.nameIn(this.scopes.giving(at), text);
    name.given = true;
    this.held.give(name, values);
  }

  /** What is given to a target is what each name of it holds. */
  private bind(target: SyntaxNode | null | undefined, values: Values): void {
    if (!target) return;
    if (target.type === 'attribute' || target.type === 'subscript') return this.putAt(target, values);
    for (const name of namesOf(target)) this.givesName(target, name, taken(target, values, name) ?? NONE);
  }

  /** `filters["name"] = value`, `self.url = url`: the object holds it at that path, in place of what it held there. */
  private putAt(target: SyntaxNode, values: Values): void {
    const names: string[] = [];
    let at = target;
    while (at.type === 'attribute' || at.type === 'subscript') {
      const key = at.childForFieldName('subscript');
      names.unshift(at.type === 'attribute' ? at.childForFieldName('attribute')?.text ?? ANY_ITEM : strValue(key) ?? (key?.type === 'integer' ? ANY_ITEM : ANY_NAME));
      at = unwrapped(at.childForFieldName(at.type === 'attribute' ? 'object' : 'value')!);
    }
    if (at.type !== 'identifier') return;
    const held = this.of(at);
    if (held.length === 0 && values.length === 0) return;
    const given = names.reduceRight<Values>((all, name) => all.flatMap((v) => put(v, name)), values);
    this.gives(at, together([names.includes(ANY_ITEM) || names.includes(ANY_NAME) ? held : without(held, [names.join('.')]), given]));
  }

  /** A call made for what it does: `clauses.append(clause)`, `filters.update(body)` put what they are handed into what they are called on; `assert_known(sort in SORTS)` comes back only when that holds. */
  private done(call: SyntaxNode): void {
    const callee = unwrapped(call.childForFieldName('function')!);
    const method = lastName(callee) ?? '';
    const args = positional(call);
    if (ASSERTS.test(callee.text)) for (const a of args) this.know(this.said.when(a, true));
    const object = callee.type === 'attribute' ? unwrapped(callee.childForFieldName('object')!) : undefined;
    if (object?.type !== 'identifier' || !PUTS_IN.has(method)) return;
    const values = method === 'extend' || method === 'update' ? together([...args.map((a) => moved(this.of(a))), ...[...keywordArguments(call)].map(([key, value]) => this.of(value).flatMap((v) => put(v, key)))])
      : together(args.slice(method === 'insert' ? 1 : 0).map((a) => this.of(a).flatMap((v) => put(v, ANY_ITEM))));
    if (values.length > 0) this.gives(object, together([this.of(object), values]));
  }

  // ── What is checked ──────────────────────────────────────────────────────

  /** What checks say of what names hold is known from here on. */
  private know(checks: ReadonlyArray<Check<SyntaxNode>>): void {
    for (const { value, limit, items } of checks) {
      const place = placeOf(value, items);
      if (!place) continue;
      const name = this.scopes.nameOf(place.name);
      if (place.path !== '' && this.requests.isRequest(place.name)) this.limitPart(value, place.name.text, place.path, limit);
      else this.limit(name, place.path, limit);
      const round = place.path === '' ? this.rounds.get(name) : undefined;
      if (round) this.limit(round, '', limit);
    }
  }

  private limit(name: Kept, path: string, limit: Limit): void {
    const values = this.held.of(name);
    if (values.length > 0) this.held.give(name, limitedAt(values, path, limit));
  }

  /** `if request.args["sort"] not in SORTS: abort(400)`: what is known of a part of the request wherever it is read the same way. */
  private limitPart(value: SyntaxNode, request: string, path: string, limit: Limit): void {
    const ofItems = path.endsWith(`.${ANY_ITEM}`);
    const part = ofItems ? path.slice(0, -ANY_ITEM.length - 1) : path;
    const key = `${request}.${part}`;
    let kept = this.checkedParts.get(key);
    if (!kept) this.checkedParts.set(key, kept = { text: key, sent: this.of(value) });
    this.held.give(kept, limitedAt(this.held.of(kept), ofItems ? ANY_ITEM : '', limit));
  }

  /** `for column in columns:` starts a round: what is found of each item by its end is known of all of them after the loop. */
  private roundStarts(loop: SyntaxNode): void {
    const item = loop.childForFieldName('left');
    if (loop.type !== 'for_statement' || item?.type !== 'identifier') return;
    const name = this.scopes.nameIn(this.scopes.giving(loop), item.text);
    const round: Kept = { text: `an item ${item.text} is given`, sent: SENT };
    this.rounds.set(name, round);
    this.held.give(round, SENT);
  }

  private roundEnds(loop: SyntaxNode): (() => void) | undefined {
    const item = loop.childForFieldName('left');
    const list = loop.childForFieldName('right');
    const name = loop.type === 'for_statement' && item?.type === 'identifier' ? this.scopes.nameIn(this.scopes.giving(loop), item.text) : undefined;
    const round = name && this.rounds.get(name);
    if (!name || !round || !list) return undefined;
    this.rounds.delete(name);
    const found = this.held.of(round);
    if (found.some((v) => !v.shaped)) return undefined;
    return () => this.know([{ value: list, limit: found.some(isFree) ? 'shaped' : 'listed', items: true }]);
  }
}

/** Whether a function gives nothing of what it is handed: it answers, escapes it, or finds what is kept under it. */
const givesNothingOf = (name: string, bare: boolean): boolean => ESCAPES.test(name) || LOOKS_UP.test(name) || (bare ? ANSWERS.has(name) : ASKS.has(name) || ANSWERS.has(name));

/** What reading an object or a list by a key nobody knows gives: any of what it holds. */
const anyOf = (values: Values): CarriedValue[] => values.flatMap((v) => [...propertyOf([v], v.under === undefined ? undefined : isItem(v.under.split('.', 1)[0]!) ? ANY_ITEM : ANY_NAME)]);

/** The names and the values of an object, in pairs: `for column, value in body.items()`. */
const pairsOf = (values: Values): CarriedValue[] => [...propertyOf(values, ANY_ITEM).flatMap((v) => put(v, '0')), ...anyOf(values).flatMap((v) => put(v, '1'))];

/** The pieces of a text, in a list: what the text starts with is in the first; what is written further on is somewhere after it. */
const pieces = (values: Values): CarriedValue[] => values.flatMap((v) => [...(v.leads ? put(made(v), '0') : []), ...put(made(v), ANY_ITEM)]);

/** Every value of a list or an object as one text's: what is written of it, wherever it is in it. */
const inOne = (values: Values): CarriedValue[] => values.flatMap((v) => (v.under !== undefined ? [inside(v)] : v.itself && !v.through ? [...propertyOf([v], ANY_ITEM)] : [v]));

/** The value at the end of `a = b = value`. */
function lastRight(n: SyntaxNode): SyntaxNode | null {
  let at: SyntaxNode | null = n;
  while (at?.type === 'assignment') at = at.childForFieldName('right');
  return at;
}

/** What a name of a target is given of the value: the item at its position, or, past a `*rest`, one at no known place. */
function taken(target: SyntaxNode, values: Values, name: string): Values | undefined {
  if (target.type === 'identifier') return target.text === name ? values : undefined;
  const spread = target.namedChildren.findIndex((c) => c.type === 'list_splat_pattern');
  for (const [i, child] of target.namedChildren.entries()) {
    if (!namesOf(child).includes(name)) continue;
    if (child.type === 'list_splat_pattern') return moved(values);
    return taken(child, propertyOf(values, spread >= 0 && i > spread ? ANY_ITEM : String(i)), name);
  }
  return undefined;
}

/** A text cut where a pattern matches, each match put in its place. */
function cut(text: string, pattern: RegExp, put: (match: RegExpMatchArray) => Piece): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    pieces.push(text.slice(at, match.index), put(match));
    at = match.index + match[0].length;
  }
  return [...pieces, text.slice(at)];
}
