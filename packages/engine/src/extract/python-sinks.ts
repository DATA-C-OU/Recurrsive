/**
 * Where data does harm once it gets there, in Python: the calls that run a
 * query, a command or code, or connect to an address, by the module what is
 * called comes from (./ts-sinks.ts is TypeScript's).
 */

import type { OutboundCallFact, Presence } from '@recurrsive/core';
import { ANY_ITEM } from '@recurrsive/core';
import type { CarriedValue } from '@recurrsive/core';
import { asText, propertyOf } from './carried-values.js';
import { lastName, unwrapped } from './python-carried.js';
import type { PythonCarried } from './python-carried.js';
import { keywordArguments, positional, strValue } from './python-syntax.js';
import type { PyNode } from './python-tree.js';
import { classIn } from './python-types.js';
import { holdsSql } from './sql-text.js';

/** What a file's own names stand for: `run` of `from subprocess import run` is `subprocess.run`, `sp` of `import subprocess as sp` is `subprocess`. */
export type Origins = ReadonlyMap<string, string>;

/** What is called, by the full name of the module it comes from; as it is written when the file imports none of it. */
export function fullName(callee: PyNode, origins: Origins): string | undefined {
  const names: string[] = [];
  let at = callee;
  while (at.type === 'attribute') {
    names.unshift(at.childForFieldName('attribute')?.text ?? '');
    at = at.childForFieldName('object')!;
  }
  if (at.type !== 'identifier') return undefined;
  return [origins.get(at.text) ?? at.text, ...names].join('.');
}

const keyword = (call: PyNode, name: string): PyNode | undefined => keywordArguments(call).get(name);
const isNone = (e: PyNode | undefined): boolean => e?.type === 'none';

// ── Queries ────────────────────────────────────────────────────────────────

const RUNS_QUERY = /^(execute|executemany|executescript|exec_driver_sql|execute_sql|execute_raw|query_raw|query_first|raw|read_sql|read_sql_query|fetch|fetchrow|fetchval|fetch_all|fetch_one|fetch_val|query|run_query|scalar|scalars|iterate|sql|exec)$/;
/** SQLAlchemy's and Django's ways to write a piece of a query as it is. */
const TAKES_SQL = /^(sqlalchemy(\.\w+)*\.(text|literal_column)|sqlmodel(\.\w+)*\.text|django\.db\.models\.expressions\.RawSQL|(.*\.)?RawSQL)$/;
/** Methods of a query builder that take a condition. */
const TAKES_CONDITION = /^(filter|where|having|from_statement)$/;
/** What a database is reached through, by the last name of what a method is called on. */
const DATABASE = /(^|_)(db|database|conn|connection|cur|curs|cursor|session|engine|pool|client|tx|trx|transaction|objects|sqlite|sqlite3|pg|postgres|mysql|dbapi|c)$/i;
/** Methods other things than databases have too (a vector store's `query(collection)`): they run SQL on what is named as a connection to one. */
const RUNS_ANY = /^(query|run_query|fetch|scalar|scalars|iterate|sql|exec)$/;
const CONNECTION = /(^|_)(db|database|conn|connection|cur|cursor|pg|postgres|mysql|sqlite|sqlite3)$/i;
/** The last name of what a method is called on: `cursor` of `self.conn.cursor()`. */
function lastNameOf(e: PyNode): string {
  const x = unwrapped(e);
  if (x.type === 'call') return lastNameOf(x.childForFieldName('function')!);
  return x.type === 'attribute' ? x.childForFieldName('attribute')?.text ?? '' : x.type === 'identifier' ? x.text : '';
}

/** How a call takes the SQL it is given: as a query to run, or as a piece of one written as it is; and whether what it is called on is a database by its name. */
export interface QueryRun { text: PyNode; piece: boolean; database: boolean }

export function queryRun(call: PyNode, origins: Origins): QueryRun | undefined {
  const callee = call.childForFieldName('function')!;
  const [first] = positional(call);
  const text = first ?? keyword(call, 'query') ?? keyword(call, 'sql') ?? keyword(call, 'statement');
  if (!text) return lastName(callee) === 'extra' && keyword(call, 'where') ? { text: keyword(call, 'where')!, piece: true, database: true } : undefined;
  if (text.type === 'list_splat') return undefined;
  if (TAKES_SQL.test(fullName(callee, origins) ?? '')) return { text, piece: true, database: true };
  const method = lastName(callee) ?? '';
  // `execute(text(f"…"))`: the piece written as it is is a call of its own, and is read there
  const x = unwrapped(text);
  if (x.type === 'call' && TAKES_SQL.test(fullName(x.childForFieldName('function')!, origins) ?? '')) return undefined;
  // A query builder handed a text takes it for SQL: a condition made of values is an expression or a keyword
  if (callee.type === 'attribute' && TAKES_CONDITION.test(method) && isAssembled(text) && /[^?\s]/.test(writtenText(text, () => undefined))) return { text, piece: true, database: true };
  if (callee.type !== 'attribute' || !RUNS_QUERY.test(method)) return undefined;
  const on = lastNameOf(callee.childForFieldName('object')!);
  return { text, piece: false, database: RUNS_ANY.test(method) ? CONNECTION.test(on) : DATABASE.test(on) };
}

/** Methods and functions that give the text they are called on, or handed first, as it is written. */
const KEEPS_TEXT = /^(strip|lstrip|rstrip|dedent|format|cleandoc|SQL|text|bindparams|columns)$/;

/** The text the file keeps under a name of its top level. */
type Constant = (name: PyNode) => PyNode | undefined;

/** The text an expression is written with, each value put into it standing as one word (`select ? from users`). */
function writtenText(e: PyNode, constant: Constant): string {
  const x = unwrapped(e);
  switch (x.type) {
    case 'string':
      return x.namedChildren.map((c) => (c.type === 'string_content' ? c.text : c.type === 'interpolation' ? '?' : '')).join('');
    case 'concatenated_string':
      return x.namedChildren.map((c) => writtenText(c, constant)).join('');
    case 'binary_operator': {
      const left = writtenText(x.childForFieldName('left')!, constant);
      return x.childForFieldName('operator')?.type === '+' ? left + writtenText(x.childForFieldName('right')!, constant) : left;
    }
    case 'call': {
      const callee = x.childForFieldName('function')!;
      const name = callee.type === 'attribute' ? callee.childForFieldName('attribute')?.text : callee.text;
      if (!name || !KEEPS_TEXT.test(name)) return '?';
      const object = callee.type === 'attribute' ? unwrapped(callee.childForFieldName('object')!) : undefined;
      const inner = object && (object.type !== 'identifier' || constant(object)) ? object : positional(x)[0];
      return inner ? writtenText(inner, constant) : '?';
    }
    case 'subscript': // `'''…'''[1:-1]`: a part of a text is written as it is
      return x.childForFieldName('subscript')?.type === 'slice' ? writtenText(x.childForFieldName('value')!, constant) : '?';
    case 'identifier': {
      const kept = constant(x);
      return kept ? writtenText(kept, constant) : '?';
    }
    default:
      return '?';
  }
}

/** Whether a text is put together when the code runs: values written into it, or added to it. */
function isAssembled(e: PyNode): boolean {
  const x = unwrapped(e);
  if (x.type === 'string') return x.namedChildren.some((c) => c.type === 'interpolation');
  if (x.type === 'concatenated_string') return x.namedChildren.some(isAssembled);
  if (x.type === 'binary_operator') return ['+', '%'].includes(x.childForFieldName('operator')?.type ?? '') && !(isLiteral(x.childForFieldName('left')!) && isLiteral(x.childForFieldName('right')!));
  if (x.type === 'subscript') return x.childForFieldName('subscript')?.type === 'slice' && isAssembled(x.childForFieldName('value')!);
  if (x.type !== 'call') return false;
  const callee = x.childForFieldName('function')!;
  if (callee.type === 'attribute' && callee.childForFieldName('attribute')?.text === 'format') return true;
  return KEEPS_TEXT.test(lastNameOf(callee)) && [callee.type === 'attribute' ? callee.childForFieldName('object')! : undefined, positional(x)[0]].some((inner) => inner !== undefined && isAssembled(inner));
}

const isLiteral = (e: PyNode): boolean => { const x = unwrapped(e); return (x.type === 'string' || x.type === 'concatenated_string') && !isAssembled(x); };

/** The names of a function that hold SQL, with where a value was last written into it (`query = "select …"`, `query += f" order by {sort}"`). */
export class KeptSql {
  private readonly kept = new Map<string, PyNode>();

  constructor(private readonly carried: Pick<PythonCarried, 'inText' | 'constant'>) {}

  private written(e: PyNode): string {
    return writtenText(e, (name) => this.carried.constant(name));
  }

  /** A name is given a text, or has one added to it. */
  given(name: string, value: PyNode, statement: PyNode): void {
    if (this.kept.has(name) ? this.carried.inText(value).length > 0 : holdsSql(this.written(value))) this.kept.set(name, statement);
  }

  /** The SQL an argument is, where it is built: written in place, kept under a name first, or handed to a function that makes the query of it (`execute(terminated("select …"))`). */
  builtAs(text: PyNode, call: PyNode): PyNode | undefined {
    const x = unwrapped(text);
    if (isAssembled(x) && holdsSql(this.written(x))) return call;
    if (x.type === 'call') {
      for (const a of positional(x)) { const built = this.builtAs(a, a); if (built) return built; }
      return undefined;
    }
    return x.type === 'identifier' && this.carried.inText(x).length > 0 ? this.kept.get(x.text) : undefined;
  }
}

// ── Commands and code ──────────────────────────────────────────────────────

/** Functions that hand their text to a shell. */
const SHELL = /^(os\.(system|popen)|subprocess\.(getoutput|getstatusoutput)|asyncio(\.subprocess)?\.create_subprocess_shell|commands\.(getoutput|getstatusoutput))$/;
/** Functions that start a program; a shell reads their text when they are told to use one. */
const STARTS = /^(subprocess\.(run|call|check_call|check_output|Popen)|asyncio(\.subprocess)?\.create_subprocess_exec|os\.(exec|spawn)[lv]p?e?)$/;
/** Programs that run the text they are given as commands. */
const SHELLS = /(^|[/\\])(sh|bash|zsh|dash|ash|cmd|cmd\.exe|powershell|pwsh)$/i;

export interface CommandRun { kind: 'child_process_exec' | 'child_process_spawn'; text: PyNode; values: CarriedValue[] }

/** What a call gives a shell, or runs as a program: the whole text of the first, the program of the second, and with it the arguments when a shell reads them (`["sh", "-c", text]`). */
export function commandRun(call: PyNode, origins: Origins, carried: PythonCarried): CommandRun | undefined {
  const name = fullName(call.childForFieldName('function')!, origins) ?? '';
  const args = positional(call);
  const first = args[0] ?? keyword(call, 'args') ?? keyword(call, 'cmd');
  if (!first) return undefined;
  if (SHELL.test(name)) return { kind: 'child_process_exec', text: first, values: carried.freeInText(first) };
  if (!STARTS.test(name)) return undefined;
  const shell = keyword(call, 'shell');
  if (shell && shell.type !== 'false' && !isNone(shell)) return { kind: 'child_process_exec', text: first, values: carried.freeInText(first) };
  // `os.spawnl(mode, path, …)`: the mode is a number
  const at = /^os\.spawn/.test(name) ? 1 : 0;
  const program = args[at] ?? first;
  const listed = unwrapped(program);
  const written = listed.type === 'list' || listed.type === 'tuple' ? listed.namedChildren : /^subprocess\./.test(name) ? undefined : args.slice(at);
  const runsText = SHELLS.test(strValue(written?.[0]) ?? '');
  if (written) return { kind: 'child_process_spawn', text: program, values: (runsText ? written : written.slice(0, 1)).flatMap((e) => carried.freeInText(e)) };
  // A list made elsewhere: its first item, wherever its items are known to be; a text is the program itself
  const all = carried.of(program);
  return { kind: 'child_process_spawn', text: program, values: asText([...propertyOf(all.filter((v) => v.under !== undefined && !v.under.startsWith(ANY_ITEM)), '0'), ...all.filter((v) => v.under === undefined && !v.itself)]).filter((v) => !v.shaped) };
}

/** Functions that run the text they are handed as code, or as an expression of the language. */
const EVALUATES = /^((builtins\.)?(eval|exec)|PIL\.ImageMath\.(eval|unsafe_eval)|numexpr\.evaluate|pandas\.eval)$/;

export const evaluates = (call: PyNode, origins: Origins): boolean => EVALUATES.test(fullName(call.childForFieldName('function')!, origins) ?? '');

// ── Addresses ──────────────────────────────────────────────────────────────

type Api = Extract<OutboundCallFact['api'], 'requests' | 'httpx' | 'aiohttp' | 'urllib' | 'urllib3'>;

/** What sends a request, by its full name. */
const SENDS = /^(requests|httpx|aiohttp|urllib3)\.(get|post|put|patch|delete|head|options|request|stream)$|^urllib2?\.(request\.)?(urlopen|urlretrieve)$/;
/** What makes a client that sends them. */
const MAKES_CLIENT = /^(requests\.([Ss]ession|sessions\.Session)|httpx\.(Client|AsyncClient)|aiohttp\.(ClientSession|client\.ClientSession)|urllib3\.(PoolManager|ProxyManager))$/;
const CLIENT_SENDS = /^(get|post|put|patch|delete|head|options|request|stream|ws_connect)$/;

/** What a client is: whose, whether it was made with a timeout (its package's own included; not known of one a function is handed), and whether the project's own code connects for it, and so can refuse an address when it does. */
export interface Client { api: Api; timeout: Presence; connects: boolean }

/** What a client is given to connect with. */
const CONNECTS_BY = ['transport', 'connector', 'resolver'];

/** Whether a client is given something of the project's own to connect with (`connector=PublicOnlyConnector()`), not one of its package's. */
function connectsByOwn(client: PyNode, origins: Origins, given: ReadonlyMap<string, PyNode>): boolean {
  return CONNECTS_BY.some((name) => {
    const said = keyword(client, name);
    const x = said && unwrapped(said.type === 'identifier' ? given.get(said.text) ?? said : said);
    return x?.type === 'call' && !/^(httpx|aiohttp|requests|urllib3|httpcore|requests_toolbelt)\./.test(fullName(x.childForFieldName('function')!, origins) ?? '');
  });
}

const apiOf = (name: string): Api => (/^urllib2?\./.test(name) && !name.startsWith('urllib3') ? 'urllib' : name.slice(0, name.indexOf('.')) as Api);

/** The client a call makes (`httpx.AsyncClient(timeout=5)`), or undefined; `given` is what the names of the file were last given. */
export function clientMade(e: PyNode | null | undefined, origins: Origins, given: ReadonlyMap<string, PyNode>): Client | undefined {
  const x = e && unwrapped(e);
  const name = x?.type === 'call' ? fullName(x.childForFieldName('function')!, origins) : undefined;
  if (!x || !name || !MAKES_CLIENT.test(name)) return undefined;
  const timeout = keyword(x, 'timeout');
  const api = apiOf(name);
  return { api, timeout: timeout === undefined ? (api === 'httpx' ? 'present' : 'absent') : isNone(timeout) ? 'absent' : 'present', connects: connectsByOwn(x, origins, given) };
}

/** The client a parameter is declared to be handed (`session: aiohttp.ClientSession`), or undefined. */
export function clientHanded(type: PyNode | null, origins: Origins): Client | undefined {
  const named = classIn(type);
  const [root = '', ...rest] = named?.split('.') ?? [];
  const name = [origins.get(root) ?? root, ...rest].join('.');
  return MAKES_CLIENT.test(name) ? { api: apiOf(name), timeout: 'unknown', connects: false } : undefined;
}

export interface RequestSent { api: Api; address: PyNode | undefined; timeout: Presence; /** The project's own code connects, and can refuse the address when it does. */ connects: boolean }

/** The request a call sends: through a package's function, or a client the code made of one (`clientNamed`, by what it is kept under). */
export function requestSent(call: PyNode, origins: Origins, clientNamed: (name: PyNode) => Client | undefined, given: ReadonlyMap<string, PyNode>): RequestSent | undefined {
  const callee = call.childForFieldName('function')!;
  const name = fullName(callee, origins);
  const method = callee.type === 'attribute' ? callee.childForFieldName('attribute')?.text ?? '' : '';
  const object = callee.type === 'attribute' ? callee.childForFieldName('object')! : undefined;
  const direct = name !== undefined && SENDS.test(name);
  const client = direct ? undefined : object && CLIENT_SENDS.test(method) ? clientNamed(object) ?? clientMade(object, origins, given) : undefined;
  if (!direct && !client) return undefined;
  const api = client?.api ?? apiOf(name!);
  const args = positional(call);
  // `request("GET", url)`: the method first
  const byMethod = /(^|\.)(request|stream)$/.test(direct ? name! : method);
  const address = args[byMethod ? 1 : 0] ?? keyword(call, 'url');
  const said = keyword(call, 'timeout') ?? (api === 'urllib' ? args[2] : undefined);
  const spread = args.some((a) => a.type === 'dictionary_splat' || a.type === 'list_splat');
  const own = client?.timeout ?? (api === 'httpx' ? 'present' : 'absent');
  return { api, address, connects: client?.connects === true, timeout: said ? (isNone(said) ? 'absent' : 'present') : spread && own === 'absent' ? 'unknown' : own };
}

/** A visible check of a URL's host before it is fetched: an allow-list, a public-address guard, a comparison of its host. */
export const URL_GUARD = /(assert|check|ensure|is)_?(public|safe|allowed|trusted|internal|private)_?(url|host|hostname|origin|domain|address|ip)|allow(ed)?_?(hosts?|origins?|domains?|urls?|list)|white_?list|url_has_allowed_host|ssrf\w{0,40}\s{0,4}\(|private_?(ip|addr|net|host)|\bis_(private|loopback|link_local|reserved|global|multicast)\b|\.(hostname|netloc|host)\s*(==|!=|(not\s+)?in\b)|block(ed)?_?(hosts?|ips?|domains?|networks?)/i;
