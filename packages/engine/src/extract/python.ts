/**
 * Python fact extraction on the tree-sitter syntax tree.
 */

import { createRequire } from 'node:module';
import { posix } from 'node:path';
import { stableId, appendAll } from '@recurrsive/core';
import type { CarriedValue, DangerousCallFact, FactLocation, LlmProvider, Presence, SymbolFact } from '@recurrsive/core';
import type { TsFileFacts } from './typescript.js';
import { assignsSecret, redact } from './secrets.js';
import { awaitsParallelWork } from './python-loops.js';
import { plainTree, type PyNode, type TreeCursor } from './python-tree.js';
import { chainOf, keywordArguments, positional, pythonCodeText, strValue, unwrapped } from './python-syntax.js';
import { PythonCarried } from './python-carried.js';
import { distinctValues } from './carried-values.js';
import { blockingCall, keepsResult, runsOnce } from './python-blocking.js';
import { PUTS_IN } from './python-names.js';
import { ownTextOf } from './python-own-text.js';
import { PythonCallRecorder } from './python-calls.js';
import { KeptSql, commandRun, evaluates, fullName, queryRun, requestSent, speaksToDatabase } from './python-sinks.js';
import type { CallReading } from './python-sinks.js';
import { classIn, declaredTypes, dependencyOf, handedParameters, isPlain } from './python-types.js';
import type { Declared } from './python-types.js';
import { scanSecrets } from './secrets.js';
import { UrlGuards } from './url-guard.js';
import { bodyUse } from './python-input.js';
import { readDjango } from './python-django.js';
import { OutOfTime, stretched } from '../reading.js';

const require = createRequire(import.meta.url);

/** A node of the file's tree, as the extractor reads it (./python-tree.ts). */
type TSNode = PyNode;
interface TSParser {
  setLanguage(lang: unknown): void;
  /** Nothing when the parser ran out of the time it was given. */
  parse(input: string): { walk(): TreeCursor } | null;
  setTimeoutMicros(micros: number): void;
  /** Forgets a parse that was cut short: without it the next one resumes where that one stopped. */
  reset(): void;
}

/**
 * How long the parser may take on one file: two seconds, and eight more for
 * each megabyte. Code parses at more than a megabyte a second; text made to
 * cost the parser does not (a file of nothing but line continuations takes
 * it 15 s at 80 KB and four minutes at 300 KB). A file that runs out is not
 * read, and is named with why.
 */
const PARSE_MICROS = 2_000_000;
const PARSE_MICROS_PER_CHARACTER = 8;

/** The parser's tree of a file, or an error that says the parser ran out of time. */
function parsed(content: string): { walk(): TreeCursor } {
  const parser = getParser();
  const own = PARSE_MICROS + content.length * PARSE_MICROS_PER_CHARACTER;
  // A file the time ran out on is read once more with a longer watch, and the parser's is stretched as the reading's is
  const budget = stretched(own);
  parser.setTimeoutMicros(budget);
  const tree = parser.parse(content);
  if (tree) return tree;
  parser.reset();
  throw new OutOfTime(`the parser did not finish it in the ${Math.round(own / 1_000_000)} s a file of its size is given`);
}

let parser: TSParser | undefined;

/** The parser forgets a parse it did not finish: without this the next file's parse resumes where that one stopped. */
export function forgetPythonParse(): void {
  parser?.reset();
}

function getParser(): TSParser {
  if (!parser) {
    const Parser = require('tree-sitter') as new () => TSParser;
    parser = new Parser();
    parser.setLanguage(require('tree-sitter-python'));
  }
  return parser;
}

const PY_PROVIDERS: Array<[RegExp, LlmProvider]> = [
  [/^openai(\.|$)/, 'openai'],
  [/^anthropic(\.|$)/, 'anthropic'],
  [/^google\.(generativeai|genai)(\.|$)/, 'google'],
  [/^vertexai(\.|$)/, 'google'],
  [/^mistralai(\.|$)/, 'mistral'],
  [/^cohere(\.|$)/, 'cohere'],
  [/^groq(\.|$)/, 'groq'],
  [/^ollama(\.|$)/, 'ollama'],
  [/^(langchain|langchain_[a-z]+)(\.|$)/, 'langchain'],
  [/^llama_index(\.|$)/, 'llamaindex'],
  [/^boto3$/, 'bedrock'],
];
const PY_CLIENTS = new Set(['OpenAI', 'AsyncOpenAI', 'AzureOpenAI', 'AsyncAzureOpenAI', 'Anthropic', 'AsyncAnthropic', 'AnthropicBedrock', 'Mistral', 'Groq', 'AsyncGroq', 'Client', 'ClientV2']);
const PY_CHAINS: Array<{ re: RegExp; api: string; provider?: LlmProvider }> = [
  { re: /\.messages\.(create|stream)$/, api: 'messages.create', provider: 'anthropic' },
  { re: /\.chat\.completions\.(create|parse)$/, api: 'chat.completions.create', provider: 'openai' },
  { re: /\.responses\.(create|parse)$/, api: 'responses.create', provider: 'openai' },
  { re: /\.(generate_content|generate_content_async)$/, api: 'generate_content', provider: 'google' },
  { re: /\.chat\.complete(_async)?$/, api: 'chat.complete', provider: 'mistral' },
];

function isDynamic(n: TSNode | null | undefined): boolean {
  if (!n) return false;
  if (n.type === 'string') return n.namedChildren.some((c) => c.type === 'interpolation');
  if (n.type === 'concatenated_string') return n.namedChildren.some(isDynamic);
  return n.type !== 'integer' && n.type !== 'float';
}

/** Whether a value is written as nothing: `None`, or a condition between two of them. */
function isNone(value: TSNode): boolean {
  if (value.type === 'parenthesized_expression') return value.namedChildren.length === 1 && isNone(value.namedChildren[0]!);
  if (value.type === 'conditional_expression') return isNone(value.namedChildren[0]!) && isNone(value.namedChildren[2]!);
  return value.type === 'none';
}

/**
 * Whether a value is there on one branch of a condition and `None` on the other
 * (`4096 if big else None`). A condition that asks about the value itself hands on
 * what it was given, which is not this.
 */
function onOneBranchOnly(value: TSNode): boolean {
  if (value.type === 'parenthesized_expression') return value.namedChildren.length === 1 && onOneBranchOnly(value.namedChildren[0]!);
  if (value.type !== 'conditional_expression' || value.namedChildren.length !== 3) return false;
  const [whenTrue, condition, whenFalse] = value.namedChildren as [TSNode, TSNode, TSNode];
  if (isNone(whenTrue) === isNone(whenFalse)) return false;
  return !condition.text.includes((isNone(whenTrue) ? whenFalse : whenTrue).text);
}

/** The keyword arguments a call sets. One written as `None` is not set, in every reader. */
function kwargs(call: TSNode): Map<string, TSNode> {
  const out = new Map<string, TSNode>();
  for (const [name, value] of keywordArguments(call)) if (!isNone(value)) out.set(name, value);
  return out;
}

/** The parts of a complexity count that a node type adds, and how its children nest. */
function pythonComplexity(fn: TSNode): number {
  let total = 0;
  const v = (n: TSNode, nesting: number): void => {
    if (n !== fn && (n.type === 'function_definition' || n.type === 'class_definition' || n.type === 'lambda')) return;
    const each = (level: (c: TSNode) => number): void => n.namedChildren.forEach((c) => v(c, level(c)));
    switch (n.type) {
      case 'if_statement':
      case 'for_statement':
      case 'while_statement':
      case 'except_clause':
      case 'match_statement':
        total += 1 + nesting;
        return each((c) => (c.type === 'block' || c.type === 'case_clause' ? nesting + 1 : nesting));
      case 'elif_clause':
      case 'else_clause':
        // `else` of an if, a loop or a try: one, no nesting of its own
        total += 1;
        return each((c) => (c.type === 'block' ? nesting + 1 : nesting));
      case 'conditional_expression':
        total += 1 + nesting;
        return each(() => nesting + 1);
      case 'boolean_operator': {
        const op = n.childForFieldName('operator')?.type;
        const parent = n.parent;
        if (!(parent?.type === 'boolean_operator' && parent.childForFieldName('operator')?.type === op)) total += 1;
        return each(() => nesting);
      }
      case 'for_in_clause':
      case 'if_clause':
        total += 1;
        return each(() => nesting);
      default:
        return each(() => nesting);
    }
  };
  fn.namedChildren.forEach((c) => v(c, 0));
  return total;
}

/** The modules GraphQL servers are written with. */
const GRAPHQL_MODULE = /^(graphene|graphene_\w+|strawberry|ariadne)(\.|$)/;
/** How Graphene names the functions that answer a field. */
const GRAPHQL_RESOLVER = /(^|\.)(resolve_\w+|mutate|mutate_and_get_payload)$/;
/** What makes a function one of Strawberry's or Ariadne's. */
const GRAPHQL_DECORATOR = /^@(strawberry\.(field|mutation|subscription)|\w+\.field)\b/;

/** How much of a call is kept to show it. */
const SNIPPET = 160;

/** A test of `TYPE_CHECKING` is short: a longer condition is not read for one. */
const TYPE_CHECK_LENGTH = 200;
const NOT_TYPE_CHECKING = /^\(*\s*not\s+\(*\s*(?:\w+\.)*TYPE_CHECKING\s*\)*\s*\)*$/;

/**
 * Whether a statement stands where only the type checker goes: under `if
 * TYPE_CHECKING:` (or `typing.TYPE_CHECKING`) and not in its `else`, or in
 * the `else` of `if not TYPE_CHECKING:` and not under it.
 */
function forTheTypeChecker(n: TSNode): boolean {
  for (let at = n.parent, below: TSNode = n; at; below = at, at = at.parent) {
    if (at.type === 'function_definition' || at.type === 'class_definition') return false;
    if (at.type !== 'if_statement') continue;
    const condition = at.childForFieldName('condition');
    if (!condition || condition.endIndex - condition.startIndex > TYPE_CHECK_LENGTH || !/\bTYPE_CHECKING\b/.test(condition.text)) continue;
    const negated = NOT_TYPE_CHECKING.test(condition.text);
    if (at.childForFieldName('consequence') === below) return !negated;
    // The `else` of a test that has no `elif`: what runs when the test fails
    if (below.type === 'else_clause' && !at.namedChildren.some((c) => c.type === 'elif_clause')) return negated;
  }
  return false;
}

/** A function or class being read, or the module: what the facts found inside it are attributed to. */
interface Scope {
  name: string;
  tryDepth: number;
  node: TSNode | null;
  async: boolean;
  sql: KeptSql;
  /** What its return statements give an object of; undefined among them for one nobody can say. */
  gives: Set<string | undefined>;
  /** The names of the file's top level it gives values to (`global client`). */
  globals: Set<string>;
}

/** A scope as it is entered. */
const entered = (at: Pick<Scope, 'name' | 'node' | 'async' | 'sql'>): Scope => ({ ...at, tryDepth: 0, gives: new Set(), globals: new Set() });

/** A call being read: its callee as written, and its arguments. */
interface CallSite { node: TSNode; text: string; kw: Map<string, TSNode>; args: TSNode[] }

const ROUTE_DECORATOR = /^(\w+)\.(get|post|put|patch|delete|route|api_route)$/;
/** Decorators that hand a function requests of another kind than a route's: a connection kept open, and what runs around every request or on a failed one. */
const HOOK_DECORATOR = /^\w+\.(websocket|websocket_route|middleware|exception_handler|errorhandler|app_errorhandler|before_request|before_app_request|after_request|after_app_request|teardown_request)$/;
/** Whether a method is what an ASGI server runs for each request: `__call__(self, scope, receive, send)`, or `dispatch` of Starlette's `BaseHTTPMiddleware`. */
function isMiddleware(method: TSNode, cls: TSNode): boolean {
  const name = method.childForFieldName('name')?.text;
  if (name === 'dispatch') return /\bBaseHTTPMiddleware\b/.test(cls.childForFieldName('superclasses')?.text ?? '');
  return name === '__call__' && handedParameters(method).map((p) => p.name).join() === 'scope,receive,send';
}
/** What a router or an application made in another file is called, when its name is all there is to go by. */
const ROUTER_NAME = /^(app|router|api|bp|blueprint|[a-z_]+_router|[a-z_]+_bp)$/;
/** How a router is given its address: where the call takes the router and the prefix, and whether the prefix takes the place of the router's own. */
const MOUNTS: ReadonlyMap<string, { router: number; named: string; at: number; prefix: string; replaces?: true }> = new Map([
  ['include_router', { router: 0, named: 'router', at: Infinity, prefix: 'prefix' }],
  ['register_blueprint', { router: 0, named: 'blueprint', at: Infinity, prefix: 'url_prefix', replaces: true }],
  ['mount', { router: 1, named: 'app', at: 0, prefix: 'path' }],
]);
/** What makes one, in FastAPI and Flask. */
const MAKES_ROUTER = /(^|\.)(FastAPI|APIRouter|Flask|Blueprint)$/;
/** Whether a route or a router is made with `include_in_schema=False`: FastAPI leaves it out of the description it builds. */
const saysNotInSchema = (call: TSNode): boolean => keywordArguments(call).get('include_in_schema')?.text === 'False';

/**
 * One Python file read for its facts: the syntax tree walked once, each kind
 * of node read by its own method. Cognitive complexity (Campbell, 2017) is
 * counted as for TypeScript: breaks in the flow, weighted by nesting.
 */
class PythonFile {
  readonly out: TsFileFacts = {
    symbols: [], imports: [], exports: [], endpoints: [], outbound: [], llmClients: [], llmCalls: [], envVars: [],
    secrets: [], dangerous: [], errorHandling: [], performance: [], requestHooks: [], calls: [], handedOn: [], objects: [], routers: [], mounts: [], accessibility: [], objectReconstructions: [], urlLists: [], views: [], routeModules: [], routeConfigs: [], frameworks: new Set(),
  };
  /** A local name → the module it was imported from. */
  private readonly importedFrom = new Map<string, string>();
  private readonly clients = new Map<string, { provider: LlmProvider; timeout: Presence }>();
  /** The applications and routers the file makes, by name: where each is made, what its routes' paths start with, and whether they are in the API's description. */
  private readonly routers = new Map<string, { line: number; prefix: string; hidden: boolean }>();
  /** What each name an import gives stands for: `run` of `from subprocess import run` is `subprocess.run`. */
  private readonly origins = new Map<string, string>();
  private readonly carried: PythonCarried;
  /** What the file's top level gives a name. */
  private readonly declared: Declared;
  private readonly reading: CallReading;
  private readonly calls: PythonCallRecorder;
  private readonly stack: Scope[];
  private readonly urlGuards: UrlGuards;

  constructor(private readonly path: string, private readonly content: string, /** The file's syntax tree: what module-level code is read from. */ private readonly root: TSNode, private readonly followed: boolean) {
    this.carried = new PythonCarried(root, this.importedFrom);
    this.declared = (name) => this.carried.scopes.declaredAtTop(name);
    this.calls = new PythonCallRecorder(this.out, (callee) => this.carried.named(callee), (n) => this.loc(n));
    const { carried, origins, importedFrom } = this;
    let database: boolean | undefined;
    // Each call is asked its name by every kind of call it may be
    const known: { callee?: TSNode; name?: string | undefined } = {};
    this.reading = {
      carried, fullName: (callee) => {
        if (known.callee !== callee) { known.callee = callee; known.name = fullName(callee, origins, (name) => carried.scopes.isGiven(name, carried.givenTo(name))); }
        return known.name;
      },
      mounts: /\.mount\(/.test(content),
      get database() { return database ??= speaksToDatabase(importedFrom.values()); },
    };
    this.stack = [entered({ name: '<module>', node: null, async: false, sql: new KeptSql(this.carried) })];
    this.urlGuards = new UrlGuards(content, () => ({ text: pythonCodeText(root), from: root.startIndex }));
  }

  read(): TsFileFacts {
    const { root } = this;
    this.visit(root);
    this.calls.finish();
    for (const [, mod] of this.importedFrom) {
      const fw = /^(fastapi|flask|django)(\.|$)/.exec(mod)?.[1];
      if (fw) this.out.frameworks.add(fw);
      // The REST framework is Django's
      if (/^rest_framework(\.|$)/.test(mod)) this.out.frameworks.add('django');
    }
    Object.assign(this.out, readDjango(this.path, root));
    appendAll(this.out.secrets, scanSecrets(this.path, this.content));
    return this.out;
  }

  private loc(n: TSNode): FactLocation {
    return { file: this.path, line: n.startPosition.row + 1, column: n.startPosition.column + 1, endLine: n.endPosition.row + 1 };
  }

  private top(): Scope {
    return this.stack[this.stack.length - 1]!;
  }

  /** The function whose calls the code here is counted for: a class's body and the module's run once, at load. */
  private get runsIn(): string {
    for (let i = this.stack.length - 1; i > 0; i--) if (this.stack[i]!.node?.type === 'function_definition') return this.stack[i]!.name;
    return '<module>';
  }

  private enclosing(): { enclosingSymbol?: string } {
    return this.top().name !== '<module>' ? { enclosingSymbol: this.top().name } : {};
  }

  private visit(n: TSNode): void {
    if (this.followed) this.carried.enter(n);
    this.look(n);
    if (!this.followed) return;
    this.carried.leave(n);
    if (n.type === 'assignment' || n.type === 'augmented_assignment' || n.type === 'call') this.given(n);
    if (n.type === 'assignment') this.keeps(n);
    else if (n.type === 'return_statement' && n.namedChildren[0] && n.namedChildren[0].type !== 'none') this.top().gives.add(this.carried.classOf(n.namedChildren[0]));
    else if (n.type === 'global_statement') for (const name of n.namedChildren) this.top().globals.add(name.text);
  }

  /** An object kept under a name of the file's top level (`orders = OrderService()`): what the name is, wherever it is imported. */
  private keeps(n: TSNode): void {
    const name = n.childForFieldName('left');
    const value = n.childForFieldName('right');
    if (name?.type !== 'identifier' || !(this.stack.length === 1 || this.top().globals.has(name.text))) return;
    const of = classIn(n.childForFieldName('type'), this.declared) ?? (value ? this.carried.classOf(value) : undefined);
    if (of !== undefined && of !== name.text) this.out.objects.push({ name: name.text, of, loc: this.loc(n) });
  }

  /** A name is given a text, or a list one is put into: the SQL it now holds. */
  private given(n: TSNode): void {
    if (n.type === 'call') {
      const callee = n.childForFieldName('function')!;
      const list = callee.childForFieldName('object');
      const [value] = positional(n);
      if (list?.type === 'identifier' && value && PUTS_IN.has(callee.childForFieldName('attribute')?.text ?? '')) this.top().sql.given(list.text, value, value);
      return;
    }
    const target = n.childForFieldName('left');
    const value = n.childForFieldName('right');
    if (target?.type === 'identifier' && value) this.top().sql.given(target.text, value, n);
  }

  private look(n: TSNode): void {
    switch (n.type) {
      case 'import_statement':
        this.importStatement(n);
        break;
      case 'import_from_statement':
        this.importFrom(n);
        break;
      case 'class_definition':
      case 'function_definition':
        return this.definition(n);
      case 'try_statement':
        return this.tryStatement(n);
      case 'for_statement':
        this.loop(n);
        break;
      case 'call':
        this.call(n);
        break;
      case 'subscript':
        this.subscript(n);
        break;
      case 'assignment':
        this.assignment(n);
        this.router(n);
        break;
      default:
        break;
    }
    for (const c of n.namedChildren) this.visit(c);
  }

  /**
   * An import, as the file writes it. One made for the type checker alone
   * (`if TYPE_CHECKING:`) is not made when the code runs, and one written
   * inside a function is made when the function is called, not when the
   * module is loaded: the two ways a Python project keeps two modules that
   * name each other from being a cycle.
   */
  private addImport(module: string, n: TSNode, bindings: Record<string, string>, names?: string[]): void {
    const relative = module.startsWith('.');
    const top = module.replace(/^\.+/, '').split('.')[0] ?? module;
    let resolved: string | undefined;
    if (relative) {
      const dots = /^\.+/.exec(module)![0].length;
      let dir = posix.dirname(this.path);
      for (let i = 1; i < dots; i++) dir = posix.dirname(dir);
      const rest = module.slice(dots).replace(/\./g, '/');
      resolved = posix.normalize(rest ? `${dir}/${rest}` : dir);
    }
    this.out.imports.push({
      file: this.path, specifier: module, kind: relative ? 'relative' : PY_STDLIB.has(top) ? 'builtin' : 'package',
      ...(relative ? { resolved } : PY_STDLIB.has(top) ? {} : { packageName: top.toLowerCase() }),
      typeOnly: forTheTypeChecker(n), dynamic: this.stack.some((scope) => scope.node?.type === 'function_definition'),
      ...(names ? { names } : {}), ...(Object.keys(bindings).length > 0 ? { bindings } : {}), loc: this.loc(n),
    });
  }

  private importStatement(n: TSNode): void {
    for (const c of n.namedChildren) {
      const aliased = c.type === 'aliased_import';
      const name = aliased ? c.childForFieldName('name')?.text : c.text;
      const alias = aliased ? c.childForFieldName('alias')?.text : c.text.split('.')[0];
      if (!name) continue;
      // `import app.db` is called as it is written, `app.db.run()`
      this.addImport(name, n, { [aliased && alias ? alias : name]: '*' });
      if (!alias) continue;
      this.importedFrom.set(alias, name);
      this.origins.set(alias, aliased ? name : alias);
    }
  }

  private importFrom(n: TSNode): void {
    const mod = n.childForFieldName('module_name')?.text;
    if (!mod) return;
    // What it takes from the module, by the module's own names: one of them may be a module of the package
    // (a comment may stand among the names of an import written over several lines)
    const taken = n.namedChildren.slice(1).filter((c) => c.type !== 'comment');
    const names = taken.flatMap((c) => (c.type === 'wildcard_import' ? ['*'] : (c.type === 'aliased_import' ? c.childForFieldName('name')?.text : c.text) ?? []));
    const bindings: Record<string, string> = {};
    for (const c of taken) {
      const local = c.type === 'aliased_import' ? c.childForFieldName('alias')?.text : c.text;
      const name = c.type === 'aliased_import' ? c.childForFieldName('name')?.text : c.text;
      if (!local || !name || c.type === 'wildcard_import') continue;
      bindings[local] = name;
      this.importedFrom.set(local, mod);
      this.origins.set(local, `${mod}.${name}`);
    }
    this.addImport(mod, n, bindings, names);
  }

  /** The provider a name stands for, from the module it was imported from. */
  private providerOf(name: string | undefined): LlmProvider | undefined {
    if (!name) return undefined;
    const mod = this.importedFrom.get(name);
    return mod ? PY_PROVIDERS.find(([re]) => re.test(mod))?.[1] : undefined;
  }

  /** A class or a function: a symbol, the endpoints its decorators declare, and the scope of what is inside it. */
  private definition(n: TSNode): void {
    const name = n.childForFieldName('name')?.text ?? '<anonymous>';
    const parentQ = this.stack.filter((s) => s.name !== '<module>').map((s) => s.name.split('.').pop()).join('.');
    const q = parentQ ? `${parentQ}.${name}` : name;
    const isFn = n.type === 'function_definition';
    const isAsync = isFn && n.children[0]?.type === 'async';
    const l = this.loc(n);
    const kind = !isFn ? 'class' : this.stack.some((s) => s.node?.type === 'class_definition') ? 'method' : 'function';
    this.out.symbols.push({
      id: stableId('symbol', this.path, q), kind,
      name, qualifiedName: `${this.path}#${q}`, loc: l, exported: !name.startsWith('_'),
      async: isAsync,
      lineCount: (l.endLine ?? l.line) - l.line + 1, complexity: isFn ? pythonComplexity(n) : 0,
      parameterCount: isFn ? (n.childForFieldName('parameters')?.namedChildren.filter((p) => p.text !== 'self' && p.text !== 'cls').length ?? 0) : 0,
      ...declaredTypes(n, this.declared),
    });
    const decorated = n.parent?.type === 'decorated_definition' ? n.parent : null;
    if (isFn && decorated) this.routes(n, decorated, q);
    if (isFn && this.followed) this.hooks(n, decorated, q);
    const around = this.runsIn;
    const scope = entered({ name: q, node: n, async: isAsync, sql: new KeptSql(this.carried) });
    this.stack.push(scope);
    if (isFn && this.followed) {
      this.carried.entered(n, q);
      this.dependencies(n, q);
      this.resolver(n, decorated, q);
      // A function written inside another runs when it does, or later
      if (around !== '<module>') this.out.calls.push({ from: around, to: `${this.path}#${q}`, kind: 'reference', loc: l });
    }
    const symbol = this.out.symbols[this.out.symbols.length - 1]!;
    for (const c of n.namedChildren) this.visit(c);
    this.stack.pop();
    if (isFn && this.followed) this.learned(n, symbol, scope);
  }

  /** What the walk through a function's body told of it: what it gives back, what it keeps, and whether it reads the request. */
  private learned(fn: TSNode, symbol: SymbolFact, { name: q, gives }: Scope): void {
    if (!fn.childForFieldName('return_type') && gives.size === 1) for (const cls of gives) if (cls !== undefined) symbol.returns = cls;
    const back = this.carried.givenBack(fn, q);
    if (back.length > 0) symbol.givesBack = distinctValues(back);
    // One that reads the request itself says nothing of its own
    if (!this.carried.onRequests.has(fn)) Object.assign(symbol, ownTextOf(fn));
    if (this.guards(fn)) symbol.guardsUrl = true;
    if (keepsResult(fn)) symbol.keepsResult = true;
    // A request runs it, and no route names it: a view of a kind that is not read, or what one calls
    const handler = `${this.path}#${q}`;
    const named = (e: { handler?: string }): boolean => e.handler === handler;
    if (this.carried.answers(fn) && !this.out.endpoints.some(named) && !this.out.requestHooks.some(named)) this.out.requestHooks.push({ hook: `${q}()`, handler, loc: symbol.loc });
  }

  /** A function the framework runs for requests that no route names: by its decorator (`@app.websocket("/ws")`, `@app.middleware("http")`), or as a middleware of ASGI's. */
  private hooks(fn: TSNode, decorated: TSNode | null, q: string): void {
    const by = decorated?.namedChildren.find((d) => {
      const made = d.type === 'decorator' ? d.namedChildren[0] : undefined;
      return HOOK_DECORATOR.test((made?.type === 'call' ? made.childForFieldName('function') : made)?.text ?? '');
    });
    const cls = this.stack[this.stack.length - 1]?.node;
    const hook = by ? by.text.slice(1).split('\n')[0]!.slice(0, 80) : cls?.type === 'class_definition' && isMiddleware(fn, cls) ? `the middleware ${cls.childForFieldName('name')?.text ?? ''}` : undefined;
    if (hook !== undefined) this.out.requestHooks.push({ hook, handler: `${this.path}#${q}`, loc: this.loc(by ?? fn) });
  }

  /** The functions that fill a function's parameters when a request comes in (`Depends(current_user)`): a request runs them too. */
  private dependencies(fn: TSNode, q: string): void {
    for (const p of handedParameters(fn)) {
      const fills = dependencyOf(p, this.declared);
      const by = fills && positional(fills)[0];
      const handler = by && chainOf(unwrapped(by));
      if (by) this.calls.filledBy(q, [by]);
      if (fills && handler) this.out.requestHooks.push({ hook: fills.text.slice(0, 80), handler, filled: true, loc: this.loc(fills) });
    }
  }

  /**
   * A function that answers a GraphQL field: its arguments are the query's.
   * Graphene's `resolve_name(root, info, …)` and `mutate(root, info, …)`,
   * and those a decorator of Strawberry's or Ariadne's makes one.
   */
  private resolver(fn: TSNode, decorated: TSNode | null, q: string): void {
    const parameters = handedParameters(fn);
    const info = parameters.findIndex((p) => p.name === 'info');
    const named = info >= 0 && GRAPHQL_RESOLVER.test(q) && this.stack.some((s) => s.node?.type === 'class_definition');
    const by = decorated?.namedChildren.find((d) => d.type === 'decorator' && GRAPHQL_DECORATOR.test(d.text));
    if ((!named && !by) || ![...this.importedFrom.values()].some((m) => GRAPHQL_MODULE.test(m))) return;
    // What it is called on comes before `info`; the rest are the field's arguments
    const inputs = parameters.flatMap((p, at) => (at <= info || (info < 0 && /^(root|parent|obj|_)$/.test(p.name)) || isPlain(p, this.declared) ? [] : [at]));
    if (inputs.length > 0) this.out.requestHooks.push({ hook: `the GraphQL field ${q.split('.').pop()!.replace(/^resolve_/, '')}`, handler: `${this.path}#${q}`, inputParameters: inputs, loc: this.loc(fn) });
  }

  /** An application or a router the file makes (`users = APIRouter(prefix="/users")`, `bp = Blueprint("x", __name__, url_prefix="/x")`). */
  private router(n: TSNode): void {
    const made = n.childForFieldName('right');
    const name = n.childForFieldName('left')?.text;
    if (!name || made?.type !== 'call' || !MAKES_ROUTER.test(made.childForFieldName('function')?.text ?? '')) return;
    const kw = keywordArguments(made);
    const prefix = strValue(kw.get('prefix') ?? kw.get('url_prefix')) ?? '';
    const { line } = this.loc(n);
    this.routers.set(name, { line, prefix, hidden: saysNotInSchema(made) });
    this.out.routers.push({ router: `${name}@${line}`, known: [name], ...(prefix !== '' ? { prefix } : {}), loc: this.loc(n) });
  }

  /** `app.include_router(users, prefix="/users")`, `app.register_blueprint(users, url_prefix="/users")`, `app.mount("/users", users)`: a router is given its address. */
  private mounts(call: TSNode): void {
    const callee = call.childForFieldName('function')!;
    const how = callee.type === 'attribute' ? MOUNTS.get(callee.childForFieldName('attribute')?.text ?? '') : undefined;
    const onto = how && callee.childForFieldName('object');
    if (!how || !onto) return;
    const args = positional(call);
    const kw = keywordArguments(call);
    const router = args[how.router] ?? kw.get(how.named);
    const named = router && chainOf(unwrapped(router));
    if (named === undefined || named.startsWith('.')) return;
    const given = kw.get(how.prefix) ?? args[how.at];
    const isGiven = given !== undefined && given.type !== 'none';
    const prefix = isGiven ? strValue(given) : '';
    const made = (name: string): string => { const line = this.routers.get(name)?.line; return line === undefined ? name : `${name}@${line}`; };
    this.out.mounts.push({ router: made(named), onto: made(onto.text), ...(prefix !== undefined ? { prefix } : {}), ...(how.replaces && isGiven ? { replaces: true as const } : {}), loc: this.loc(call) });
  }

  /** The endpoints a function's decorators declare (`@app.get("/x")`, `@bp.route("/x", methods=[…])`). */
  private routes(fn: TSNode, decorated: TSNode, q: string): void {
    for (const d of decorated.namedChildren.filter((c) => c.type === 'decorator')) {
      const call = d.namedChildren[0];
      if (call?.type !== 'call') continue;
      const m = ROUTE_DECORATOR.exec(call.childForFieldName('function')?.text ?? '');
      const own = strValue(positional(call)[0]);
      if (!m || own === undefined) continue;
      // A router the file makes takes any name; one it is given, a name that says it is one
      const made = this.routers.get(m[1]!);
      if (!made && !ROUTER_NAME.test(m[1]!)) continue;
      const route = `${made?.prefix ?? ''}${own}`;
      const router = `${m[1]}${made ? `@${made.line}` : ''}`;
      const modules = [...this.importedFrom.values()];
      const fwk = modules.some((v) => v.startsWith('fastapi')) ? 'fastapi' : modules.some((v) => v.startsWith('flask')) ? 'flask' : 'unknown';
      const hidden = saysNotInSchema(call) || made?.hidden;
      const params = fn.childForFieldName('parameters')?.text ?? '';
      const body = bodyUse(pythonCodeText(fn.childForFieldName('body') ?? fn), fwk === 'fastapi' ? params : '');
      // FastAPI fills every parameter from the request but those that say otherwise
      const inputs = fwk === 'fastapi' ? handedParameters(fn).flatMap((p, at) => (isPlain(p, this.declared) ? [] : [at])) : [];
      for (const method of this.routeMethods(m[2]!, call)) {
        this.out.endpoints.push({
          id: stableId('endpoint', this.path, method, route, fn.startIndex), method, path: route, framework: fwk, loc: this.loc(d), handler: `${this.path}#${q}`,
          router, ...(hidden ? { hidden } : {}), ...(inputs.length > 0 ? { inputParameters: inputs } : {}),
          readsBody: body.reads ? 'present' : 'absent',
          hasValidation: body.checks || (fwk !== 'fastapi' && /validate|schema|marshmallow|pydantic/i.test(pythonCodeText(decorated))),
        });
      }
      if (fwk !== 'unknown') this.out.frameworks.add(fwk);
    }
  }

  /** The methods a route decorator answers: its own (`@app.post`), or those `methods=` lists (GET when it lists none). */
  private routeMethods(decorator: string, call: TSNode): string[] {
    if (decorator !== 'route' && decorator !== 'api_route') return [decorator.toUpperCase()];
    const methods = kwargs(call).get('methods');
    return methods ? [...methods.text.matchAll(/["']([A-Za-z]+)["']/g)].map((x) => x[1]!.toUpperCase()) : ['GET'];
  }

  /** A try: what its body calls is handled; an except that does nothing and says nothing swallows the error. */
  private tryStatement(n: TSNode): void {
    const body = n.childForFieldName('body');
    this.top().tryDepth++;
    if (body) this.visit(body);
    this.top().tryDepth--;
    for (const c of n.namedChildren) {
      if (c === body) continue;
      if (c.type === 'except_clause' && this.swallows(c)) this.out.errorHandling.push({ kind: 'empty_catch', loc: this.loc(c), ...this.enclosing() });
      this.visit(c);
    }
  }

  /** Whether an except clause is empty (or only `pass`) with no comment saying why. */
  private swallows(clause: TSNode): boolean {
    const block = clause.namedChildren.find((x) => x.type === 'block');
    const stmts = block?.namedChildren.filter((x) => x.type !== 'comment') ?? [];
    const commented = block?.namedChildren.some((x) => x.type === 'comment') || /#/.test(clause.text.split('\n').slice(1).join('\n'));
    return !commented && (stmts.length === 0 || (stmts.length === 1 && stmts[0]!.type === 'pass_statement'));
  }

  /** A `for` loop whose awaited work could run together (./python-loops.ts). */
  private loop(n: TSNode): void {
    if (awaitsParallelWork(n)) {
      this.out.performance.push({ kind: 'await_in_loop', detail: n.text.split('\n')[0]!.slice(0, 80), loc: this.loc(n), ...this.enclosing() });
    }
  }

  private call(n: TSNode): void {
    const site: CallSite = { node: n, text: n.childForFieldName('function')?.text ?? '', kw: kwargs(n), args: positional(n) };
    this.llmClient(site);
    this.llmCall(site);
    this.outboundRequest(site);
    this.envRead(site);
    this.dangerousCall(site);
    if (this.followed) this.calls.call(n, this.runsIn);
    if (this.followed) this.calls.handsOn(n, this.runsIn, this.carried, { guardsUrl: () => this.guardsUrl(), sqlIn: (e) => { const built = this.top().sql.builtAs(e, e); return built && { text: built.text.slice(0, SNIPPET), loc: this.loc(built) }; } });
    this.blockingWork(n);
    this.mounts(n);
  }

  /** A call that holds the thread until it is done, in a function: whether anything waits for it is the rule's to ask. */
  private blockingWork(n: TSNode): void {
    const { runsIn } = this;
    if (!this.followed || runsIn === '<module>') return;
    const blocking = blockingCall(n, this.fullReceiver(n.childForFieldName('function')!));
    const inAsync = this.top().async;
    // One small file read by a helper is not worth a thread of its own
    if (!blocking || (blocking.onDisk && !inAsync)) return;
    this.out.performance.push({ kind: 'blocking_call', detail: blocking.api, loc: this.loc(n), ...this.enclosing(), inAsync, runsIn, ...(blocking.onDisk ? { onDisk: true as const } : {}), ...(runsOnce(n) ? { once: true } : {}) });
  }

  /** What a call names, by the full name of its module; of a method, by the class of what it is called on (`sqlalchemy.orm.Session.execute`). */
  private fullReceiver(callee: TSNode): string | undefined {
    const named = this.carried.named(callee);
    if (named === undefined || named === chainOf(callee)) return this.reading.fullName(callee);
    const [root = '', ...rest] = named.split('.');
    return [this.origins.get(root) ?? root, ...rest].join('.');
  }

  /** An LLM client being constructed (`OpenAI(timeout=…)`), remembered under the name it is bound to. */
  private llmClient({ node, text, kw }: CallSite): void {
    const rootName = text.split('.')[0];
    const last = text.split('.').pop() ?? '';
    if (!PY_CLIENTS.has(last)) return;
    const provider = this.providerOf(text.includes('.') ? rootName : last) ?? this.providerOf(rootName);
    if (!provider) return;
    const parent = node.parent;
    const binding = parent?.type === 'assignment' ? parent.childForFieldName('left')?.text : undefined;
    const timeout: Presence = kw.has('timeout') || kw.has('http_client') ? 'present' : node.text.includes('**') ? 'unknown' : 'absent';
    const maxRetries = kw.get('max_retries');
    this.out.llmClients.push({
      id: stableId('llm_client', this.path, node.startIndex), provider: last.startsWith('Azure') || last.startsWith('AsyncAzure') ? 'azure_openai' : provider, timeout, loc: this.loc(node),
      ...(binding ? { binding } : {}), ...(maxRetries?.type === 'integer' ? { maxRetries: Number(maxRetries.text) } : {}),
    });
    if (binding) this.clients.set(binding, { provider, timeout });
  }

  /** A call to a model (`client.messages.create(…)`), with what its arguments and its function say about it. */
  private llmCall({ node, text, kw }: CallSite): void {
    const chain = PY_CHAINS.find((c) => c.re.test(text));
    if (!chain) return;
    const client = this.clients.get(text.split('.').slice(0, text.startsWith('self.') ? 2 : 1).join('.'));
    const fileProviders = new Set([...this.importedFrom.values()].flatMap((m) => PY_PROVIDERS.filter(([re]) => re.test(m)).map(([, p]) => p)));
    const provider = client?.provider ?? (fileProviders.size === 1 ? [...fileProviders][0] : undefined) ?? chain.provider;
    if (!provider || !(client || fileProviders.size > 0)) return;
    const model = strValue(kw.get('model'));
    const mt = kw.get('max_tokens') ?? kw.get('max_completion_tokens') ?? kw.get('max_output_tokens');
    const temperature = kw.get('temperature');
    // The function as written, values included (`usage["input_tokens"]` is one), never what its comments say
    const within = this.top().node ?? this.root;
    const fnBody = within ? pythonCodeText(within, 'literals') : this.content;
    const validated = /model_validate|parse_obj|parse_raw|TypeAdapter|\.parse\(|jsonschema|response_format|instructor/.test(fnBody);
    const unbounded = pythonCodeText(node).includes('**') ? 'dynamic' : 'absent';
    this.out.llmCalls.push({
      id: stableId('llm_call', this.path, node.startIndex), provider, api: chain.api,
      ...(model ? { model } : {}), modelDynamic: !model,
      maxTokens: !mt ? unbounded : mt.type === 'integer' ? Number(mt.text) : onOneBranchOnly(mt) ? 'partial' : 'dynamic',
      ...(temperature?.type === 'float' || temperature?.type === 'integer' ? { temperature: Number(temperature.text) } : {}),
      stream: kw.get('stream')?.text === 'True' || /stream/.test(text), usesTools: kw.has('tools') || kw.has('functions'),
      timeout: kw.has('timeout') ? 'present' : client?.timeout ?? 'unknown',
      handled: this.top().tryDepth > 0,
      unvalidatedJsonParse: /json\.loads\(/.test(fnBody) && !validated,
      schemaValidated: validated,
      readsUsage: /\.usage\b|input_tokens|prompt_tokens|usage_metadata/.test(fnBody),
      loc: this.loc(node), ...this.enclosing(),
    });
  }

  /** Whether a function's code shows a check of where an address goes. */
  private guards(fn: TSNode): boolean {
    const body = fn.childForFieldName('body') ?? fn;
    return this.urlGuards.within(body.startIndex, body.endIndex);
  }

  /** Whether the function being read, or one it is written in, shows a check of a URL's host. */
  private guardsUrl(): boolean {
    return this.stack.some((scope) => scope.node?.type === 'function_definition' && this.guards(scope.node));
  }

  /** An outbound HTTP request: who sends it, whether it waits without end, and what decides the host it goes to. */
  private outboundRequest({ node }: CallSite): void {
    const sent = requestSent(node, this.reading);
    if (!sent || !this.importedFrom.size) return;
    const target = strValue(sent.address);
    const deciding = distinctValues(this.carried.inText(sent.address).filter((v) => v.leads));
    this.out.outbound.push({
      id: stableId('outbound', this.path, node.startIndex), api: sent.api, ...(target ? { target } : {}),
      timeout: sent.timeout, handled: this.top().tryDepth > 0,
      ...(deciding.some((v) => !v.parameter) ? { targetFromInput: true } : {}), ...(deciding.length > 0 ? { targetCarries: deciding, ...(sent.connects || this.guardsUrl() ? { targetGuarded: true } : {}) } : {}),
      runsIn: this.runsIn, loc: this.loc(node), ...this.enclosing(),
    });
  }

  private envRead({ node, text, kw, args }: CallSite): void {
    if (text !== 'os.getenv' && text !== 'os.environ.get' && text !== 'environ.get') return;
    const name = strValue(args[0]);
    if (name) this.out.envVars.push({ name, hasDefault: args.length > 1 || kw.has('default'), loc: this.loc(node) });
  }

  /** Calls that run code or a command, run a query put together from text, or turn TLS verification off. */
  private dangerousCall({ node, text, kw, args }: CallSite): void {
    const record = (kind: DangerousCallFact['kind'], dynamic: boolean, values: readonly CarriedValue[], built: TSNode = node): void => {
      const carries = distinctValues(values);
      this.out.dangerous.push({
        kind, dynamic, inputDerived: carries.some((v) => !v.parameter), ...(carries.length > 0 ? { carries, runsIn: this.runsIn } : {}), snippet: built.text.slice(0, SNIPPET), loc: this.loc(built),
      });
    };
    const [first, second] = args;
    if (first && evaluates(node, this.reading)) {
      const values = this.carried.freeInText(first);
      const globalsArg = second ?? kw.get('globals');
      const sandboxed = text === 'exec' && !values.some((v) => !v.parameter)
        && ((globalsArg !== undefined && /sandbox|__builtins__/i.test(globalsArg.text)) || /sandbox/i.test(first.text));
      if (!sandboxed) record('eval', isDynamic(first), values);
    }
    const command = commandRun(node, this.reading);
    if (command && (command.kind === 'child_process_exec' || command.values.length > 0)) record(command.kind, !command.own && isDynamic(command.text), command.values);
    const query = queryRun(node, this.reading);
    if (query) {
      const values = this.carried.freeInText(query.text);
      const built = this.top().sql.builtAs(query.text, node);
      if (built) record('sql_interpolation', true, values, built);
      // Run as it was handed over: whoever built it is asked
      else if (query.database && values.some((v) => v.itself && !v.through)) record('sql_handed', true, values);
      else if (query.piece && values.length > 0) record('sql_interpolation', true, values);
    }
    if (/\.(get|post|put|patch|delete|request)$/.test(text) && kw.get('verify')?.text === 'False') record('tls_verification_disabled', false, []);
  }

  private subscript(n: TSNode): void {
    if (!/^os\.environ$|^environ$/.test(n.childForFieldName('value')?.text ?? '')) return;
    const name = strValue(n.childForFieldName('subscript'));
    if (name) this.out.envVars.push({ name, hasDefault: false, loc: this.loc(n) });
  }

  /** An assignment: a secret-named one bound to a real-looking literal is a secret. */
  private assignment(n: TSNode): void {
    const left = n.childForFieldName('left')?.text ?? '';
    const right = n.childForFieldName('right');
    const lit = strValue(right);
    if (lit && assignsSecret(left.split('.').pop() ?? '', lit)) {
      this.out.secrets.push({ kind: 'password_assignment', preview: redact(lit), loc: this.loc(n) });
    }
  }
}

/**
 * The facts of a Python file.
 *
 * @param followed - Whether calls are followed from it: the calls it makes, and what they hand on, are read only then.
 */
export function extractPython(path: string, content: string, followed = true): TsFileFacts {
  return new PythonFile(path, content, plainTree(parsed(content), content), followed).read();
}

const PY_STDLIB = new Set(('abc argparse array ast asyncio base64 binascii bisect builtins bz2 calendar collections concurrent contextlib contextvars copy csv ctypes dataclasses datetime decimal difflib dis email enum errno fnmatch fractions functools gc getpass gettext glob gzip hashlib heapq hmac html http importlib inspect io ipaddress itertools json keyword logging lzma math mimetypes multiprocessing numbers operator os pathlib pickle platform pprint queue random re sched secrets select shlex shutil signal site socket sqlite3 ssl stat statistics string struct subprocess sys tempfile textwrap threading time timeit tkinter token tokenize traceback types typing unicodedata unittest urllib uuid warnings weakref xml zipfile zlib zoneinfo __future__').split(' '));
