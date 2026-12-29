/**
 * @module @recurrsive/core/types/facts
 *
 * The fact contract: everything the extraction stage knows about a project,
 * in typed form. Analyzers read facts, never untyped entity properties, so a
 * rule can only depend on information an extractor actually produces.
 *
 * Every fact carries a source location so findings can cite exact evidence.
 *
 * @packageDocumentation
 */

import type { ProgrammingLanguageId } from '../languages.js';

/** Where a fact was observed. Lines and columns are 1-based. */
export interface FactLocation {
  /** Repository-relative POSIX path. */
  file: string;
  line: number;
  column: number;
  endLine?: number;
  /** Where it ends on its last line: said of a call that registers something on a router, where the order counts and a line may hold several. */
  endColumn?: number;
}

/** What a file is for. Rules use this to ignore tests, fixtures and generated code. */
export type FileRole =
  | 'source'
  /** Developer/ops scripts (scripts/, tools/, bin/) — not shipped product code. */
  | 'script'
  | 'test'
  /** Example and demo code (examples/, samples/, demos/): documentation by example, not product code. */
  | 'example'
  | 'fixture'
  | 'generated'
  | 'vendored'
  | 'config'
  | 'docs'
  | 'build'
  | 'migration'
  | 'asset';

/**
 * What a file is written in: a programming language Recurrsive has an id for,
 * or another kind of text. Code in any other language is told by that
 * language's name (`OCaml`), or by the extension several share (`.m`).
 */
export type Language =
  | ProgrammingLanguageId
  | 'sql'
  | 'markdown'
  | 'json'
  | 'yaml'
  | 'toml'
  | 'dockerfile'
  | 'shell'
  | 'other'
  | (string & {});

export interface FileFact {
  path: string;
  language: Language;
  role: FileRole;
  bytes: number;
  lines: number;
  /** SHA-256 of the content (hex), for incremental analysis. */
  hash: string;
  /**
   * Its code was read: it is the project's own, in a language Recurrsive
   * parses and within the size a file is parsed at, so the facts the rules
   * that read code check were extracted from it. Absent on every other file:
   * what such a rule does not report there, it did not look for.
   */
  parsed?: true;
  /** Workspace package (manifest directory) the file belongs to, if any. */
  packageDir?: string;
  /**
   * The side of React's server and client boundary the module declares by the
   * directive it starts with: `'use client'` runs in the browser, and the
   * server holds references to what it exports; `'use server'` exports
   * functions the browser calls on the server. Absent when it declares none.
   */
  boundary?: 'client' | 'server';
  /**
   * The code a component file holds, where the file is a Vue, a Svelte or an
   * Astro component whose code was read: each run of lines from its first to
   * its last (counted from 1), with the side it runs on. A script element is
   * sent to the browser (`client`); an Astro component's frontmatter runs on
   * the server alone. The rest of the file is markup and styles, which are
   * not read. Empty when the component holds no code; absent on any other
   * file.
   */
  codeLines?: Array<{ first: number; last: number; side: 'client' | 'server' }>;
  /**
   * A file that names this one by its path, other than by importing it: a
   * manifest script (`tsx src/seed.ts`), a container or CI command, an entry
   * of a tool's configuration, a path written in code
   * (`new URL('./worker.ts', import.meta.url)`). The first such file by
   * path; absent when none does. What is named this way is run or loaded by
   * something no import shows.
   */
  namedBy?: string;
}

export type SymbolKind = 'function' | 'method' | 'class' | 'interface' | 'type';

export interface SymbolFact {
  id: string;
  kind: SymbolKind;
  name: string;
  /** `path#Class.method` style name, unique within the project. */
  qualifiedName: string;
  loc: FactLocation;
  exported: boolean;
  async: boolean;
  /** Source lines spanned. */
  lineCount: number;
  /** Cognitive complexity (Campbell, SonarSource 2017): breaks in the flow weighted by nesting; 0 for classes and types. */
  complexity: number;
  parameterCount: number;
  /**
   * What a function's code is, without comments and layout: a fingerprint of
   * its parameters and body, and of what the names in it stand for in its
   * file; and how many names, values and signs it has. Two with one
   * fingerprint are one function written twice. `calls` are the functions it
   * calls that its file neither declares nor imports: in Go, those another
   * file of its package declares. Absent for what is no function.
   */
  written?: { hash: string; tokens: number; calls?: string[] };
  /**
   * The parameters a function checks: its code says what the value it is
   * handed there, or something it took from it, may be (a schema's parse, a
   * function named for checking, a test of its kind). For a parameter that
   * is an object of several values, the properties the checks are made
   * through. A handler that hands a request's body to the function is read
   * with it.
   */
  checksHanded?: Array<{ parameter: number; properties?: string[] }>;
  /**
   * The function takes something from the body of a request: whether its
   * code says what the body may be, and what it hands it to where it does
   * not. A route it answers is read with it, wherever each is written.
   */
  takesBody?: {
    checked: boolean;
    handedTo?: EndpointFact['bodyHandedTo'];
    /** Which part of the request it checks is what it is told (`(schema, part) => … schema.parse(req[part])`): the body may be it. */
    asTold?: true;
  };
  /**
   * Whether the function hands the request it is given on to what is
   * registered after it (it calls its `next`, Express, Koa, Hono), or, for
   * one that makes such a function, whether what it gives does. Absent when
   * it does neither, or gives what is not written there.
   */
  handsOn?: boolean;
  /**
   * What a function returns that carries nothing it was handed: the names
   * of the properties when it returns an object (the positions, a list), or
   * an empty name for the value itself. A helper that turns a filter into
   * `a = $1 and b = $2` and keeps the values beside it, or looks a sort key
   * up in its own table. A query built with what it returns is read with it.
   */
  ownText?: string[];
  /** What a method returns as its own text (`ownText`) may be what the object it is called on holds (`return self.base`; Python): nothing of its arguments. */
  readsSelf?: true;
  /** What the function gives is kept for whoever calls it next (`@lru_cache`, `once(() => …)`): what it does is done once, not for each call. */
  keepsResult?: true;
  /** The class a function gives an object of, as its file names it: by its annotation, or by what it returns (Python). A method called on what it gives is that class's. */
  returns?: string;
  /** The function's code shows a check of where an address goes (an allow-list of hosts, a test for private addresses): one that hands it an address has it checked. */
  guardsUrl?: true;
  /** What a function was handed that is in what it returns: a helper that writes a path after a base gives back both. */
  givesBack?: CarriedValue[];
  /**
   * The parameters of a function called with names (Python), or held to their
   * types when the program is built (Go), in order and
   * without the object a method is called on, each with the class its
   * annotation names (`list` when it is handed several); `plain` for one that
   * is never text someone chose: a number, a flag, what another function
   * fills, a framework's own object.
   */
  parameters?: Array<{ name: string; type?: string; list?: true; plain?: true }>;
  /**
   * The fields a class declares with their types (Python, Go): `plain` for one
   * that is never text someone chose (a number, a flag, a date, one of the
   * words it lists, a text held to a pattern of plain characters), and the
   * class of any other that names one, `list` when it holds several. A
   * framework that makes the class of a request checks them, with the
   * methods of the class named in `checkedBy` too. A text nothing more is
   * said of is not listed.
   */
  fields?: Array<{ name: string; plain?: true; type?: string; list?: true; checkedBy?: string[] }>;
  /** The class keeps what it is given under names it does not declare too: going through the names of one gives what someone sent (Python). */
  takesAnyName?: true;
  /** The classes a class is made from, by the names its file gives them (Python): it has their fields too. */
  extends?: string[];
  /** The class lists every value it can have (an `Enum`). */
  enumerates?: true;
  /**
   * What a function is to a route, by what it is handed and what it gives
   * (Go): it answers requests, takes more than a router hands a handler, gives
   * what answers (`handleUsers(store) http.Handler`), or wraps it.
   */
  answers?: 'requests' | 'requests_with_more' | 'gives' | 'wraps';
  /** The methods an interface asks for (Go): a type that has them all is one. */
  asksFor?: string[];
}

/** Which argument of a call: its position, its name where it is handed by name (Python's `run(query=q)`), or `self` for what a method is called on. */
export type ArgumentPlace = number | string;

/**
 * A value found in an expression, by where it comes from: request input, or
 * what a function was handed. Followed through the names of a file as the
 * language binds them, and through what builds text (templates, `+`, the
 * methods of strings and lists). A number, a flag, one of the file's own
 * literals or a look-up in a table carries none of it.
 *
 * Where a value stands inside an object or a list is a path of names:
 * `options.url`, `2` for the third item of a list written out, `[].name`
 * for the name of an item at no known position. Data known to be in one
 * place is not said to be in another (`leftAfterReading`).
 */
export interface CarriedValue {
  /** The parameter it was handed as; absent for input read from the request where it stands. */
  parameter?: ParameterRef;
  /**
   * The calls it came through, the innermost first: each was handed it (as
   * argument `at`, at the path `property` of an object written there), and
   * what it gave back (at the path `gives`, when only that is read) is what
   * is here.
   */
  through?: Array<{ to: string; at: ArgumentPlace; property?: string; gives?: string }>;
  /** The expression is an object or a list, and the value is at this path of it. */
  under?: string;
  /** The value is an object without what is at these paths of it: taken out, written over, or found to be one of what is allowed. */
  except?: string[];
  /** It is an item of a list at no known position (`under` starts so), and not at these: what is there was written over, or found to be one of what is allowed. */
  notAt?: string[];
  /** It was found in a collection the code holds itself, or a pattern of plain characters to match all of it (`/^[\w-]+$/`): it cannot end the text it is written into. One a pattern matched may still name any host (`leads`). */
  shaped?: true;
  /** Nothing is written before it but a scheme: in a URL, it decides the host. */
  leads?: true;
  /** It is the value as it was handed, nothing made of it: a property of it is a property of what was handed. */
  itself?: true;
  /** It is the request as a whole, handed to a function (Go): what comes back holds what was sent only where the function is seen to read it. */
  request?: true;
  /** The type of the object it was read into, as its file names it, and where in it the value stands (Go, which holds an object to its type): a field that is a number is never text someone chose. */
  readInto?: { type: string; property?: string };
}

/** A parameter of a function, or what is at one path of the object it is handed there. */
export interface ParameterRef {
  /** The function, as {@link CallFact.from} names it. */
  of: string;
  at: number;
  property?: string;
}

/**
 * What a call hands on: request input, or what its caller was itself handed.
 * With the call graph, these say where a value given to one function ends up
 * in another. Only calls worth resolving are kept, and of each only the
 * arguments that carry something.
 */
export interface HandedOnFact {
  /** The calling function and what is called, as {@link CallFact} writes them. */
  from: string;
  to: string;
  kind: 'call' | 'new';
  at: ArgumentPlace;
  carries: CarriedValue[];
  /** The argument is SQL with those values written into it: as it is written, shortened, and where. */
  sql?: { text: string; loc: FactLocation };
  /** The calling function checks a URL's host (an allow-list, a public-address guard). */
  guarded?: true;
  loc: FactLocation;
}

export type ImportKind = 'relative' | 'package' | 'builtin' | 'workspace';

export interface ImportFact {
  file: string;
  specifier: string;
  kind: ImportKind;
  /** npm/PyPI package name for `package`/`workspace` imports (e.g. `@scope/pkg`). */
  packageName?: string;
  /** Repository-relative target file when it exists: for a relative import, or one through a tsconfig/jsconfig path alias (`@/lib/x`, which then counts as relative). */
  resolved?: string;
  /** Nothing is written for it: the two files are of one Go package, and this one uses `names` that the other declares. */
  samePackage?: true;
  typeOnly: boolean;
  dynamic: boolean;
  /**
   * What it takes from the module, by the names the module exports them under
   * (`default` for a default import): `import { a, b as c }` takes `a` and
   * `b`. `['*']` when it takes the module whole (a namespace import,
   * `export *`, `require`, a dynamic import). Empty for an import made only
   * for its effect (`import './x'`). Absent where names are not read (Python).
   * Of a Go package, what the file writes after its name (`store.Open`).
   */
  names?: string[];
  /**
   * An `export … from`: what passes through this module to whoever imports
   * from it, as the name it has here → the name it has in the module it
   * comes from (`export { a as b } from './x'` is `{ b: 'a' }`; `export *` is
   * `{ '*': '*' }`; `export * as ns` is `{ ns: '*' }`).
   */
  reexport?: Record<string, string>;
  /**
   * The names this file gives what it takes, as its own name → the name the
   * module exports it under (`import { a as b }` is `{ b: 'a' }`, a default
   * import `{ x: 'default' }`, a namespace import or a module kept whole by
   * `require` `{ ns: '*' }`). What the call graph follows a call through.
   */
  bindings?: Record<string, string>;
  /**
   * Names in this file that hold what it made from the import: `client` for
   * `const client = new Anthropic()`, `this.db` for `this.db = createClient()`
   * or a class field `db = createClient()`, keyed by the binding they were
   * made from. A call on one is a call on what the module makes.
   */
  holders?: Record<string, string[]>;
  loc: FactLocation;
}

/** What a name exported from a module's own code is. */
export type ExportKind = 'function' | 'class' | 'value' | 'type';

/**
 * A name a module exports from its own code (TypeScript and JavaScript). A
 * re-export (`export { a } from './x'`) is not one: it is an import with
 * `reexport`.
 */
export interface ExportFact {
  file: string;
  /** The name it is exported under; `default` for a default export. */
  name: string;
  kind: ExportKind;
  loc: FactLocation;
  /** The module's own code also uses it, beyond declaring and exporting it. */
  usedLocally: boolean;
  /**
   * The module's own name for what is exported, when it has one. Two exports of one module with the same
   * name here are one thing under two names (`export function Nav` and `export default Nav`): used if either is.
   */
  local?: string;
  /**
   * It is a constant whose value is text written in the code: the names of other files that text is made
   * with too, as this file writes them (none when it is all here). Text kept in one file and used in
   * another is as much the project's own as text written where it is used.
   */
  written?: string[];
  /**
   * A function that gives markup nobody else wrote anything into that runs: what a sanitizer or an escape gave, and
   * text of its own. The names of other files that takes, as this file writes them; absent when it is not so.
   */
  safeMarkup?: string[];
}

export type HttpFramework = 'fastify' | 'express' | 'hono' | 'koa' | 'nextjs' | 'nuxt' | 'astro' | 'remix' | 'sveltekit' | 'solid-start' | 'nestjs' | 'flask' | 'fastapi' | 'django' | 'starlette' | 'aiohttp' | 'tornado' | 'falcon'
  | 'net-http' | 'gin' | 'echo' | 'chi' | 'fiber' | 'gorilla-mux' | 'httprouter' | 'unknown';

export interface EndpointFact {
  id: string;
  method: string;
  path: string;
  framework: HttpFramework;
  loc: FactLocation;
  /**
   * The function that answers the route, as the file refers to it: the
   * qualified name of a function written in place or declared in the file
   * (`path#name`, `path#register.<anonymous@12>`), or the name the file
   * calls it by (`listUsers`, `handlers.list`), which the call graph
   * resolves like a call. Absent when the route names none.
   */
  handler?: string;
  /**
   * The names in what answers the route, the likeliest first, until which
   * of them does is known ({@link SymbolFact.answers}): a handler is often in
   * the hands of others that wrap it, written in another file
   * (`auth(limit(s.create))`), or is what a function gives, which is named
   * with `()` (`handleUsers()`; Go).
   */
  mayAnswer?: string[];
  /** What answers may be a router a function of the project makes (`mux.Handle("/users/", users.Routes())`), and what then goes before its routes' paths, until that is known: it is mounted there, and this is no route (Go). */
  mayMount?: Array<{ router: string; prefix: string }>;
  /**
   * What a request passes through before the handler: one list for each way
   * it can reach the route (a router mounted twice is reached in two), each
   * in order, from the application inwards. Something on every way is passed
   * whichever way the request comes. Absent where nothing here reads what a
   * framework runs first; a way that leads through what nobody read holds a
   * step that says so ({@link PassedFact}).
   */
  passes?: PassedFact[][];
  /**
   * What answers the route, as something a request passes, until it is known
   * whether it hands the request on (`app.all('*', check)`, where `check`
   * calls `next()`): it then runs before the routes after it that its method
   * and its path cover, as what `use` is given does. Absent where the file
   * shows that it ends there, and where a framework hands nothing on.
   */
  mayHandOn?: PassedFact[];
  /**
   * The parameters the framework fills with the request's body, or with one
   * value of it (NestJS's `@Body()`): by position, with the type the handler
   * declares, and whether that is a class, which is there when the code runs
   * and can be checked against, or a shape, which is not (an interface, a
   * list, `any`). Neither when the project does not say.
   */
  bodyParameters?: Array<{ at: number; type: string; declares?: 'class' | 'shape' }>;
  /** The class whose methods answer the route, one for each HTTP method, as the file names it (Tornado, Falcon, Flask's `as_view`, aiohttp's views), until its methods are known: another file may declare it. */
  handlerClass?: string;
  /** The handler's parameters that are request input themselves (`@Body() dto`, `@Query('sort') sort`), by position. */
  inputParameters?: number[];
  /**
   * Where the handler is written, when it is not where the route is
   * registered: a function the registration names, in this file or another,
   * a class's method, a Django view. What a rule says of the handler's code
   * it says there.
   */
  handlerLoc?: FactLocation;
  /**
   * What the route is registered on: the application, router or controller as
   * the file names it, with the line that binds the name (`users@3`), so two
   * routers that each answer `/` are two routes. A list of routes kept under
   * no name is told by its line alone (`@12`). Absent when it is neither.
   */
  router?: string;
  /**
   * The arm of a condition the route is registered in (`if (debug) { … } else
   * { … }`), told from every other, when it is in one: of two arms one runs,
   * so the same route in each is registered once. For a router a whole
   * program shares (Go's `http.DefaultServeMux`, one an object keeps), the
   * function too: two that register the same route need not both run.
   */
  arm?: string;
  /** What a request must be besides its method and path for the route to answer, as the code writes it (a host, a header, a query): the same path asked for otherwise is another route (Go). */
  asksMore?: string;
  /** The other addresses it answers at, when its router is mounted at several; `path` is the first. */
  otherAddresses?: string[];
  /**
   * The calls the handler hands the request's body to, when its own code
   * does not check it: what is called, as the handler's file names it, and
   * where in the arguments the body is (as a property of an object written
   * in place, when it is one). A function of the project that checks what
   * it is handed there checks the body.
   */
  bodyHandedTo?: Array<{ to: string; argument: number; property?: string }>;
  /**
   * The version of the API the route answers under, where the code says one
   * (NestJS's `@Version('2')`, a controller's `version`): the same method
   * and path under another version is another route.
   */
  version?: string;
  /**
   * The pattern the route is matched by, as the code writes it, where `path`
   * is a reading of it (a regular expression's groups read as parameters):
   * two routes whose paths read the same are the same route only when their
   * patterns are too.
   */
  pattern?: string;
  /**
   * The code keeps the route out of the API's description
   * (`include_in_schema=False`, `@ApiExcludeEndpoint()`, `schema: { hide: true }`).
   */
  hidden?: true;
  /** The route's own schema or its handler checks what the request sends. What the request passes through first ({@link EndpointFact.passes}) may check it too. */
  hasValidation: boolean;
  /** The handler consumes a request body (unknown when the handler is defined elsewhere). */
  readsBody: Presence;
}

/**
 * A function a server runs on requests beside its routes: a not-found or
 * error handler, a per-request hook (`addHook('onRequest', …)`), middleware
 * (`app.use(fn)`). Where the call graph starts, with the routes' handlers.
 */
export interface RequestHookFact {
  /** The registration as written, in a few words (`app.setNotFoundHandler`, `app.addHook('onRequest')`, `app.use`). */
  hook: string;
  /** The function it runs, as {@link EndpointFact.handler} names one. */
  handler?: string;
  /** Its parameters that are request input themselves, as {@link EndpointFact.inputParameters}: the arguments of a GraphQL field. */
  inputParameters?: number[];
  /** The framework fills its parameters from the request (a FastAPI dependency): each is request input, but for those its declaration says are not ({@link SymbolFact.parameters}). */
  filled?: true;
  loc: FactLocation;
}

/** Whether a protective setting is present at a call site or on its client. */
export type Presence = 'present' | 'absent' | 'unknown';

export interface OutboundCallFact {
  id: string;
  api: 'fetch' | 'axios' | 'got' | 'ky' | 'needle' | 'superagent' | 'request' | 'undici' | 'ofetch' | 'http' | 'requests' | 'httpx' | 'aiohttp' | 'urllib' | 'urllib3' | 'net/http';
  /** The function called is the project's own, under the platform's name (`import fetch from './fetch'`): what it adds is in it. */
  own?: true;
  /** URL or host literal when statically known. */
  target?: string;
  timeout: Presence;
  /** The call is inside a try block or has a .catch handler. */
  handled: boolean;
  /** The part of the URL that decides its host comes from request input (the body, query, params or headers, through any variables): the request chooses where the server connects. */
  targetFromInput?: boolean;
  /** The function checks the URL's host before the call (an allow-list, a public-address guard). */
  targetGuarded?: boolean;
  /** The values that decide the URL's host: request input, and what the function was handed. */
  targetCarries?: CarriedValue[];
  /** The function the call graph counts this call for, as {@link CallFact.from} names it (TypeScript and JavaScript). */
  runsIn?: string;
  loc: FactLocation;
  enclosingSymbol?: string;
}

export type LlmProvider =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'mistral'
  | 'cohere'
  | 'bedrock'
  | 'azure_openai'
  | 'groq'
  | 'ollama'
  | 'vercel_ai'
  | 'langchain'
  | 'llamaindex';

export interface LlmClientFact {
  id: string;
  provider: LlmProvider;
  /** Variable the client is bound to (e.g. `anthropic`), used to link calls. */
  binding?: string;
  timeout: Presence;
  maxRetries?: number;
  loc: FactLocation;
}

export interface LlmCallFact {
  id: string;
  provider: LlmProvider;
  /** API invoked, e.g. `messages.create`, `chat.completions.create`, `generateText`. */
  api: string;
  /** Model literal when statically known. */
  model?: string;
  /** The model argument is computed at runtime (variable, config, env). */
  modelDynamic: boolean;
  /**
   * Output token cap: a number written in the call; `partial` when one branch of
   * a condition sets one and the other sets nothing; `dynamic` when it cannot be
   * read there; `absent` when the call sets none (one written as `undefined`,
   * `null` or `None` is none).
   */
  maxTokens: number | 'partial' | 'dynamic' | 'absent';
  temperature?: number;
  stream: boolean;
  usesTools: boolean;
  /** The call turns the SDK's own telemetry on (`telemetry` / `experimental_telemetry`), so it is traced. */
  telemetry?: true;
  /** Timeout on the request or on the client it uses. */
  timeout: Presence;
  /** Inside try/catch or chained .catch(). */
  handled: boolean;
  /**
   * The call's answer is parsed as JSON and the function validates nothing
   * with a schema. TypeScript and JavaScript: the answer is followed from the
   * call to `JSON.parse` (the names that hold it, loops and callbacks over
   * it, a stream's chunks added up). Python: `json.loads` in the same function.
   */
  unvalidatedJsonParse: boolean;
  /** Response is validated with a schema (zod, valibot, ajv, pydantic, …). */
  schemaValidated: boolean;
  /** The enclosing function reads the response's token `usage` (cost tracking). */
  readsUsage: boolean;
  loc: FactLocation;
  enclosingSymbol?: string;
}

export interface EnvVarFact {
  name: string;
  hasDefault: boolean;
  loc: FactLocation;
  /**
   * The repository sets the variable here itself (an assignment, a build configuration's own definition)
   * rather than reading it: whoever deploys the code does not have to provide it.
   */
  sets?: true;
  /**
   * The name is how the variable's ends: what fills the configuration may
   * put more before it, somewhere this reading does not reach (a field's
   * tag names `DB_HOST`, and the program reads `SHOP_DB_HOST`; Go).
   */
  endsWith?: true;
  /** The program's own help names it: a flag of its command line says it may be set there (`EnvVars` of a flag, a field with a `long` name; Go). */
  inHelp?: true;
}

export type SecretKind =
  | 'aws_access_key'
  | 'openai_key'
  | 'anthropic_key'
  | 'github_token'
  | 'stripe_secret_key'
  | 'slack_token'
  | 'google_api_key'
  | 'private_key'
  | 'jwt'
  | 'password_assignment';

export interface SecretFact {
  kind: SecretKind;
  /** Redacted preview: first 4 characters and length only. */
  preview: string;
  /** What it is given to in a file no extractor reads as code (`MYSQL_PASSWORD`); absent for one known by its format, and for a connection string's password. */
  name?: string;
  /** Written in a configuration file. */
  inConfiguration?: true;
  loc: FactLocation;
  /** Written in test code inside a source file (a Rust `#[cfg(test)]` item): a test's fixture, as one in a test file is. */
  inTest?: true;
}

export type DangerousKind =
  | 'eval'
  | 'new_function'
  | 'child_process_exec'
  /** A program run without a shell (`spawn`, `execFile`), or through one it asks for: said only when request input, or what the function was handed, names the program or is in what the shell reads. */
  | 'child_process_spawn'
  | 'sql_interpolation'
  /** A database is given a query just as the function was handed it, or as the request sent it: what is in it is for whoever built it to say. */
  | 'sql_handed'
  | 'inner_html'
  | 'dangerously_set_inner_html'
  | 'insecure_random_token'
  | 'tls_verification_disabled'
  /** A query through a client that bypasses row-level security (a service-role key). */
  | 'privileged_query';

export interface DangerousCallFact {
  kind: DangerousKind;
  /** The risky argument is made while the program runs, not text written in the project; of HTML, nor made safe on its way (sanitized, escaped). */
  dynamic: boolean;
  /**
   * Names of other files that are all that keeps the argument from being text written here: where each is such text
   * ({@link ExportFact.written}), so is the argument. A name with `()` is a function's answer, which has to be safe
   * markup ({@link ExportFact.safeMarkup}).
   */
  writtenIf?: string[];
  /** The element HTML is written into, where the code says which: what is markup in most is no markup in a `style`. */
  element?: string;
  /**
   * An interpolated value is visibly derived from request/user input
   * (`req.*`, `body`, `params`, `query`, `input`, …). Interpolated code
   * constants and SQL-fragment builders are not.
   */
  inputDerived: boolean;
  /**
   * The values in the text of the risky argument: request input, and what
   * the function was handed. Whether one that came through a call is still in
   * the text is for the function the call reaches to say
   * ({@link SymbolFact.ownText}, {@link SymbolFact.givesBack}).
   */
  carries?: CarriedValue[];
  /** The function the call graph counts this code for, as {@link CallFact.from} names it. */
  runsIn?: string;
  /** For a privileged query: the function asks who is signed in. */
  signedIn?: boolean;
  /** For a privileged query: one of its arguments comes from the signed-in identity, tying its rows to that person. */
  scopedToUser?: boolean;
  /** For a privileged query: its function (or one enclosing it) compares a value with the signed-in identity (a row's owner, a role), or made an earlier privileged query tied to the user. */
  ownershipChecked?: boolean;
  snippet: string;
  loc: FactLocation;
}

/**
 * `silent_wait`: a wait or a retry bounded by a count of tries, that sleeps
 * between them and can stop early, after which nothing says that it ran out:
 * the code goes on as if what it waited for had happened.
 */
export type ErrorHandlingKind = 'empty_catch' | 'catch_ignores_error' | 'silent_wait';

export interface ErrorHandlingFact {
  kind: ErrorHandlingKind;
  loc: FactLocation;
  enclosingSymbol?: string;
}

/**
 * A read of a file or a store whose failure gives an empty value, and the
 * write that puts what was made of it back in the same place: whatever was
 * there is lost when the read fails and the write does not.
 */
export interface SavedOverFact {
  kind: 'file' | 'store';
  /** What is read and written, as the code names it: a path, or a store and its key. */
  place: string;
  /** The read, and the function it is in. */
  read: FactLocation;
  readIn?: string;
  /** The write that saves over it, and the function it is in. */
  write: FactLocation;
  writeIn?: string;
}

export interface PerformanceFact {
  /**
   * `await_in_loop`: an await inside a loop. `blocking_call`: a call that
   * holds the thread until it is done (synchronous file or process I/O, a
   * compiler, a key derivation, compression), in any function.
   */
  kind: 'await_in_loop' | 'blocking_call';
  /** For a blocking call: the API called, e.g. `readFileSync`. */
  detail: string;
  loc: FactLocation;
  enclosingSymbol?: string;
  /** For a blocking call: the function it is in is async (it runs after the program started, whoever calls it). */
  inAsync?: boolean;
  /** For a blocking call: the function of the call graph it runs in, as its file's calls name their caller ({@link CallFact.from}). */
  runsIn?: string;
  /**
   * For a blocking call: it runs once per process, at first use, whoever
   * calls it (the function returns what it keeps before it, `if (held)
   * return held`, or it makes the value of `x ??= …`).
   */
  once?: boolean;
  /** For a blocking call: it waits for the disk alone (Python): quick for a small file, unlike a wait, a request or a query. */
  onDisk?: true;
}

/**
 * A call from one function to another, as the calling file writes it: an
 * edge of the call graph before it is resolved. One per function, callee and
 * kind (the first place it is written).
 */
export interface CallFact {
  /** The calling function's qualified name within its file (`Class.method`, `outer.<anonymous@12>`): the file is `loc.file`. */
  from: string;
  /**
   * What is called, as the file names it: `name` (a function of the file or
   * one it imports), `this.name`, `a.name` or `a.b.name` (a member: through
   * an import bound to `a`, else by its name alone), or a qualified name
   * (`path#outer.<anonymous@12>`) for a function written inside the caller,
   * which runs when it does or later.
   */
  to: string;
  /** A call, a `new`, or a function handed over to be called (`app.get('/x', handler)`, `items.map(format)`) or written inside the caller. */
  kind: 'call' | 'new' | 'reference';
  /** Made once, at first use, whoever comes after (`if self._app is None: self._app = self._build()`; Python). */
  once?: true;
  loc: FactLocation;
}

/** A router, or an application, a file registers routes on or mounts others on. */
export interface RouterFact {
  /** As {@link EndpointFact.router} names it. */
  router: string;
  /**
   * The names that lead to it from its file or another: the variable that
   * keeps it, or the function that is handed it (a Fastify plugin); `default`
   * and `*` for what the module gives without a name (`export default (app)
   * => …`, `module.exports = …`).
   */
  known: string[];
  /** The prefix it is made with (`APIRouter(prefix="/users")`): its routes' paths start with it as they are read. */
  prefix?: string;
  /** The functions that make it and give it back, by the names that lead to them (`export default () => { const app = Router(); …; return app; }`). */
  returnedBy?: string[];
  /** Which of a function's arguments it is handed as, when that is not the first itself: `1` for the second, `0.app` for a property of the first (`({ app }) => …`). */
  argument?: string;
  /** An application that answers with the routes of every module its file leads to, and names none of them (`NestFactory.create(AppModule)`). */
  loadsRoutes?: true;
  /** It answers only where something mounts it (`express.Router()`, what a plugin is handed): when nothing read does, what a request passes through before it is not known. */
  needsMount?: true;
  /** It is the router it is mounted on, and not one of its own: what a function made with `fastify-plugin` is handed. */
  isParents?: true;
  loc: FactLocation;
}

/** Where a router is given an address: `app.use('/api', users)`, `app.include_router(users, prefix="/users")`. */
export interface RouterMountFact {
  /** The router itself is handed to a function that registers on it (`addRoutes(app)`): what the function puts first runs for what the router registers next. */
  whole?: true;
  /** What is mounted, as the file names it: one it makes (`users@3`), or a name it imports (`users`, `routes.users`). */
  router: string;
  /** `router` is a module loaded in place (`app.use('/api', require('./users'))`). */
  loads?: true;
  /** What of the module loaded in place, when it is not the whole of it (`require('./users').router`). */
  member?: string;
  /** `router` names a function, and what is mounted is the router it gives back (`app.use('/api', routes())`). */
  returned?: true;
  /** As {@link RouterFact.argument}: which argument the function `router` names is handed `onto` as. */
  argument?: string;
  /** What it is mounted on, as {@link EndpointFact.router} names it. */
  onto: string;
  /** What goes before its routes' paths, empty when nothing does; absent when the code makes it. */
  prefix?: string;
  /** What the code makes the prefix of, where that is texts and names (`f"{settings.API}/users"`): the names are looked up in the project ({@link AddressTextFact}). */
  prefixParts?: Array<string | { name: string }>;
  /** Functions it was handed to where it is mounted (`admin.Router(r)`): when one of them gives a router of its own, that is what is mounted, and not this (Go). */
  unless?: string[];
  /** The prefix takes the place of the router's own (Flask's `register_blueprint(bp, url_prefix=…)`). */
  replaces?: true;
  loc: FactLocation;
}

/**
 * Something a request passes through before a route's handler: a
 * middleware, a hook, a guard, a pipe, a dependency. It says which function
 * of the project runs, for whoever asks what that does, or which package it
 * is from. With neither, nobody read what it does: a rule that concludes
 * from what a request does not pass says nothing of the route.
 */
export interface PassedFact {
  /** As the file names it, with `()` for what a call of that name gives (`requireUser`, `validate()`, `TrimPipe.transform`); a package's by the package's own name for it. Empty for a function written in place. */
  name: string;
  /** The function of the project it runs, or the one that makes it, by its qualified name (`path#validate`). */
  runs?: string;
  /** The package it is from, when no file of the project writes it. */
  package?: string;
  /** The module it is loaded from in place, as written, until what that gives is known (`require('./checks').cat`): `name` is what of it, empty for the whole. */
  loads?: string;
  /** The words it is made with: the texts it is given and the names in the objects (`zValidator('json', Cat)`, `celebrate({ body: Cat })`). */
  with?: string[];
  /** What a package makes when it is given nothing, put before every route (`app.use(flash())`): it knows nothing of what one of them takes. */
  toldNothing?: true;
  /** The functions it is made with, as the file names them, until they are known to be the project's (`wrap(checkCat)`): each then is a step of its own. */
  given?: string[];
  /** The one parameter of the handler it runs for, by position (a pipe on a parameter, NestJS). Absent when it is for the request. */
  parameter?: number;
  /** It runs before the request's body is read, and cannot check it (Fastify's `onRequest`). */
  beforeBody?: true;
  /** Whether it runs for the route is decided when the code runs: under a path the code makes, in one arm of a condition. */
  maybe?: true;
  loc: FactLocation;
}

/**
 * What runs before the routes of a router: `app.use('/cats', validate(Cat))`,
 * `app.addHook('preValidation', check)`, `app.useGlobalPipes(…)`. Its router
 * may be mounted on another, or have others mounted on it, in any file: it
 * is joined to the routes it runs before as an address is.
 */
export interface RunsFirstFact {
  /** The router, as {@link EndpointFact.router} names it. Absent when it is for a whole application that loads the file it is written in ({@link RouterFact.loadsRoutes}). */
  onto?: string;
  /** The paths it runs for, under its router; one that ends in `*` is for whatever follows, too. Absent when it runs for every path. */
  paths?: string[];
  /** It runs only for what is registered after it (Express, Koa, Hono; not Fastify, nor Flask). */
  inOrder?: true;
  /** The router or the application itself is handed to the function (`setUp(app)`), which may put anything first: one of the project says what in its own code, and is itself nothing a request passes. */
  setsUp?: true;
  step: PassedFact;
  /** The call that puts it there, with where it ends: what is registered by a call that ends later comes after it. */
  loc: FactLocation;
}

/** What a module keeps under a name to be passed through somewhere else: what a call makes, or a list (`export const checkCat = validate(Cat)`, `validators.create = [...]`), or what a server is given under a name (Fastify's `decorate`). */
export interface KeptStepsFact {
  name: string;
  /** Kept on the server itself, wherever its instance goes (`app.decorate('authenticate', …)`): its name alone leads to it. */
  onServer?: true;
  steps: PassedFact[];
  loc: FactLocation;
}

/** A text a module keeps for the addresses of routes under a name of its top level, or of a class of it (`API_V1 = "/api/v1"`, `Settings.API_V1`). */
export interface AddressTextFact {
  name: string;
  text: string;
  loc: FactLocation;
}

/** What a module keeps an object of under a name of its top level (`orders = OrderService()`; Python): a method called on the name, there or where it is imported, is that class's. */
export interface ModuleObjectFact {
  name: string;
  /** The class, or the function that gives the object, as the file names it. */
  of: string;
  loc: FactLocation;
}

export interface AccessibilityFact {
  kind: 'img_without_alt' | 'click_on_non_interactive' | 'anchor_without_href';
  element: string;
  loc: FactLocation;
}

export type Ecosystem = 'npm' | 'pypi' | 'go';

/** What writes a lockfile, and whose commands change what it installs. Yarn's first version (`yarn-classic`) and the later ones do not take the same commands. */
export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'yarn-classic' | 'bun' | 'poetry' | 'uv' | 'pdm' | 'pipenv' | 'pip' | 'go';

/**
 * A package a lockfile installs, at the version it pins: what is installed,
 * as far as the repository says. A manifest says which versions would do; a
 * question about one version (is it known to be vulnerable) is asked of this.
 */
export interface LockedPackageFact {
  ecosystem: Ecosystem;
  name: string;
  version: string;
  /** The lockfile that pins it. */
  lockfile: string;
  /** The line of its entry there, where the format gives one. */
  line?: number;
  /** The lockfile itself says that no code of the project's imports it: it is there for another package (Go's `// indirect`). */
  indirect?: boolean;
}

/** A span of versions: from `introduced` on, up to but not `fixed`, or up to and including `lastAffected`; open-ended with neither. */
export interface VersionRange {
  introduced: string;
  fixed?: string;
  lastAffected?: string;
}

/** A known vulnerability of one installed package version, as an advisory database states it. */
export interface AdvisoryFact {
  /** The advisory's name in its database (GHSA-…, PYSEC-…), and the other names it goes by (its CVE). */
  id: string;
  aliases: string[];
  ecosystem: Ecosystem;
  package: string;
  version: string;
  /** What the advisory says is wrong, in a sentence. */
  summary: string;
  /** The advisory's own severity, when it states one. */
  severity?: 'critical' | 'high' | 'medium' | 'low';
  /** The version that fixes it for the installed one, when the advisory names it. */
  fixedIn?: string;
  /** The versions of this package the advisory says are affected, as it states them. Absent when it lists versions one by one, and nothing can then be said of a version it does not list. */
  ranges?: VersionRange[];
  /** The parts of the package that are at fault, by the path they are imported by, where the advisory says (Go's do). Absent: the whole of it. */
  parts?: string[];
  /** Where the advisory is published. */
  url: string;
}

/**
 * What a lookup of known vulnerabilities asked and found. It sends the names
 * and versions of what the lockfiles install to a third party, so it runs
 * only when asked for: absent from the facts otherwise.
 */
export interface VulnerabilityLookup {
  /** The database asked. */
  source: string;
  /** Distinct package versions asked about. */
  asked: number;
  /** Package versions not asked about, because their names are the project's own to keep (a scope its `.npmrc` sends to another registry). */
  heldBack: number;
  /** Why the lookup did not complete, when it did not: its silence then says nothing. */
  failed?: string;
  advisories: AdvisoryFact[];
  /**
   * For each vulnerable package version (`ecosystem:name@version`), the first
   * version that fixes every one of its advisories, as the database's ranges
   * state it, and whether the database knows no vulnerability of that version
   * (it was asked). Absent for a package no single version is named to fix.
   */
  remedies?: Record<string, { version: string; clean: boolean }>;
  /** For each vulnerable package version (as above), the project's own dependencies it is installed for. Absent for one whose lockfile does not say. */
  broughtBy?: Record<string, BroughtBy[]>;
  /** For each vulnerable package version (as above), what keeps it at that version in each lockfile that installs it: what a change of version has to agree with. */
  heldBy?: Record<string, HeldBy[]>;
}

/** Why a lockfile installs the version of a package that it does. */
export interface HeldBy {
  lockfile: string;
  manager: PackageManager;
  /** The versions the packages that need it ask for, as each writes them. Absent where the lockfile does not say (pnpm's and uv's do not). */
  asked?: string[];
  /** The versions the project sets for it whatever is asked (`overrides`, `resolutions`). */
  overrides?: string[];
}

/** A dependency the project declares itself, by which an installed package is there. */
export interface BroughtBy {
  /** The dependency, as the project names it. */
  name: string;
  /** It is there for development alone (tests, building, checking), and is no framework the product runs on. */
  development: boolean;
  /** The directory of the package that declares it ('' for the repository's own). */
  dir: string;
  /** The lockfile that says so. */
  lockfile: string;
  /** The packages from it down to the installed one, both included: of one name when the project declares the installed package itself. */
  path: string[];
}

export interface PackageFact {
  /** Manifest path, e.g. `packages/core/package.json`. */
  manifest: string;
  /** Directory of the manifest ('' for the repository root). */
  dir: string;
  ecosystem: Ecosystem;
  name?: string;
  version?: string;
  private: boolean;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  /** The manifest line that declares each dependency (of any of the three kinds), where it could be found. */
  dependencyLines?: Record<string, number>;
  scripts: Record<string, string>;
  /** Lockfile governing this package (own dir or an ancestor workspace root). */
  lockfile?: string;
  /** What writes that lockfile. */
  manager?: PackageManager;
  /** Versions the manifest sets for packages whoever asks for them (npm's `overrides`, yarn's `resolutions`), each with the package it is for. */
  overrides?: Array<{ name: string; range: string }>;
  /** Declared dependencies that another declared dependency needs as a peer, per its lockfile entry (`d3-dsv` → [`langchain`]). */
  requiredAsPeerBy?: Record<string, string[]>;
  /** For a declared dependency, every package the lockfile installs that names it as a peer, and the range it accepts (`eslint` → eslint-plugin-react@7.37.5 accepts `^9.7`): what an upgrade must satisfy. */
  peerConstraints?: Record<string, Array<{ by: string; range: string }>>;
  /** This manifest declares workspaces (npm/yarn/pnpm). */
  isWorkspaceRoot: boolean;
  /**
   * The source files the manifest exposes, by the path they are imported
   * under (`.` for the package itself, `./sub` for a subpath export): what
   * `main`, `exports`, `module` or `types` name, mapped from the build
   * output to the source it is built from. Absent when none could be found.
   */
  entries?: Record<string, string>;
  /** The source files its `bin` commands run. */
  bins?: string[];
}

export type DocKind =
  | 'readme'
  | 'license'
  | 'security'
  | 'contributing'
  | 'changelog'
  | 'code_of_conduct'
  | 'adr'
  | 'codeowners'
  | 'env_example'
  | 'env_reference'
  | 'architecture';

export interface DocFact {
  kind: DocKind;
  path: string;
  /**
   * For `env_example`: the variables it gives. For `env_reference` (a
   * document, the example of a configuration or a deployment's own, that
   * names environment variables the code reads): those names. An environment's
   * example is both: what its comments explain is written down there.
   */
  keys?: string[];
}

/** A setting an environment's example offers, and nothing in the repository reads. */
export interface UnreadSettingFact {
  name: string;
  /** The line that offers it. */
  loc: FactLocation;
  /** The settings the code reads that it may be an earlier or a mistaken name of, the nearest first; absent when none is near. */
  instead?: string[];
}

/** An API description checked into the repository (OpenAPI/Swagger). */
export interface ApiSpecFact {
  path: string;
  /** Operations as `METHOD /path` with `{param}` placeholders. */
  operations: Array<{ method: string; path: string }>;
}

export interface CiFact {
  path: string;
  provider: 'github_actions' | 'gitlab_ci' | 'circleci' | 'azure_pipelines' | 'bitbucket' | 'jenkins';
  jobs: string[];
  runsTests: boolean;
  runsLint: boolean;
  runsTypecheck: boolean;
  /** Third-party actions referenced by tag/branch instead of a commit SHA. */
  unpinnedActions: Array<{ ref: string; line: number }>;
}

export interface ContainerFact {
  path: string;
  baseImages: Array<{ image: string; pinned: 'digest' | 'tag' | 'latest'; line: number }>;
  /** Final stage switches to a non-root USER. */
  nonRootUser: boolean;
  healthcheck: boolean;
}

export interface MigrationFact {
  path: string;
  /** Destructive statements (DROP TABLE/COLUMN, TRUNCATE) with their line. */
  destructive: Array<{ statement: string; line: number }>;
}

export interface ProjectStats {
  files: number;
  sourceFiles: number;
  testFiles: number;
  sourceLines: number;
  /** Files that could not be read, with the reason. Never silently dropped: an analysis's coverage names them. */
  parseErrors: Array<{ file: string; error: string }>;
  durationMs: number;
}

/**
 * A finding the team accepted on purpose, written in the repository: an
 * inline `recurrsive-ignore <rule-id> -- <reason>` comment (it covers its own
 * line when code precedes it, else the next line of code) or a line of
 * `.recurrsiveignore` (`<rule-id> <path pattern> -- <reason>`, patterns in
 * gitignore syntax). A reason is required.
 */
export interface SuppressionFact {
  /** Rule IDs it covers; `*` covers every rule. */
  rules: string[];
  reason: string;
  /** Where it is written. */
  loc: FactLocation;
  scope: { kind: 'line'; file: string; line: number } | { kind: 'path'; pattern: string };
}

/** A suppression that cannot apply, and why (shown so it is fixed, never silently ignored). */
export interface InvalidSuppressionFact {
  loc: FactLocation;
  text: string;
  problem: string;
}

/**
 * One commit of the window, as it may be shown to whoever reads a finding
 * made from the history (a person, or the model that checks it): when, and
 * what its subject says. Who made it is never kept.
 */
export interface CommitFact {
  /** The first ten characters of its id: enough to find it (`git show <id>`). */
  id: string;
  /** Its commit time (ISO). */
  at: string;
  /** Its subject line: credentials and e-mail addresses redacted, at most 200 characters. */
  subject: string;
  /** Its subject says it repairs something. */
  fix: boolean;
  /** How many files it changed (every file of the commit, whether or not it is still in the tree). */
  files: number;
}

/** One file's history over the window: how often it changed, by how many people, when. */
export interface FileHistory {
  /** Commits in the window that changed it (under this name or a name it was renamed from). */
  commits: number;
  /** Those commits, newest first, as indexes into the history's `commits`. */
  changes: number[];
  /** Distinct people among the authors of those commits (automated accounts left out); who they are is never kept. */
  authors: number;
  /** Those of its commits that automated accounts made (bots, coding agents): changes like any other, by nobody who knows the code. */
  automatedCommits: number;
  /** Share of the commits people made on it by the person with the most of them, 0–1 (0 when only bots changed it). */
  mainAuthorShare: number;
  /** When that author last committed anything in the window (ISO): whether who knows the file is still around. Who they are is never kept. */
  mainAuthorLastActive: string;
  /** Commits that changed it and repaired something in it (`repairsItsFiles`): the subject says so (a fix, a revert, a hotfix) and the commit is not a mass edit. */
  fixes: number;
  /** When it last changed (ISO), from the commit's own time. */
  lastChanged: string;
  /** When it was added, if that happened in the window (ISO). */
  added?: string;
}

/** Two files that changed in the same commits (temporal coupling: Gall et al. 1998; Zimmermann et al. 2005). */
export interface ChangeCoupling {
  a: string;
  b: string;
  /** Commits that changed both. */
  together: number;
  /** Those commits, newest first, as indexes into the history's `commits`. */
  shared: number[];
  /** together ÷ the average of each file's commits, 0–1 (as code-maat computes it). */
  degree: number;
}

/** A repair that did not reach every copy of what it repaired: the code from before it is still written elsewhere. */
export interface MissedRepairFact {
  /** The commit that made the repair, as an index into the history's `commits`. */
  commit: number;
  /** The lines it wrote, where they stand today. */
  repaired: FactLocation;
  /** The lines from before it, where they still stand, in the order of the files. */
  left: FactLocation[];
}

/** What the repository's git history says, over a window of commits that ends at HEAD. */
export interface HistoryFact {
  window: {
    /** The window's start: a fixed span before HEAD's commit time, so the same commit gives the same history. */
    since: string;
    /** HEAD's commit time. */
    until: string;
    /** The oldest commit read: `since`, or later when the clone or the cap cut the window short. */
    first: string;
    /** Commits read (merges excluded). */
    commits: number;
    /** The clone ends inside the window (a shallow clone) or the commit cap was reached: counts are lower bounds. */
    truncated: boolean;
  };
  /** Distinct people among the authors in the window (automated accounts left out). */
  authors: number;
  /** Those of them who work on it regularly (HISTORY_DEFAULTS.regularAuthorCommits commits or more in the window): the team, without drive-by contributors. */
  regularAuthors: number;
  /** Commits in the window whose subject says they repair something. */
  fixes: number;
  /** The commits read, newest first: what a file's `changes` and a pair's `shared` index. */
  commits: CommitFact[];
  /** Files in the tree now that changed in the window, by path; a file not listed has not changed since before it. */
  files: Record<string, FileHistory>;
  /** Files in the tree that no commit holds yet (new since HEAD). */
  uncommitted: string[];
  /** File pairs that change together, strongest first, from commits small enough to say something (a mass edit says nothing). */
  coupling: ChangeCoupling[];
  /**
   * The repairs in the window whose code from before them is still written
   * elsewhere, newest first. Absent where the clone does not hold the older
   * versions of the files (`git clone --filter=blob:none`): then it is not known.
   */
  missedRepairs?: MissedRepairFact[];
  /**
   * The credentials the commits took out of the code, newest first. Absent
   * where the clone does not hold the older versions of the files: then it is
   * not known.
   */
  takenOut?: CredentialTakenOut[];
}

/** A credential that a commit took out of the code: it is nowhere in the code now, and the history holds it for whoever has a clone. */
export interface CredentialTakenOut extends SecretFact {
  /** The commit that took it out. Before it, the file held it (`loc`, in the version before). */
  commit: CommitFact;
  /** What the file was to the project, by its path: it may be gone. */
  role: FileRole;
}

/** A same-type record reconstructed from most of another record's named fields. */
export interface ObjectReconstructionFact {
  /** The local interface or type alias named on the reconstructed object. */
  typeName: string;
  /** The source binding whose properties were copied. */
  source: string;
  /** Fields copied from the source under their original names. */
  copiedFields: string[];
  /** Named fields in the same type that the object literal omitted. */
  omittedFields: string[];
  loc: FactLocation;
}

/** A file that names a package without importing it by name. */
export interface PackageNamedFact {
  file: string;
  name: string;
}

/** All facts extracted from one project snapshot. */
export interface ProjectFacts {
  root: string;
  name: string;
  /** Git HEAD commit when the project is a git repository. */
  commit?: string;
  files: FileFact[];
  symbols: SymbolFact[];
  imports: ImportFact[];
  /** Names exported from each TypeScript or JavaScript module's own code. */
  exports: ExportFact[];
  endpoints: EndpointFact[];
  /** The routes that code written by a tool registers (a server generated from an API's description): the project answers them, and nothing is reported in them. */
  generatedEndpoints?: EndpointFact[];
  /** Functions a server runs on requests beside its routes (TypeScript and JavaScript). */
  requestHooks: RequestHookFact[];
  outbound: OutboundCallFact[];
  llmClients: LlmClientFact[];
  llmCalls: LlmCallFact[];
  envVars: EnvVarFact[];
  secrets: SecretFact[];
  dangerous: DangerousCallFact[];
  errorHandling: ErrorHandlingFact[];
  performance: PerformanceFact[];
  /** Local same-type object reconstructions that omit fields from their source value. */
  objectReconstructions?: ObjectReconstructionFact[];
  /** Reads whose failure is taken for nothing there, and saved over. */
  savedOver?: SavedOverFact[];
  /** Calls between functions as each file writes them (TypeScript and JavaScript); resolved into a graph by the rules' index. */
  calls: CallFact[];
  /** What those calls hand on of request input and of what their callers were handed (TypeScript and JavaScript). */
  handedOn: HandedOnFact[];
  objects: ModuleObjectFact[];
  routers: RouterFact[];
  mounts: RouterMountFact[];
  addressTexts: AddressTextFact[];
  accessibility: AccessibilityFact[];
  packages: PackageFact[];
  /** Every package the repository's lockfiles install, at the version each pins (npm, pnpm, yarn; poetry, uv, pdm, pipenv, pinned requirements). */
  lockedPackages: LockedPackageFact[];
  /** Known vulnerabilities of what the lockfiles install; absent when the lookup was not asked for. */
  vulnerabilities?: VulnerabilityLookup;
  docs: DocFact[];
  /** What the examples of its environment offer and nothing reads. */
  unreadSettings: UnreadSettingFact[];
  ci: CiFact[];
  containers: ContainerFact[];
  migrations: MigrationFact[];
  apiSpecs: ApiSpecFact[];
  /** The git history before HEAD, when the project is a git repository with commits. */
  history?: HistoryFact;
  /** Module path aliases from tsconfig/jsconfig `paths` (e.g. `@/`, `~/`), not packages. */
  pathAliases: string[];
  /**
   * The package JSX compiles to calls into, per directory whose tsconfig or jsconfig says so
   * (`compilerOptions.jsxImportSource`); a file under none of them uses `react`.
   */
  jsxRuntimes?: Array<{ dir: string; source: string }>;
  /**
   * Packages the project names otherwise than by importing them by name: in
   * a stylesheet, a tool's configuration, code that loads a module whose
   * name is worked out as it runs, by a path into `node_modules`, or by a
   * name a bundler's plugin gives to what a package holds.
   */
  packagesNamed?: PackageNamedFact[];
  /** Findings accepted on purpose in the repository (comments and `.recurrsiveignore`). */
  suppressions: SuppressionFact[];
  invalidSuppressions: InvalidSuppressionFact[];
  languages: Record<string, number>;
  frameworks: string[];
  aiProviders: LlmProvider[];
  stats: ProjectStats;
}
