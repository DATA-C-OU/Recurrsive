/**
 * What a Python expression carries: request input read in the file, and what
 * the function it stands in was handed. The Python reading of
 * ./ts-carried.ts, over the same operations (./carried-values.ts): a name is
 * what the function or the file it is in last gave it, a text carries what is
 * written into it (an f-string, `%`, `format`, `+`, `join`), and a number, a
 * flag, a value escaped for where it goes, or what is looked up in a table by
 * a key carries nothing. What a call gives back is said to have come through
 * that call, for the rules to ask the function it reaches.
 */

import { ANY_ITEM, ANY_NAME, addUnder, isItem } from '@recurrsive/core';
import type { ArgumentPlace, CarriedValue } from '@recurrsive/core';
import { ANY_CHARACTER, LOOKS_UP, MOST_CALLS, NONE, WHOLE_HOST, asText, heldTo, inside, made, moved, namesAllowed, namesRefused, propertyOf, put, together, writtenInOrder } from './carried-values.js';
import type { Limit, Piece } from './carried-values.js';
import { whereHolds } from './holds.js';
import type { Stretch } from './holds.js';
import { PYTHON_CONDITIONS, functionAround } from './python-holds.js';
import { argumentsOf, chainOf, keywordArguments, positional, strValue } from './python-syntax.js';
import type { PyNode } from './python-tree.js';
import { classIn, handedParameters, isPlain, ownName, parametersOf, patternOf } from './python-types.js';
import type { Parameter } from './python-types.js';

type Values = readonly CarriedValue[];

/** What of a request is data someone sent, as Flask, Django and its REST framework, Starlette, aiohttp, Sanic, Bottle, Pyramid, Falcon and Tornado name it. */
const REQUEST_DATA = new Set([
  'args', 'form', 'forms', 'values', 'json', 'data', 'files', 'body', 'stream', 'query', 'params', 'headers', 'cookies', 'media', 'arguments', 'matchdict', 'match_info',
  'query_params', 'query_string', 'path_params', 'view_args', 'path', 'full_path', 'path_info', 'raw_path', 'rel_url', 'GET', 'POST', 'FILES', 'COOKIES', 'META',
  'get_json', 'get_data', 'get_full_path', 'get_param', 'get_param_as_list', 'get_media', 'get_header', 'post', 'text', 'read',
]);
/** Of a request, its own address: the server's, whatever the request asked for. */
const OWN_ADDRESS = new Set(['url', 'base_url', 'host_url', 'url_root', 'build_absolute_uri', 'host', 'get_host']);
/** What the standard library's HTTP server gives its handler of the request, on the handler itself. */
const HANDLER_HOLDS = new Set(['path', 'headers', 'rfile', 'requestline']);
/** Tornado's handlers are asked for the request's data themselves. */
const HANDLER_READS = /^get_(query_|body_)?arguments?$|^get_cookie$|^get_json_body$/;
/** The class a request is of, in the frameworks that hand it over. Any other class of that ending is a project's own (`request: CreateOrderRequest`). */
const REQUEST_CLASS = /(^|\.)(Http|WSGI|ASGI|Wsgi|Asgi|Web|Drf)?Request$/;

/** Functions that give a number, a flag or a fingerprint: nothing of what they are handed. */
export const ANSWERS = new Set([
  'int', 'float', 'bool', 'len', 'abs', 'round', 'ord', 'hash', 'id', 'isinstance', 'issubclass', 'hasattr', 'callable', 'any', 'all', 'sum', 'range', 'type', 'complex', 'divmod', 'pow',
  'UUID', 'Decimal', 'ip_address', 'ip_network', 'strptime', 'fromisoformat', 'fromtimestamp', 'md5', 'sha1', 'sha256', 'sha512', 'blake2b', 'generate_password_hash', 'check_password_hash', 'make_password', 'hashpw', 'checkpw',
]);
/** Methods that ask something of what they are called on. */
export const ASKS = new Set([
  'startswith', 'endswith', 'isdigit', 'isalnum', 'isalpha', 'isnumeric', 'isdecimal', 'isidentifier', 'isspace', 'islower', 'isupper', 'istitle', 'isprintable', 'isascii',
  'hexdigest', 'digest', 'timestamp', 'total_seconds', 'is_file', 'is_dir', 'is_valid', 'issubset', 'issuperset', 'isdisjoint', '__len__',
]);
/** Of a text or a list, where something is in it, or how often; of anything else (`self.repo.find(name)`), what its own class makes of the name. */
const ASKS_OF_TEXT = new Set(['count', 'index', 'rindex', 'find', 'rfind', 'exists']);
/** A function that writes a value so that it cannot end where it stands, by its name: `shlex.quote`, `escape_string`, `sql.Identifier`. */
export const ESCAPES = /^(escape|quote)([A-Z_]|$)|_(escape|quote|quoted|escaped)$|^(Identifier|Literal|Placeholder|mogrify|sqlescape\w*)$/;
/** Functions that give what they are handed, whole. */
const GIVES_BACK = new Set(['dict', 'list', 'tuple', 'set', 'frozenset', 'sorted', 'reversed', 'iter', 'copy', 'deepcopy', 'cast', 'jsonable_encoder', 'loads', 'safe_load', 'ensure_future', 'shield', 'parse_qs', 'parse_qsl', 'MultiDict', 'OrderedDict', 'defaultdict']);
/** Functions that give the text they are handed, written another way, or a text of those they are handed. */
const REWRITES = new Set([
  'str', 'bytes', 'bytearray', 'repr', 'ascii', 'format', 'unquote', 'unquote_plus', 'fsencode', 'fsdecode', 'b64decode', 'urlsafe_b64decode', 'join', 'normpath', 'abspath', 'realpath', 'expanduser', 'basename', 'dirname',
  'urljoin', 'urlparse', 'urlsplit', 'urlunparse', 'urlunsplit', 'urldefrag', 'Path', 'PurePath', 'PosixPath', 'URL', 'dedent', 'indent', 'text', 'SQL', 'RawSQL', 'literal_column', 'mark_safe', 'force_str', 'compile', 'smart_str', 'min', 'max', 'next',
]);
/** Functions that write a name so that it is one plain name: letters, digits, `_`, `-` and `.`. */
const MAKES_PLAIN = new Set(['secure_filename', 'slugify', 'get_valid_filename']);
/** Methods that give what they are handed once it has been checked against a schema. */
const CHECKS_SHAPE = new Set(['model_validate', 'model_validate_json', 'parse_obj', 'parse_raw', 'validate_python', 'validate_json', 'load', 'from_dict', 'from_orm']);
/** Methods that read one value of what they are called on, by its name. */
export const GIVES_NAMED = new Set(['get', 'pop', 'setdefault', 'getlist', 'getall', 'getone', 'get_all', 'getfirst']);
/** Methods that give the same object, or a plain one of what it holds. */
const GIVES_SAME = new Set(['copy', 'dict', 'model_dump', 'model_dump_json', 'to_dict', 'as_dict', '_asdict', 'model_copy', 'get_json', 'dump']);
/** Methods that take a text apart: a list of its pieces. */
const TAKES_APART = new Set(['split', 'rsplit', 'splitlines', 'partition', 'rpartition', 'findall', 'groups']);
/** Methods that bind values to a query beside its text. */
const BINDS = new Set(['bindparams', 'params', 'bind_params', 'execution_options', 'columns', 'bind']);
/** Methods that find a value to be made of plain characters: none of them can end the text it is written into. */
const FINDS_PLAIN = new Set(['isdigit', 'isalnum', 'isalpha', 'isnumeric', 'isdecimal', 'isidentifier']);
/** Methods of a text that give it written another way. */
const SAME_TEXT = new Set(['strip', 'lstrip', 'rstrip', 'lower', 'upper', 'casefold', 'title', 'capitalize', 'decode', 'encode']);
/** Methods that put what they are handed into the list or the object they are called on. */
export const PUTS_IN: ReadonlySet<string> = new Set(['append', 'extend', 'insert', 'add', 'update']);

const COMPREHENSIONS = new Set(['list_comprehension', 'set_comprehension', 'generator_expression', 'dictionary_comprehension']);
const LISTS = new Set(['list', 'tuple', 'set', 'expression_list', 'pattern_list', 'tuple_pattern', 'list_pattern']);

/** A number written into a text by a format: `{total:.2f}`, `%d`. */
export const NUMBER_FORMAT = /^:?[^{}]*[bcdoxXeEfFgGn%]$/;
/** The conversions of a `%` format: a name in brackets, flags and widths, and the letter. */
const CONVERSION = /%(?:\((\w+)\))?[-+ #0]*(?:\*|\d+)?(?:\.\d+)?[hlL]?([a-zA-Z%])/g;
/** The replacements of a `str.format` text: doubled braces, or a field with its conversion and format. */
const REPLACEMENT = /\{\{|\}\}|\{([^{}:!]*)(?:![rsa])?(:[^{}]*)?\}/g;

/** How Python names a class: `Order`, `_Page`; not a constant (`SORTS`). */
const IS_CLASS = /^_*[A-Z](?=\w*[a-z])/;

/** The expression a node is, without the brackets and the `await` around it. */
export function unwrapped(node: PyNode): PyNode {
  let x = node;
  while ((x.type === 'parenthesized_expression' || x.type === 'await') && x.namedChildren[0]) x = x.namedChildren[0];
  return x;
}

const operandsOf = (x: PyNode, operator: string): PyNode[] => {
  const pieces: PyNode[] = [];
  let at = x;
  while (at.type === 'binary_operator' && at.childForFieldName('operator')?.type === operator) {
    pieces.push(unwrapped(at.childForFieldName('right')!));
    at = unwrapped(at.childForFieldName('left')!);
  }
  pieces.push(at);
  return pieces.reverse();
};

/** The name of a function being called, past what it is reached through: `quote` of `shlex.quote`. */
export const lastName = (callee: PyNode): string | undefined => (callee.type === 'identifier' ? callee.text : callee.type === 'attribute' ? callee.childForFieldName('attribute')?.text : undefined);

/** Whether a statement always runs, and before what follows it: one of the function's own, in no branch or loop. */
const alwaysRuns = (statement: PyNode | null, scope: PyNode): boolean => statement?.type === 'expression_statement' && (statement.parent === scope || (statement.parent?.type === 'block' && statement.parent.parent === scope));

export class PythonCarried {
  /** What each name holds now, where the walk stands, by the function (or the file) that gives it. */
  private readonly held = new Map<PyNode, Map<string, Values>>();
  private readonly read = new Map<PyNode, Values>();
  /** The functions the walk has entered, with the name the call graph knows them by. */
  private readonly functions = new Map<PyNode, string>();
  private readonly parameters = new Map<PyNode, Map<string, { at: number; p: Parameter }>>();
  /** What was checked of each name, or of a property of it, and where in the file that is known to hold. */
  private readonly limited = new Map<PyNode, Map<string, Array<Stretch & { property: string; limit: Limit }>>>();
  /** What each function was seen to give back. */
  private readonly returned = new Map<PyNode, Values[]>();
  /** What `request` was last given, where the code gives it something. */
  private readonly requestGiven = new Map<PyNode, boolean>();

  /** The functions that read the request a framework keeps under a name of its own (Flask's `request`): only a request runs them. */
  readonly onRequests = new Set<PyNode>();

  /** @param importedFrom - The module each name of the file was imported from, as the walk learns them. */
  constructor(private readonly root: PyNode, private readonly importedFrom: ReadonlyMap<string, string>) {}

  /** A function is entered under the name the call graph knows it by: its parameters are values it was handed. */
  entered(fn: PyNode, name: string): void {
    this.functions.set(fn, name);
  }

  /** The values an expression carries. */
  of(node: PyNode | null | undefined): Values {
    if (!node) return NONE;
    const x = unwrapped(node);
    if (x.type === 'identifier') return this.ofName(x);
    const known = this.read.get(x);
    if (known) return known;
    const values = this.readOf(x);
    this.read.set(x, values);
    return values;
  }

  /** The values in an expression's text: not those an object it gives holds under a name. */
  inText(node: PyNode | null | undefined): CarriedValue[] {
    return asText(this.of(node));
  }

  /** The values that can end the text an expression gives and write what they like after it: not those a pattern matched whole. */
  freeInText(node: PyNode | null | undefined): CarriedValue[] {
    return this.inText(node).filter((v) => !v.shaped);
  }

  /** What of what it was handed a function was seen to give back. */
  givenBack(fn: PyNode, name: string): Values {
    return together((this.returned.get(fn) ?? []).map((values) => values.filter((v) => v.parameter?.of === name)));
  }

  // ── The walk ─────────────────────────────────────────────────────────────

  /** A node is entered, before what is in it is read. */
  enter(n: PyNode): void {
    if (n.type === 'for_statement') this.bind(n.childForFieldName('left'), this.itemsOf(n.childForFieldName('right')), false);
    else if (n.type === 'comparison_operator' || n.type === 'call') this.checked(n);
  }

  /** A node is left: all that is in it has been read. */
  leave(n: PyNode): void {
    if (n.type === 'assignment') this.assigned(n);
    else if (n.type === 'augmented_assignment') this.added(n);
    else if (n.type === 'as_pattern') this.kept(n);
    else if (n.type === 'return_statement') addUnder(this.returned, functionAround(n), this.of(n.namedChildren[0]));
    else if (n.type === 'expression_statement' && n.namedChildren[0]?.type === 'call') this.putIn(n.namedChildren[0]);
  }

  // ── What an expression carries ───────────────────────────────────────────

  private readOf(x: PyNode): Values {
    const input = this.requestRead(x);
    if (input) return input;
    switch (x.type) {
      case 'attribute':
        return this.ofProperty(x.childForFieldName('object')!, x.childForFieldName('attribute')?.text, x);
      case 'subscript':
        return this.ofItem(x);
      case 'conditional_expression': {
        const [whenTrue, condition, whenFalse] = x.namedChildren;
        this.checkedIn(condition);
        return together([this.of(whenTrue), this.of(whenFalse)]);
      }
      case 'boolean_operator':
        this.checkedIn(x.childForFieldName('left'));
        return x.childForFieldName('operator')?.type === 'or' ? together([this.of(x.childForFieldName('left')), this.of(x.childForFieldName('right'))]) : this.of(x.childForFieldName('right'));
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
        this.bind(x.childForFieldName('name'), value, true);
        return value;
      }
      case 'list_splat':
        return this.of(x.namedChildren[0]);
      default:
        if (LISTS.has(x.type)) return this.ofList(x);
        return COMPREHENSIONS.has(x.type) ? this.ofComprehension(x) : NONE; // a literal, a comparison, a function
    }
  }

  /** What an expression reads of the request (`request.args`, `await request.json()`, `self.get_argument('q')`); undefined when it reads none. */
  private requestRead(x: PyNode): Values | undefined {
    const member = x.type === 'call' ? x.childForFieldName('function') : x;
    if (member?.type !== 'attribute') return undefined;
    const object = member.childForFieldName('object')!;
    const name = member.childForFieldName('attribute')?.text ?? '';
    if (HANDLER_READS.test(name) && x.type === 'call' && object.text === 'self') return [{ leads: true, itself: true }];
    if (HANDLER_HOLDS.has(name) && object.type === 'identifier' && this.isServersHandler(object)) return [{ leads: true, itself: true }];
    const own = OWN_ADDRESS.has(name);
    if ((!own && !REQUEST_DATA.has(name)) || !this.isRequest(object)) return undefined;
    return own ? [{ itself: true }] : [{ leads: true, itself: true }];
  }

  /** Whether a name is what a method of a handler of the standard library's HTTP server calls its own object. */
  private isServersHandler(name: PyNode): boolean {
    const fn = this.giving(name);
    const own = fn.type === 'function_definition' && ownName(fn) === name.text;
    let cls: PyNode | null = own ? fn.parent : null;
    while (cls && cls.type !== 'class_definition') cls = cls.parent;
    if (!cls?.childForFieldName('superclasses')?.namedChildren.some((b) => /HTTPRequestHandler$/.test(b.text))) return false;
    this.onRequests.add(fn);
    return true;
  }

  /** Whether an expression is the request itself: by the name frameworks give it, or the class a parameter is of; not one the code makes to send. */
  private isRequest(e: PyNode): boolean {
    const x = unwrapped(e);
    if (x.type === 'attribute') return x.childForFieldName('attribute')?.text === 'request' && /^(self|flask|bottle|quart|sanic|info\.context)$/.test(x.childForFieldName('object')!.text);
    if (x.type !== 'identifier') return false;
    const scope = this.scopeOf(x);
    const p = this.parameterOf(scope, x.text)?.p;
    const type = classIn(p?.type);
    if (type !== undefined) return REQUEST_CLASS.test(type);
    if (x.text !== 'request' && x.text !== 'req') return false;
    const module = this.importedFrom.get(x.text);
    if (module !== undefined && p === undefined && /^(flask|quart|bottle)\b/.test(module)) this.onRequests.add(this.giving(x));
    return this.requestGiven.get(scope) !== false && (module === undefined || !/^(urllib|requests|http)\b/.test(module));
  }

  /** What gives a name its value where it is written: a comprehension or a function that binds it, else the file. */
  private scopeOf(id: PyNode): PyNode {
    const name = id.text;
    let at = id.parent;
    for (; at?.parent; at = at.parent) {
      if (at.type === 'function_definition' && (this.held.get(at)?.has(name) || this.parameterOf(at, name))) return at;
      if (COMPREHENSIONS.has(at.type) && this.bindsName(at, name)) return at;
      if (at.type === 'lambda' && at.childForFieldName('parameters')?.namedChildren.some((p) => p.text === name)) return at;
    }
    return at ?? this.root;
  }

  private bindsName(comprehension: PyNode, name: string): boolean {
    return comprehension.namedChildren.some((c) => c.type === 'for_in_clause' && namesOf(c.childForFieldName('left')).includes(name));
  }

  private parameterOf(fn: PyNode, name: string): { at: number; p: Parameter } | undefined {
    if (fn.type !== 'function_definition') return undefined;
    let all = this.parameters.get(fn);
    if (!all) {
      const own = ownName(fn);
      const handed = handedParameters(fn);
      all = new Map(parametersOf(fn).map((p) => [p.name, { at: p.name === own ? -1 : handed.findIndex((h) => h.name === p.name), p }]));
      this.parameters.set(fn, all);
    }
    return all.get(name);
  }

  private ofName(id: PyNode): Values {
    const scope = this.scopeOf(id);
    return this.within(scope, id.text, '', this.holds(scope, id.text), id);
  }

  private holds(scope: PyNode, name: string): Values {
    const known = this.held.get(scope)?.get(name);
    if (known) return known;
    this.hold(scope, name, NONE); // one made of itself holds nothing more
    let values: Values = NONE;
    if (scope.type === 'function_definition') values = this.ofParameter(scope, name);
    else if (COMPREHENSIONS.has(scope.type)) values = this.ofLoopName(scope, name);
    this.hold(scope, name, values);
    return values;
  }

  private hold(scope: PyNode, name: string, values: Values): void {
    let names = this.held.get(scope);
    if (!names) this.held.set(scope, names = new Map());
    names.set(name, values);
  }

  /** What a function is handed as a parameter. One another function fills, a number, or a framework's own object carries nothing. */
  private ofParameter(fn: PyNode, name: string): Values {
    const found = this.parameterOf(fn, name);
    const of = this.functions.get(fn);
    if (!found || found.at < 0 || of === undefined) return NONE;
    const { at, p } = found;
    if (isPlain(p)) return NONE;
    const pattern = patternOf(p);
    return [{ parameter: { of, at }, itself: true, ...(pattern && isPlainPattern(strValue(pattern), true) ? { shaped: true } : { leads: true }) }];
  }

  /** What a name of a comprehension's loops is given: an item of the list it runs over. */
  private ofLoopName(comprehension: PyNode, name: string): Values {
    const clause = comprehension.namedChildren.find((c) => c.type === 'for_in_clause' && namesOf(c.childForFieldName('left')).includes(name))!;
    return taken(clause.childForFieldName('left')!, this.itemsOf(clause.childForFieldName('right')), name) ?? NONE;
  }

  /** What is left of what a name (or a property of it) holds where it has been checked. */
  private within(scope: PyNode, name: string, property: string, values: Values, use: PyNode): Values {
    const checks = values.length > 0 ? this.limited.get(scope)?.get(name) : undefined;
    if (!checks) return values;
    const at = use.startIndex;
    return heldTo(values, new Set(checks.filter((c) => c.property === property && at >= c.from && at < c.to).map((c) => c.limit)));
  }

  private ofProperty(object: PyNode, name: string | undefined, use: PyNode): Values {
    const x = unwrapped(object);
    const values = propertyOf(this.of(x), name);
    return x.type === 'identifier' && name !== undefined ? this.within(this.scopeOf(x), x.text, name, values, use) : values;
  }

  /** `x['name']`, `x[0]`, `x[1:]`: what is read by a key is what the object holds, not the key. */
  private ofItem(x: PyNode): Values {
    const object = x.childForFieldName('value')!;
    const key = x.childForFieldName('subscript');
    if (key?.type === 'slice') return moved(this.of(object));
    const name = strValue(key) ?? (key?.type === 'integer' ? key.text : undefined);
    return name === undefined ? anyOf(this.of(object)) : this.ofProperty(object, name, x);
  }

  private ofOperation(x: PyNode): Values {
    const left = x.childForFieldName('left')!;
    const right = x.childForFieldName('right')!;
    switch (x.childForFieldName('operator')?.type) {
      case '+': {
        const operands = operandsOf(x, '+');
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
  piecesOf(node: PyNode): Piece[] {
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
  private formatted(template: PyNode, given: PyNode): Piece[] {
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
  private replaced(template: PyNode, call: PyNode): Piece[] {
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
  private ofList(x: PyNode): Values {
    const spread = x.namedChildren.findIndex((e) => e.type === 'list_splat');
    return together(x.namedChildren.map((e, i) => {
      if (e.type === 'list_splat') return moved(this.of(e));
      return this.of(e).flatMap((v) => put(v, spread >= 0 && i > spread ? ANY_ITEM : String(i)));
    }));
  }

  private ofObject(x: PyNode): Values {
    return together(x.namedChildren.map((p) => {
      if (p.type === 'dictionary_splat') return this.of(p.namedChildren[0]);
      if (p.type !== 'pair') return NONE;
      return this.of(p.childForFieldName('value')).flatMap((v) => put(v, strValue(p.childForFieldName('key')) ?? ANY_NAME));
    }));
  }

  /** `[f"{c} = ?" for c in fields if c in ALLOWED]`: a list of what the body makes of each item; of an object, going through it gives its names. */
  private ofComprehension(x: PyNode): Values {
    for (const c of x.namedChildren) if (c.type === 'if_clause') this.checkedIn(c.namedChildren[0]);
    const body = x.childForFieldName('body') ?? undefined;
    if (body?.type !== 'pair') return this.of(body).flatMap((v) => put(v, ANY_ITEM));
    return together([this.of(body.childForFieldName('key')).flatMap((v) => put(v, ANY_ITEM)), this.of(body.childForFieldName('value')).flatMap((v) => put(v, ANY_NAME))]);
  }

  /** The items of what a loop runs over. */
  private itemsOf(over: PyNode | null): Values {
    return propertyOf(this.of(over), ANY_ITEM);
  }

  // ── Calls ────────────────────────────────────────────────────────────────

  private ofCall(x: PyNode): Values {
    const callee = unwrapped(x.childForFieldName('function')!);
    const name = lastName(callee);
    const args = positional(x);
    if (name === undefined) return this.through(callee, x);
    const method = callee.type === 'attribute' ? callee.childForFieldName('object')! : undefined;
    const bare = method === undefined || this.namesModule(method);
    if (ESCAPES.test(name) || LOOKS_UP.test(name) || (bare ? ANSWERS.has(name) : ASKS.has(name) || ANSWERS.has(name))) return NONE;
    if (method && ASKS_OF_TEXT.has(name) && this.of(method).length > 0) return NONE;
    if (MAKES_PLAIN.has(name)) return this.inText(args[0]).map(({ leads: _leads, ...v }) => ({ ...made(v), shaped: true as const }));
    if (bare) {
      if (GIVES_BACK.has(name)) return together([...args.map((a) => this.of(a)), ...[...keywordArguments(x)].map(([key, value]) => this.of(value).flatMap((v) => put(v, key)))]);
      if (REWRITES.has(name)) return this.rewritten(name, args);
      const given = this.handedThrough(name, args);
      if (given) return given;
    }
    if (method && CHECKS_SHAPE.has(name) && args.length > 0) return this.of(args[0]);
    if (method && !bare && !IS_CLASS.test(name)) return this.ofMethod(method, name, x);
    return together([IS_CLASS.test(name) ? this.madeOf(callee, x) : this.through(callee, x), this.readBy(callee)]);
  }

  /** An object made with its fields named (`Filter(term=q, limit=5)`): each holds what it is given. What is handed by position goes through the class. */
  private madeOf(callee: PyNode, call: PyNode): Values {
    const named = [...keywordArguments(call)].flatMap(([name, value]) => this.of(value).flatMap((v) => put(v, name)));
    return together([named, this.through(callee, call, (at) => typeof at === 'number')]);
  }

  /** Whether what a function is called on is a module the file imports (`os.path`, `json`), not a value. */
  private namesModule(e: PyNode): boolean {
    let x = e;
    while (x.type === 'attribute') x = x.childForFieldName('object')!;
    return x.type === 'identifier' && this.importedFrom.has(x.text) && this.of(x).length === 0 && !(x.text === 'request');
  }

  /** Functions of the language that give the items they are handed in another shape. */
  private handedThrough(name: string, args: readonly PyNode[]): Values | undefined {
    if (name === 'enumerate') return this.itemsOf(args[0] ?? null).flatMap((v) => put(v, '1')).flatMap((v) => put(v, ANY_ITEM));
    if (name === 'zip') return together(args.map((a, i) => this.itemsOf(a).flatMap((v) => put(v, String(i))).flatMap((v) => put(v, ANY_ITEM))));
    if (name === 'map') return args[0] && ANSWERS.has(lastName(args[0]) ?? '') ? NONE : args.length === 2 ? moved(this.of(args[1])) : undefined;
    if (name === 'split') return pieces(this.inText(args[args.length > 1 && args[0]?.type === 'string' ? 1 : 0])); // shlex's, re's
    if (name === 'filter') return moved(this.of(args[1]));
    if (name === 'getattr') return together([propertyOf(this.of(args[0]), strValue(args[1])), this.of(args[2])]);
    if (name === 'vars') return this.of(args[0]);
    if (name === 'dumps') return this.of(args[0]).map((v) => inside(v));
    if (name === 'gather') return this.ofItems(args);
    return undefined;
  }

  private ofItems(items: readonly PyNode[]): Values {
    return together(items.map((e, i) => this.of(e).flatMap((v) => put(v, String(i)))));
  }

  /** `os.path.join(base, name)` is written like a text, one after the other; an address joined to another may take its place. */
  private rewritten(name: string, args: readonly PyNode[]): Values {
    return together(args.map((a, i) => this.inText(a).map((v) => made(v, (i === 0 || name === 'urljoin') && v.leads === true))));
  }

  /** What a method gives: what it is called on, with what it writes in; a value of it by name; its pieces. */
  private ofMethod(object: PyNode, name: string, call: PyNode): Values {
    const args = positional(call);
    if (name === 'format') return writtenInOrder(this.replaced(object, call));
    if (name === 'join') return together([this.inText(object).map((v) => made(v, false)), inOne(this.of(args[0])).map((v) => made(v))]);
    if (GIVES_NAMED.has(name)) return together([this.ofProperty(object, strValue(args[0]), call), this.of(args[1] ?? keywordArguments(call).get('default'))]);
    const receiver = this.of(object);
    if (GIVES_SAME.has(name) || name === 'lists') return receiver;
    if (BINDS.has(name)) return receiver;
    if (name === 'items') return this.pairsOf(receiver).flatMap((v) => put(v, ANY_ITEM));
    if (name === 'values') return anyOf(receiver).flatMap((v) => put(v, ANY_ITEM));
    if (name === 'keys') return namesOfObject(receiver).flatMap((v) => put(v, ANY_ITEM));
    if (TAKES_APART.has(name)) return pieces(asText(receiver));
    if (name === 'replace') return together([asText(receiver).map((v) => made(v)), ...args.slice(1).map((a) => this.inText(a).map((v) => made(v, false)))]);
    if (receiver.length > 0) return asText(receiver).map((v) => made(v));
    return this.through(call.childForFieldName('function')!, call);
  }

  /** The names and the values of an object, in pairs: `for column, value in body.items()`. */
  private pairsOf(values: Values): CarriedValue[] {
    return [...namesOfObject(values).flatMap((v) => put(v, '0')), ...anyOf(values).flatMap((v) => put(v, '1'))];
  }

  /** What a call gives back, for all that is known here: each value it was handed, through it. */
  private through(callee: PyNode, call: PyNode, which: (at: ArgumentPlace) => boolean = () => true): Values {
    const to = chainOf(callee) ?? '';
    return together(argumentsOf(call).filter(({ at }) => which(at)).map(({ at, value }) => this.of(value).flatMap((v): CarriedValue[] => {
      const { under: property, except: _except, ...rest } = v;
      if ((v.through?.length ?? 0) >= MOST_CALLS) return v.parameter ? [] : [made(rest)];
      return [{ ...rest, itself: true, through: [...(v.through ?? []), { to, at, ...(property !== undefined ? { property } : {}) }] }];
    })));
  }

  /** A second reading of the file, of what its functions read of the request themselves: asked before the walk has come to them, it must leave nothing behind here. */
  private ahead: PythonCarried | undefined;
  private following = 0;

  /** The request input a function of the file reads itself and gives back (`def term(): return request.args.get("q")`). */
  private readBy(callee: PyNode): Values {
    if (callee.type !== 'identifier') return NONE;
    const fn = this.functionNamed(callee.text);
    if (!fn) return NONE;
    const reader = this.ahead ??= new PythonCarried(this.root, this.importedFrom);
    reader.ahead = reader;
    return reader.inputGivenBy(fn);
  }

  private inputGivenBy(fn: PyNode): Values {
    const known = this.read.get(fn);
    if (known) return known;
    if (this.following >= MOST_CALLS) return NONE;
    this.read.set(fn, NONE); // one that gives back what it gives itself says nothing more
    this.following += 1;
    this.walk(fn.childForFieldName('body'));
    this.following -= 1;
    const values = together((this.returned.get(fn) ?? []).map((l) => l.filter((v) => !v.parameter)));
    this.read.set(fn, values);
    return values;
  }

  private walk(n: PyNode | null): void {
    if (!n || n.type === 'function_definition' || n.type === 'class_definition') return;
    this.enter(n);
    for (const c of n.namedChildren) this.walk(c);
    this.leave(n);
  }

  private topLevel: Map<string, PyNode> | undefined;

  /** What the file declares at its top level under a name: a function, or the value a name is given. */
  private declaredAtTop(name: string): PyNode | undefined {
    if (!this.topLevel) {
      this.topLevel = new Map();
      for (const st of this.root.namedChildren) {
        const d = st.type === 'decorated_definition' ? st.childForFieldName('definition') : st;
        const given = d?.type === 'expression_statement' && d.namedChildren[0]?.type === 'assignment' ? d.namedChildren[0] : undefined;
        const key = given ? given.childForFieldName('left')?.text : d?.childForFieldName('name')?.text;
        const value = given ? given.childForFieldName('right') : d;
        if (key !== undefined && value) this.topLevel.set(key, value);
      }
    }
    return this.topLevel.get(name);
  }

  private functionNamed(name: string): PyNode | undefined {
    const d = this.declaredAtTop(name);
    return d?.type === 'function_definition' ? d : undefined;
  }

  // ── What a name holds from here on ───────────────────────────────────────

  private assigned(n: PyNode): void {
    const right = n.childForFieldName('right');
    const left = n.childForFieldName('left');
    if (!right || !left) return;
    if (left.type === 'identifier' && (left.text === 'request' || left.text === 'req')) this.requestGiven.set(this.giving(n), /(^|\.|_)request(\(\))?$/.test(right.text));
    // `a = b = value`
    const value = right.type === 'assignment' ? lastRight(right) : right;
    this.bind(left, this.of(value), alwaysRuns(n.parent, this.giving(n)));
  }

  /** The function, or the file, an assignment gives a name in. */
  private giving(n: PyNode): PyNode {
    let at = n.parent;
    while (at?.parent && at.type !== 'function_definition') at = at.parent;
    return at ?? this.root;
  }

  /** `query += f" AND name = '{name}'"`: what is given is added to what the name held. */
  private added(n: PyNode): void {
    const left = n.childForFieldName('left');
    const right = n.childForFieldName('right');
    if (left?.type !== 'identifier' || !right) return;
    const isList = LISTS.has(unwrapped(right).type);
    const values = isList ? moved(this.of(right)) : this.of(right).map((v) => (v.under === undefined ? made(v, false) : v));
    if (values.length > 0) this.hold(this.giving(n), left.text, together([this.ofName(left), values]));
  }

  /** `with open(path) as file`: the name holds what the call gives. */
  private kept(n: PyNode): void {
    const target = n.childForFieldName('alias')?.namedChildren[0];
    if (target && n.parent?.type === 'with_item') this.bind(target, this.of(n.namedChildren[0]), true);
  }

  /** What is given to a target is what each name of it holds: in place of what it held when the statement always runs, else beside it. */
  private bind(target: PyNode | null | undefined, values: Values, replaces: boolean): void {
    if (!target) return;
    const scope = this.giving(target);
    if (target.type === 'attribute' || target.type === 'subscript') return this.putAt(target, values, scope);
    for (const name of namesOf(target)) {
      const given = taken(target, values, name) ?? NONE;
      if (replaces) this.hold(scope, name, given);
      else if (given.length > 0 || !this.held.get(scope)?.has(name)) this.hold(scope, name, together([this.held.get(scope)?.get(name) ?? this.ofParameter(scope, name), given]));
    }
  }

  /** `filters["name"] = value`, `self.url = url`: the object holds it at that path. */
  private putAt(target: PyNode, values: Values, scope: PyNode): void {
    const names: string[] = [];
    let at = target;
    while (at.type === 'attribute' || at.type === 'subscript') {
      names.push(at.type === 'attribute' ? at.childForFieldName('attribute')?.text ?? ANY_ITEM : strValue(at.childForFieldName('subscript')) ?? (at.childForFieldName('subscript')?.type === 'integer' ? ANY_ITEM : ANY_NAME));
      at = unwrapped(at.childForFieldName(at.type === 'attribute' ? 'object' : 'value')!);
    }
    if (at.type !== 'identifier' || values.length === 0) return;
    const given = names.reduce<Values>((all, name) => all.flatMap((v) => put(v, name)), values);
    this.hold(scope, at.text, together([this.ofName(at), given]));
  }

  /** `clauses.append(clause)`, `filters.update(body)`: the list or the object holds it. */
  private putIn(call: PyNode): void {
    const callee = call.childForFieldName('function');
    const object = callee?.type === 'attribute' ? unwrapped(callee.childForFieldName('object')!) : undefined;
    const method = callee && lastName(callee);
    if (object?.type !== 'identifier' || !method || !PUTS_IN.has(method)) return;
    const args = positional(call);
    const values = method === 'extend' || method === 'update' ? together([...args.map((a) => moved(this.of(a))), ...[...keywordArguments(call)].map(([key, value]) => this.of(value).flatMap((v) => put(v, key)))])
      : together(args.slice(method === 'insert' ? 1 : 0).map((a) => this.of(a).flatMap((v) => put(v, ANY_ITEM))));
    if (values.length > 0) this.hold(this.giving(call), object.text, together([this.ofName(object), values]));
  }

  // ── What is checked ──────────────────────────────────────────────────────

  /** The checks a condition makes, before what it guards is read (`sort if sort in SORTS else "id"`). */
  private checkedIn(condition: PyNode | null | undefined): void {
    if (!condition || condition.type === 'lambda') return;
    if (condition.type === 'comparison_operator' || condition.type === 'call') this.checked(condition);
    for (const child of condition.namedChildren) this.checkedIn(child);
  }

  private readonly asked = new Set<PyNode>();

  /**
   * What a check says of a value, where it is known to hold. One looked up in
   * a list of what is allowed (`if sort not in SORTS: raise`) is one of them;
   * one found to be of plain characters (`name.isidentifier()`,
   * `re.fullmatch(r"\w+", name)`) has none that could end the text it is
   * written into; an address found to start with the project's own goes there.
   */
  private checked(n: PyNode): void {
    if (this.asked.has(n)) return;
    this.asked.add(n);
    const said = n.type === 'call' ? this.saidByCall(n) : this.saidByComparison(n);
    if (!said) return;
    let x = unwrapped(said.value);
    // `sort.lower() in SORTS` asks the same of `sort`, but for its case
    while (x.type === 'call' && SAME_TEXT.has(lastName(x.childForFieldName('function')!) ?? '') && x.childForFieldName('function')!.type === 'attribute') x = unwrapped(x.childForFieldName('function')!.childForFieldName('object')!);
    const property = x.type === 'attribute' ? x.childForFieldName('attribute')?.text : x.type === 'subscript' ? strValue(x.childForFieldName('subscript')) : '';
    const name = property === '' ? x : unwrapped(x.childForFieldName(x.type === 'attribute' ? 'object' : 'value')!);
    if (property === undefined || name.type !== 'identifier') return;
    const scope = this.scopeOf(name);
    let names = this.limited.get(scope);
    if (!names) this.limited.set(scope, names = new Map());
    for (const stretch of whereHolds(n, PYTHON_CONDITIONS, said.negated)) addUnder(names, name.text, { ...stretch, property, limit: said.limit });
  }

  private saidByComparison(n: PyNode): { value: PyNode; limit: Limit; negated?: boolean } | undefined {
    const [value, list] = n.namedChildren;
    const operator = n.children.find((c) => c.type === 'in' || c.type === 'not in')?.type;
    if (!value || !list || n.namedChildren.length !== 2 || !operator || !this.isAllowList(list)) return undefined;
    return { value, limit: 'listed', negated: operator === 'not in' };
  }

  private saidByCall(n: PyNode): { value: PyNode; limit: Limit; negated?: boolean } | undefined {
    const callee = n.childForFieldName('function')!;
    const name = lastName(callee) ?? '';
    const [first, second] = positional(n);
    if (callee.type !== 'attribute') return name === 'hasattr' && second ? { value: second, limit: 'shaped' } : undefined;
    const object = callee.childForFieldName('object')!;
    if (FINDS_PLAIN.has(name)) return { value: object, limit: 'shaped' };
    if (name === 'issubset' && first && this.isAllowList(first)) return { value: object, limit: 'listed' };
    if (name === 'startswith' && first && this.isOwnAddress(first, object)) return { value: object, limit: 'placed' };
    if (name !== 'fullmatch' && name !== 'match') return undefined;
    const whole = name === 'fullmatch';
    if (object.text === 're') return first && second && isPlainPattern(this.textOf(first), whole) ? { value: second, limit: 'shaped' } : undefined;
    // `NAME = re.compile(r"^\w+$")`, then `NAME.match(name)`
    const made = object.type === 'identifier' ? this.declaredAtTop(object.text) : undefined;
    const pattern = made?.type === 'call' && /(^|\.)compile$/.test(made.childForFieldName('function')!.text) ? positional(made)[0] : undefined;
    return first && pattern && isPlainPattern(this.textOf(pattern), whole) ? { value: first, limit: 'shaped' } : undefined;
  }

  /** A text written in the file, in place or under a name of its top level. */
  private textOf(e: PyNode): string | undefined {
    const x = unwrapped(e);
    return strValue(x.type === 'identifier' ? this.constant(x) : x);
  }

  /** The text the file keeps under a name of its top level, as it is written there. */
  constant(id: PyNode): PyNode | undefined {
    const value = this.scopeOf(id).type === 'module' ? this.declaredAtTop(id.text) : undefined;
    return value?.type === 'string' || value?.type === 'concatenated_string' ? value : undefined;
  }

  /** Whether what a value is looked up in is a list of what is allowed: written in place, a constant of the file, or named as one. */
  private isAllowList(e: PyNode, within = new Set<string>()): boolean {
    const x = unwrapped(e);
    if (x.type === 'call') {
      const callee = x.childForFieldName('function')!;
      const name = lastName(callee) ?? '';
      const [given] = positional(x);
      if (callee.type === 'attribute' && (name === 'keys' || name === 'values')) return this.isAllowList(callee.childForFieldName('object')!, within);
      return ['set', 'frozenset', 'list', 'tuple', 'dict'].includes(name) && given !== undefined && this.isAllowList(given, within);
    }
    // What a list written in place holds is the code's own, unless a value from elsewhere is one of its items
    if (LISTS.has(x.type) || x.type === 'dictionary') return this.of(x).length === 0;
    if (COMPREHENSIONS.has(x.type)) return this.of(x).length === 0;
    if (x.type === 'attribute') return namesAllowed(x.childForFieldName('attribute')?.text ?? '') || /^(__fields__|model_fields|__table__|__annotations__)$/.test(x.childForFieldName('attribute')?.text ?? '');
    // `COLUMNS = set(COLUMNS)` says nothing more of itself
    if (x.type !== 'identifier' || namesRefused(x.text) || within.has(x.text)) return false;
    within.add(x.text);
    const value = this.declaredAtTop(x.text);
    return (namesAllowed(x.text) && this.ofName(x).length === 0) || (value !== undefined && value.type !== 'identifier' && value.type !== 'function_definition' && this.isAllowList(value, within));
  }

  /** Whether what an address is asked to start with is one of the project's own, with all of its host and the `/` that ends it; of one kept elsewhere nobody here can say, and it is taken for a check. */
  private isOwnAddress(e: PyNode, address: PyNode): boolean {
    const x = unwrapped(e);
    const asked = this.of(address);
    if (this.of(x).some((v) => v.leads && (!v.parameter || asked.some((a) => a.parameter?.of === v.parameter!.of && a.parameter.at === v.parameter!.at)))) return false;
    const written = this.textOf(x);
    if (written !== undefined) return WHOLE_HOST.test(written);
    if (x.type === 'identifier' || x.type === 'attribute') return true;
    const start = (x.type === 'binary_operator' ? operandsOf(x, '+').flatMap((o) => this.piecesOf(o)) : this.piecesOf(x)).map((p) => (typeof p === 'string' ? p : '\0')).join('').replace(/^https?:\/\//i, '');
    return /^[^/?#]*\0[^/?#]*\//.test(start);
  }
}

/** What reading an object or a list by a key nobody knows gives: any of what it holds. */
const anyOf = (values: Values): CarriedValue[] => values.flatMap((v) => [...propertyOf([v], v.under === undefined ? undefined : isItem(v.under.split('.', 1)[0]!) ? ANY_ITEM : ANY_NAME)]);

/** The names an object holds its values under, when they came from elsewhere: all of what was handed over whole, or those it was made with. */
const namesOfObject = (values: Values): CarriedValue[] => values.flatMap((v) => (v.under === undefined ? [made(v)] : v.under === ANY_ITEM ? [...propertyOf([v], ANY_ITEM)] : []));

/** The pieces of a text, in a list: its first one too, wherever the text is cut. */
const pieces = (values: Values): CarriedValue[] => values.flatMap((v) => [...put(made(v), '0'), ...put(made(v), ANY_ITEM)]);

/** Every value of a list or an object as one text's: what is written of it, wherever it is in it. */
const inOne = (values: Values): CarriedValue[] => values.map((v) => (v.under === undefined ? v.itself && v.parameter ? made(v) : v : inside(v)));

/** The value at the end of `a = b = value`. */
function lastRight(n: PyNode): PyNode | null {
  let at: PyNode | null = n;
  while (at?.type === 'assignment') at = at.childForFieldName('right');
  return at;
}

/** The names a target gives a value to: `a`, `(a, b)`, `a, *rest`. */
export function namesOf(target: PyNode | null | undefined): string[] {
  if (!target) return [];
  if (target.type === 'identifier') return [target.text];
  return LISTS.has(target.type) || target.type === 'list_splat_pattern' || target.type === 'as_pattern_target' ? target.namedChildren.flatMap(namesOf) : [];
}

/** What a name of a target is given of the value: the item at its position, or, past a `*rest`, one at no known place. */
function taken(target: PyNode, values: Values, name: string): Values | undefined {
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

/** Whether a pattern says what every character of a text may be: with nothing in it that lets any character through, and matched to the text's end. */
function isPlainPattern(pattern: string | undefined, whole: boolean): boolean {
  return pattern !== undefined && (whole || /(\$|\\Z)$/.test(pattern)) && !ANY_CHARACTER.test(pattern);
}
