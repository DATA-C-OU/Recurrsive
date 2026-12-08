/**
 * Python fact extraction on the tree-sitter syntax tree.
 */

import { createRequire } from 'node:module';
import { posix } from 'node:path';
import { stableId } from '@recurrsive/core';
import type { FactLocation, LlmProvider, Presence } from '@recurrsive/core';
import type { TsFileFacts } from './typescript.js';
import { looksLikeRealSecret, redact } from './typescript.js';
import { scanSecrets } from './secrets.js';

const require = createRequire(import.meta.url);

/* Minimal structural types for the tree-sitter node API we use. */
interface TSNode {
  type: string;
  text: string;
  startPosition: { row: number; column: number };
  endPosition: { row: number; column: number };
  startIndex: number;
  endIndex: number;
  namedChildren: TSNode[];
  children: TSNode[];
  parent: TSNode | null;
  childForFieldName(name: string): TSNode | null;
}
interface TSParser {
  setLanguage(lang: unknown): void;
  parse(input: string): { rootNode: TSNode };
}

let parser: TSParser | undefined;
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
const SECRET_NAME = /(passw(or)?d|secret|api_?key|access_?token|auth_?token|private_?key|client_?secret)$/i;

function strValue(n: TSNode | null | undefined): string | undefined {
  if (!n || n.type !== 'string') return undefined;
  if (n.namedChildren.some((c) => c.type === 'interpolation')) return undefined;
  const content = n.namedChildren.find((c) => c.type === 'string_content');
  return content ? content.text : n.text.replace(/^[rbuRBU]*("""|'''|"|')/, '').replace(/("""|'''|"|')$/, '');
}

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

function kwargs(call: TSNode): Map<string, TSNode> {
  const out = new Map<string, TSNode>();
  const args = call.childForFieldName('arguments');
  for (const a of args?.namedChildren ?? []) {
    if (a.type === 'keyword_argument') {
      const name = a.childForFieldName('name')?.text;
      const value = a.childForFieldName('value');
      if (name && value) out.set(name, value);
    }
  }
  return out;
}

function positional(call: TSNode): TSNode[] {
  return (call.childForFieldName('arguments')?.namedChildren ?? []).filter((a) => a.type !== 'keyword_argument' && a.type !== 'comment');
}

export function extractPython(path: string, content: string): TsFileFacts {
  const tree = getParser().parse(content);
  const out: TsFileFacts = {
    symbols: [], imports: [], endpoints: [], outbound: [], llmClients: [], llmCalls: [], envVars: [],
    secrets: [], dangerous: [], errorHandling: [], performance: [], accessibility: [], frameworks: new Set(),
  };
  const loc = (n: TSNode): FactLocation => ({ file: path, line: n.startPosition.row + 1, column: n.startPosition.column + 1, endLine: n.endPosition.row + 1 });
  const importedFrom = new Map<string, string>();
  const clients = new Map<string, { provider: LlmProvider; timeout: Presence }>();
  const stack: Array<{ name: string; tryDepth: number; node: TSNode | null; async: boolean; tainted: Map<string, number> }> = [{ name: '<module>', tryDepth: 0, node: null, async: false, tainted: new Map() }];
  const top = () => stack[stack.length - 1]!;
  const enclosing = (): { enclosingSymbol?: string } => (top().name !== '<module>' ? { enclosingSymbol: top().name } : {});

  // Cognitive complexity (Campbell, 2017), as for TypeScript: breaks in the flow, weighted by nesting
  const complexity = (fn: TSNode): number => {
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
  };

  const addImport = (module: string, n: TSNode): void => {
    const relative = module.startsWith('.');
    const top = module.replace(/^\.+/, '').split('.')[0] ?? module;
    let resolved: string | undefined;
    if (relative) {
      const dots = /^\.+/.exec(module)![0].length;
      let dir = posix.dirname(path);
      for (let i = 1; i < dots; i++) dir = posix.dirname(dir);
      const rest = module.slice(dots).replace(/\./g, '/');
      resolved = posix.normalize(rest ? `${dir}/${rest}` : dir);
    }
    out.imports.push({
      file: path, specifier: module, kind: relative ? 'relative' : PY_STDLIB.has(top) ? 'builtin' : 'package',
      ...(relative ? { resolved } : PY_STDLIB.has(top) ? {} : { packageName: top.toLowerCase() }),
      typeOnly: false, dynamic: false, loc: loc(n),
    });
  };

  const providerOf = (name: string | undefined): LlmProvider | undefined => {
    if (!name) return undefined;
    const mod = importedFrom.get(name);
    return mod ? PY_PROVIDERS.find(([re]) => re.test(mod))?.[1] : undefined;
  };

  const visit = (n: TSNode): void => {
    let pushed = false;
    switch (n.type) {
      case 'import_statement':
        for (const c of n.namedChildren) {
          const name = c.type === 'aliased_import' ? c.childForFieldName('name')?.text : c.text;
          const alias = c.type === 'aliased_import' ? c.childForFieldName('alias')?.text : c.text.split('.')[0];
          if (name) {
            addImport(name, n);
            if (alias) importedFrom.set(alias, name);
          }
        }
        break;
      case 'import_from_statement': {
        const mod = n.childForFieldName('module_name')?.text;
        if (mod) {
          addImport(mod, n);
          for (const c of n.namedChildren.slice(1)) {
            const local = c.type === 'aliased_import' ? c.childForFieldName('alias')?.text : c.text;
            if (local && c.type !== 'wildcard_import') importedFrom.set(local, mod);
          }
        }
        break;
      }
      case 'class_definition':
      case 'function_definition': {
        const name = n.childForFieldName('name')?.text ?? '<anonymous>';
        const parentQ = stack.filter((s) => s.name !== '<module>').map((s) => s.name.split('.').pop()).join('.');
        const q = parentQ ? `${parentQ}.${name}` : name;
        const isFn = n.type === 'function_definition';
        const l = loc(n);
        const decorated = n.parent?.type === 'decorated_definition' ? n.parent : null;
        out.symbols.push({
          id: stableId('symbol', path, q), kind: isFn ? (stack.some((s) => s.node?.type === 'class_definition') ? 'method' : 'function') : 'class',
          name, qualifiedName: `${path}#${q}`, loc: l, exported: !name.startsWith('_'),
          async: isFn && n.children[0]?.type === 'async',
          lineCount: (l.endLine ?? l.line) - l.line + 1, complexity: isFn ? complexity(n) : 0,
          parameterCount: isFn ? (n.childForFieldName('parameters')?.namedChildren.filter((p) => p.text !== 'self' && p.text !== 'cls').length ?? 0) : 0,
        });
        if (isFn && decorated) {
          for (const d of decorated.namedChildren.filter((c) => c.type === 'decorator')) {
            const call = d.namedChildren[0];
            if (call?.type !== 'call') continue;
            const fnText = call.childForFieldName('function')?.text ?? '';
            const m = /^(app|router|api|bp|blueprint|[a-z_]+_router|[a-z_]+_bp)\.(get|post|put|patch|delete|route|api_route)$/.exec(fnText);
            const route = strValue(positional(call)[0]);
            if (m && route !== undefined) {
              const fwk = [...importedFrom.values()].some((v) => v.startsWith('fastapi')) ? 'fastapi' : [...importedFrom.values()].some((v) => v.startsWith('flask')) ? 'flask' : 'unknown';
              const methodsNode = kwargs(call).get('methods');
              const methods = m[2] === 'route' || m[2] === 'api_route'
                ? (methodsNode ? [...methodsNode.text.matchAll(/["']([A-Za-z]+)["']/g)].map((x) => x[1]!.toUpperCase()) : ['GET'])
                : [m[2]!.toUpperCase()];
              const params = n.childForFieldName('parameters')?.text ?? '';
              for (const method of methods) {
                out.endpoints.push({
                  id: stableId('endpoint', path, method, route, n.startIndex), method, path: route, framework: fwk, loc: loc(d), handler: `${path}#${q}`,
                  readsBody: /request\.(json|form|get_json|data|body)\b|await request\.(json|body|form)\(/.test(n.text) || (fwk === 'fastapi' && /:\s*[A-Z][A-Za-z0-9_]*(Model|Request|Body|Schema|In|Create|Update)\b/.test(params)) ? 'present' : 'absent',
                  hasValidation: fwk === 'fastapi' ? /:\s*[A-Z][A-Za-z0-9_]*(Model|Request|Body|Schema|In|Create|Update)\b/.test(params) : /validate|schema|marshmallow|pydantic/i.test(decorated.text),
                });
              }
              if (fwk !== 'unknown') out.frameworks.add(fwk);
            }
          }
        }
        stack.push({ name: q, tryDepth: 0, node: n, async: isFn && n.children[0]?.type === 'async', tainted: new Map() });
        pushed = true;
        break;
      }
      case 'try_statement': {
        const body = n.childForFieldName('body');
        top().tryDepth++;
        if (body) visit(body);
        top().tryDepth--;
        for (const c of n.namedChildren) {
          if (c === body) continue;
          if (c.type === 'except_clause') {
            const block = c.namedChildren.find((x) => x.type === 'block');
            const stmts = block?.namedChildren.filter((x) => x.type !== 'comment') ?? [];
            const commented = block?.namedChildren.some((x) => x.type === 'comment') || /#/.test(c.text.split('\n').slice(1).join('\n'));
            if (!commented && (stmts.length === 0 || (stmts.length === 1 && stmts[0]!.type === 'pass_statement'))) {
              out.errorHandling.push({ kind: 'empty_catch', loc: loc(c), ...enclosing() });
            }
          }
          visit(c);
        }
        return;
      }
      case 'for_statement':
      case 'while_statement': {
        const body = n.childForFieldName('body');
        const hasAwait = (x: TSNode): boolean => x.type === 'await' || (x.type !== 'function_definition' && x.type !== 'lambda' && x.namedChildren.some(hasAwait));
        if (body && hasAwait(body) && !n.text.startsWith('async for')) {
          out.performance.push({ kind: 'await_in_loop', detail: n.text.split('\n')[0]!.slice(0, 80), loc: loc(n), ...enclosing() });
        }
        break;
      }
      case 'call': {
        const fn = n.childForFieldName('function');
        const text = fn?.text ?? '';
        const kw = kwargs(n);
        const args = positional(n);
        const rootName = text.split('.')[0];
        // LLM clients
        const last = text.split('.').pop() ?? '';
        if (PY_CLIENTS.has(last)) {
          const provider = providerOf(text.includes('.') ? rootName : last) ?? providerOf(rootName);
          if (provider) {
            const parent = n.parent;
            const binding = parent?.type === 'assignment' ? parent.childForFieldName('left')?.text : undefined;
            const timeout: Presence = kw.has('timeout') || kw.has('http_client') ? 'present' : n.text.includes('**') ? 'unknown' : 'absent';
            const maxRetries = kw.get('max_retries');
            out.llmClients.push({
              id: stableId('llm_client', path, n.startIndex), provider: last.startsWith('Azure') || last.startsWith('AsyncAzure') ? 'azure_openai' : provider, timeout, loc: loc(n),
              ...(binding ? { binding } : {}), ...(maxRetries?.type === 'integer' ? { maxRetries: Number(maxRetries.text) } : {}),
            });
            if (binding) clients.set(binding, { provider, timeout });
          }
        }
        // LLM calls
        const chain = PY_CHAINS.find((c) => c.re.test(text));
        if (chain) {
          const client = clients.get(text.split('.').slice(0, text.startsWith('self.') ? 2 : 1).join('.'));
          const fileProviders = new Set([...importedFrom.values()].flatMap((m) => PY_PROVIDERS.filter(([re]) => re.test(m)).map(([, p]) => p)));
          const provider = client?.provider ?? (fileProviders.size === 1 ? [...fileProviders][0] : undefined) ?? chain.provider;
          if (provider && (client || fileProviders.size > 0)) {
            const model = strValue(kw.get('model'));
            const mt = kw.get('max_tokens') ?? kw.get('max_completion_tokens') ?? kw.get('max_output_tokens');
            const fnBody = top().node?.text ?? content;
            const validated = /model_validate|parse_obj|parse_raw|TypeAdapter|\.parse\(|jsonschema|response_format|instructor/.test(fnBody);
            out.llmCalls.push({
              id: stableId('llm_call', path, n.startIndex), provider, api: chain.api,
              ...(model ? { model } : {}), modelDynamic: !model,
              maxTokens: mt ? (mt.type === 'integer' ? Number(mt.text) : 'dynamic') : n.text.includes('**') ? 'dynamic' : 'absent',
              ...(kw.get('temperature')?.type === 'float' || kw.get('temperature')?.type === 'integer' ? { temperature: Number(kw.get('temperature')!.text) } : {}),
              stream: kw.get('stream')?.text === 'True' || /stream/.test(text), usesTools: kw.has('tools') || kw.has('functions'),
              timeout: kw.has('timeout') ? 'present' : client?.timeout ?? 'unknown',
              handled: top().tryDepth > 0,
              unvalidatedJsonParse: /json\.loads\(/.test(fnBody) && !validated,
              schemaValidated: validated,
              readsUsage: /\.usage\b|input_tokens|prompt_tokens|usage_metadata/.test(fnBody),
              loc: loc(n), ...enclosing(),
            });
          }
        }
        // Outbound HTTP: requests has no default timeout; httpx defaults to 5s.
        const httpm = /^(requests|httpx)\.(get|post|put|patch|delete|head|request)$/.exec(text);
        if (httpm && importedFrom.has(httpm[1]!)) {
          const lib = httpm[1] as 'requests' | 'httpx';
          const target = strValue(args[0]);
          out.outbound.push({
            id: stableId('outbound', path, n.startIndex), api: lib, ...(target ? { target } : {}),
            timeout: kw.has('timeout') ? 'present' : lib === 'httpx' ? 'present' : n.text.includes('**') ? 'unknown' : 'absent',
            handled: top().tryDepth > 0, loc: loc(n), ...enclosing(),
          });
        }
        // Env vars
        if (text === 'os.getenv' || text === 'os.environ.get' || text === 'environ.get') {
          const name = strValue(args[0]);
          if (name) out.envVars.push({ name, hasDefault: args.length > 1 || kw.has('default'), loc: loc(n) });
        }
        // Dangerous
        if ((text === 'eval' || text === 'exec') && args[0]) {
          out.dangerous.push({ kind: 'eval', dynamic: isDynamic(args[0]), inputDerived: pyInput(args[0], top().tainted), snippet: n.text.slice(0, 160), loc: loc(n) });
        }
        if (/^subprocess\.(run|call|check_call|check_output|Popen)$/.test(text) && kw.get('shell')?.text === 'True') {
          out.dangerous.push({ kind: 'child_process_exec', dynamic: isDynamic(args[0]), inputDerived: pyInput(args[0], top().tainted), snippet: n.text.slice(0, 160), loc: loc(n) });
        }
        if (text === 'os.system' || text === 'os.popen') {
          out.dangerous.push({ kind: 'child_process_exec', dynamic: isDynamic(args[0]), inputDerived: pyInput(args[0], top().tainted), snippet: n.text.slice(0, 160), loc: loc(n) });
        }
        if (/\.(execute|executemany|raw)$/.test(text) && args[0] && (args[0].type === 'string' && isDynamic(args[0]) || args[0].type === 'binary_operator') && /\b(select|insert|update|delete)\b/i.test(args[0].text)) {
          out.dangerous.push({ kind: 'sql_interpolation', dynamic: true, inputDerived: pyInput(args[0], top().tainted), snippet: n.text.slice(0, 160), loc: loc(n) });
        }
        if (/\.(get|post|put|patch|delete|request)$/.test(text) && kw.get('verify')?.text === 'False') {
          out.dangerous.push({ kind: 'tls_verification_disabled', dynamic: false, inputDerived: false, snippet: n.text.slice(0, 160), loc: loc(n) });
        }
        if (/^(open|os\.listdir|os\.path\.exists|time\.sleep)$/.test(text) && top().async) {
          out.performance.push({ kind: 'sync_io_in_async', detail: text, loc: loc(n), ...enclosing() });
        }
        break;
      }
      case 'subscript': {
        if (/^os\.environ$|^environ$/.test(n.childForFieldName('value')?.text ?? '')) {
          const name = strValue(n.childForFieldName('subscript'));
          if (name) out.envVars.push({ name, hasDefault: false, loc: loc(n) });
        }
        break;
      }
      case 'assignment': {
        const left = n.childForFieldName('left')?.text ?? '';
        const right = n.childForFieldName('right');
        if (right && PY_INPUT.test(pyCode(right))) for (const id of left.split(',').map((x) => x.trim())) if (/^[A-Za-z_]\w*$/.test(id)) top().tainted.set(id, n.endIndex);
        const lit = strValue(right);
        if (lit && SECRET_NAME.test(left.split('.').pop() ?? '') && looksLikeRealSecret(lit)) {
          out.secrets.push({ kind: 'password_assignment', preview: redact(lit), loc: loc(n) });
        }
        break;
      }
      default:
        break;
    }
    for (const c of n.namedChildren) visit(c);
    if (pushed) stack.pop();
  };

  visit(tree.rootNode);
  for (const [, mod] of importedFrom) {
    const fw = /^(fastapi|flask|django)(\.|$)/.exec(mod)?.[1];
    if (fw) out.frameworks.add(fw);
  }
  out.secrets.push(...scanSecrets(path, content));
  return out;
}

const PY_STDLIB = new Set(('abc argparse array ast asyncio base64 binascii bisect builtins bz2 calendar collections concurrent contextlib contextvars copy csv ctypes dataclasses datetime decimal difflib dis email enum errno fnmatch fractions functools gc getpass gettext glob gzip hashlib heapq hmac html http importlib inspect io ipaddress itertools json keyword logging lzma math mimetypes multiprocessing numbers operator os pathlib pickle platform pprint queue random re sched secrets select shlex shutil signal site socket sqlite3 ssl stat statistics string struct subprocess sys tempfile textwrap threading time timeit tkinter token tokenize traceback types typing unicodedata unittest urllib uuid warnings weakref xml zipfile zlib zoneinfo __future__').split(' '));
