/**
 * Where data does harm once it gets there: the calls that run a command,
 * run a query, or connect to an address, by what they are bound to (an
 * import, a `require`, a name made from either) and not by how the file
 * spells them.
 */

import ts from 'typescript';
import type { OutboundCallFact } from '@recurrsive/core';
import { objectProps } from './ts-options.js';
import { chainText, declarationOf, hasModifier, isAssignment, isWrittenText, moduleOf, stringValue, unwrap } from './ts-syntax.js';

const bare = (module: string | undefined): string | undefined => module?.replace(/^node:/, '');

/** The module a name comes from, and the name it has there: `*` for all of the module. */
export function takenFrom(name: ts.Identifier): { module: string; exported: string } | undefined {
  const binding = declarationOf(name);
  const module = binding && bare(moduleOf(binding));
  if (!binding || module === undefined) return undefined;
  if (ts.isImportSpecifier(binding)) return { module, exported: (binding.propertyName ?? binding.name).text };
  if (ts.isBindingElement(binding)) return { module, exported: binding.propertyName && ts.isIdentifier(binding.propertyName) ? binding.propertyName.text : name.text };
  // `require('child_process').exec`
  const value = ts.isVariableDeclaration(binding) && binding.initializer ? unwrap(binding.initializer) : undefined;
  return { module, exported: value && ts.isPropertyAccessExpression(value) ? value.name.text : '*' };
}

/** Whether a file names a module anywhere: asked once of each file, before any of its calls is looked into. */
const mentioned = new WeakMap<ts.SourceFile, Map<RegExp, boolean>>();
function mentions(sf: ts.SourceFile, module: RegExp): boolean {
  let known = mentioned.get(sf);
  if (!known) mentioned.set(sf, known = new Map());
  let does = known.get(module);
  if (does === undefined) known.set(module, does = module.test(sf.text));
  return does;
}

// ── Commands ───────────────────────────────────────────────────────────────

/** What a program knows of itself and where it runs: nobody who uses it writes any of it. */
const OWN_PLACE = /^(__dirname|__filename|import\.meta\.(dirname|filename|url)|process\.(cwd\(\)|execPath|platform|arch|pid)|(os\.)?tmpdir\(\))$/;
/** Functions that make a path of the paths they are given. */
const MAKES_PATH = /^((path|posix|path\.posix)\.)?(join|resolve|normalize|dirname|basename|relative)$|^(url\.)?fileURLToPath$/;

/** Every use of a variable (or a function) in a file, past its declaration. */
function usesOf(name: string, declaration: ts.Node, sf: ts.SourceFile): ts.Identifier[] {
  const uses: ts.Identifier[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n.text === name && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && n.parent !== declaration && declarationOf(n) === declaration) uses.push(n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return uses;
}

/** What is assigned to a variable, everywhere it is; undefined when something else than an assignment may change it. */
function assignedTo(variable: ts.VariableDeclaration, sf: ts.SourceFile): ts.Expression[] | undefined {
  if (!ts.isIdentifier(variable.name)) return undefined;
  const given = variable.initializer ? [variable.initializer] : [];
  for (const use of usesOf(variable.name.text, variable, sf)) {
    const p = use.parent;
    if (ts.isBinaryExpression(p) && p.left === use && isAssignment(p.operatorToken.kind)) given.push(p.right);
  }
  return given;
}

/** Every use of a function that nothing outside the file can reach: one it does not export, or a private method; undefined for any other. */
function usesOfOwn(fn: ts.SignatureDeclaration, sf: ts.SourceFile): ts.Expression[] | undefined {
  if (ts.isMethodDeclaration(fn)) {
    if (!ts.isIdentifier(fn.name) && !ts.isPrivateIdentifier(fn.name)) return undefined;
    if (!ts.isPrivateIdentifier(fn.name) && !hasModifier(fn, ts.SyntaxKind.PrivateKeyword)) return undefined;
    const name = fn.name.text;
    const uses: ts.Expression[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isPropertyAccessExpression(n) && n.name.text === name) uses.push(n);
      ts.forEachChild(n, visit);
    };
    visit(fn.parent);
    return uses;
  }
  const declaration = ts.isFunctionDeclaration(fn) ? fn : ts.isVariableDeclaration(fn.parent) ? fn.parent : undefined;
  if (!declaration?.name || !ts.isIdentifier(declaration.name)) return undefined;
  if (hasModifier(ts.isVariableDeclaration(declaration) ? declaration.parent.parent : declaration, ts.SyntaxKind.ExportKeyword)) return undefined;
  return usesOf(declaration.name.text, declaration, sf);
}

/** What a function only the file can reach is given as one of its parameters, everywhere it is called; undefined when it is used in another way too. */
function givenAs(parameter: ts.ParameterDeclaration, sf: ts.SourceFile): ts.Expression[] | undefined {
  const at = parameter.parent.parameters.indexOf(parameter);
  const given: ts.Expression[] = [];
  for (const use of usesOfOwn(parameter.parent, sf) ?? []) {
    const call = use.parent;
    const argument = ts.isCallExpression(call) && call.expression === use ? call.arguments[at] : undefined;
    if (!argument || ts.isSpreadElement(argument)) return undefined;
    given.push(argument);
  }
  return given.length > 0 ? given : undefined;
}

/** What a variable or a parameter is given, everywhere it is; undefined when that cannot be told. Read once for each, however many commands are made of it. */
const givenOf = new WeakMap<ts.Node, { given: ts.Expression[] | undefined }>();
export function givenTo(binding: ts.Node, sf: ts.SourceFile): ts.Expression[] | undefined {
  let known = givenOf.get(binding);
  if (!known) givenOf.set(binding, known = { given: ts.isVariableDeclaration(binding) ? assignedTo(binding, sf) : ts.isParameter(binding) ? givenAs(binding, sf) : undefined });
  return known.given;
}

/**
 * Whether a command is all the program's own: text written in the file, the
 * program's own place, and what is made of the two; a variable that is only
 * ever given such, or a parameter every call of the file gives such.
 *
 * @param elsewhere - As in {@link isWrittenText}: takes the names other files give that it is made with.
 */
export function isOwnText(e: ts.Expression, elsewhere?: Set<string>, asked: ReadonlySet<ts.Node> = new Set()): boolean {
  const x = unwrap(e);
  if (isWrittenText(x, elsewhere) || OWN_PLACE.test(chainText(x) ?? x.getText())) return true;
  const own = (part: ts.Expression): boolean => isOwnText(part, elsewhere, asked);
  if (ts.isTemplateExpression(x)) return x.templateSpans.every((s) => own(s.expression));
  if (ts.isBinaryExpression(x)) return [ts.SyntaxKind.PlusToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(x.operatorToken.kind) && own(x.left) && own(x.right);
  if (ts.isConditionalExpression(x)) return own(x.whenTrue) && own(x.whenFalse);
  if (ts.isCallExpression(x)) return MAKES_PATH.test(chainText(x.expression) ?? '') && x.arguments.every(own);
  if (!ts.isIdentifier(x)) return false;
  const binding = declarationOf(x);
  // `command = `${command} --all``: what it held is asked of already
  if (binding && asked.has(binding)) return true;
  const given = binding && givenTo(binding, x.getSourceFile());
  return given !== undefined && given.length > 0 && given.every((g) => isOwnText(g, elsewhere, new Set([...asked, binding!])));
}

/** Names child_process is commonly kept under, for a file whose binding of it cannot be read. */
const PROCESS_NAMES = /^(cp|childProcess|child_process|child)$/;
/** The functions of child_process that run something. */
const RUNS_PROCESS = /^(exec|spawn|execFile)(Sync)?$/;
const PROCESS_MODULE = /['"](node:)?child_process['"]/;
/** Programs that run the text they are given as commands. */
const SHELLS = /(^|[/\\])(sh|bash|zsh|dash|ash|cmd|cmd\.exe|powershell|pwsh)$/i;

/** The function of child_process an expression is, through an import, a `require`, or `promisify` around either. */
function processFunction(callee: ts.Expression, depth = 0): string | undefined {
  const x = unwrap(callee);
  if (ts.isPropertyAccessExpression(x)) {
    const object = unwrap(x.expression);
    if (!ts.isIdentifier(object)) return undefined;
    const from = takenFrom(object);
    return from?.module === 'child_process' || (!from && PROCESS_NAMES.test(object.text)) ? x.name.text : undefined;
  }
  if (!ts.isIdentifier(x)) return undefined;
  const from = takenFrom(x);
  if (from) return from.module === 'child_process' && from.exported !== '*' ? from.exported : undefined;
  const binding = declarationOf(x);
  const made = binding && ts.isVariableDeclaration(binding) && binding.initializer ? unwrap(binding.initializer) : undefined;
  const promised = made && ts.isCallExpression(made) && /(^|\.)promisify$/.test(chainText(made.expression) ?? '') ? made.arguments[0] : undefined;
  return promised && depth < 3 ? processFunction(promised, depth + 1) : undefined;
}

/**
 * What a call gives a shell, or runs as a program: the text of an `exec`,
 * whatever is in it; of a `spawn` or an `execFile`, the program, and with it
 * the arguments when a shell reads them (`{ shell: true }`, `sh -c`).
 */
export function commandRun(call: ts.CallExpression, sf: ts.SourceFile): { kind: 'child_process_exec' | 'child_process_spawn'; parts: ts.Expression[] } | undefined {
  const callee = unwrap(call.expression);
  // Most calls are neither: a member by another name, or a name in a file that never mentions the module
  if (ts.isPropertyAccessExpression(callee) ? !RUNS_PROCESS.test(callee.name.text) : !ts.isIdentifier(callee) || !mentions(sf, PROCESS_MODULE)) return undefined;
  const fn = processFunction(callee);
  const [program, ...rest] = call.arguments;
  if (!fn || !program) return undefined;
  if (fn === 'exec' || fn === 'execSync') return { kind: 'child_process_exec', parts: [program] };
  if (!RUNS_PROCESS.test(fn)) return undefined;
  const shell = rest.some((a) => { const set = objectProps(a).get('shell'); return set !== undefined && set.kind !== ts.SyntaxKind.FalseKeyword; });
  const read = shell || SHELLS.test(stringValue(program) ?? '');
  return { kind: 'child_process_spawn', parts: read && rest[0] && !ts.isObjectLiteralExpression(unwrap(rest[0])) ? [program, rest[0]] : [program] };
}

// ── Queries ────────────────────────────────────────────────────────────────

const RUNS_QUERY = /^(query|execute|raw|\$queryRawUnsafe|\$executeRawUnsafe|unsafe|exec)$/;
/** Methods of query builders that take a piece of SQL as it is written. */
const TAKES_SQL = /^(where|orWhere|andWhere|having|orderBy|groupBy|join|select|from|column)Raw$|^literal$/;
/** What a database is reached through, by the last name of what a method is called on. */
const DATABASE = /(db|database|pool|client|conn|connection|sequelize|knex|sql|pg|postgres|mysql|sqlite|em|manager|datasource|queryrunner|prisma|drizzle|trx|tx|transaction)(\(\))?$/i;

/** How a call takes the SQL it is given: as a query to run, or a piece of one; and whether it is a database's by its name or what it is called on. */
export function queryRun(call: ts.CallExpression): { text: ts.Expression; piece: boolean; database: boolean } | undefined {
  const callee = unwrap(call.expression);
  const text = call.arguments[0];
  const method = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : undefined;
  if (!text || method === undefined) return undefined;
  const on = ts.isPropertyAccessExpression(callee) ? chainText(callee.expression) : undefined;
  const database = method.startsWith('$') || method === 'unsafe' || (on !== undefined && DATABASE.test(on));
  if (TAKES_SQL.test(method)) return { text, piece: true, database: method !== 'literal' || database };
  return RUNS_QUERY.test(method) ? { text, piece: method === 'raw' && database, database } : undefined;
}

// ── Addresses ──────────────────────────────────────────────────────────────

/** HTTP clients beside `fetch` and axios: the package, whether what it exports is called itself, and its functions that send a request. */
const HTTP_CLIENTS: Record<string, { api: OutboundCallFact['api']; called: boolean; methods: RegExp }> = {
  got: { api: 'got', called: true, methods: /^(get|post|put|patch|head|delete|stream|paginate)$/ },
  ky: { api: 'ky', called: true, methods: /^(get|post|put|patch|head|delete)$/ },
  needle: { api: 'needle', called: false, methods: /^(get|post|put|patch|head|delete)$/ },
  superagent: { api: 'superagent', called: false, methods: /^(get|post|put|patch|head|del|delete)$/ },
  request: { api: 'request', called: true, methods: /^(get|post|put|patch|head|del|delete)$/ },
  'request-promise': { api: 'request', called: true, methods: /^(get|post|put|patch|head|del|delete)$/ },
  'request-promise-native': { api: 'request', called: true, methods: /^(get|post|put|patch|head|del|delete)$/ },
  undici: { api: 'undici', called: false, methods: /^(request|stream|fetch)$/ },
  ofetch: { api: 'ofetch', called: false, methods: /^(ofetch|\$fetch)$/ },
  'node-fetch': { api: 'fetch', called: true, methods: /^fetch$/ },
  'cross-fetch': { api: 'fetch', called: true, methods: /^fetch$/ },
  http: { api: 'http', called: false, methods: /^(get|request)$/ },
  https: { api: 'http', called: false, methods: /^(get|request)$/ },
};
const CLIENT_MODULE = new RegExp(`['"](node:)?(${Object.keys(HTTP_CLIENTS).join('|')})['"]`);
/** Where an object that describes a request says where it goes. */
const ADDRESS_NAMES = ['url', 'uri', 'href', 'host', 'hostname', 'baseURL', 'baseUrl', 'prefixUrl'];

/** The parts of a request's description that say where it goes: the address itself, or what an object written there gives as one. */
export function addressIn(given: ts.Expression | undefined): ts.Expression[] {
  const x = given && unwrap(given);
  if (!x || !ts.isObjectLiteralExpression(x)) return x ? [x] : [];
  const props = objectProps(x);
  return ADDRESS_NAMES.flatMap((name) => props.get(name) ?? []);
}

/** The HTTP client a call is made with, when it is one of a package's; `fetch` and axios are read on their own. */
export function httpClientOf(call: ts.CallExpression, sf: ts.SourceFile): OutboundCallFact['api'] | undefined {
  if (!mentions(sf, CLIENT_MODULE)) return undefined;
  const callee = unwrap(call.expression);
  const object = ts.isPropertyAccessExpression(callee) ? unwrap(callee.expression) : callee;
  if (!ts.isIdentifier(object)) return undefined;
  const from = takenFrom(object);
  const client = from && Object.hasOwn(HTTP_CLIENTS, from.module) ? HTTP_CLIENTS[from.module] : undefined;
  if (!from || !client) return undefined;
  if (ts.isPropertyAccessExpression(callee)) return (from.exported === '*' || from.exported === 'default') && client.methods.test(callee.name.text) ? client.api : undefined;
  const whole = from.exported === '*' || from.exported === 'default';
  return (whole ? client.called : client.methods.test(from.exported) || (client.called && from.exported === from.module)) ? client.api : undefined;
}
