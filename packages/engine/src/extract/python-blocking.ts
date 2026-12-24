/**
 * Calls that hold the thread until they are done, in Python: a wait, a
 * request, a process, a query or a key derivation through a package's
 * synchronous interface. On an event loop everything else waits with them
 * (`performance.blocking-work`). Told by the module what is called comes
 * from, or by the class of what it is called on (`Session.execute`), never
 * by a method's name alone: `await session.execute()` of an asynchronous
 * session has the same one.
 */

import type { SyntaxNode } from './syntax-tree.js';

const HTTP = '(get|post|put|patch|delete|head|options|request|send|stream)';
const BLOCKS = new RegExp(`^(${[
  'time\\.sleep',
  // Requests, by a package's functions or a client of it
  `requests\\.(${HTTP}|([Ss]ession|sessions\\.Session)\\.${HTTP})`, `httpx\\.(${HTTP}|Client\\.${HTTP})`, 'urllib\\.request\\.(urlopen|urlretrieve)', 'urllib3\\.PoolManager\\.(request|urlopen)', 'socket\\.create_connection',
  // Processes
  'subprocess\\.(run|call|check_call|check_output|getoutput|getstatusoutput|Popen\\.(wait|communicate))', 'os\\.(system|wait|waitpid)',
  // Databases and stores
  '(sqlite3|psycopg2|psycopg|pymysql|MySQLdb|mysql\\.connector|pyodbc|cx_Oracle|oracledb|duckdb|snowflake\\.connector)\\.connect(\\.(execute|executemany|commit|cursor\\.(execute|executemany|fetchall|fetchone)))?',
  '(sqlalchemy\\.orm(\\.\\w+)?|sqlmodel(\\.\\w+)?)\\.Session\\.(execute|exec|query|scalar|scalars|get|commit|flush|refresh)', 'sqlalchemy(\\.engine)?\\.(create_engine|Engine)\\.(connect|begin|execute)',
  'redis(\\.client)?\\.(Redis|StrictRedis|from_url|Redis\\.from_url)\\.(get|set|setex|mget|mset|delete|exists|incr|expire|hget|hset|hgetall|lpush|rpush|lrange|blpop|publish|scan_iter|keys|ping)',
  'pymongo\\.(MongoClient|mongo_client\\.MongoClient)(\\.\\w+)*\\.(find_one|insert_one|insert_many|update_one|update_many|delete_one|delete_many|aggregate|count_documents|replace_one)',
  // Cloud services and mail
  'boto3\\.(client|resource|Session\\.(client|resource)|session\\.Session\\.(client|resource))(\\.\\w+)+', 'smtplib\\.SMTP(_SSL)?(\\.\\w+)?',
  // Models, through the client that does not await
  'openai\\.(OpenAI|AzureOpenAI|Client)(\\.\\w+)*\\.(create|parse|generate)', 'anthropic\\.(Anthropic|AnthropicBedrock|AnthropicVertex|Client)(\\.\\w+)*\\.(create|count_tokens)',
  // Key derivation: slow by design
  'bcrypt\\.(hashpw|checkpw|kdf)', 'hashlib\\.(pbkdf2_hmac|scrypt)', 'argon2\\.PasswordHasher\\.(hash|verify)', 'passlib\\.context\\.CryptContext\\.(hash|verify|verify_and_update)', 'werkzeug\\.security\\.(generate|check)_password_hash',
].join('|')})$`);

/** What waits for the disk alone. Asking whether a file is there takes microseconds, and is not here. */
const READS_FILES = /^(open|io\.open|os\.(listdir|walk|scandir)|shutil\.(copy|copyfile|copytree|move|rmtree|make_archive))$/;

export interface Blocking {
  /** What is called, as a person knows it: `requests.get`, `Session.execute`. */
  api: string;
  /** It waits for the disk alone: quick for one small file. */
  onDisk?: true;
}

/**
 * What a call holds the thread with; undefined for one that does not.
 *
 * @param name - What it calls, by the full name of the module it comes from.
 */
export function blockingCall(call: SyntaxNode, name: string | undefined): Blocking | undefined {
  if (name === undefined || isAwaited(call) || isDeferred(call)) return undefined;
  if (BLOCKS.test(name)) return { api: shortened(name) };
  return READS_FILES.test(name) ? { api: name, onDisk: true } : undefined;
}

/** What awaits what it is handed: `await asyncio.gather(session.execute(a), session.execute(b))`. */
const AWAITS = /^(asyncio\.)?(gather|wait_for|shield|create_task|ensure_future)$/;

/** What is awaited gives the thread back, whatever it is called: by `await`, by `async with` and `async for`, or by what it is handed to. */
function isAwaited(call: SyntaxNode): boolean {
  let at = call.parent;
  if (at?.type === 'await') return true;
  if (at?.type === 'argument_list') return at.parent?.type === 'call' && AWAITS.test(at.parent.childForFieldName('function')?.text ?? '');
  while (at && (at.type === 'as_pattern' || at.type === 'with_item' || at.type === 'with_clause')) at = at.parent;
  return (at?.type === 'with_statement' || (at?.type === 'for_statement' && at.childForFieldName('right') === call)) && at.children[0]?.type === 'async';
}

/** Written in a lambda, a call runs when that does: `await run_in_threadpool(lambda: requests.get(url))`. */
function isDeferred(call: SyntaxNode): boolean {
  let at = call.parent;
  while (at && at.type !== 'function_definition' && at.type !== 'lambda') at = at.parent;
  return at?.type === 'lambda';
}

/** A full name without the modules a class is kept in: `sqlalchemy.orm.Session.execute` is `Session.execute`. */
function shortened(name: string): string {
  const names = name.split('.');
  const cls = names.findIndex((n) => /^[A-Z]/.test(n));
  return cls > 0 ? names.slice(cls).join('.') : name;
}

/** Decorators that keep what a function gives, for whoever calls it next. */
const KEEPS_RESULT = /^(functools\.)?(lru_cache|cache|cached_property)\b/;

/** Whether a function runs once for each thing it is asked, and keeps the answer. */
export const keepsResult = (fn: SyntaxNode): boolean => fn.parent?.type === 'decorated_definition' && fn.parent.namedChildren.some((d) => d.type === 'decorator' && KEEPS_RESULT.test(d.namedChildren[0]?.text ?? ''));

/** Whether a call runs once, at first use: `if _client is None: _client = connect()`. */
export function runsOnce(call: SyntaxNode): boolean {
  for (let at = call.parent; at && at.type !== 'function_definition'; at = at.parent) {
    if (at.type !== 'if_statement') continue;
    const kept = /^(?:not\s+([\w.]+)|([\w.]+)\s+is\s+None)$/.exec(at.childForFieldName('condition')?.text ?? '');
    const name = kept?.[1] ?? kept?.[2];
    if (name !== undefined && gives(at.childForFieldName('consequence'), name)) return true;
  }
  return false;
}

/** Whether a block gives a name a value. */
function gives(block: SyntaxNode | null, name: string): boolean {
  return (block?.namedChildren ?? []).some((st) => {
    if (st.type === 'expression_statement') return st.namedChildren.some((a) => a.type === 'assignment' && a.childForFieldName('left')?.text === name);
    return ['with_statement', 'try_statement', 'if_statement'].includes(st.type) && st.namedChildren.some((c) => gives(c.type === 'block' ? c : c.childForFieldName('body') ?? c.childForFieldName('consequence'), name));
  });
}

