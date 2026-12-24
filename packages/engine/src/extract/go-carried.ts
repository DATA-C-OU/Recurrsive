/**
 * What a Go expression carries: request input read in the file, and what the
 * function it stands in was handed. The Go reading of ./ts-carried.ts and
 * ./python-carried.ts, over the same operations (./carried-values.ts): a name
 * is what the function last gave it (./held.ts), a text carries what is
 * written into it (`+`, `fmt.Sprintf`, `strings.Join`, a `strings.Builder`),
 * and a number, a flag or a value looked up in a table by a key carries
 * nothing. What a call gives back is said to have come through that call, for
 * the rules to ask the function it reaches.
 *
 * A call in Go says more than one value: it gives several, it fills what it
 * is handed the address of (`decode(r, &order)`), and by an error or a flag
 * it says whether what it was handed will do (`if err := validName(name);
 * err != nil`). Each is a place of what it gives: `0`, `&1` and `?0`.
 */

import { ANY_ITEM, ANY_NAME, addUnder, appendAll } from '@recurrsive/core';
import type { ArgumentPlace, CarriedValue, SymbolFact } from '@recurrsive/core';
import { LOOKS_UP, MOST_CALLS, NONE, anyOf, asText, changedAt, cut, distinctValues, inOne, inside, isFree, limitedAt, made, moved, pieces, propertyOf, put, together, without, writtenInOrder } from './carried-values.js';
import type { Piece } from './carried-values.js';
import { Said } from './conditions.js';
import type { Check } from './conditions.js';
import { GoConditions } from './go-conditions.js';
import { GoFlow } from './go-flow.js';
import { isDatabase } from './go-database.js';
import { GoInput, SENT, isAddress, isPlainParameter, isPlainType, keyOf } from './go-input.js';
import type { GoNames } from './go-names.js';
import { BUILT_IN, STANDARD } from './go-scopes.js';
import type { Given, GoScopes, Variable } from './go-scopes.js';
import { argumentsOf, calleeOf, functionAround, isFunction, lastName, listedIn, literalElement, operandOf, parametersOf, pointedAt, resultsOf, stringValue, unwrapped } from './go-syntax.js';
import { Held } from './held.js';
import type { SyntaxNode } from './syntax-tree.js';

type Values = readonly CarriedValue[];

/** What is held besides variables: a part of the request that was checked where it is read, and a round of a loop over a list's items. */
interface Part { sent: Values }

/** Packages' functions that give the text they are handed, written another way. */
const SAME_TEXT = /^(strings|bytes)\.(To(Lower|Upper|Title|ValidUTF8)|Title|Trim(Space|Left|Right|Prefix|Suffix|Func|LeftFunc|RightFunc)?|Clone|Repeat)$|^golang\.org\/x\/text\/.*\.String$/;
/** What reads from what it is handed first, a text or a stream, and gives the same. */
const READS_FROM = /^(strings\.NewReader|bytes\.New(Reader|Buffer|BufferString)|bufio\.New(Reader|ReaderSize|Scanner)|io\.(NopCloser|TeeReader|LimitReader)|encoding\/(json|xml|gob)\.NewDecoder|encoding\/csv\.NewReader|.*\byaml(\.v\d)?\.NewDecoder|slices\.(Clone|Compact|Sorted|Values)|maps\.(Clone|Values|Keys))$/;
/** What gives what it is handed first, whole, as the first of its values. */
const GIVES_FIRST = /^(io(\/ioutil)?\.ReadAll|net\/url\.(ParseQuery|QueryUnescape|PathUnescape)|strconv\.Unquote)$/;
/** Functions that write a path or an address of the parts they are handed. */
const JOINS_PATH = /^path(\/filepath)?\.Join$/;
/** Functions named for writing a value so that it cannot end where it stands, or for making a fingerprint of it. */
const ESCAPES = /^(Must)?(Escape|Quote|Sanitize|Encode|Hash|Hex|Sum|Sign|Encrypt)|(Escape[ds]?|Quoted|Sanitized?|Identifier|Literal|Hash|EncodeToString)$/;
/** Methods of the standard library's own that give the text, or the bytes, of what they are called on. */
const GIVES_TEXT: ReadonlySet<string> = new Set(['String', 'Bytes', 'Text', 'Clone', 'EscapedPath', 'RequestURI']);
/** What writes a text into what it is called on, or is handed first. */
const WRITES = /^Write(String|Byte|Rune)?$/;
const WRITES_FIRST = /^(fmt\.Fprint(f|ln)?|io\.WriteString)$/;
/** Methods of a list of names and values that put one in. */
const PUTS_IN = /^(Set|Add)$/;
/** The verbs of a format: flags, an index, a width, a precision, and the letter. */
const VERB = /%[-+# 0]*(?:\[(\d+)\])?(\*|\d+)?(?:\.(\*|\d+)?)?([a-zA-Z%])/g;
/** What a pattern takes out when it is all but plain characters: `[^a-zA-Z0-9_]+`. */
const ALL_BUT_PLAIN = /^\[\^(\\w|\\d|[\w-])+\][+*]?$/;

/** A text put together of others, under one name after another, is read through this many, and to this length: nobody writes a query that long by hand. */
const MOST_PARTS = 200;
const MOST_TEXT = 100_000;

/** The place, among what a function gives, of what it fills at a parameter; and of what it finds of one when it says yes. */
const filledAt = (at: number): string => `&${at}`;
const foundAt = (at: ArgumentPlace): string => `?${at}`;

/** What a function was seen to give: at each place, what each way out of it gives there. */
type Gives = Map<string, Values[]>;

export class GoCarried {
  readonly input: GoInput;
  private readonly conditions: GoConditions;
  private readonly said: Said<SyntaxNode>;
  private readonly held = new Held<Variable | Part>((name) => this.atFirst(name), (name) => typeof name === 'string');
  private readonly flow: GoFlow;
  private readonly read = new Map<SyntaxNode, Values>();
  /** The texts written in the file, by the expression that gives one: undefined for one that gives none. */
  private readonly texts = new Map<SyntaxNode, string | undefined>();
  private readonly gives = new Map<SyntaxNode, Gives>();
  /** The variables a call, or an assignment through a pointer, wrote into. */
  private readonly filled = new Set<Variable>();
  /** The parts of the request a check was made of, by how they are read. */
  private readonly checkedParts = new Map<string, Part>();
  /** The items of the lists being gone through, by the variable each round gives one. */
  private readonly rounds = new Map<Variable, Part>();

  constructor(private readonly scopes: GoScopes, private readonly names: GoNames) {
    this.input = new GoInput(scopes);
    this.conditions = new GoConditions({ of: (e) => this.of(e), textOf: (e) => this.textOf(e), named: (callee) => names.named(callee) }, scopes);
    this.said = new Said(this.conditions);
    this.flow = new GoFlow(this.held, {
      when: (condition, is) => this.said.when(condition, is), know: (checks) => this.know(checks),
      roundStarts: (loop) => this.roundStarts(loop), roundEnds: (loop) => this.roundEnds(loop),
    });
  }

  /** The values an expression carries. */
  of(node: SyntaxNode | null | undefined): Values {
    if (!node) return NONE;
    const x = unwrapped(node);
    if (x.type === 'identifier') return this.ofName(x);
    const known = this.read.get(x);
    if (known) return known;
    const values = this.asChecked(x, this.typed(x, this.readOf(x)));
    this.read.set(x, values);
    return values;
  }

  /** The values in an expression's text: not those an object it gives holds under a name, nor the request itself, which nobody writes. */
  inText(node: SyntaxNode | null | undefined): CarriedValue[] {
    return asText(this.of(node)).filter((v) => !v.request || v.through !== undefined);
  }

  /** The values that can end the text an expression gives and write what they like after it: not those a pattern matched whole. */
  freeInText(node: SyntaxNode | null | undefined): CarriedValue[] {
    return this.inText(node).filter((v) => !v.shaped);
  }

  /** A text written in the file, in place, put together of others, or kept under a name that is given no other. */
  textOf(e: SyntaxNode, deep = MOST_PARTS): string | undefined {
    const x = unwrapped(e);
    const known = this.texts.get(x);
    if (known !== undefined || this.texts.has(x) || deep === 0) return known;
    const text = this.writtenText(x, deep);
    this.texts.set(x, text);
    return text;
  }

  private writtenText(x: SyntaxNode, deep: number): string | undefined {
    const [written, ...others] = this.scopes.origins(x);
    if (!written || others.length > 0) return undefined;
    if (written.type !== 'binary_expression' || written.childForFieldName('operator')?.type !== '+') return stringValue(written);
    const [left, right] = [this.textOf(written.childForFieldName('left')!, deep - 1), this.textOf(written.childForFieldName('right')!, deep - 1)];
    return left === undefined || right === undefined || left.length + right.length > MOST_TEXT ? undefined : left + right;
  }

  // ── The walk ─────────────────────────────────────────────────────────────

  /** A node is entered, before what is in it is read. */
  enter(n: SyntaxNode): void {
    this.flow.enter(n);
  }

  /** A node is left: all that is in it has been read. */
  leave(n: SyntaxNode): void {
    if (n.type === 'short_var_declaration' || n.type === 'assignment_statement') this.assigned(listedIn(n.childForFieldName('left')), n);
    else if (n.type === 'var_spec') this.assigned(n.childrenForFieldName('name').filter((c) => c.type !== ','), n);
    else if (n.type === 'range_clause') this.goneThrough(n);
    else if (n.type === 'call_expression') this.done(n);
    else if (n.type === 'return_statement') this.returned(n);
    else if (isFunction(n)) this.fills(n);
    this.flow.leave(n);
  }

  // ── What an expression carries ───────────────────────────────────────────

  private ofName(x: SyntaxNode): Values {
    if (this.scopes.packageOf(x) !== undefined) return NONE;
    const values = this.held.of(this.scopes.variable(x));
    return values.length > 0 ? this.typed(x, values) : this.input.isRequest(x) ? this.input.read(x) ?? NONE : NONE;
  }

  /** A number, a flag or an error is no text, whatever it was made of. */
  private typed(x: SyntaxNode, values: Values): Values {
    return values.length > 0 && isPlainType(this.scopes.typeOf(x)) ? NONE : values;
  }

  private readOf(x: SyntaxNode): Values {
    const input = this.input.read(x);
    if (input) return input;
    switch (x.type) {
      case 'selector_expression': {
        const operand = operandOf(x)!;
        return this.scopes.packageOf(operand) !== undefined || this.input.isRequest(operand) ? NONE : propertyOf(this.of(operand), lastName(x));
      }
      case 'index_expression': {
        // What is read by a key is what the object holds, not the key
        const values = this.of(x.childForFieldName('operand'));
        const index = x.childForFieldName('index');
        const key = keyOf(index) ?? (index ? this.textOf(index) : undefined);
        return key === undefined ? anyOf(values) : propertyOf(values, key);
      }
      case 'slice_expression': {
        const starts = keyOf(x.childForFieldName('start')) ?? (x.childForFieldName('start') ? '?' : '0');
        return moved(this.of(x.childForFieldName('operand'))).map((v) => (v.under === undefined && starts !== '0' ? made(v, false) : v));
      }
      case 'binary_expression':
        return x.childForFieldName('operator')?.type === '+' ? writtenInOrder(this.piecesOf(x)) : NONE;
      case 'unary_expression':
        return /^(&|\*|<-)$/.test(x.childForFieldName('operator')?.type ?? '') ? this.of(x.childForFieldName('operand')) : NONE;
      case 'type_assertion_expression':
      case 'type_conversion_expression':
        return this.of(x.childForFieldName('operand'));
      case 'composite_literal':
        return this.ofLiteral(x.childForFieldName('body'));
      case 'literal_value':
        return this.ofLiteral(x);
      case 'call_expression':
        return this.ofCall(x);
      default:
        return NONE; // a text or a number written out, a function
    }
  }

  /** What a struct, a list or a map written out holds, at each name or position. */
  private ofLiteral(body: SyntaxNode | null): Values {
    return together(listedIn(body).map((element, i) => {
      if (element.type !== 'keyed_element') return this.of(literalElement(element)).flatMap((v) => put(v, String(i)));
      const key = literalElement(element.childForFieldName('key')!);
      // A field's name, or a key: `Name: n`, `"name": n`, `sortKey: n`
      const name = keyOf(key) ?? (key.type === 'identifier' && !this.scopes.givenTo(key) ? this.textOf(key) ?? key.text : undefined);
      return this.of(literalElement(element.childForFieldName('value')!)).flatMap((v) => put(v, name ?? ANY_NAME));
    }));
  }

  /** A part of the request that was checked where it is read, read again. */
  private asChecked(x: SyntaxNode, values: Values): Values {
    const part = this.checkedParts.size > 0 && values.length > 0 ? this.checkedParts.get(x.text) : undefined;
    return part ? this.held.of(part) : values;
  }

  /** What a variable holds before the walk gives it anything: what its function is handed, for a parameter. */
  private atFirst(name: Variable | Part): Values {
    if (typeof name === 'string') return NONE;
    if ('sent' in name) return name.sent;
    const [given] = name as readonly Given[];
    const p = given?.parameter;
    if (!p || p.at === undefined || !given.type || isPlainParameter(given.type, this.scopes) || this.input.isRequest(given.name)) return NONE;
    return [{ parameter: { of: this.names.ofFunction(p.fn), at: p.at }, itself: true, leads: true }];
  }

  // ── Texts ────────────────────────────────────────────────────────────────

  /** What is written into a text, piece by piece: a text's own, and the values put into it. */
  private piecesOf(node: SyntaxNode): Piece[] {
    const x = unwrapped(node);
    if (x.type === 'binary_expression' && x.childForFieldName('operator')?.type === '+') return [...this.piecesOf(x.childForFieldName('left')!), ...this.piecesOf(x.childForFieldName('right')!)];
    const written = x.type === 'identifier' || stringValue(x) !== undefined ? this.textOf(x) : undefined;
    return [written ?? { values: this.of(x) }];
  }

  /** `fmt.Sprintf("… %s … %d", name, count)`: each verb takes the next value, or the one it numbers; a number is no text. */
  private formatted(template: SyntaxNode | undefined, args: readonly SyntaxNode[]): Values {
    if (!template) return NONE;
    const text = this.textOf(template);
    if (text === undefined) return writtenInOrder([...this.piecesOf(template), { values: together(args.map((a) => inOne(this.of(a)))) }]);
    let next = 0;
    return writtenInOrder(cut(text, VERB, ([, numbered, width, precision, letter]) => {
      if (letter === '%') return '%';
      next += (width === '*' ? 1 : 0) + (precision === '*' ? 1 : 0);
      if (numbered !== undefined) next = Number(numbered) - 1;
      const value = args[next++];
      return /[svq]/.test(letter!) ? { values: this.of(value).map((v) => (v.under === undefined ? v : inside(v))) } : '0';
    }));
  }

  /** `strings.Join([]string{program, path}, " ")`: the items one after the other. Of a list made elsewhere, only an item known to be the first starts the text. */
  private joined(list: SyntaxNode | undefined, separator: SyntaxNode | undefined): Values {
    const x = list && unwrapped(list);
    if (x?.type === 'composite_literal') return writtenInOrder(listedIn(x.childForFieldName('body')).flatMap((e, i) => [...(i > 0 && separator ? this.piecesOf(separator) : []), ...this.piecesOf(literalElement(e))]));
    const starts = (v: CarriedValue): boolean => v.leads === true && v.under?.split('.', 1)[0] === '0';
    return together([this.inText(separator).map((v) => made(v, false)), this.of(x).flatMap((v) => inOne([v]).map((item) => made(item, starts(v))))]);
  }

  // ── Calls ────────────────────────────────────────────────────────────────

  private ofCall(x: SyntaxNode): Values {
    const callee = calleeOf(x);
    const args = argumentsOf(x);
    const by = this.scopes.packageFunction(callee);
    if (by !== undefined) return this.ofPackage(by, callee, args);
    const operand = operandOf(callee);
    if (operand) return this.ofMethod(operand, callee, args);
    if (callee.type === 'identifier' && !this.scopes.givenTo(callee)) {
      const declared = this.scopes.top.get(callee.text);
      // A type written like a function: `SortKey(name)`, `string(body)`
      if (/^type_(spec|alias)$/.test(declared?.type ?? '') || (!declared && callee.text === 'string')) return this.of(args[0]);
      if (!declared && BUILT_IN.has(callee.text)) return this.ofBuiltIn(callee.text, x, args);
    }
    return this.through(callee, args);
  }

  private ofBuiltIn(name: string, call: SyntaxNode, args: readonly SyntaxNode[]): Values {
    if (name === 'min' || name === 'max') return together(args.map((a) => this.of(a)));
    if (name !== 'append') return NONE; // a length, a list of nothing yet
    const written = listedIn(call.childForFieldName('arguments'));
    return together([moved(this.of(args[0])), ...args.slice(1).map((a, i) => (written[i + 1]?.type === 'variadic_argument' ? moved(this.of(a)) : this.of(a).flatMap((v) => put(v, ANY_ITEM))))]);
  }

  /** What a package's function gives. Of the standard library's, those that give any of what they are handed are known here, and no other does. */
  private ofPackage(by: string, callee: SyntaxNode, args: readonly SyntaxNode[]): Values {
    const [first, second] = args;
    if (SAME_TEXT.test(by) || READS_FROM.test(by)) return this.of(first);
    if (GIVES_FIRST.test(by)) return this.of(first).flatMap((v) => put(v, '0'));
    if (JOINS_PATH.test(by)) return writtenInOrder(args.flatMap((a, i) => [...(i > 0 ? ['/'] : []), ...this.piecesOf(a)]));
    switch (by) {
      case 'fmt.Sprintf':
        return this.formatted(first, args.slice(1));
      case 'fmt.Sprint':
      case 'fmt.Sprintln':
        return writtenInOrder(args.flatMap((a) => this.piecesOf(a)));
      case 'strings.Join':
      case 'bytes.Join':
        return this.joined(first, second);
      case 'strings.Split': case 'strings.SplitN': case 'strings.SplitAfter': case 'strings.Fields': case 'strings.FieldsFunc': case 'strings.SplitSeq': case 'strings.FieldsSeq':
        return pieces(this.inText(first));
      case 'strings.Cut': case 'strings.CutPrefix': case 'strings.CutSuffix':
        return this.inText(first).flatMap((v) => [...put(made(v), '0'), ...put(made(v, false), '1')]);
      case 'strings.Replace': case 'strings.ReplaceAll':
        return together([this.inText(first).map((v) => made(v)), this.inText(args[2]).map((v) => made(v, false))]);
      case 'strings.Map':
        return this.inText(second).map((v) => made(v));
      case 'net/http.MaxBytesReader':
        return this.of(second);
      case 'net/url.Parse': case 'net/url.ParseRequestURI':
        return this.of(first).flatMap((v) => put(made(v), '0'));
      case 'net/url.JoinPath':
        return writtenInOrder(args.flatMap((a, i) => [...(i > 0 ? ['/'] : []), ...this.piecesOf(a)])).flatMap((v) => put(v, '0'));
      case 'encoding/json.Marshal': case 'encoding/json.MarshalIndent':
        return this.of(first).flatMap((v) => put(inside(v), '0'));
      case 'path.Clean': case 'path.Base': case 'path.Dir': case 'path/filepath.Clean': case 'path/filepath.Base': case 'path/filepath.Dir': case 'path/filepath.FromSlash': case 'path/filepath.ToSlash':
        return this.inText(first).map((v) => made(v));
      case 'cmp.Or':
        return together(args.map((a) => this.of(a)));
      default:
        return isStandard(by) ? NONE : this.through(callee, args);
    }
  }

  /** What a method gives. One of the project's own is asked what it gives of what it is handed; of what it is called on, nobody here can say. */
  private ofMethod(operand: SyntaxNode, callee: SyntaxNode, args: readonly SyntaxNode[]): Values {
    const type = this.scopes.typeOf(operand);
    const name = lastName(callee) ?? '';
    const [first] = args;
    if (this.input.isRequest(operand) || isPlainType(type)) return NONE;
    // What a database gives back is what was kept in it
    if (isDatabase(type)) return name === 'Rebind' ? this.of(first) : NONE;
    if (type === undefined || /\//.test(type) || isStandard(type)) {
      const receiver = this.of(operand);
      if (GIVES_TEXT.has(name) && receiver.length > 0) return writtenOut(receiver);
      if (name === 'Get' && receiver.length > 0) { const key = first && this.textOf(first); return key === undefined ? anyOf(receiver) : propertyOf(receiver, key); }
      if ((name === 'Query' || name === 'Hostname') && receiver.length > 0) return propertyOf(receiver, name === 'Query' ? 'query' : 'Host');
      if (name === 'DecodeString' && args.length === 1) return this.of(first).flatMap((v) => put(made(v), '0'));
      if (/^ReplaceAll(Literal)?(String)?$/.test(name)) return this.takenOut(operand, args);
      if (name === 'Replace' && args.length === 1) return this.inText(first).map((v) => made(v)); // a strings.Replacer's
      // `base.ResolveReference(&url.URL{Path: path})`: what is handed takes the place of what the address had, part by part
      if (type === 'net/url.URL' && name === 'ResolveReference') return together([receiver, this.of(first)]);
      if (type === 'net/url.URL' && name === 'JoinPath') return together([receiver, args.flatMap((a) => this.inText(a).flatMap((v) => put(made(v, false), 'Path')))]);
      // As of the library's functions, no other is known to give what it is handed
      if (type !== undefined && isStandard(type)) return NONE;
    }
    // `in.GetName()`: what a message of a protocol, or any object that keeps its names to itself, gives of itself
    const kept = args.length === 0 && /^Get[A-Z]/.test(name) ? this.of(operand) : NONE;
    return kept.length > 0 ? propertyOf(kept, name.slice(3)) : this.through(callee, args);
  }

  /** `NOT_PLAIN.ReplaceAllString(name, "_")`: what is left when all but plain characters are taken out cannot end the text it is written into. */
  private takenOut(pattern: SyntaxNode, [text, by]: readonly SyntaxNode[]): Values {
    const values = this.inText(text).map((v) => made(v));
    const put = by && this.textOf(by);
    return ALL_BUT_PLAIN.test(this.conditions.patternOf(pattern) ?? '') && put !== undefined && /^[\w-]*$/.test(put) ? limitedAt(values, '', 'shaped') : together([values, this.inText(by).map((v) => made(v, false))]);
  }

  /** What a call gives back, for all that is known here: each value it was handed, through it. */
  private through(callee: SyntaxNode, args: readonly SyntaxNode[]): Values {
    const name = lastName(callee) ?? '';
    const to = this.names.named(callee);
    if (to === undefined || ESCAPES.test(name) || LOOKS_UP.test(name.charAt(0).toLowerCase() + name.slice(1))) return NONE;
    return together(args.map((a, at) => calledWith(this.of(a), to, at)));
  }

  // ── What a name holds from here on ───────────────────────────────────────

  private assigned(targets: readonly SyntaxNode[], statement: SyntaxNode): void {
    const values = listedIn(statement.childForFieldName(statement.type === 'var_spec' ? 'value' : 'right')).map(literalElement);
    if (values.length === 0) return;
    const [only] = values;
    if (statement.type === 'assignment_statement' && statement.childForFieldName('operator')?.type !== '=') {
      // `query += " and name = '" + name + "'"`: what is given is added to what the name held
      const added = this.inText(only).map((v) => made(v, false));
      if (added.length > 0) this.bind(targets[0]!, together([this.of(targets[0]), added]));
      return;
    }
    // One call may give a value to each name; `value, ok := table[key]` gives one and a flag
    const all = this.of(only);
    const each = values.length === targets.length ? values.map((v) => this.of(v))
      : targets.map((_, i) => (unwrapped(only!).type === 'call_expression' ? propertyOf(all, String(i)) : i === 0 ? all : NONE));
    targets.forEach((target, i) => this.bind(target, each[i] ?? NONE));
  }

  /** `for name, value := range body`: of a list, its place says nothing; of a map someone sent, its names are theirs. */
  private goneThrough(clause: SyntaxNode): void {
    const over = clause.childForFieldName('right');
    const [key, item] = listedIn(clause.childForFieldName('left'));
    const type = over ? this.scopes.typeOf(over) : undefined;
    // Going through a text gives its characters, one by one
    const values = type === 'string' ? NONE : this.of(over);
    const named = values.filter((v) => v.under === undefined && !v.parameter && !v.through);
    if (key) this.bind(key, named.map((v) => made(v)));
    if (item) this.bind(item, anyOf(values));
  }

  private bind(target: SyntaxNode, values: Values): void {
    const x = unwrapped(target);
    if (x.type !== 'identifier') return this.putAt(x, values);
    if (x.text === '_') return;
    const variable = this.scopes.variable(x);
    if (values.length > 0 || this.held.of(variable).length > 0) this.held.give(variable, values);
  }

  /** `filter.Name = name`, `filters["name"] = name`, `*out = name`: the object holds it at that path, in place of what it held there. */
  private putAt(target: SyntaxNode, values: Values): void {
    const path: string[] = [];
    let x = pointedAt(target);
    const isPointer = x !== target;
    while (x.type === 'selector_expression' || x.type === 'index_expression') {
      const key = x.childForFieldName('index');
      path.unshift(x.type === 'selector_expression' ? lastName(x) ?? ANY_NAME : stringValue(key) ?? (key?.type === 'int_literal' ? ANY_ITEM : ANY_NAME));
      x = pointedAt(x.childForFieldName('operand')!);
    }
    if (x.type !== 'identifier' || this.scopes.packageOf(x) !== undefined) return;
    const variable = this.scopes.variable(x);
    this.filled.add(variable);
    if (path.length === 0) { if (isPointer) this.held.give(variable, values); return; }
    const held = this.held.of(variable);
    if (held.length === 0 && values.length === 0) return;
    const given = path.reduceRight<Values>((all, name) => all.flatMap((v) => put(v, name)), values);
    this.held.give(variable, together([path.includes(ANY_ITEM) || path.includes(ANY_NAME) ? held : without(held, [path.join('.')]), given]));
  }

  /** What is added to what a variable holds, whatever it is written as: `&buf`, `sb`, `s.query`. */
  private adds(target: SyntaxNode, values: Values): void {
    const x = pointedAt(target);
    if (values.length > 0 && !isPlainType(this.scopes.typeOf(x))) this.bind(x, together([this.of(x), values]));
  }

  /** What a call does besides what it gives: it writes a text into a builder, reads the request into a struct, fills what it is handed the address of. */
  private done(call: SyntaxNode): void {
    const callee = calleeOf(call);
    const args = argumentsOf(call);
    const by = this.scopes.packageFunction(callee);
    const operand = operandOf(callee);
    const name = lastName(callee) ?? '';
    if (by !== undefined && WRITES_FIRST.test(by)) return this.adds(args[0]!, (by === 'fmt.Fprintf' ? this.formatted(args[1], args.slice(2)) : together(args.slice(1).map((a) => this.inText(a)))).map((v) => made(v, false)));
    if (by === undefined && operand && WRITES.test(name) && args.length === 1) return this.adds(operand, this.inText(args[0]).map((v) => made(v, false)));
    if (by === undefined && operand && PUTS_IN.test(name) && args.length === 2) return this.adds(operand, this.of(args[1]).flatMap((v) => put(v, this.textOf(args[0]!) ?? ANY_NAME)));
    const filled = this.input.filledBy(call);
    if (filled) return this.fill(filled.target, filled.from === 'the request' ? SENT : this.of(filled.from));
    this.filledBy(callee, by, args);
  }

  /** `decode(r, &order)`: what a function of the project puts there of what else it is handed is for whoever reads it to say. */
  private filledBy(callee: SyntaxNode, by: string | undefined, args: readonly SyntaxNode[]): void {
    const targets = args.flatMap((a, at) => (isAddress(a) ? [{ target: a, at }] : []));
    if (targets.length === 0 || targets.length === args.length || (by !== undefined && isStandard(by))) return;
    const to = this.names.named(callee);
    const operand = operandOf(callee);
    if (to === undefined || (operand && by === undefined && isDatabase(this.scopes.typeOf(operand)))) return;
    const handed = args.map((a) => (isAddress(a) ? NONE : this.of(a)));
    for (const { target, at } of targets) {
      const values = together(handed.map((v, i) => calledWith(v, to, i, filledAt(at))));
      if (values.length > 0) this.fill(target, together([this.of(target), values]));
    }
  }

  private fill(target: SyntaxNode, values: Values): void {
    const x = pointedAt(target);
    if (x.type !== 'identifier') return this.putAt(x, values);
    const variable = this.scopes.variable(x);
    this.filled.add(variable);
    const type = this.scopes.typeOf(x);
    const into = type !== undefined && !BUILT_IN.has(type) ? { readInto: { type: this.scopes.written(type) } } : {};
    this.held.give(variable, values.map((v) => (v.parameter || v.under !== undefined ? v : { ...v, ...into })));
  }

  // ── What a function gives ────────────────────────────────────────────────

  private gave(fn: SyntaxNode, place: string, values: Values): void {
    let gives = this.gives.get(fn);
    if (!gives) this.gives.set(fn, gives = new Map());
    addUnder(gives, place, values);
  }

  private returned(n: SyntaxNode): void {
    const fn = functionAround(n);
    if (!fn) return;
    const written = listedIn(n.namedChildren.find((c) => c.type === 'expression_list'));
    const results = resultsOf(fn);
    const all = results.length > 1 && written.length === 1 ? this.of(written[0]) : undefined;
    const names = written.length === 0 ? listedIn(fn.childForFieldName('result')).flatMap((r) => r.childrenForFieldName('name')) : [];
    results.forEach((type, i) => {
      if (isPlainParameter(type, this.scopes)) return;
      const values = all ? propertyOf(all, String(i)) : written.length > 0 ? this.of(written[i]) : names[i] ? this.held.of(this.scopes.variable(names[i]!)) : NONE;
      this.gave(fn, results.length === 1 ? '' : String(i), values);
    });
    this.fills(fn);
    this.saysYes(fn, results, written);
  }

  /** What a function has put, by here, into what it was handed the address of. */
  private fills(fn: SyntaxNode): void {
    parametersOf(fn).forEach(({ name, type }, at) => {
      if (!name || isPlainParameter(type, this.scopes)) return;
      const variable = this.scopes.variable(name);
      if (this.filled.has(variable)) this.gave(fn, filledAt(at), this.held.of(variable).filter((v) => v.parameter?.at !== at));
    });
  }

  /** What is known of what a function was handed on a way out that says it will do: no error, or `true`. */
  private saysYes(fn: SyntaxNode, results: readonly SyntaxNode[], written: readonly SyntaxNode[]): void {
    const last = written.at(-1);
    const type = results.at(-1)?.text;
    if (!last || (type !== 'error' && type !== 'bool')) return;
    const e = unwrapped(last);
    if (type === 'error' ? !this.mayBeNoError(e) : e.type === 'false') return;
    this.know(type === 'bool' ? (e.type === 'true' ? [] : this.said.when(e, true)) : e.type === 'nil' ? [] : e.type === 'call_expression' ? this.conditions.withoutError(e) : this.conditions.whenNil(e));
    parametersOf(fn).forEach(({ name, type: of }, at) => {
      if (name && !isPlainParameter(of, this.scopes)) this.gave(fn, foundAt(at), this.held.of(this.scopes.variable(name)));
    });
  }

  /** Whether what a function gives as its error may be none: not one made there, nor one it was just found to be. */
  private mayBeNoError(e: SyntaxNode): boolean {
    if (e.type === 'nil') return true;
    if (e.type === 'call_expression') return !/^(errors\.(New|Join)|fmt\.Errorf)$|\.(Wrap|Wrapf|Errorf|New)$/.test(this.scopes.packageFunction(calleeOf(e)) ?? '') && !/Err(or)?$/.test(lastName(calleeOf(e)) ?? '');
    if (e.type !== 'identifier' || !this.scopes.givenTo(e)) return false;
    for (let at = e.parent; at && !isFunction(at); at = at.parent) {
      const condition = at.type === 'block' && at.parent?.type === 'if_statement' && at.parent.childForFieldName('consequence') === at ? at.parent.childForFieldName('condition') : undefined;
      if (condition && new RegExp(`\\b${e.text}\\s*!=\\s*nil`).test(condition.text)) return false;
    }
    return true;
  }

  /**
   * What the walk through a function told of what it gives of what it was
   * handed, and of what it gives that is its own. What it read of a request
   * it was handed is of that parameter for whoever calls it.
   */
  factsOf(fn: SyntaxNode): Pick<SymbolFact, 'givesBack' | 'ownText'> {
    const of = this.names.ofFunction(fn);
    const parameters = parametersOf(fn);
    const request = parameters.findIndex(({ name }) => name && this.input.isRequest(name));
    const handed = (v: CarriedValue): CarriedValue[] => {
      if (v.parameter) return v.parameter.of === of ? [v] : [];
      const { request: _whole, ...rest } = v;
      return request < 0 ? [] : [{ ...rest, parameter: { of, at: request } }];
    };
    const givesBack: CarriedValue[] = [];
    const ownText: string[] = [];
    for (const [place, ways] of this.gives.get(fn) ?? []) {
      const values = together(ways);
      // What was found of a parameter is said only where every way out that says yes found something
      if (place.startsWith('?') && !ways.every((way) => way.every((v) => v.shaped || !v.leads || (v.through?.at(-1)?.gives ?? '').startsWith('?')))) continue;
      const back = values.flatMap(handed).flatMap((v) => (place === '' ? [v] : put(v, place)));
      if (values.length === 0) ownText.push(place);
      appendAll(givesBack, back);
    }
    parameters.forEach(({ name, type }, at) => {
      // One it is handed to write into, and writes nothing of what else it was handed
      if (name && !isPlainParameter(type, this.scopes) && !this.gives.get(fn)?.has(filledAt(at))) ownText.push(filledAt(at));
    });
    const isHanded = parameters.some(({ name, type }) => name && !isPlainParameter(type, this.scopes));
    return !isHanded ? {} : { ...(givesBack.length > 0 ? { givesBack: distinctValues(givesBack) } : {}), ...(ownText.length > 0 ? { ownText } : {}) };
  }

  // ── What is checked ──────────────────────────────────────────────────────

  /** What checks say of what variables hold is known from here on. */
  private know(checks: ReadonlyArray<Check<SyntaxNode>>): void {
    for (const { value, limit, items, by } of checks) {
      const change = (there: Values): Values => (by ? calledWith(there, by.to, by.at, foundAt(by.at)) : limitedAt(there, '', limit));
      const place = this.placeOf(value, items);
      if (!place) { this.changePart(value, change); continue; }
      const held = this.held.of(place.variable);
      if (held.length > 0) this.held.give(place.variable, changedAt(held, place.path, change));
      const round = place.path === '' ? this.rounds.get(place.variable) : undefined;
      if (round && !by) this.held.give(round, limitedAt(this.held.of(round), '', limit));
    }
  }

  /** `if !allowed[r.FormValue("sort")] { return }`: what is known of a part of the request wherever it is read the same way. */
  private changePart(value: SyntaxNode, change: (there: Values) => Values): void {
    const x = unwrapped(value);
    if (!this.input.read(x)) return;
    let part = this.checkedParts.get(x.text);
    if (!part) this.checkedParts.set(x.text, part = { sent: this.of(x) });
    this.held.give(part, change(this.held.of(part)));
  }

  /** Where in what a variable holds an expression stands (`filter.Sort`, `strings.ToLower(sort)`): the variable, and the path. */
  private placeOf(e: SyntaxNode, items = false): { variable: Variable; path: string } | undefined {
    const names: string[] = items ? [ANY_ITEM] : [];
    let x = pointedAt(e);
    for (;;) {
      if (x.type === 'identifier') return this.input.isRequest(x) ? undefined : { variable: this.scopes.variable(x), path: names.reverse().join('.') };
      if (x.type === 'selector_expression') {
        const operand = operandOf(x)!;
        if (this.scopes.packageOf(operand) !== undefined) return undefined;
        names.push(lastName(x) ?? '');
        x = pointedAt(operand);
      } else if (x.type === 'index_expression') {
        const key = keyOf(x.childForFieldName('index'));
        if (key === undefined) return undefined;
        names.push(key);
        x = pointedAt(x.childForFieldName('operand')!);
      } else if (x.type === 'type_conversion_expression') x = pointedAt(x.childForFieldName('operand')!);
      else if (x.type === 'call_expression') {
        const same = this.sameAs(x);
        if (!same) return undefined;
        x = pointedAt(same);
      } else return undefined;
    }
  }

  /** What a call gives the text of, written another way: a check of `strings.ToLower(sort)` asks the same of `sort`, but for its case. */
  private sameAs(call: SyntaxNode): SyntaxNode | undefined {
    const callee = calleeOf(call);
    const [first] = argumentsOf(call);
    if (callee.type === 'identifier') return callee.text === 'string' ? first : undefined;
    return SAME_TEXT.test(this.scopes.packageFunction(callee) ?? '') ? first : undefined;
  }

  /** The variable that each round of a loop gives an item of the list. */
  private itemOf(loop: SyntaxNode): { item: Variable; list: SyntaxNode } | undefined {
    const clause = loop.namedChildren.find((c) => c.type === 'range_clause');
    const item = listedIn(clause?.childForFieldName('left'))[1];
    const list = clause?.childForFieldName('right');
    return item?.type === 'identifier' && item.text !== '_' && list ? { item: this.scopes.variable(item), list } : undefined;
  }

  /** `for _, column := range columns {` starts a round: what is found of each item by its end is known of all of them after the loop. */
  private roundStarts(loop: SyntaxNode): void {
    const of = this.itemOf(loop);
    if (!of) return;
    const round: Part = { sent: SENT };
    this.rounds.set(of.item, round);
    this.held.give(round, SENT);
  }

  private roundEnds(loop: SyntaxNode): (() => void) | undefined {
    const of = this.itemOf(loop);
    const round = of && this.rounds.get(of.item);
    if (!of || !round) return undefined;
    this.rounds.delete(of.item);
    const found = this.held.of(round);
    if (found.some((v) => !v.shaped)) return undefined;
    return () => this.know([{ value: of.list, limit: found.some(isFree) ? 'shaped' : 'listed', items: true }]);
  }
}

/** The text an object writes of itself, an address's above all: what it holds under a name is somewhere in it, and only its host decides where it leads. */
const writtenOut = (values: Values): CarriedValue[] => values.map((v) => (v.under === undefined ? v : made(inside(v), v.under === 'Host' && v.leads === true)));

/** What a function gives of values handed to it at a place; `gives` is where in what it gives they are looked for. */
function calledWith(values: Values, to: string, at: ArgumentPlace, gives?: string): CarriedValue[] {
  return values.flatMap((v): CarriedValue[] => {
    const { under: property, except: _except, ...rest } = v;
    if ((v.through?.length ?? 0) >= MOST_CALLS) return v.parameter ? [] : [made(rest)];
    return [{ ...rest, itself: true, through: [...(v.through ?? []), { to, at, ...(property !== undefined ? { property } : {}), ...(gives !== undefined ? { gives } : {}) }] }];
  });
}

/** Whether a function, or a type, by the path of its package, is the standard library's. */
const isStandard = (named: string): boolean => { const path = named.slice(0, named.lastIndexOf('.')); return path !== '' && !/^[^/]*\./.test(path) && STANDARD.has(path.split('/', 1)[0]!); };
