/**
 * Python fact extraction on the tree-sitter syntax tree.
 */

import { createRequire } from 'node:module';
import { posix } from 'node:path';
import { stableId, appendAll } from '@recurrsive/core';
import type { FactLocation, LlmProvider, Presence } from '@recurrsive/core';
import type { TsFileFacts } from './typescript.js';
import { assignsSecret, redact } from './secrets.js';
import { awaitsParallelWork } from './python-loops.js';
import { plainTree, type PyNode, type TreeCursor } from './python-tree.js';
import { keywordArguments, positional, pythonCodeText, strValue } from './python-syntax.js';
import { scanSecrets } from './secrets.js';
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
  // On a machine that kept the reading waiting the file is read once more, and the parser's watch is stretched as the reading's is
  const budget = stretched(own);
  parser.setTimeoutMicros(budget);
  const tree = parser.parse(content);
  if (tree) return tree;
  parser.reset();
  throw new OutOfTime(`the parser did not finish it in the ${Math.round(own / 1_000_000)} s a file of its size is given`, budget / 1000);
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

const PY_INPUT = /\brequest\.(json|form|args|values|data|files|get_json|query_params|path_params|body|headers|cookies|GET|POST)\b|\bsys\.argv\b|\binput\(/;
/** The code of a node with the contents of its string literals blanked (an f-string's interpolations stay). */
function pyCode(n: TSNode): string {
  const chars = n.text.split('');
  const blank = (c: TSNode) => {
    if (c.type === 'string_content') {
      for (let i = c.startIndex - n.startIndex; i < c.endIndex - n.startIndex; i++) chars[i] = ' ';
      return;
    }
    for (const child of c.children) blank(child);
  };
  blank(n);
  return chars.join('');
}

/** The variables a node reads: identifiers in the tree, not attribute names (`x.request`) or string contents. */
function pyVariablesRead(n: TSNode): TSNode[] {
  const out: TSNode[] = [];
  const visit = (c: TSNode) => {
    if (c.type === 'identifier') {
      const parent = c.parent;
      if (!(parent && parent.type === 'attribute' && parent.childForFieldName('attribute') === c)) out.push(c);
      return;
    }
    if (c.type === 'string_content') return;
    for (const child of c.children) visit(child);
  };
  visit(n);
  return out;
}

function pyInput(n: TSNode | null | undefined, tainted: ReadonlyMap<string, number> = new Map()): boolean {
  if (!n) return false;
  const parts = n.type === 'string' ? n.namedChildren.filter((c) => c.type === 'interpolation') : [n];
  return parts.some((p) => PY_INPUT.test(pyCode(p)) || pyVariablesRead(p).some((id) => {
    const from = tainted.get(id.text);
    return from !== undefined && id.startIndex >= from;
  }));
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
interface Scope { name: string; tryDepth: number; node: TSNode | null; async: boolean; tainted: Map<string, number> }

/** A call being read: its callee as written, and its arguments. */
interface CallSite { node: TSNode; text: string; kw: Map<string, TSNode>; args: TSNode[] }

const ROUTE_DECORATOR = /^(\w+)\.(get|post|put|patch|delete|route|api_route)$/;
/** What a router or an application made in another file is called, when its name is all there is to go by. */
const ROUTER_NAME = /^(app|router|api|bp|blueprint|[a-z_]+_router|[a-z_]+_bp)$/;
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
    secrets: [], dangerous: [], errorHandling: [], performance: [], requestHooks: [], calls: [], accessibility: [], objectReconstructions: [], urlLists: [], views: [], routeModules: [], routeConfigs: [], frameworks: new Set(),
  };
  /** A local name → the module it was imported from. */
  private readonly importedFrom = new Map<string, string>();
  private readonly clients = new Map<string, { provider: LlmProvider; timeout: Presence }>();
  /** The applications and routers the file makes, by name: where each is made, what its routes' paths start with, and whether they are in the API's description. */
  private readonly routers = new Map<string, { line: number; prefix: string; hidden: boolean }>();
  private readonly stack: Scope[] = [{ name: '<module>', tryDepth: 0, node: null, async: false, tainted: new Map() }];

  /** The file's syntax tree: what module-level code is read from. */
  private root: TSNode | null = null;

  constructor(private readonly path: string, private readonly content: string) {}

  read(root: TSNode): TsFileFacts {
    this.root = root;
    this.visit(root);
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

  private enclosing(): { enclosingSymbol?: string } {
    return this.top().name !== '<module>' ? { enclosingSymbol: this.top().name } : {};
  }

  private visit(n: TSNode): void {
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
  private addImport(module: string, n: TSNode, names?: string[]): void {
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
      ...(names ? { names } : {}), loc: this.loc(n),
    });
  }

  private importStatement(n: TSNode): void {
    for (const c of n.namedChildren) {
      const aliased = c.type === 'aliased_import';
      const name = aliased ? c.childForFieldName('name')?.text : c.text;
      const alias = aliased ? c.childForFieldName('alias')?.text : c.text.split('.')[0];
      if (!name) continue;
      this.addImport(name, n);
      if (alias) this.importedFrom.set(alias, name);
    }
  }

  private importFrom(n: TSNode): void {
    const mod = n.childForFieldName('module_name')?.text;
    if (!mod) return;
    // What it takes from the module, by the module's own names: one of them may be a module of the package
    // (a comment may stand among the names of an import written over several lines)
    const taken = n.namedChildren.slice(1).filter((c) => c.type !== 'comment');
    const names = taken.flatMap((c) => (c.type === 'wildcard_import' ? ['*'] : (c.type === 'aliased_import' ? c.childForFieldName('name')?.text : c.text) ?? []));
    this.addImport(mod, n, names);
    for (const c of taken) {
      const local = c.type === 'aliased_import' ? c.childForFieldName('alias')?.text : c.text;
      if (local && c.type !== 'wildcard_import') this.importedFrom.set(local, mod);
    }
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
    });
    const decorated = n.parent?.type === 'decorated_definition' ? n.parent : null;
    if (isFn && decorated) this.routes(n, decorated, q);
    this.stack.push({ name: q, tryDepth: 0, node: n, async: isAsync, tainted: new Map() });
    for (const c of n.namedChildren) this.visit(c);
    this.stack.pop();
  }

  /** An application or a router the file makes (`users = APIRouter(prefix="/users")`, `bp = Blueprint("x", __name__, url_prefix="/x")`). */
  private router(n: TSNode): void {
    const made = n.childForFieldName('right');
    const name = n.childForFieldName('left')?.text;
    if (!name || made?.type !== 'call' || !MAKES_ROUTER.test(made.childForFieldName('function')?.text ?? '')) return;
    const kw = keywordArguments(made);
    this.routers.set(name, { line: this.loc(n).line, prefix: strValue(kw.get('prefix') ?? kw.get('url_prefix')) ?? '', hidden: saysNotInSchema(made) });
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
      for (const method of this.routeMethods(m[2]!, call)) {
        this.out.endpoints.push({
          id: stableId('endpoint', this.path, method, route, fn.startIndex), method, path: route, framework: fwk, loc: this.loc(d), handler: `${this.path}#${q}`,
          router, ...(hidden ? { hidden } : {}),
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
    if (/^(open|os\.listdir|os\.path\.exists|time\.sleep)$/.test(site.text) && this.top().async) {
      // Without a call graph for Python, a blocking call is known to run after start only inside an async function
      this.out.performance.push({ kind: 'blocking_call', detail: site.text, loc: this.loc(n), ...this.enclosing(), inAsync: true });
    }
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

  /** Outbound HTTP: requests has no default timeout; httpx defaults to 5s, which `timeout=None` turns off. */
  private outboundRequest({ node, text, kw, args }: CallSite): void {
    const httpm = /^(requests|httpx)\.(get|post|put|patch|delete|head|request)$/.exec(text);
    if (!httpm || !this.importedFrom.has(httpm[1]!)) return;
    const lib = httpm[1] as 'requests' | 'httpx';
    const target = strValue(args[0]);
    const turnedOff = keywordArguments(node).has('timeout') && !kw.has('timeout');
    const stated = kw.has('timeout') || (lib === 'httpx' && !turnedOff);
    this.out.outbound.push({
      id: stableId('outbound', this.path, node.startIndex), api: lib, ...(target ? { target } : {}),
      timeout: stated ? 'present' : node.text.includes('**') ? 'unknown' : 'absent',
      handled: this.top().tryDepth > 0, loc: this.loc(node), ...this.enclosing(),
    });
  }

  private envRead({ node, text, kw, args }: CallSite): void {
    if (text !== 'os.getenv' && text !== 'os.environ.get' && text !== 'environ.get') return;
    const name = strValue(args[0]);
    if (name) this.out.envVars.push({ name, hasDefault: args.length > 1 || kw.has('default'), loc: this.loc(node) });
  }

  /** Calls that run code or a command, build SQL from text, or turn TLS verification off. */
  private dangerousCall({ node, text, kw, args }: CallSite): void {
    const first = args[0];
    const record = (kind: TsFileFacts['dangerous'][number]['kind'], dynamic: boolean, inputDerived: boolean): void => {
      this.out.dangerous.push({ kind, dynamic, inputDerived, snippet: node.text.slice(0, 160), loc: this.loc(node) });
    };
    const fromInput = (): boolean => pyInput(first, this.top().tainted);
    if ((text === 'eval' || text === 'exec') && first) record('eval', isDynamic(first), fromInput());
    if (/^subprocess\.(run|call|check_call|check_output|Popen)$/.test(text) && kw.get('shell')?.text === 'True') record('child_process_exec', isDynamic(first), fromInput());
    if (text === 'os.system' || text === 'os.popen') record('child_process_exec', isDynamic(first), fromInput());
    if (/\.(execute|executemany|raw)$/.test(text) && first && buildsSql(first)) record('sql_interpolation', true, fromInput());
    if (/\.(get|post|put|patch|delete|request)$/.test(text) && kw.get('verify')?.text === 'False') record('tls_verification_disabled', false, false);
  }

  private subscript(n: TSNode): void {
    if (!/^os\.environ$|^environ$/.test(n.childForFieldName('value')?.text ?? '')) return;
    const name = strValue(n.childForFieldName('subscript'));
    if (name) this.out.envVars.push({ name, hasDefault: false, loc: this.loc(n) });
  }

  /** An assignment: a name bound to request input is tainted from here on; a secret-named one bound to a real-looking literal is a secret. */
  private assignment(n: TSNode): void {
    const left = n.childForFieldName('left')?.text ?? '';
    const right = n.childForFieldName('right');
    if (right && PY_INPUT.test(pyCode(right))) {
      for (const id of left.split(',').map((x) => x.trim())) if (/^[A-Za-z_]\w*$/.test(id)) this.top().tainted.set(id, n.endIndex);
    }
    const lit = strValue(right);
    if (lit && assignsSecret(left.split('.').pop() ?? '', lit)) {
      this.out.secrets.push({ kind: 'password_assignment', preview: redact(lit), loc: this.loc(n) });
    }
  }
}

/** Whether an argument is SQL put together from text: an f-string or a concatenation that reads as a statement. */
function buildsSql(arg: TSNode): boolean {
  const assembled = (arg.type === 'string' && isDynamic(arg)) || arg.type === 'binary_operator';
  return assembled && /\b(select|insert|update|delete)\b/i.test(arg.text);
}

export function extractPython(path: string, content: string): TsFileFacts {
  return new PythonFile(path, content).read(plainTree(parsed(content), content));
}

const PY_STDLIB = new Set(('abc argparse array ast asyncio base64 binascii bisect builtins bz2 calendar collections concurrent contextlib contextvars copy csv ctypes dataclasses datetime decimal difflib dis email enum errno fnmatch fractions functools gc getpass gettext glob gzip hashlib heapq hmac html http importlib inspect io ipaddress itertools json keyword logging lzma math mimetypes multiprocessing numbers operator os pathlib pickle platform pprint queue random re sched secrets select shlex shutil signal site socket sqlite3 ssl stat statistics string struct subprocess sys tempfile textwrap threading time timeit tkinter token tokenize traceback types typing unicodedata unittest urllib uuid warnings weakref xml zipfile zlib zoneinfo __future__').split(' '));
