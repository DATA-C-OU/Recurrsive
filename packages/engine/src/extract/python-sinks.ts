/**
 * Where data does harm once it gets there, in Python: the calls that run a
 * query, a command or code, or connect to an address, by the module what is
 * called comes from (./ts-sinks.ts is TypeScript's).
 */

import type { OutboundCallFact, Presence } from '@recurrsive/core';
import { ANY_ITEM } from '@recurrsive/core';
import type { CarriedValue } from '@recurrsive/core';
import { asText, propertyOf } from './carried-values.js';
import type { PythonCarried } from './python-carried.js';
import { isText, keywordArguments, lastName, positional, strValue, unwrapped } from './python-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';
import { runsAsSql } from './sql-text.js';

/** What a call names, by the full name of the module it comes from (`subprocess.run` for `run`, `sp.run`); undefined for what is called on a value. */
export type FullName = (callee: SyntaxNode) => string | undefined;

/** What is called, by the full name of the module it comes from; as it is written when the file imports none of it. */
export function fullName(callee: SyntaxNode, /** What a name an import gives stands for: `subprocess` for `sp` of `import subprocess as sp`. */ origins: ReadonlyMap<string, string>, /** Whether the code gives a name a value of its own where it is written. */ isGiven: (name: SyntaxNode) => boolean): string | undefined {
  const names: string[] = [];
  let at = callee;
  while (at.type === 'attribute') {
    names.unshift(at.childForFieldName('attribute')?.text ?? '');
    at = at.childForFieldName('object')!;
  }
  if (at.type !== 'identifier' || isGiven(at)) return undefined;
  return [origins.get(at.text) ?? at.text, ...names].join('.');
}

const keyword = (call: SyntaxNode, name: string): SyntaxNode | undefined => keywordArguments(call).get(name);
const isNone = (e: SyntaxNode | undefined): boolean => e?.type === 'none';

// ── Queries ────────────────────────────────────────────────────────────────

const RUNS_QUERY = /^(execute|executemany|executescript|exec_driver_sql|execute_sql|execute_raw|query_raw|query_first|raw|read_sql|read_sql_query|fetch|fetchrow|fetchval|fetch_all|fetch_one|fetch_val|query|run_query|scalar|scalars|iterate|sql|exec)$/;
/** SQLAlchemy's and Django's ways to write a piece of a query as it is. */
const TAKES_SQL = /^(sqlalchemy(\.\w+)*\.(text|literal_column)|sqlmodel(\.\w+)*\.text|django\.db\.models\.expressions\.RawSQL|(.*\.)?RawSQL)$/;
/** Methods of a query builder that take a condition. */
const TAKES_CONDITION = /^(filter|where|having|from_statement)$/;
/** What a database is reached through, by the last name of what a method is called on. */
const CONNECTION = /(^|_)(db|database|conn|connection|cur|curs|cursor|tx|trx|transaction|pg|postgres|mysql|sqlite|sqlite3|dbapi)$/i;
/** Names a database is reached through where the file speaks to one; elsewhere a workflow's engine, a search service's client. */
const MAY_BE_DATABASE = /^_*((async|sync|db|sql|read|reader|write|writer|main|primary|replica|pg|clickhouse|ch|duckdb|bigquery|bq|sa)_?)*(session|engine|pool|client|objects|c)$/i;
/** Modules a database is spoken to with, and a project's own that hold its connections. */
const DATABASE_MODULE = /^(sqlalchemy|sqlmodel|psycopg\w*|asyncpg|aiopg|sqlite3|aiosqlite|pymysql|MySQLdb|mysql|aiomysql|databases|django\.db|peewee|tortoise|pyodbc|aioodbc|oracledb|cx_Oracle|duckdb|clickhouse\w*|snowflake|trino|pyhive|redshift_connector|records|dataset|pymssql|frappe)(\.|$)|(^|[._])(db|dbs|database|databases|sql|orm|postgres|mysql|sqlite|session)([._]|$)/;
/** Whether a file speaks to a database, by what it imports. */
export const speaksToDatabase = (modules: Iterable<string>): boolean => [...modules].some((m) => DATABASE_MODULE.test(m));
/** Methods other things than databases have too (a vector store's `query(collection)`): they run SQL on what is named as a connection to one. */
const RUNS_ANY = /^(query|run_query|fetch|scalar|scalars|iterate|sql|exec)$/;
/** What a condition written as text has in it: a comparison, or a word that joins or asks. */
const IS_CONDITION = /[=<>]|\b(like|ilike|in|is|not|between|and|or|match|exists)\b/i;
/** The last name of what a method is called on: `cursor` of `self.conn.cursor()`. */
function lastNameOf(e: SyntaxNode): string {
  const x = unwrapped(e);
  if (x.type === 'call') return lastNameOf(x.childForFieldName('function')!);
  return x.type === 'attribute' ? x.childForFieldName('attribute')?.text ?? '' : x.type === 'identifier' ? x.text : '';
}

/** How a call takes the SQL it is given: as a query to run, or as a piece of one written as it is; and whether what it is called on is a database. */
export interface QueryRun { text: SyntaxNode; piece: boolean; database: boolean }

/** What a call is read with: what its names stand for, and what they were given. */
export interface CallReading {
  fullName: FullName;
  carried: PythonCarried;
  /** Whether the file speaks to a database. */
  database: boolean;
  /** Whether it gives its HTTP clients adapters, which may say how long they wait. */
  mounts: boolean;
}

/** Whether an expression is a piece of SQL made by a call of its own (`text(f"…")`), which is read there. */
function isPiece(e: SyntaxNode, { fullName, carried }: CallReading): boolean {
  const x = unwrapped(e);
  const kept = x.type === 'identifier' ? carried.givenTo(x) : undefined;
  const made = kept ? unwrapped(kept) : x;
  return made.type === 'call' && TAKES_SQL.test(fullName(made.childForFieldName('function')!) ?? '');
}

export function queryRun(call: SyntaxNode, reading: CallReading): QueryRun | undefined {
  const callee = call.childForFieldName('function')!;
  const args = positional(call);
  const text = args[0] ?? keyword(call, 'query') ?? keyword(call, 'sql') ?? keyword(call, 'statement');
  if (!text) return lastName(callee) === 'extra' && keyword(call, 'where') ? { text: keyword(call, 'where')!, piece: true, database: true } : undefined;
  if (text.type === 'list_splat') return undefined;
  if (TAKES_SQL.test(reading.fullName(callee) ?? '')) return { text, piece: true, database: true };
  if (isPiece(text, reading) || callee.type !== 'attribute') return undefined;
  const method = lastName(callee) ?? '';
  // A query builder handed one text takes it for SQL: a condition made of values is an expression or a keyword
  if (TAKES_CONDITION.test(method) && args.length === 1 && isAssembled(text) && IS_CONDITION.test(writtenText(text, () => undefined))) return { text, piece: true, database: true };
  if (!RUNS_QUERY.test(method)) return undefined;
  const on = lastNameOf(callee.childForFieldName('object')!);
  return { text, piece: false, database: CONNECTION.test(on) || (reading.database && !RUNS_ANY.test(method) && MAY_BE_DATABASE.test(on)) };
}

/** Methods and functions that give the text they are called on, or handed first, as it is written. */
const KEEPS_TEXT = /^(strip|lstrip|rstrip|dedent|format|cleandoc|SQL|text|bindparams|columns)$/;

/** The text the file keeps under a name of its top level. */
type Constant = (name: SyntaxNode) => SyntaxNode | undefined;

/** The text an expression is written with, each value put into it standing as one word (`select ? from users`). */
function writtenText(e: SyntaxNode, constant: Constant): string {
  const x = unwrapped(e);
  switch (x.type) {
    case 'string':
      return x.namedChildren.map((c) => (c.type === 'string_content' ? c.text : c.type === 'interpolation' ? '?' : '')).join('');
    case 'concatenated_string':
      return x.namedChildren.map((c) => writtenText(c, constant)).join('');
    case 'list': // parts put together later: `" ".join(parts)`
      return x.namedChildren.map((c) => writtenText(c, constant)).join(' ');
    case 'binary_operator': {
      const left = writtenText(x.childForFieldName('left')!, constant);
      return x.childForFieldName('operator')?.type === '+' ? left + writtenText(x.childForFieldName('right')!, constant) : left;
    }
    case 'call': {
      const callee = x.childForFieldName('function')!;
      const name = lastName(callee);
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
function isAssembled(e: SyntaxNode): boolean {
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

const isLiteral = (e: SyntaxNode): boolean => { const x = unwrapped(e); return (x.type === 'string' || x.type === 'concatenated_string') && !isAssembled(x); };

/** The names of a function that hold SQL, with where a value was last written into it (`query = "select …"`, `query += f" order by {sort}"`). */
export class KeptSql {
  private readonly kept = new Map<string, SyntaxNode>();

  constructor(private readonly carried: Pick<PythonCarried, 'inText' | 'constant'>) {}

  private written(e: SyntaxNode): string {
    return writtenText(e, (name) => this.carried.constant(name));
  }

  /** A name is given a text, or has one added to it. */
  given(name: string, value: SyntaxNode, statement: SyntaxNode): void {
    if (this.kept.has(name) ? this.carried.inText(value).length > 0 : runsAsSql(this.written(value))) this.kept.set(name, statement);
  }

  /** The SQL an argument is, where it is built: written in place, kept under a name first, or handed to a function that makes the query of it (`execute(terminated("select …"))`). */
  builtAs(text: SyntaxNode, call: SyntaxNode, isSql = runsAsSql): SyntaxNode | undefined {
    const x = unwrapped(text);
    if (isAssembled(x) && isSql(this.written(x))) return call;
    if (x.type === 'call') {
      for (const a of positional(x)) { const built = this.builtAs(a, a, isSql); if (built) return built; }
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

export interface CommandRun { kind: 'child_process_exec' | 'child_process_spawn'; text: SyntaxNode; values: CarriedValue[]; /** All of its text is the code's own, or quoted for the shell. */ own: boolean }

/** What a call gives a shell, or runs as a program: the whole text of the first, the program of the second, and with it the arguments when a shell reads them (`["sh", "-c", text]`). */
export function commandRun(call: SyntaxNode, { fullName, carried }: CallReading): CommandRun | undefined {
  const name = fullName(call.childForFieldName('function')!) ?? '';
  const args = positional(call);
  const first = args[0] ?? keyword(call, 'args') ?? keyword(call, 'cmd');
  if (!first) return undefined;
  const shell = keyword(call, 'shell');
  const toShell = SHELL.test(name) || (STARTS.test(name) && shell !== undefined && shell.type !== 'false' && !isNone(shell));
  if (toShell) return { kind: 'child_process_exec', text: first, values: carried.freeInText(first), own: isQuoted(first, carried, fullName) };
  if (!STARTS.test(name)) return undefined;
  // `os.spawnl(mode, path, …)`: the mode is a number
  const at = /^os\.spawn/.test(name) ? 1 : 0;
  const program = args[at] ?? first;
  return { kind: 'child_process_spawn', text: program, values: programIn(program, /^subprocess\./.test(name) ? undefined : args.slice(at), carried).filter((v) => !v.shaped), own: false };
}

/** What names the program that is run, and, when that is a shell, what it is given to run. `rest`: the program and its arguments, for a function that takes them one by one. */
function programIn(program: SyntaxNode, rest: readonly SyntaxNode[] | undefined, carried: PythonCarried): CarriedValue[] {
  const spread = program.type === 'list_splat' ? program.namedChildren[0]! : program;
  const x = unwrapped(spread);
  // The list as it is written, in place or under the name it was last given
  const kept = x.type === 'identifier' ? carried.givenTo(x) : undefined;
  const written = [x, kept && unwrapped(kept)].find((l) => l?.type === 'list' || l?.type === 'tuple')?.namedChildren ?? (program === spread ? rest : undefined);
  if (written && written[0]?.type !== 'list_splat' && SHELLS.test(strValue(written[0]) ?? '')) return written.flatMap((e) => carried.inText(e));
  if (written && x.type !== 'identifier') return written[0]?.type === 'list_splat' ? firstOf(carried.of(written[0])) : carried.inText(written[0]);
  // A list made elsewhere: its first item, wherever its items are known to be; of a text, what it starts with
  const all = carried.of(spread);
  return program === spread && rest ? carried.inText(program) : [...firstOf(all), ...all.filter((v) => v.under === undefined && !v.itself && v.leads)];
}

/** The first item of a list, where its items are known to be. */
const firstOf = (values: readonly CarriedValue[]): CarriedValue[] => asText(propertyOf(values.filter((v) => v.under !== undefined && !v.under.startsWith(ANY_ITEM)), '0'));

/** Whether all that is put into a text is quoted for a shell (`f"ping {shlex.quote(host)}"`, `shlex.join(command)`), or is the code's own. */
function isQuoted(e: SyntaxNode, carried: PythonCarried, fullName: FullName): boolean {
  const x = unwrapped(e);
  const quoted = (inner: SyntaxNode | null | undefined): boolean => !!inner && isQuoted(inner, carried, fullName);
  switch (x.type) {
    case 'string':
      return x.namedChildren.every((c) => c.type !== 'interpolation' || quoted(c.childForFieldName('expression') ?? c.namedChildren[0]));
    case 'integer':
      return true;
    case 'concatenated_string':
      return x.namedChildren.every(quoted);
    case 'binary_operator':
      return quoted(x.childForFieldName('left')) && quoted(x.childForFieldName('right'));
    case 'tuple':
      return x.namedChildren.every(quoted);
    case 'identifier':
      return quoted(carried.constant(x));
    case 'list_comprehension':
    case 'generator_expression':
      return quoted(x.childForFieldName('body'));
    case 'call': {
      const callee = x.childForFieldName('function')!;
      const [given] = positional(x);
      if (/^(shlex|pipes)\.(quote|join)$|^subprocess\.list2cmdline$/.test(fullName(callee) ?? '')) return true;
      if (callee.type === 'identifier' && callee.text === 'map') return given !== undefined && /^(shlex|pipes)\.quote$/.test(fullName(given) ?? '');
      // `" ".join(…)` of what is quoted
      return lastName(callee) === 'join' && callee.type === 'attribute' && isText(callee.childForFieldName('object')!) && quoted(given);
    }
    default:
      return false;
  }
}

/** Functions that run the text they are handed as code, or as an expression of the language. */
const EVALUATES = /^((builtins\.)?(eval|exec)|PIL\.ImageMath\.(eval|unsafe_eval)|numexpr\.evaluate|pandas\.eval)$/;

export const evaluates = (call: SyntaxNode, { fullName }: CallReading): boolean => EVALUATES.test(fullName(call.childForFieldName('function')!) ?? '');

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
function connectsByOwn(client: SyntaxNode, { fullName, carried }: CallReading): boolean {
  return CONNECTS_BY.some((name) => {
    const said = keyword(client, name);
    const x = said && unwrapped(said.type === 'identifier' ? carried.givenTo(said) ?? said : said);
    return x?.type === 'call' && !/^(httpx|aiohttp|requests|urllib3|httpcore|requests_toolbelt)\./.test(fullName(x.childForFieldName('function')!) ?? '');
  });
}

const apiOf = (name: string): Api => (/^urllib2?\./.test(name) && !name.startsWith('urllib3') ? 'urllib' : name.slice(0, name.indexOf('.')) as Api);

/** The client a call makes (`httpx.AsyncClient(timeout=5)`), or undefined. */
function clientMade(x: SyntaxNode, reading: CallReading): Client | undefined {
  const name = reading.fullName(x.childForFieldName('function')!);
  if (!name || !MAKES_CLIENT.test(name)) return undefined;
  const timeout = keyword(x, 'timeout');
  const api = apiOf(name);
  // `Session(**options)`, or one given an adapter of its own (`session.mount("https://", TimeoutAdapter())`)
  const absent = positional(x).some((a) => a.type === 'dictionary_splat') || reading.mounts ? 'unknown' : 'absent';
  return { api, timeout: timeout === undefined ? (api === 'httpx' ? 'present' : absent) : isNone(timeout) ? 'absent' : 'present', connects: connectsByOwn(x, reading) };
}

/** The client a type names (`session: aiohttp.ClientSession`), or undefined: whoever made it said how long it waits. */
function clientHanded(type: SyntaxNode | null, { fullName }: CallReading): Client | undefined {
  const find = (n: SyntaxNode | null): string | undefined => {
    if (!n) return undefined;
    if (n.type === 'identifier' || n.type === 'attribute') { const name = fullName(n); return name !== undefined && MAKES_CLIENT.test(name) ? name : undefined; }
    for (const child of n.namedChildren) { const found = find(child); if (found) return found; }
    return undefined;
  };
  const name = find(type);
  return name === undefined ? undefined : { api: apiOf(name), timeout: 'unknown', connects: false };
}

/** A client kept under another name is followed through this many. */
const MOST_NAMES = 4;

/** The HTTP client an expression is: one made there, one a name was last given or a parameter is declared to be handed, or one an object keeps. */
export function clientOf(e: SyntaxNode, reading: CallReading, deep = MOST_NAMES): Client | undefined {
  const x = unwrapped(e);
  if (x.type === 'call') return clientMade(x, reading);
  if (deep === 0 || (x.type !== 'identifier' && x.type !== 'attribute')) return undefined;
  if (x.type === 'attribute') {
    const kept = reading.carried.keptUnder(x);
    return kept && (clientOf(kept.value, reading, deep - 1) ?? clientHanded(kept.type, reading));
  }
  const given = reading.carried.givenTo(x);
  const { scopes } = reading.carried;
  return given ? clientOf(given, reading, deep - 1) : clientHanded(scopes.parameterOf(scopes.nameOf(x).scope, x.text)?.p.type ?? null, reading);
}

export interface RequestSent { api: Api; address: SyntaxNode | undefined; timeout: Presence; /** The project's own code connects, and can refuse the address when it does. */ connects: boolean }

/** What bounds the time of what is awaited in it. */
const BOUNDS_TIME = /\b(asyncio\.timeout(_at)?|async_timeout\.timeout|(anyio|trio)\.(fail|move_on)_after|fail_after|move_on_after|timeout)\(/;

/** Whether the code around a call bounds how long it is waited for: `async with asyncio.timeout(10):`, `asyncio.wait_for(…, 10)`. */
function isBounded(call: SyntaxNode): boolean {
  for (let at = call.parent; at && at.type !== 'function_definition'; at = at.parent) {
    if (at.type === 'call' && lastName(at.childForFieldName('function')!) === 'wait_for') return true;
    if (at.type === 'with_statement' && BOUNDS_TIME.test(at.namedChildren.find((c) => c.type === 'with_clause')?.text ?? '')) return true;
  }
  return false;
}

/** The request a call sends: through a package's function, or a client the code made of one. */
export function requestSent(call: SyntaxNode, reading: CallReading): RequestSent | undefined {
  const callee = call.childForFieldName('function')!;
  const name = reading.fullName(callee);
  const method = callee.type === 'attribute' ? lastName(callee) ?? '' : '';
  const direct = name !== undefined && SENDS.test(name);
  const client = direct || !CLIENT_SENDS.test(method) ? undefined : clientOf(callee.childForFieldName('object')!, reading);
  if (!direct && !client) return undefined;
  const api = client?.api ?? apiOf(name!);
  const args = positional(call);
  // `request("GET", url)`: the method first
  const byMethod = /(^|\.)(request|stream)$/.test(direct ? name! : method);
  const address = args[byMethod ? 1 : 0] ?? keyword(call, 'url');
  const said = keyword(call, 'timeout') ?? (api === 'urllib' ? args[2] : undefined);
  const spread = args.some((a) => a.type === 'dictionary_splat' || a.type === 'list_splat');
  const own = client?.timeout ?? (api === 'httpx' ? 'present' : 'absent');
  const waits = said ? (isNone(said) ? 'absent' : 'present') : spread && own === 'absent' ? 'unknown' : own;
  return { api, address, connects: client?.connects === true, timeout: waits === 'absent' && isBounded(call) ? 'present' : waits };
}
