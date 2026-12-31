/**
 * @module core/constants
 *
 * Compile-time constants and default values used throughout the
 * runtime.
 *
 * @packageDocumentation
 */

import { PRODUCT } from '../product.js';

/** Current version of the core package. */
export const VERSION = '0.5.7';

/** Default output directory (relative to project root). */
export const DEFAULT_OUTPUT_DIRECTORY = PRODUCT.folder;

/**
 * Numeric weight assigned to each severity level for sorting and
 * comparison.  Higher weight = more severe.
 */
export const SEVERITY_WEIGHTS: Record<string, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
} as const;

/**
 * How git history is read and when two files count as coupled: code-maat's
 * documented defaults (Tornhill, "Your Code as a Crime Scene", 2015). One
 * definition, read by the engine that measures and the rules that cite it.
 */
export const HISTORY_DEFAULTS = {
  /** The window before HEAD's commit time, in days. */
  days: 365,
  /**
   * At most this many commits are read: a year of a very busy repository
   * (measured on one of 25,500 commits a year without merges: 8 s and 81 MB
   * to fetch without file contents, 3 s to read). Past it the window is cut
   * short, and the rules that count over it say so.
   */
  maxCommits: 50_000,
  /** A commit changing more files than this is a mass edit (formatting, a rename sweep) and says nothing about coupling. */
  maxChangeset: 30,
  /** Coupling is measured between files with at least this many commits… */
  minRevisions: 5,
  /** …that changed together at least this many times… */
  minShared: 5,
  /** …in at least this share of their commits (shared ÷ the average of each file's commits). */
  minDegree: 0.3,
  /** An author with at least this many commits in the window works on the repository regularly (a drive-by contributor does not). */
  regularAuthorCommits: 10,
  /**
   * What happened in the last this many days before HEAD is recent. A rule
   * that says of the history that something keeps happening (a file keeps
   * needing fixes, changes often, changes with another; an author is still
   * there) says it where it happened recently too: what the window holds
   * from months ago and nothing since is what was, not what is.
   */
  recentDays: 90,
} as const;

/**
 * Method names called on values of the language and of common libraries
 * (arrays, maps, strings, promises, loggers, HTTP replies, emitters, query
 * builders). The call graph does not follow a call of one by its name alone
 * when what it is called on is not known: a project's own method of the same
 * name would be taken for every `push`, `then` or `send` in the code. One
 * list, read by the extractor that keeps calls and the graph that resolves
 * them.
 */
export const COMMON_METHODS: ReadonlySet<string> = new Set([
  // Arrays, maps, sets, strings, numbers, dates
  'push', 'pop', 'shift', 'unshift', 'splice', 'slice', 'concat', 'join', 'map', 'filter', 'reduce', 'reduceRight', 'forEach',
  'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'includes', 'indexOf', 'lastIndexOf', 'flat', 'flatMap',
  'sort', 'reverse', 'fill', 'keys', 'values', 'entries', 'at', 'get', 'set', 'has', 'delete', 'add', 'clear',
  'toString', 'toFixed', 'toISOString', 'toJSON', 'valueOf', 'trim', 'trimStart', 'trimEnd', 'split', 'replace', 'replaceAll',
  'match', 'matchAll', 'search', 'startsWith', 'endsWith', 'padStart', 'padEnd', 'toLowerCase', 'toUpperCase', 'localeCompare',
  'charAt', 'charCodeAt', 'codePointAt', 'normalize', 'repeat', 'substring', 'substr', 'test', 'exec', 'getTime', 'toLocaleString',
  'toLocaleDateString', 'toLocaleTimeString', 'now',
  // Promises and functions
  'then', 'catch', 'finally', 'resolve', 'reject', 'all', 'allSettled', 'race', 'any', 'apply', 'call', 'bind',
  // Logging and JSON
  'log', 'info', 'warn', 'error', 'debug', 'trace', 'fatal', 'parse', 'stringify',
  // HTTP servers and their replies, streams and emitters
  'send', 'status', 'code', 'header', 'headers', 'type', 'redirect', 'json', 'end', 'write', 'writeHead', 'setHeader', 'getHeader',
  'removeHeader', 'render', 'cookie', 'clearCookie', 'on', 'once', 'off', 'emit', 'addListener', 'removeListener',
  'removeAllListeners', 'listen', 'close', 'destroy', 'pipe', 'unpipe', 'resume', 'pause', 'use', 'register', 'route', 'next', 'abort',
  // Databases and query builders
  'query', 'execute', 'prepare', 'run', 'transaction', 'begin', 'commit', 'rollback', 'release',
]);

/** The same for Python: what every program calls on the values of the language, its files, its databases and its frameworks' objects. */
export const COMMON_METHODS_PYTHON: ReadonlySet<string> = new Set([
  ...COMMON_METHODS,
  // Lists, dictionaries, sets, strings, files, numbers, dates
  'append', 'extend', 'insert', 'remove', 'index', 'count', 'copy', 'items', 'update', 'setdefault', 'popitem', 'union', 'intersection', 'difference',
  'format', 'strip', 'lstrip', 'rstrip', 'lower', 'upper', 'title', 'startswith', 'endswith', 'encode', 'decode', 'splitlines', 'partition',
  'read', 'readline', 'readlines', 'writelines', 'open', 'seek', 'flush', 'exists', 'mkdir', 'unlink', 'group', 'groups', 'groupdict', 'findall', 'finditer', 'fullmatch', 'sub',
  'isoformat', 'strftime', 'timestamp', 'total_seconds', 'dict', 'model_dump', 'model_validate', 'loads', 'dumps', 'load', 'dump',
  // Threads, tasks and processes
  'start', 'stop', 'cancel', 'result', 'done', 'submit', 'put', 'acquire', 'wait', 'communicate', 'gather', 'sleep',
  // Database sessions, cursors and query sets
  'first', 'last', 'one', 'one_or_none', 'scalar', 'scalars', 'fetchone', 'fetchall', 'fetchmany', 'cursor', 'refresh', 'merge', 'save', 'create', 'exclude', 'order_by', 'filter_by',
  'limit', 'offset', 'options', 'where', 'select', 'annotate', 'aggregate', 'select_related', 'prefetch_related', 'values_list', 'get_or_create', 'update_or_create', 'bulk_create',
  // Requests and their answers
  'post', 'patch', 'head', 'request', 'raise_for_status', 'getlist', 'warning', 'exception', 'critical',
]);

/** The same for Go: what the standard library's types and nearly every package's have. */
export const COMMON_METHODS_GO: ReadonlySet<string> = new Set([
  // Errors, text, readers and writers
  'Error', 'String', 'Unwrap', 'Is', 'As', 'Read', 'Write', 'Close', 'Seek', 'Flush', 'Reset', 'Len', 'Less', 'Swap', 'Bytes', 'Next', 'Scan', 'Text', 'Err', 'WriteString', 'ReadAll', 'Copy',
  'MarshalJSON', 'UnmarshalJSON', 'MarshalText', 'UnmarshalText', 'Encode', 'Decode', 'Marshal', 'Unmarshal', 'Sum', 'Size', 'Name', 'Mode', 'Type', 'Kind', 'Value', 'Format', 'Unix', 'Sub', 'Before', 'After', 'Equal',
  // Maps, lists, contexts and what goroutines share
  'Get', 'Set', 'Add', 'Del', 'Delete', 'Has', 'Load', 'Store', 'Range', 'Keys', 'Values', 'Push', 'Pop', 'Append', 'Lock', 'Unlock', 'RLock', 'RUnlock', 'Wait', 'Done', 'Go', 'Do', 'Start', 'Stop', 'Run', 'Send', 'Recv', 'Cancel', 'Deadline', 'Clone',
  // Logging, tests and flags
  'Print', 'Printf', 'Println', 'Log', 'Logf', 'Debug', 'Debugf', 'Info', 'Infof', 'Warn', 'Warnf', 'Errorf', 'Fatal', 'Fatalf', 'With', 'WithField', 'WithError', 'Msg', 'Msgf', 'Str', 'Int', 'Parse', 'Helper',
  // HTTP, its frameworks and databases
  'ServeHTTP', 'Header', 'WriteHeader', 'Cookie', 'FormValue', 'PathValue', 'Context', 'WithContext', 'Handle', 'HandleFunc', 'Group', 'Use', 'Bind', 'JSON', 'HTML', 'Status', 'Param', 'Query', 'QueryRow', 'Exec', 'Prepare', 'Begin', 'Commit', 'Rollback', 'Ping',
  'First', 'Find', 'Where', 'Order', 'Limit', 'Offset', 'Save', 'Create', 'Update', 'Updates', 'Count', 'Model', 'Post', 'Put', 'Patch', 'Head', 'Request', 'Listen', 'Serve', 'Shutdown', 'Validate', 'Init', 'Execute',
]);
