# Architecture

This describes the code as it is. What is planned lives in
[ROADMAP.md](ROADMAP.md), not here.

## One pipeline, every surface

The CLI, the server and the MCP server all call one function,
`analyzeProject(root, options)` in `packages/engine/src/pipeline.ts`:

```
inventory ─► extract ─► graph ─► analyze ─► opportunities
(git ls-files) (facts)  (entities,  (rules →    (rank, effort,
                         relations)  findings)   impact)
```

`onStage` reports progress for each stage (`extract`, `graph`, `analyze`,
`opportunities`). The result holds the facts, the graph snapshot, findings,
ranked opportunities and stats.

Extracting each file's facts is most of an analysis's time (9.9 s of 11 on a
repository of 2,699 files), and a file's facts depend on its path and content
alone. So they are kept between analyses (`fact-cache.ts`, `factCacheFile`):
under a key made of the code that reads one file (`file-reader.ts`: its
extractors, the core they use, the parser's version), the file's path and its
content, so a change to any of them reads the file again, and a change to what
is done with the facts afterwards does not. Where much is to be read, threads
beside the analysis read (`readers.ts`): it asks them a little ahead, takes the
facts in its own order, and reads itself what one does not give, so that it
gives the same with any number of them. A cache holds only what the last analysis
used. It is a file of lines, one for each file's facts, read and written a line
at a time (`fact-cache.ts`): held whole, that of a repository of 18,443 files
was 1.1 GB of the analysis's memory. It helps an analysis and is never a
condition of one: where it cannot be written, the analysis goes on and says
why the next one reads every file again. The server keeps a project's beside
its graph (`facts/`, deleted and moved with it); the CLI and MCP in the user's
cache directory, never in the repository; the change check shares one between
the base and the head.

The pipeline is CPU work. The server runs each analysis beside itself, in a
process of its own (`apps/server/src/analysis-job.ts`, `analysis-worker.ts`),
so it keeps answering requests, its health check among them, while a large
repository is analyzed, and the analysis's memory is given back when it
ends. The job computes, and writes the run's knowledge graph into the
project's graph file itself, through its own SQLite connection (the graph is
in WAL mode, so the server's reads never wait on it). Written on the
server's thread, the graph of a 3,436-file repository held it for 16 s in
production. A row that says what it said is not written, nor is any index over
it: an analysis finds again nearly all that the one before found. An analysis is the graph's one writer: no route writes a graph,
and the file a graph is taken away in (`GET /api/v1/graph/export/:format`)
is not read back.

Work beside the server has one primitive: `runJob` in `jobs.ts` on the
server's side, `doJob` in `job.ts` on the job's. One job per process, given its
data when it starts, ending with its result or why it failed. A process and
not a thread, because a thread that runs out of memory takes the whole server
with it (seen on 2026-12-29 on a repository of 18,443 files), and shares the
server's secrets while it reads code that is not ours. A job has:

- **as long as the server gives one** (`RECURRSIVE_MAX_JOB_MINUTES`, default
  30): past it the process is ended and the job fails saying so, because
  analyses run one after another and a job that never ended held every one
  behind it;
- **as much memory as the server gives one** (`RECURRSIVE_MAX_JOB_MEMORY_MB`,
  default half of the machine's or the container's, never less than 2,048):
  past it the job alone ends, and says how much it had;
- **of the server's environment, what a program needs to run** (`surroundings`:
  the search path, home and temporary directories, language, time zone, log
  level), by name: a secret under a name nobody thought of stays the server's;
- **a lower priority than answering**, and an end when its server is gone.

What a job needs from outside the machine (the lookup of known
vulnerabilities) it asks the server for, which does all such network I/O.
Progress and the result come back as messages (`analysis-messages.ts`, the
one contract both sides are typed by). The result is what the server reads:
the run without the graph's contents, and of its facts neither the calls nor
what code hands on; the symbols and imports come only when a language model
is to look things up in them, and are let go when it has. The facts of that
repository come to 389 MB, and until 2026-12-29 the server held every
project's. A graph kept in memory lives on the graph's own thread and is
written there.

The server reads graphs off its thread too. SQLite's driver works on the
thread that calls it, and a reading of a large graph takes seconds when the
disk is cold: a search for one letter in a graph of 282,567 entities held the
server for 16.9 s in production, and everyone with it. `createGraphClient`
with `ownThread` (`packages/graph/src/providers/threaded.ts`) opens the graph
on a thread of its own and gives the same client, whose calls are asked of
that thread and awaited. Graphs share at most four threads, each on the one
with the fewest. A thread that runs out of memory fails the calls it was
answering, never the server, and the next call opens the graph again. A graph
is taken away as a file the same way, a piece at a time: that graph's 283 MB
of JSON in 0.25 GB of memory where building it whole took 2.2 GB (GraphML,
3.8 GB).

### Inventory (`engine/src/inventory.ts`)

Files come from `git ls-files` (falling back to a walk that honours
`.gitignore`), so the analysis sees what the repository ships. Each file gets a
role: `source`, `script`, `test`, `fixture`, `generated`, `vendored`, `config`,
`docs`, `build`, `migration` or `asset`. Product-code rules only look at
`source`. A file a package script writes (`gen > types.ts`, `-o`, `--outDir`)
is `generated`, whatever its name; so is one the repository marks
`linguist-generated` in `.gitattributes` (git works it out), and JavaScript
whose lines are longer than a person writes (an average over 110 bytes, the
measure GitHub's Linguist uses for a minified file): a bundle or a library
copied in as one file. `linguist-vendored` is not taken: projects also mark
their own code so, to keep a language out of their statistics.

Everything asked of git about a repository goes through one function
(`packages/engine/src/git.ts`), because git runs programs a repository's own
configuration names: a file-system monitor when files are listed, filters and
hooks when a commit is checked out for `change`, a transport when a partial
clone fetches what it lacks. The function lists the settings the repository
makes (not the person's own), answers each that names a program with git's
default or with nothing to run, and refuses a git too old to take the
answers. A test shows each such setting to work under plain git and not under
this function, and that no other module of the engine, the CLI or MCP starts
git.

Whether a file is text is told by its first 8,000 bytes: a NUL among them
makes it binary, as git has it, unless it is named as code and its bytes are
valid UTF-8 (a program may hold one in a string). Code that is not read, for
its size or its encoding, is named with why in the analysis's coverage.

How much of a file is read depends on what it is read as. The project's own
code in a parsed language is read up to 4 MB, because a module a person wrote
does pass a megabyte and is the one the rules have most to say about; a
lockfile or an API description up to 32 MB, because a fact cannot be read
from part of one; any other text, and code the project builds with and does
not maintain, up to 1 MB. Code larger than its limit is still measured as a
stream (its lines and its hash), so a rule about a file's size sees the
largest files and a recorded fix can tell that one changed.

A file's language comes from one place (`core/src/languages.ts`): those
whose code is parsed (TypeScript, JavaScript, Python and Go, and the script of
the three kinds of component: Vue, Svelte and Astro), and every other
programming language GitHub's Linguist knows by an extension (Java, C#, Rust
and some hundreds more; `file-kinds.ts`, written by `scripts/file-kinds.mjs`).
A text file of a kind neither knows is named by its extension where a project
has no code Recurrsive knows, so a project in a new language is never told
that nothing was found. A file in a recognized language is
the project's source like any other: it has a role, a size and a history,
and what is written in it as text is read. Its code is not, and each file's
facts say whether it was (`parsed`: its language is parsed, it is the
project's own, it is within the size a file is parsed at and it parsed
without an error).

### Extraction (`engine/src/extract/`)

- `embedded.ts`: the code a component holds. A Vue or a Svelte component's
  script elements, an Astro component's frontmatter and script elements, are
  given to `typescript.ts` at their place: the file's own text with all that
  is not code blanked, line breaks kept, so a fact read from a component
  points at the line a person opens and nothing maps positions back. Tags
  are found by scanning (attributes with their quotes; a `type` that names
  data, and an element the markup comments out, left out), in time bounded
  by the file's size. Each file's facts keep
  the runs of lines that are code and the side each runs on (`codeLines`: a
  script element is the browser's, Astro's frontmatter the server's): the
  size an analysis is measured over counts those lines alone, and the rules
  that read markup say of every component that they did not judge it. A
  component exports nothing a module is said not to use (its exports are its
  framework's to read), and what it imports is joined like any import.
- `typescript.ts`: the TypeScript compiler API over TS, JS, TSX and JSX. It
  extracts symbols and complexity, imports (resolved, including those
  written with a name the project defines: below, `project.ts`), HTTP endpoints (Fastify, Express, Hono, Koa, Nest, Next route
  handlers; a router known by where it is made, whatever its name or its
  path) with whether they read and validate the request's body, outbound calls with whether they
  time out, LLM clients and calls (model, output cap, timeout, handling, schema
  validation), environment variables, dangerous sinks with taint from request
  input, error handling, performance patterns and JSX accessibility.
  What an expression carries is read once (`ts-carried.ts`): request input
  (Express, Fastify, Koa, Hono, h3, `await request.json()`; and what comes
  without a request in sight, `ts-handed.ts`: the parts of its address Next,
  SvelteKit, Remix, React Router and Astro hand a page, a loader or a handler,
  every argument of a server action, a tRPC procedure's input, a parameter a
  decorator of NestJS or tsoa fills, what a router's hook reads and the
  browser's own address), and what the function it stands in was handed. A name is what the language binds it to,
  not how it is spelled, and a value inside an object or a list is at a path
  of it (`options.url`, `[].name`), so data known to be in one property is
  not said to be in another. A text carries what is written into it; a
  number, a flag, a choice among literals, a value escaped for SQL, a
  look-up by it in a table, or a value found in a collection of the code's own
  carries nothing (a check counts where the code makes it hold, `conditions.ts`:
  in the branch it opens, after one that leaves when it fails). Its sinks (`ts-sinks.ts`, by what a call is bound to):
  SQL and shell text, a program that is started, HTML, `eval`, the host of a
  server-side request (and whether the function checks it), and the
  arguments of a query through a client created with a service-role key (and
  whether one comes from the signed-in identity, an auth call's result, or
  the function checks ownership: it compares a value with that identity, or
  made an earlier privileged query tied to the user). A model's answer is
  followed the same way, from its call to `JSON.parse` (the names that hold
  it, loops and callbacks over it, a stream's chunks added up): the call
  whose answer is parsed is the one that parses model output, not every call
  that shares a function with some `JSON.parse`.
  What becomes of a value as code makes something of it (put under a name,
  read back, written into a text) is the same in every language
  (`carried-values.ts`), and so is what a name holds as code runs
  (`held.ts`): a name given a value holds that one and not what it held
  before; past a branch, a loop, a `try` or a `switch`, what any of the ways
  there gave it. What a condition says of a value is known the same way
  (`conditions.ts`): where the condition held, past a branch that leaves or
  puts an allowed value in place of any other, and for every item of a list
  when each was asked. How each language writes its statements and its checks
  is all its own files say (`ts-flow.ts`, `ts-conditions.ts`,
  `python-flow.ts`, `python-conditions.ts`). Whether code checks where an
  address goes is one reading too (`url-guard.ts`).
- `python-carried.ts`, `python-sinks.ts`, `python-calls.ts`: the same reading
  as TypeScript's of what an expression carries, where it does harm and what
  a call hands on, for how Python writes them. Request input is what Flask,
  Django and its REST framework, Starlette, aiohttp, Tornado and others hold
  on the request; what FastAPI fills a handler's parameters with, and those
  of the functions it runs first (`Depends`); the parts of a path Flask and
  Django hand over by name; and a GraphQL field's arguments. What a type
  says of it is believed where the framework holds the request to it
  (`python-types.ts`): a number, an `Enum`'s value, a model's field of
  either, inherited or nested, is never text someone chose, and a parameter
  whose type names no class of the project may be another function's to
  fill, so it is not taken for the request's. The class of a value goes with
  it from one function to the next and is read a name at a time
  (`class-fields.ts`), with the patterns, the listed words and the methods it
  checks its fields by. A call is named by the class of what it is called on
  where the code says which (`python-receivers.ts`): `OrderService.search`
  for `service.search`. Calls are recorded by the
  recorder's rules for TypeScript; an argument handed over by name is found
  by the name of the parameter (`SymbolFact.parameters`), and a function
  handed to a thread, a queue or a background task is called with the
  arguments beside it.
- `python-blocking.ts`: the calls that hold the thread until they are done, by
  the module a name comes from or the class of what it is called on
  (`Session.execute`), and which of them run once.
- `python-modules.ts`: which file of the repository a Python module name
  is. Python finds a module from the directories it is started with, which
  a repository does not say, so a name is looked up by its end. An `import`
  is joined to a file reachable that way from the importing file: the name
  counted from the repository's root, or from a directory above the file
  that is not part of a package (`resolveImports` in `facts.ts`; an import
  of the project's own code then counts as relative, as one through a
  TypeScript path alias does). A package kept in a sources directory
  (`src/shop`) is found from the files outside it, tests and scripts, when
  one directory alone holds a package of that name. `from pkg import a, b` is an import of each
  module it loads. What Django loads by a name the code writes is an import
  too (`django.ts`, `loads`): a module taken in with `include('app.urls')`,
  and the project's URL configuration for a test that asks its test client
  for a URL.
- `python-routes.ts`: the routes a Python file registers, by the rows of
  `python-route-tables.ts`: what makes a router and where its paths start,
  what puts one router on another, and what registers a route: a decorator on
  a function, a class or a view's method, a call that takes the path and what
  answers it (Flask's `add_url_rule`, Flask-RESTful's `add_resource`,
  FastAPI's `add_api_route`, Starlette's `Route`, aiohttp's `add_get`,
  Falcon's `add_route`), or Tornado's list of patterns. A framework that
  writes them another way is a row there. What answers is a function, a
  method of the object's own, or a class, whose methods are its routes'
  wherever it is declared (`class-routes.ts`). A route says what it is
  registered on, and in which arm of a condition (`EndpointFact.arm`, in
  every language), so what two of them never both register is not twice.
- `tree-parser.ts`, `syntax-tree.ts`: Python and Go are parsed with
  tree-sitter, one way for both: a parser for each grammar, a bound on the
  time one file may take, and the parser's tree walked once into plain nodes
  that every pass reads. What a reader of any language gives is one shape
  (`file-facts.ts`).
- `go.ts` and beside it `go-scopes.ts` (what a name is where it is written,
  and the type of an expression as far as the file says it), `go-names.ts`
  (what a call calls, said with the type of what it is called on),
  `go-routes.ts`, `go-http.ts` (whether a request may wait without end),
  `go-env.ts` and `go-complexity.ts`. Go writes its types down, so most of
  what a call is made on is known without leaving the file; what another file
  declares is named, and looked up when the files are joined. In complexity
  one break is not counted: a check that only hands an error on, which an
  exception does by itself in the other languages.
- What a Go expression carries (`go-carried.ts`), on the same operations as
  Python's and TypeScript's (`carried-values.ts`): what someone sent
  (`go-input.ts`: a request is known by its type, the standard library's or
  what Gin, Echo or Fiber hands a handler, and what is read into the address
  it is given, `Decode(&order)`), and what the function was handed. What a
  name holds where it is used, and what was checked on the way there, is
  followed as the code runs (`go-flow.ts`, `go-conditions.ts`: `if err !=
  nil { return }`, `value, ok := table[key]`, a pattern matched whole).
  Where it ends: a query, by the type of what runs it, a builder's raw piece
  or condition among them (`go-database.ts`, `go-sinks.ts`), a program
  started, a server's request. What a type written down holds to a number
  carries nothing, wherever the type is declared (`CarriedValue.readInto`).
- What is SQL (`sql-text.ts`) is one question in every language, asked two
  ways: a text given to what may be a database has to hold a statement
  (`holdsSql`), one that a database runs has to begin like SQL
  (`runsAsSql`), and in Go, where a type says it is one, not even that.
- `go-packages.ts`: a Go package is a directory. Its files use each other's
  names with nothing written, and an import names a directory by the path of
  the module it is in (`go.mod`). Each use is led to the file that declares
  what is used, so an import is one of files, as in every language; one that
  nothing is written for says so (`ImportFact.samePackage`). What a test
  declares is the tests' own. What the project's own function around
  `os.Getenv` is asked for is read here too.
- `go-routes.ts`: the routes of net/http, Gin, Echo, chi, Fiber, gorilla/mux
  and HttpRouter, by one table of what their types are and which argument
  answers, and those of a router of a project's own that spells its verbs in
  capitals. A router is followed through groups, mounts, the functions it is
  handed to, the fields it is kept in and what a function gives back; what
  the code puts before a path itself is not known, and the route keeps the
  rest. A handler is often in the hands of others that wrap it: the names in
  what answers are kept, and the first that is a function's of the project
  answers (`handlers.ts`).
- `given-names.ts`: what a name a file uses is where another declares it,
  through imports, re-exports, a module kept whole and the object a name
  holds: asked for routers, address texts, classes and handlers alike.
- `handlers.ts`: the function that answers each route, wherever it is
  written, and what it does with the request's body. Each reader says that of
  every function once (`SymbolFact.takesBody`), by the same reading a handler
  written in place is given; the join leads the route to the function, names
  it (`EndpointFact.handler`) and says where it is (`handlerLoc`).
- `mounted-routes.ts`: where a route answers when its router is given an
  address somewhere else. The readers say what a file registers routes on
  and by which names others reach it (`ProjectFacts.routers`), and what it
  mounts where (`mounts`; `ts-mounts.ts`, `go-routes.ts`, and `python-routes.ts` for
  FastAPI's `include_router`, Flask's `register_blueprint`, Flask-RESTX's
  namespaces and Starlette's `mount`); a prefix kept under a name (`settings.API_V1`) is looked up
  among the texts the project keeps for addresses (`addressTexts`);
  this joins them through imports, re-exports, `require` and a Fastify
  plugin's parameter, outward from each router, in at most 200 steps, and
  puts the address before the route's own path. The product's routers are
  mounted by the product: what a test mounts is the test's.
- `placed-routes.ts`: the routes a framework names by where their files
  are. Each TypeScript or JavaScript file gives what it offers one (kept per
  file): the exports a convention reads (a function named for a method,
  `loader`, `action`; one passed on from another module, with where from),
  how its default export is made, and what its code does with a request's
  body. The join, once all files are read, asks one table of conventions
  which place is a route's and which export answers which method: Next.js
  (`app/**` route files without their groups, slots and private folders;
  `pages/api`), Nuxt's server routes (`server/api`, `server/routes`, the
  method a file's name ends with, a handler made as h3's are), Astro's
  endpoints (`src/pages`, a function named for a method), Remix and React
  Router (`app/routes`, read once for the conventions in use: a `.` or a
  folder parts the URL, `_name` has no segment, `$name` is a parameter; the
  loader answers GET and the action whatever else reaches the route),
  SvelteKit (`src/routes`: a `+server` module's functions named for a
  method, a `+page.server` module's `load` and `actions`) and SolidStart's
  API routes (a module under `src/routes` exporting a function named for a
  method). Where two frameworks read a directory of the same name, the
  names of its files say whose it is (SvelteKit's `+` files). A
  place is read from the package the file is in, and is a framework's
  convention only where a manifest above the file declares the framework
  (an Express application keeps its routers under `server/routes` too);
  where no manifest is above it, or the nearest is not read as a package
  of the project, the place alone is read. A module that holds several
  handlers is read once for each, without what the others are: the check
  GET makes of its query says nothing of the body POST takes. Where React Router's
  `app/routes.ts` lists the routes (`route`, `index`, `layout`, `prefix`),
  the list names the URL, and a module it does not list is no route unless
  the list reads the routes directory (`flatRoutes()`). Another framework
  that routes by placement is another row.
- `ts-routes.ts`: what a call says about routes. A method named for a
  verb registers a route when it is called on a router: one its binding
  shows (a variable set to what a routing framework's package makes, the
  value where it is made, or what is chained on either, as in `new
  Hono().get(…).post(…)`), or one known by its name for a path that begins
  with a slash. What a package that sends requests made (`axios.create()`)
  is a client, whatever it is called. The path is the first argument; the
  second when the first is a route's name (`router.get('user',
  '/users/:id', …)`); the argument of the `route('/books')` the handlers
  are chained on. What answers is the last argument, or the `handler` of
  the options. Hono's `on(methods, paths, handler)` is read on what its
  binding shows to be Hono's. `ts-route-calls.ts` turns those calls into
  a file's routes (the call on a router, the chain on `route()`, `on`, and
  the object `route({ method, url, handler })` is given), each with what
  its handler does with the body. `ts-nest.ts` reads NestJS controllers: a
  route's version (`@Version`, a controller's `version`) is part of which
  route it is and of its name wherever a route is named (`routeName`,
  `@recurrsive/core`: `GET /cats (version 2)`), and a pipe on the
  parameter, the method or the controller is what checks its input.
- `ts-input.ts`: what TypeScript or JavaScript code does with the request
  body it reads, the question `python-input.ts` answers for Python. The
  names the code gives the body and what it takes from it are followed
  (`const form = await request.formData()`, `const title =
  form.get('title')`); what a function the body was handed to gives back is
  not the body. Asking about a value takes nothing (`if (!id)`, `intent ===
  'delete'`, `typeof title`); handing it on, storing it or answering with it
  does. A check is one made of the body or of what was taken from it: a
  function named for checking handed one of them, a test of its kind
  (`typeof`, `instanceof`, `Array.isArray`, a typed getter). A conversion
  that refuses nothing (`parseInt`, `String`) is not one, nor is what reads
  a format (`Date.parse`, `path.parse`, `marked.parse`: the runtime's own
  by name, the rest by the package the name is bound to). A schema's own
  check (`schema.parse(x)`) and a function named for checking the request
  (`validateBody(req)`) count whatever they are given; one named for
  asserting counts when it is given the body (`assertSignedIn(req)` says
  who asks). The same reading
  is given to every named function for what it is handed: the parameters
  its code checks, and for an object of several values the properties the
  checks are made through (`SymbolFact.checksHanded`). A handler that takes
  the body and does not check it carries the calls it hands it to, with
  where in the arguments (`EndpointFact.bodyHandedTo`), and the rule about
  unchecked input follows each as the call graph follows any call: when
  the function reached checks what it is handed there, the body is
  checked. One call from the handler, and no further.
- What a request passes through before its handler (TypeScript and
  JavaScript). A file says what it puts first and on what (`RunsFirstFact`:
  `app.use(check)`, `addHook('preValidation', …)`, `useGlobalPipes(…)`,
  `consumer.apply(…)`), and the joins that give a route its address through
  the routers it is mounted on (`mounted-routes.ts`) say what is above it.
  `extract/passes.ts` puts both on the route as `EndpointFact.passes`: one
  list for each way a request can reach it, outermost first, in the order and
  with the reach the framework gives each thing. A step names the function of
  the project it runs (`runs`) or the package it is from (`package`); with
  neither nobody could read it, and it stays, so that it is never taken for
  absent. A route is itself a step of the routes after it when its handler
  hands the request on (`SymbolFact.handsOn`: it calls its `next`, or is made
  by a function whose result does): for its method and its path, from where it
  is registered (`EndpointFact.mayHandOn` until that is known). Which of two
  calls comes first is told by where they end, as the calls of one chain do in
  turn. What is kept is bounded, and the last of it says that there is more:
  300 steps of one way or of one list, the lists in it included, eight ways to
  a route, and so many questions of what runs for which route in a project;
  what is past a bound is not known, never absent.
  `analyzers/src/rules/passes.ts` asks a question of every step and
  answers yes, no or not known for the route; what a package is for is said
  once in `package-purposes.ts` (it checks the request, asks who is calling,
  or neither), whatever the question. A rule that reports what is missing
  speaks on a no, and names the files it could not judge. The graph's route
  carries the same answer (`body_checked`).
- Where request data ends up (TypeScript, JavaScript, Python, Go). A file says what
  its queries, commands and requests carry (`DangerousCallFact.carries`,
  `OutboundCallFact.targetCarries`), what its calls hand on
  (`ProjectFacts.handedOn`: request input, or what the caller was itself
  handed, by argument and path), and what its functions give back of what
  they were handed (`SymbolFact.givesBack`) or return that carries none of it
  (`SymbolFact.ownText`, read by `ts-text.ts`: the clause of a helper that
  writes `state = $1` and keeps the values beside it). `RequestData`
  (`packages/analyzers/src/rules/request-data.ts`) joins them by the call
  graph: it starts where a route or a request hook, or code they run, hands
  request data to a function, goes on breadth first into every parameter the
  data arrives in, and ends where one is written into a query, a command or
  the start of an address. The finding shows the route and the calls between,
  and each of its places carries them as steps (`SourceLocation.way`): what
  happens, in which file, on which line. The rule about work that holds a
  server fills the same field from the call graph, the one about what a page
  renders on the server from its imports, and every surface that shows a
  place shows its way before it, so a rule that follows anything has nothing
  to add anywhere else.
  Two readings, leaning opposite ways. Input read in the function itself
  counts as being in the text a function it was handed to gives, unless that
  function is the project's and returns text of its own, or only what it
  found allowed: nobody can say what a library did with a text. It is not in
  one part of what is given for a key (`url` of the row found by an id), nor
  in what a method of an object makes, unless that is seen.
  Data handed on by another function is followed only where each step is
  seen: a call the graph resolves, a function seen to give the value back.
  Neither says that something is not reached. What a function gives back is
  asked once for each depth, at most eight functions down, and a parameter is
  followed into at most 64 places of what it is handed, so functions that
  call one another in circles cost no more than others. A query is reported
  where its text is written, whether that function runs it or another does:
  that is where it is fixed. Calls are not read in tests, fixtures and
  examples: nothing follows them from there, and in a large project most are
  there.
  `scripts/planted.mjs` measures it against flaws planted in public training
  projects (`evaluation/planted/`).
- What the reading is given. An analysis reads code nobody here wrote, on a
  server other analyses wait behind, so every reader has a bound, and says
  when it reaches one: the file or the URL configuration is named among
  what was not read (`stats.parseErrors`), never left out silently.
  Whatever reads a file's content (a parser, a manifest's reader, a pattern
  run over its text) does it through one `Reading` (`reading.ts`): when the
  reader throws on a file, or the file holds it longer than a file of its
  size is given (three seconds, and ten more for each megabyte; the runtime
  stops the reader from outside, whatever code it is in), nothing of the
  file is kept, it is named with why, the parsers are put back as they were
  (`forgetParses`: a parser that did not finish keeps what it was doing for
  the next file), and the rest is read. Files are read a few under one
  watch; the one being read when the watch ends is read once more, alone,
  with eight times the time, and named when that runs out too: a machine
  busy with other work, or sharing its processors with other machines, can
  take ten times as long over a file, and neither the clock nor the
  processor time a thread was counted says whose fault it was (a parser that
  keeps a watch of its own stretches it the same). An analysis spends two
  minutes at most on the longer watch, so a repository made of files that
  hold a reader does not hold the server. What a repository is read to hold
  does not depend on what else the machine was doing. Of 10,663
  TypeScript and JavaScript files of 26 real projects, one minified bundle
  of 1.5 MB came to 24% of its time and no other past 2%. A TypeScript or
  JavaScript file nested deeper than 500 levels is refused before anything
  walks it (`ts-parse.ts`), and a configuration written as JSON with
  comments deeper than 100: the walks go down with the stack, and how deep
  the stack lets them go differs between a first analysis and a second, a
  thread and a process's main one. None of those files is refused: the
  deepest written by hand has 58 levels, and a minified bundle 225. The
  parser of Python and Go has two seconds for a file and eight more for each
  megabyte (of 13,902 Python files of three real projects the nearest came to
  2% of its time), and is told to start over after a parse it did not finish; a tree
  nested deeper than 1,000 levels is refused (the deepest of those files
  has 123), the same way every time, where recursion that ran out of stack
  read a file or not by how much of it the caller had used. A project is
  read to have at most 50,000 routes (`MAX_ROUTES`: a repository's URL
  configurations, one file's NestJS controllers, and all of them together;
  the largest project measured has 1,349), and 500,000 URL patterns
  followed to find them; a view's bases are followed through 64 classes, a
  type through 64 of the types it is made of and a name through 64 of the
  names it was set from, and what a handler binds the body to through 200
  names. A name is followed once however many names lead to it, a scope's
  declarations and a function's early returns are read once however many
  calls ask, and the patterns the readers match text with take time in
  proportion to the text. Each of the 383 patterns of the engine and the
  rules was run on a short unit repeated: fourteen still take the square of
  a text made of their own characters (the credential patterns among
  them). Each reads one line, one key or one path: a path is at most 4 KB,
  and the file's time bounds a line. A path pattern with more than three `**`
  is not matched (the matcher takes a path apart once more for each). What
  joins files is indexed, not held pair by pair: routes by their segments
  from the last, a module's exports by name, the names a project defines
  by how they begin, a version range read once. Four rules hold in every
  source of the product, read from its syntax tree
  (`source-guards.test.ts`): no list is spread into a call (`appendAll`
  and `largest` of `@recurrsive/core`: a call takes about 120,000
  arguments, and a repository with more imports or findings ended its
  analysis there); no list a map keeps is rebuilt to add to it
  (`addUnder`: a key with n items cost n² / 2 copies); no pattern that
  reads line by line starts a line with `\s`, which takes line breaks too;
  and no text is ordered by the language of the machine (`inTextOrder`: a
  Czech locale listed the same analysis in another order). The inputs these
  bounds came from are `reading-ends.test.ts` and
  `ts-reading-ends.test.ts`.
- `secrets.ts`: provider-specific credential patterns (no entropy check: a
  random-looking string alone is not reported), and credentials by where they
  are written (`credentialsWritten` in `@recurrsive/core`): the value a text
  gives to a secret's name, and the password in a connection string. The
  latter are read in every file. The former are read by the extractors in the
  code they parse, and by lines everywhere else: between quotes in the code of
  any other language, with or without them in a configuration
  (`isConfiguration`: YAML, JSON, TOML, INI, properties, `.env`, a Dockerfile,
  Terraform, XML). `looksLikeRealSecret` says for all of them whether a value
  is one. Values are redacted at extraction and never leave this module in
  full.
- `project.ts`: package manifests and lockfiles (with the peer dependencies
  each installed package declares, and the source files a `package.json`
  exposes: `main`, `exports` and `bin` mapped from the build output to the
  source it is built from), docs (README, security policy, ADRs, env
  examples), CI workflows (with script expansion and action pinning),
  Dockerfiles, migrations and OpenAPI documents. And the names a project
  gives to places in it, for its imports, from the three things that define
  them (`extractPathAliasMappings`): a tsconfig or jsconfig (`paths`), a
  package.json (`imports`, Node's own names, each starting with `#`, with a
  target in a build directory followed to its source), and a framework for
  every project built with it (SvelteKit's `$lib`; Nuxt's `~` and `@` for
  its source directory, `~~` and `@@` for the project, `#shared` and
  `#server`). An import is read the same way whichever defined its name
  (`aliasTarget`: by what defines a matching name nearest the importing
  file), and what a bundler is asked of a module after `?` is not part of
  its name. A specifier no package can be called by (`#app/x`, `~~/x`,
  `$app/stores`, `virtual:pwa`) carries no package name, so nothing takes
  it for a dependency.
- `history.ts`: one `git log` over the year before HEAD's own commit time (so
  the same commit gives the same history; the analyzed directory's own commits
  and paths when it is part of a larger repository; at most 50,000 commits, merges left
  out, exact renames followed, a shallow clone's boundary skipped): each file's
  commits, authors (counted, never named or kept) and when it was added, and
  the pairs of files that change in the same commits (temporal coupling:
  Gall et al. 1998, Zimmermann et al. 2005, with code-maat's documented
  thresholds in `HISTORY_DEFAULTS`; mass edits of more than 30 files left out).
  When the clone ends inside the window, the history says so and every rule
  that reads it says how far back it reaches. A rule that says of the
  history that something keeps happening says it where it happened recently
  too (`HISTORY_DEFAULTS.recentDays`, the last 90 days before HEAD; one
  definition, `FactIndex.recent`): a file that keeps needing fixes was fixed
  in them, a hotspot changed in them, two files that change together did so
  in them, and an author who is still there committed in them. What the
  window holds from months ago and nothing since is what was: on five
  histories, 19 of 50 files reported as needing fixes had not been fixed in
  the last 90 days, two of them for ten months. It also says which commits
  repaired something, from their subjects (the keyword classification of
  Mockus and Votta, 2000: a `fix:` type or the words of a repair, never a
  commit whose Conventional Commits type says it is something else, such as
  `feat:`, `docs:` or `chore:`), counted per file. "Fix" is read by its place
  in the subject (`repairs` in `engine/src/history.ts`): what the commit
  does or is counts ("Fix the limit", "lint fix", "…, fixed"), what it
  speaks of does not ("shown with its fix", "after the validation fix",
  "with fixed salts", "the "Fix it" button"), because a product that fixes things, or has a quick
  fix or an auto-fix, says the word in subjects that repair nothing; how many people
  work on the repository regularly; and of each file, the share of its
  changes one person made and when that person last committed. Automated
  accounts are changes, never people: bots (dependabot, renovate, any
  `[bot]`) and coding agents, which commit from an address nobody reads
  (`noreply@…`); an account is automated under every address its name
  commits from, and each file's history says how many of its commits
  automation made.
  Each commit read is kept as its abbreviated id, its time, its subject and
  whether it was read as a fix (`HistoryFact.commits`; a file's `changes`
  and a pair's `shared` index it), so a finding made from the history carries
  the commits it counted. A subject is kept without the credentials and
  e-mail addresses it may hold (`shownSubject`: the same redaction as code,
  read up to 1,000 characters and cut to 200); an author is never kept.
- `repairs.ts`: which repairs of that year did not reach every copy of what
  they repaired (`HistoryFact.missedRepairs`). The lines a repair wrote anew
  are looked for, as they were before it, in the files as they are now, with
  the lines around them; as text, so in every language (after ReDeBug: Jang,
  Agrawal and Brumley, 2012). Both halves of what is said stand in the
  checkout: the repaired place still has the repair, the other still has the
  code from before. Its header says what is left out and why, and the numbers
  that decide when two places are copies are constants at its top. One
  `git diff-tree` reads the changes of 64 files at a time: 0.1 to 6 s on 32
  public histories of a year.
  It is the one reader of older versions of files. A clone made without them
  (`--filter=blob:none`) lacks some; an analysis asks no remote for anything,
  so there the rule says it could not run. Whoever clones for an analysis asks
  `versionsToFetch` which are missing and fetches them in one request
  (`FETCH_VERSIONS`): a server after each clone, the evaluation corpus too.

Complexity is cognitive complexity (Campbell, SonarSource 2017) in both
languages: each break in the flow adds one plus its nesting, else and else-if
one, a run of one boolean operator one, a chained ternary reads as else-if.
Each function is measured on its own, whether or not it has a name: a nested
function is not charged to the one around it. A function without a name (an
inline route handler, a tool's callback, a function another one returns) is
measured like any other and is kept as a symbol when it is complex by the
rule's definition (`isComplexFunction` in core, the one place that says what
complex means), named for what it is handed to: "callback of
app.post('/orders') at line 12", "action callback of
program.command('analyze') at line 76". Every function without a name as a
symbol would be most of the symbols of a repository (two and a half times
the named ones here), nearly all of them one-line callbacks nothing reads. A
function expression handed to a call under its own name (`memo(function
Row() {…})`) is known by that name.

The options of a call are read one way, by every rule that asks whether one
is set (a timeout or an abort signal on a request, a limit on a model's
answer, a schema on a route): from the object literal the call is given
(`extract/ts-options.ts`; keyword arguments in Python). An option written as
nothing (`undefined`, `null`, `void 0`, `None`) is not set. What a spread
adds is read when it is written where it stands (`...{ a }`, `...(c ? { a }
: {})`, `...(c && { a })`); a spread of anything read elsewhere makes the
options unreadable there, and a rule that reports absence then says nothing.
An option only one branch sets is set partly: for a presence that is
`unknown`, for a model call's limit the fact says `partial` (also when the
value itself is a condition with nothing on one side, unless the condition
only asks whether the value was given).

A rule that asks what code does reads the code. What a string, a template, a
regular expression, a JSX text or a comment says is not a call, a read or a
check: `Math.random(` inside a pattern generates no token, a comment naming
`getUser()` signs nobody in, a docstring naming `request.json` reads no body.
One reader gives every such rule the code with the rest blanked (`codeText`
in `extract/typescript.ts`, built once per file from the syntax tree's
literals and the comments between them; `pythonCodeText` in
`extract/python.ts`, from the tree's strings and comments). A rule that also
reads the values code is written with (`type: 'json_schema'`,
`usage["input_tokens"]`, the name of an environment variable) keeps the
literals and drops only the comments.

A read whose failure is saved over (`extract/saved-over.ts`) is found the same
way in both languages. Each language's reader (`python-saved-over.ts`,
`ts-saved-over.ts`) says of every function what it gives its names, which
reads answer a failure with an empty value, what it writes over a file or a
record, and what it calls with what; one join decides which read and which
write are of the same place and whether what is written was made of what was
read. A file without such a read is left after one look, and no loop goes over
the same code twice for each read in it.

The output is the typed `ProjectFacts` contract (`core/src/types/facts.ts`), the
only input the rules see.

### Graph (`engine/src/graph.ts`, `packages/graph`)

Facts become entities (repository, file, module, function, class, endpoint,
model, dependency, pipeline, infrastructure resource) and relationships
(`contains`, `imports`, `depends_on`, `uses_model`, and `references` from a
document to its file; calls between functions are not extracted)
with deterministic UUIDv5 IDs. `SqliteGraphClient.syncSnapshot` upserts and
prunes one source's snapshot in a transaction: what an analysis found is what
the graph holds. `snapshot.ts` gives the whole graph as one file (JSON, or
GraphML for graph tools), the same from the server and from the CLI. The graph
is walked in one way (`nearest` in `graph/src/providers/sqlite.ts`): one
distance at a time, each entity visited once at its shortest distance, so the
work grows with the relationships in reach, never with the number of ways that
lead from one entity to another (which explodes in a dense graph, on the
thread better-sqlite3 runs on). What an entity depends on, what depends on it
(`reach`: some types of relationship, one way) and its neighbourhood
(`getNeighbors`: every type, both ways) are that walk; the API allows a
neighbourhood 3 hops and returns the 500 nearest entities, saying when there
were more. What an entity is connected to (`connections`) is its own
relationships a kind at a time, each with how many there are and a page of
them, answered from an index on the entity, the type and the other end; the
API, the dashboard, the CLI and MCP all say an entity's connections with it. How a
project is made is read from the same graph (`map`, computed by
`graph/src/parts.ts`): its packages or folders as parts, what each imports of
the others by how many files, and the circles among them; on 282,567 entities
it takes a quarter of a second. Lists are pages: `listEntities` and `listEntities` return a page
in a stable order and the count, in two queries however large the graph.
Entities are listed by how many entities depend on them: the count is kept
on each entity by triggers on the relationships (migration `006_dependents`),
and an index holds the entities in that order, so a page costs what it holds
however far in it is (0.3 to 6 ms on a graph of 288,271 entities).
Search is one function for every surface (`searchEntities`): an entity is
found when its name, qualified name or description contains a term of the
query, wherever in it and whatever its case, through an FTS5 index on
trigrams (a term shorter than three characters reads the entities instead);
the order is a rule, not a relevance score: a name or a path that is the
query, a path that ends with it, more of the terms in the name, a name that
begins with it, the shorter name, then the qualified name and the id, so the
same query gives the same list on every run. A snapshot file has one
definition too (`graph/src/snapshot.ts`): the server and the CLI write it
through the same function, and nothing reads one back into a graph.

The schema is a list of migrations (`graph/src/migrations/`), applied when a
graph file is opened: each once, in order, in a transaction of its own,
recorded by name. They are append-only. One that removes something an
earlier release reads comes a release after the code stopped reading it:
`002_entity_search` added the trigram index and left the word index of the
first schema in place and current, so the release before could still run on a
graph it had opened; `003_drop_word_index` removes that index a release
later, after `002` had run in production on every stored graph.

SQLite is the only graph store. The server keeps it at
`GRAPH_DB_PATH` (one file per project in `graphs/`), and the CLI at `.recurrsive/graph.db`;
the server that `open` starts reads and writes that one too.

### Rules (`packages/analyzers`)

A rule (`rules/framework.ts`) declares an ID, severity, **precision and its
basis**, rationale, fix, effort model and, optionally, the runtime data that
would quantify its impact. It also says what it reads. A rule that reads the
repository (`reads: 'repository'`: credentials, manifests, lockfiles, CI,
containers, migrations, documents, file size, fix commits) runs whatever
language the project is written in, and is given no fact extracted from code:
the type of its `check` leaves them out, so the compiler refuses one that
asks. Every other rule needs code that was read (the evidence need `code`):
in a project none of whose code is in a parsed language it does not run, and
coverage says so with the reason. Coverage also names each file that could
not be read, with why (`unreadable`), and every surface says it in the same
sentence. A rule that concludes from absence across
files ("nothing imports it") also needs every file that could hold the thing
to have been read (`code.importers.<ecosystem>`: the files in a language that
can import what the rule reports, so a Python file that was not read does not
stop a rule about TypeScript exports; or per package or document through
`notAssessed`): where a component was not read (it is over the size code is
read at), an export it may use is not called unused, and neither is one in
a package built with a tool that imports names by itself (Nuxt,
unplugin-auto-import) or that holds MDX or Marko files, whose imports are
not read: the rule names those files as not judged. A rule that concludes from the routes a project
registers needs them read (`code.routes`): one table in the core
(`frameworks.ts`) says of each web framework whether its routes are read,
and in a project that answers requests with one whose routes are not
(Pyramid) the rule is reported as not run, or, where
other routes were read, as having seen part. Coverage carries how much of the source was read (`code`),
an analysis is complete only when all of it was, the health index divides
over the lines that were, and the gate cannot pass a project with source of
which none was read.

Where code runs is one reading for every rule that asks
(`FactIndex.isClientCode`: a call without a timeout weighs less in a
browser, and a server-side request forgery, a blocking call or a privileged
query is a server's). The place says it where it can: a component's script
elements are the browser's and an Astro component's frontmatter the
server's (`codeLines`); a module that starts with `'use client'` or `'use
server'`; a file named `.client.` or `.server.`, as the frameworks that
split a module by side name it (`client` counts where the package builds a
UI: a server's own client of another service is named so too). A module
that says nothing is the browser's when only browser code loads it:
reached through imports from what says it is the browser's, and from
nothing else (a place that says it is the server's, or a module nothing
imports, with all they import in turn). Failing all of that its package
says: one that depends on a UI framework and neither answers requests
(routes are read in it, or it depends on a server framework: the test
`servesRequests` uses) nor holds a database client. So the code of a
full-stack application (Next.js, Nuxt, SvelteKit, Astro with endpoints,
Remix) is the server's unless something says otherwise, and its routes are
read by the rules about servers. An outbound call is also a browser's when
it is a `fetch` of a path with no host, which a server's fetch refuses
(`isBrowserCall`).

`check(facts, index)` returns hits, usually one per
file. `RuleAnalyzer` turns hits into schema-valid findings with deterministic
IDs and:

- skips rules disabled for the deployment;
- calibrates confidence from the project's own decisions with a Beta-binomial
  update weighted against the rule's precision, and says so in the finding's
  `confidence_basis`.

The precision a rule ships with is not only its author's estimate. Where
reviewers have judged findings the rule reports on the audited repositories
(`evaluation/precision/labels.json`), the estimate is a prior worth ten
findings, updated with what they judged; a debatable finding counts half as
true and half as false (`judgedPrecision` in core, the same update a project's
decisions make). `scripts/precision.mjs` writes those counts to
`rules/judged.ts` with its results; `rules/index.ts` applies them, and the
rule keeps both numbers (`stated`, `judged`). Every finding's
`confidence_basis` says which it has: the estimate brought to N judged
findings, or the estimate alone. `rule_basis` stays what the rule detects, so
a change of judged counts is not a change of rule.

There are 56 rules in 11 analyzers (`rules/index.ts`, `ANALYZER_DEFINITIONS`).
Every rule that reads code names the languages it reads (`languages`; the
compiler refuses one that does not), and a test finds something with each rule
in each language it names. In a project with no code in any of them the rule is
no part of the analysis: it is named beside the count, and never counted as
one that ran and found nothing.

Each rule is shown in an example for each language it reads: a small project
in which it finds something, and the same project done as it advises
(`evaluation/examples/<rule-id>.md`, one form for code, manifests, workflows
and git history). `scripts/examples.mjs` makes a repository of each side and
analyzes it as any project: the rule has to find the first, nothing in the
second, and no other rule may find there what it did not find before. The
engine's tests ask the same of every rule, so a rule that stops recognizing
its own advice fails the build. What was checked is written as the change
from the one to the other (`packages/analyzers/src/examples/written.ts`,
`RuleExample` in core) and is what every surface draws: a rule's page on the
website, the dashboard's Rules page and an opportunity's *How to fix it*,
`recurrsive rules`, `GET /api/v1/rules/:id`, MCP's `list_rules`, and
the help of the rule in a SARIF file, which code scanning shows beside an
alert. An example decides nothing, so it is no part of the engine's version.

A rule states the evidence it needs beyond the files (`needs`): the git
history, a history as long as its window, the lookup of known
vulnerabilities. Before a rule runs, each need is checked against the facts
(`evidenceFor`), and one of four things is true of it. It is **available**,
and the rule runs. It is **unavailable** (a shallow clone has no year of
history): the rule does not run, coverage names it with the reason, and the
gate notes it without failing. It **failed** (it was asked for and did not
arrive, such as a lookup the network cut short): coverage names it, and the
gate does not pass, as for an analyzer that failed. Or it was **not asked
for**: evidence that leaves the machine is gathered only when an analysis
asks, and a rule that reads it is then no part of that analysis, so its
coverage counts the others and "all rules ran" stays true of it.

One rule reads such evidence. "Installed packages with known vulnerabilities"
(`dependency.known-vulnerability`) reads what the lockfiles install
(`extract/lockfiles.ts`: one reader for each format, giving
`facts.lockedPackages`) and what an advisory database says of those versions
(`engine/vulnerabilities.ts`: osv.dev, asked in batches for the advisories
that name each version, then for each advisory once). Each distinct version
is asked about once, names under a scope the project's `.npmrc` keeps on
another registry and the Go modules its builds take as private (`GOPRIVATE` in
its pipelines, containers, makefiles and scripts) are held back, and versions that are not an index's (a git
or linked dependency) are not asked about. Two databases' names for one
vulnerability are merged into one advisory. A finding is one installed
version with its advisories, at the line that sets the version (each manifest
that declares it, else its entry in the lockfile), with how the project
reaches the package, which sets its severity: the advisory's own when product
code imports the package (in Go, the part of it the advisory names), one step
lower when it does not, and medium at most when development alone installs it.
Of a package nobody imports, the lockfile says which of the project's own
dependencies bring it (`broughtBy`: upwards from it through what each entry
needs, the shortest way to each), and in which versions it is asked for where
the format keeps that (`heldBy`: pnpm's and uv's do not), with what an override
sets. From that the rule says what brings the fix (`rules/upgrades.ts`): one
command of the package manager when every range takes the fixed version, else
the range, the dependency or the override that leaves it out. A finding carries
its part of such a change (`metadata.steps`, `FixStep` in core), and an
opportunity says each change once for all the findings it is for (`stepsOf`).
Any rule may give its hits steps; the rules about undeclared and unused
packages do. Only the part of the
repository whose lockfile pins that version counts. The version to go to
(`remedies`) is the first one outside the affected ranges of every advisory
of the installed version (`firstVersionOutside`); that version is asked about
too, and when it has advisories of its own they join the set and the search
goes on, three times at most, after which the version is named as fixing
these and not free of others. An advisory that lists versions one by one
instead of ranges names no version to go to. Coverage says what was asked (`asked`: the database, how
many versions, how many were held back), on every surface.

One of them reads the whole import graph by name (`rules/export-use.ts`):
"exported code nothing uses" follows every import to the module it names,
through re-exports and through a workspace package's name to the source its
manifest exposes. It reports two things. In a module product code imports: a
function or class it exports that no product code reaches and that the
module itself does not use. And a whole module that exports something
(its own code, or names it passes on from others) and that no product code
imports: there everything it exports is named, whatever its kind. It says
nothing where it cannot know: of a file that exports nothing (it is run,
not imported), of a file a manifest exposes or runs, or that something names
by its path (above), of files a framework reads by their place (pages,
routes, configuration), of any file in a package where nothing is known to
start (no entry, no script, no file a framework loads: how its files are
used is not known), of a published package's own exports, of a package
with single-file components or MDX (their imports are not read), and
wherever an import takes a module whole. Use only by tests is said, and is
not use. A module imported only by a module that is itself never imported
is reported once that one is gone, not before.
A rule that reads code names the languages it reads, and is given the facts of
code in those alone (`FactViews`): in a project of several languages it does
not see, and cannot report, what it was not written for and not measured on.
The call graph (`rules/call-graph.ts`) is the other reading of the whole
project: each call a function writes, joined to the function it names, and
searched from every route and request hook. A call is joined by what the code
says: the file's own functions, its imports and what their modules give or
pass on, the modules of a package it imports (`models.orders.create`), the
class of what a method is called on and the classes that one is made from.
In Python that class is known of an object a module keeps under a name
(`ProjectFacts.objects`), of what a function gives (`SymbolFact.returns`) and
of what a class holds in a field, wherever they are imported.
In Go a name is any file's of the package, an import leads to all of them, a
type's method is followed wherever the package declares it, a name declared
once for each build (`fetch_linux.go`, `fetch_windows.go`) stands for each of
them, and a method of an interface leads to every type that has all it asks
for, which is no guess, unless they are a crowd (more than twenty).
Where nothing says what it is called on it follows the method's name, when few
functions of the project have it, and the edge says so (`guessed`). Request
data is followed along both kinds, since what arrives there is checked on the
way; "Work that holds the server's thread" in Python takes only what is known,
because a name in common (`reset`, `create_artifact`) would lead a request to
work it never does. An event loop is what an `async` function runs on: that
rule starts from the asynchronous handlers, WebSocket handlers, middleware and
dependencies, goes through what they call and the asynchronous functions they
hand over, and stops where a thread takes over, a result is kept or a call is
made once (`CallFact.once`). An asynchronous function no route is known to
lead to says less: only what it waits for itself counts, and only in a module
the server loads (`FactIndex.loadedToServe`), which leaves out a command or a
benchmark kept in the same package.

Package READMEs are held to the same truth from the other side: every name
one lists as an export is exported by its package's entry point, read with
the TypeScript compiler (`packages/core/src/__tests__/claims.test.ts`).

### Opportunities (`packages/opportunities`)

- `builder.ts`: one opportunity per rule, aggregating its findings. Effort is
  `base + per-occurrence × n` hours, given once at the precision an estimate
  has (`estimated` in core: two significant figures, no finer than a tenth),
  with the t-shirt size of that figure; every surface writes it through
  `hoursSaid` or `effortSaid`, and a guard in core refuses another way. Impact is
  `quantified` (metric, range, formula, assumptions, evidence IDs) when an
  estimator has evidence. Otherwise it is `not_quantified`, naming the missing
  data.
- Runtime evidence (`engine/src/runtime.ts`): a project's production metrics
  in the Prometheus text format, read before the analysis (the server through
  its outbound guard, the CLI with `--metrics-url`, MCP with `metrics_url`; the
  token from the server's encrypted store or `RECURRSIVE_METRICS_TOKEN`). The
  read yields the alerts that fire and the AI spend the service measured over
  24 h. `productionEstimators` quantifies only what a measured series bounds:
  today, model calls without an output cap get "AI spend these calls are part
  of: 0 to the measured daily spend", with the series and the read named. Other
  impacts stay `not_quantified`, because aggregate metrics cannot be attributed
  to the code locations a finding names.
- `ranking.ts`: priority = `Σ weight(severity) × problems of each finding × confidence ÷ max(1, effort hours)`, where a finding is one problem per location unless it says otherwise (an import cycle or a coupled pair is one), with weights critical 40, high 10, medium
  3, low 1 and info 0 (nothing to do yet): the risk a fix removes per hour of work, Weighted
  Shortest Job First (Reinertsen, *The Principles of Product Development
  Flow*), with severity as the cost of delay and the effort estimate as the
  job's size. Each location counts with its own severity (its finding's,
  unless the place says its own: of three shell commands in a file, the one
  request data reaches is critical and the others are not), and since
  a rule's effort grows with its locations, a problem neither gains nor loses
  rank by being spread (the formula it replaced divided by √effort, so the more
  widespread a problem the lower it ranked). `priorityFormula` is the one
  sentence every surface shows it in (the API serves it as `ranking.formula`,
  and the dashboard shows that sentence, not one of its own). How often code
  changes is not a factor: tried as a 1–2 multiplier and measured, it put
  missing timeouts above a critical access-control problem; change frequency
  enters the ranking through the findings that are about change. Ties break
  by ID.
- `outcomes.ts`: `reconcileOpportunities(previous, current)` carries decisions
  forward and classifies each previous opportunity as validated, progress,
  grown, regressed, resolved without being tracked, recounted, or new. Every
  count that moves is one of these, so "no change" means none did: of an
  opportunity that still fires, fewer occurrences are progress when it was
  being worked on, or when the code of every file that has fewer changed;
  more, by the same rule and engine, are `grown`; and a count that moved with
  no change to the code to show for it is `recounted`, with its cause (the
  rule changed, another engine made the analysis before, a suppression, a
  file its rule could not judge, or code that is as it was). It compares two analyses
  only where they were made by the same rule: every opportunity keeps what
  its rule said it detects (`rule_basis`, the rule's own words, never the
  confidence text a project's decisions calibrate), and the pipeline says
  the same for each rule that ran (`ruleBasis`). Where that changed between
  the runs, a validated opportunity that fires is reopened as found by the
  changed rule (never "regressed"), one being worked on that no longer fires
  is not credited as a fix, and a count that moved is recounted, neither
  progress nor growth. A change in how
  facts are extracted that a rule's words do not state is not seen this way,
  but by the version of the code that makes findings (`engineVersion`): a hash
  of the modules reached from the pipeline, found when the engine is built
  (`packages/engine/scripts/made-by.mjs`), so a release that changes only
  pages or words is not another one.
  An opportunity is validated when its rule stops reporting it after it was
  accepted, and also when nobody had accepted it and the code changed: each
  opportunity keeps the hash of every file it was found in (`found_in`; a
  file a rule located where it was missing is kept as holding nothing), and
  when all of them hold something else at the next analysis, or are gone,
  the fix is credited and the opportunity says which files changed. With a
  file of it as it was, it is only "no longer detected". The rules that
  count commits in a window of the git history are never credited this way
  (their findings leave when the window moves), nor is a file that was
  relabeled as generated or vendored.
  A rule that did not run leaves its opportunities as they were, since it
  may run again; a rule this version does not have closes them, saying so
  and which rule looks for the same thing now. The rule that took
  another's place names it (`replaces`), and whatever meets an id no rule
  has (this comparison, the gate, a suppression) reads it from there.
  `ruleFeedback` turns decisions into calibration counts.
  What an analysis is compared with is read in one place
  (`engine/src/project-folder.ts`): the record `recurrsive analyze` keeps in
  a project's directory (its opportunities with their decisions, what each
  rule had suppressed, the engine that made it). The CLI and the local MCP
  tools both read it there, so a decision recorded in a directory holds for
  whichever of them analyzes it next; the MCP tools, which keep nothing on
  disk, compare with their session's previous analysis when a directory has
  no record.
- `builder.ts` states an opportunity's problem as one statement per finding,
  a line each: the first five, then how many more (six findings are all
  stated: a line saying "and 1 more" would take the place of the statement
  it hides). Every surface shows the lines as a list.
- `cases.ts`: an opportunity's cases (`casesOf`): each finding of its rule,
  what is wrong there, its places with their code and what else it rests on.
  Every surface shows an opportunity by them: the dashboard, the CLI's
  `--detail`, the MCP tools and the reports.
- `sarif.ts`: the single SARIF 2.1.0 exporter, validated against the OASIS
  schema in tests. A result carries the code kept at its place (`snippet`,
  `contextRegion`), how it is reached (`codeFlows`, ending at the place) and
  the place it is read beside (`relatedLocations`),
  and a run the repository and commit it is of.

### The code a result points at (`core/src/code.ts`, `engine/src/checkout.ts`)

A result says where it is; whoever reads it wants to see what is there. The
checkout is gone by then (a server removes its clone), so an analysis keeps
the lines its results point at (`AnalysisRun.code`), and one set of functions
says what every surface shows of a place:

- **Reading.** `Checkout` and `readCheckoutLines` are the one reader of a
  checkout's lines, for the code kept and for what the model is given:
  regular files inside the checkout, never through a symbolic link, 8 MB at
  most, and every line redacted (`redactSecretLines`). A credential
  recognized on one line is redacted wherever else in the file it stands (a
  comment that repeats the password beside its hash), unless it is also a
  word.
- **Keeping.** `keepCode` takes the places in the order of the ranking (the
  first 20 of each opportunity with the steps that lead to them and the
  places they are read beside, then the rest), three lines either side of
  each, 30 at most for one place (a longer construct by its beginning and
  its end), two million characters in all, and stores each line of a file
  once however many places share it. On a repository of 3,683 files with
  2,819 places it kept 1.8 MB in 1.9 s of an analysis of 60 s; on one of 955
  files with three places, 1 KB. Whatever a line holds is seen: control
  characters and those that reorder text are written as their code points.
- **Showing.** `placeName` names a place, `codeAt` gives its lines, and
  `sourceUrl` its address in the analyzed commit on GitHub, GitLab,
  Bitbucket, Codeberg or an own install named after its software. A place
  that is the whole of a long file is about the file and shows its size; a
  file that is missing (the README a rule asks for) has neither code nor
  address; `whyNoCode` says why there is none in the other cases.
- **Choosing.** Kept by default. A repository's `output.code: false` or a
  server's `keep_code: false` keeps none: either no is enough, since both
  are about what may be stored. The server keeps the lines in a table of
  their own beside the analysis (`kept-code.ts`), so lists never load them
  and turning the setting off deletes them at once.

### The gate (`engine/src/gate.ts`, `engine/src/project-config.ts`)

One primitive answers "may this project be said to pass?" on every surface:
`evaluateGate()` over the project's opportunities as they stand.

- It reads the **open** opportunities and asks two things of each. Whether
  the code **added** to what was there when it was first found: what it
  added fails the gate at one threshold (`fail_on_added`, `high`). And how
  severe it is, whenever it came: at another (`fail_on`, `critical`) it
  fails as it stands, and at `warn_on` (`medium`) it warns. An opportunity
  that would fail had the code added it, and of which everything was there,
  is **held** where it is and listed as such: it fails once the code adds
  to it. So a codebase that existed before anybody looked is not failed for
  all it holds (in production, nine of ten projects were, one of them for
  1,550 hours of refactoring), and is held to holding no more of it: the
  judgment a change gets (`change.ts`), asked of the whole project. A
  recorded decision (rejected, with its reason) or a verified fix closes an
  opportunity and so clears it; nothing else does. It replaced two things
  that did the same job apart: `--fail-on`, which looked at findings and so
  could not be cleared by a decision, and "policies", five built-in rule sets
  whose verdicts prevented nothing.
- **What was there** is kept on the opportunity (`baseline`: its places at
  each severity or above that the code has not added), by the reconciliation
  of an analysis with the one before (`opportunities/src/baseline.ts`,
  `outcomes.ts`). The measure is the one a change is judged by: places at
  each severity or above, so a place made more severe is added at that
  severity and a new place of low severity is not as grave as the
  opportunity it joins. Everything a first analysis finds was there. Later,
  what is found more of was added by the code only when the same rule, by
  the same version, ran both times on all it reads; a count that rose for
  another reason (a version or a rule that sees more) raises the baseline
  with it. A rule that reads the git history never shows an addition (its
  count moves with time), and one that reads what is outside the repository
  (the advisories on a package) shows it in the files that changed: an
  advisory published on a package the project already had was there, a
  package installed with a known vulnerability was added. Fixing takes from
  what was added first, then lowers the baseline, which never rises by a
  change to the code. Where no analysis is kept before this one (a fresh
  checkout in CI), nothing can be said to have been added: `change` is what
  judges a pull request there.
- The rules are thresholds, not expressions: `fail_on`, `fail_on_added` and
  `warn_on` for the project, and for any category or rule its own. The most
  specific statement of each threshold wins (the rule's, then the
  category's, then the project's). A `fail_on` stated alone, at any of the
  three, is the one threshold for everything it covers, added or not: so
  `fail_on: high` is the gate that holds a project to all it holds,
  `--fail-on` is that for one run, and a rule spared with `fail_on: none`
  is spared whole. They are a project's, kept in its repository under
  `gate` in its configuration (`.recurrsive/config.json` or `.yaml`),
  validated by `GateRulesSchema` (`core/src/types/gate.ts`): a key it does
  not know is an error, since a misspelled rule would gate nothing. Rules
  kept with an analysis made before `fail_on_added` are read as in force
  now: the defaults of the code that judges where the project stated none,
  its one threshold where it stated its own.
- `analyzeProject()` returns the rules in force (`run.gate`), reading the
  file at the project's root (`gateRulesOf`), so an analysis of a clone on
  the server is judged by the rules of the analyzed commit. The CLI passes
  the configuration it loaded (it searches upward, and takes `--fail-on` as
  the project's threshold for one run).
- Four things fail it, each said apart in `reasons`: open opportunities at
  the threshold of what stands; open opportunities the code added to; an analysis in which an analyzer failed (its silence cannot
  pass anything); rules that could not be read (the defaults would pass what
  the project meant to stop). A rule the project names and the analysis does
  not have gates nothing, and is said in `notes`.
- Where it is asked: `analyze --gate` and `recurrsive gate` (exit code 2),
  `GET /api/v1/gate` (the stored rules over the opportunities as they are
  now, so a decision changes the answer at once), MCP's `check_gate_here` and
  `check_gate`, the project's Overview (what fails it is the inbox's first section), and the "Gate" part of the one report.
  Each says the verdict and the rules in the same two sentences
  (`describeGateVerdict`, `describeGateRules`).

### The inbox

"What do I do now?" has one answer, `inboxOf` (`opportunities/src/inbox.ts`),
a pure function of the opportunities, the gate's failing hits, when the latest
analysis started and the code kept with it. `projectInbox`
(`engine/src/inbox.ts`) asks the gate and adds its verdict, and the project's
Overview (`GET /api/v1/inbox`), `recurrsive next` and MCP (`what_next_here`,
`what_next`) print what it returns.

- The sections are a list in the order they are worth a person's time
  (`INBOX_SECTIONS`), and an opportunity is in the first that fits it, so it is
  never counted twice. Within a section the ranking orders; nothing here
  changes a rank.
- `came_back_at` is on the opportunity itself: set when the analysis opens
  again what was closed (it finds again what it had verified as fixed, or
  finds more places of what was rejected as a false positive), carried while
  nobody has decided, and dropped by a decision. The words of a reason are never read for it.
- Severity `info` means there is nothing to do yet (a version that cannot be
  aligned until a package releases): such an opportunity is listed for
  information and is never the next thing to do. Accepted, it is work like any
  other; a project whose gate fails on it sees it there.
- What closed is news once: `verified` and `gone` hold what was closed since
  the latest analysis started, and the next analysis starts them again.

### Asking in words (`apps/server/src/ask`)

A person asks in their own words; the configured model answers from what
Recurrsive holds. Four parts, each used by nothing else than its own job:

- **The conversation with the model** (`packages/reasoning`: `llm/conversation.ts`,
  `converse.ts`). Both adapters stream a turn and take tools. `answer()` goes
  on turn by turn: the model asks for tools, several at once if it likes, is
  given what they answer (no credential in it, 40,000 characters of each at
  most) and in the end says something. At most 12 look-ups; the budget is
  checked before every turn; what ends it early is said (`stopped`,
  `too_long`, `too_many_steps`, `budget_spent`), never passed off as an answer.
- **The tools** (`packages/tools`), those MCP gives an agent. Their connection
  is this server's own routes (`app.inject`) with the headers of the request
  that asked: the same authentication, role, validation and audit entry as if
  the person had asked each. The model is given the tools of their role; one
  that takes an address anyone could post to is left out.
- **Cards** (`Card`). A tool that writes or removes does not run: the call is
  checked, kept with the titles of what it is about, and shown with what a
  press of it does. Pressing runs that call, once, as the person.
- **What is kept** (`conversations.ts`, the table `conversations`): the
  questions, the answers, what was looked up in words, and the cards with
  what became of them; not what the tools answered. The next question is
  asked with the last twelve questions and answers as text.

`POST /api/v1/ask` tells the answer as server-sent events. Leaving does not
end it: it is made to its end and kept, and whoever comes back finds it. A
link stays in an answer only when every name in its address was read
(`pages.ts`, which lists the dashboard's pages; a test holds the list to
them).

### Reasoning (`packages/reasoning`)

Optional, and never the source of a number: findings, ranking, scores, effort
and impact come from the rules. A language model reads them, at two levels.

**Which model.** `llm/providers.ts` has a row for each maker a person can choose
(its name, its address, where it gives a key, whether it runs on the computer
itself); `llm/models.ts` asks it which models a key opens, which proves the key
and costs nothing. A choice has one meaning everywhere: what the environment
names comes first, else what was saved, by an admin in the server's store (the key
encrypted, `apps/server/src/model.ts`) or by a person on their own computer
(`llm/chosen.ts`, a file for them alone, which the terminal, an agent's tools and
the dashboard of `open` read). A saved address is asked through the same guard
as a webhook's. A setting a model refuses (`max_tokens`, `temperature`) is
learned from its answer and not sent again.

**Per opportunity.** `explainOpportunities` asks the model about every open
opportunity (four at a time; a decided one keeps the explanation it has and is
not asked about again). There are at most as many opportunities as rules, one
per rule. The model is given the rule id, the evidence, up to forty
locations, the code at up to six of them, the impact measured from runtime
evidence, and the rules' numbers: the priority formula with this
opportunity's inputs (severity weight, confidence, occurrences, effort hours),
the effort estimate and how it was made, and the risk of the change. Its rank
is not given: it moves with other opportunities and would make every
explanation stale. It answers with a summary; a reading of each location whose
code it was shown (`confirmed`, `likely_false_positive`, `unclear`, with a
reason), which is how a person triages findings; what the priority is made of
and whether this project makes it more or less urgent than its rank; what the
effort consists of here and whether the estimate looks low or high; a fix plan
and caveats.

**Per analysis.** `briefProject` then reads the whole analysis: the open
opportunities in rank order with their numbers and the health points their
findings add, each explanation's summary and findings check, the decided ones
counted, and the health index with the previous one. The brief says where to
start (an order that differs from the rank says why), which opportunities look
like noise here, and what drives the health index. It may name only the open
opportunities it was given. Every figure it may write is in its input, and
the one its last question calls for is computed by the engine and given with
each opportunity: the index the analysis would have without that
opportunity's findings ("health points 40 (index 37 without them)"). Before
that was given, the model answered the question by adding health points
together, and the figure guard rejected the sum: on private project B and chatbot-ui
8 of 8 first answers were rejected (the second was accepted, at twice the
tokens; in production one second answer failed too, and that analysis had
no brief). With it, and told that a figure worked out from the ones given
is not one of them, 8 of 8 first answers were accepted on both.

The code shown for a location is the whole construct the rule found: the call
with all its arguments, the function, the import statement, the dependency's
line in its manifest, or the file for a finding about a file, with three lines
either side. One longer than 60 lines is shown as its beginning and its end
with a line naming the lines left out, so the model can tell "not there" from
"not shown". This is what makes the readings firm: measured on two
repositories with the real model (2026-12-08, 95 locations), showing nine
lines around a location's first line left 16 of 90 readings `unclear` and two
that differed between two independent readings; showing the construct left 2
of 95 `unclear` and none that differed. Rules therefore point at the line that
holds the evidence (the import that joins a cycle, the line that declares a
dependency), not at line 1 of a file.

A finding made from the git history (a hotspot, a file that keeps needing
fixes, two files that change together) is checked against what it was made
from: the rule attaches the commits it counted as `historical` evidence
(`commitEvidence`: the newest twelve, with how many there were, one piece per
file), and for each file whose code is shown the model is given them, one line
each: the day, the id, `[fix]` where the rule read the subject as a repair,
and the subject. The verdict then says whether those commits are what the rule
took them for, and the summary what they have in common. Before this the model
was shown the top of the file and nothing of its history, so it confirmed what
it could not see. Read with the real model on chatbot-ui (2026-12-08), it named
what the fixes to the upload path share (a size limit added, reverted and
fixed again across three files), found the duplicated Azure client set-up
behind three retrieval routes that change together, and read one coupled pair
as a false alarm because a `Record<LLMID, …>` type already ties its two files;
each of those was checked true against the code. The same evidence is what
people see: the dashboard lists the commits under the evidence, and the
reports, the CLI and MCP write the same lines (`evidenceLines` in
`@recurrsive/core`).

**What a verdict means, and what it is worth.** One definition is given to
the first reader and to both sides of a debate (`VERDICT_MEANINGS`): a finding
is `confirmed` when the code does what the rule describes and what the rule
says is at stake can happen there; a `likely_false_positive` when it does not,
or when it does but nothing is at stake at that location; `unclear` when what
is shown cannot tell. How much a real problem is worth fixing now stays a
matter of priority. Judged by the rule's pattern alone, a finding that matches
where the harm cannot happen was "confirmed": a false alarm to whoever has to
act on it.

This is measured, not asserted (`scripts/reasoning-eval.mjs`,
`evaluation/reasoning/`): the findings the rules made at the 88 labeled
locations of the precision corpus are frozen (from the rules as they are where
they still flag the location, else from the rule version that did, so the
false alarms the rules have since stopped raising are still there to be
caught), read by the model exactly as an analysis has them read, and each
verdict compared with the label a person gave. On 2026-12-08 (`claude-opus-5-5`;
63 locations labeled true or false had code to read):

| | Real problems (37) | False alarms (26) | Debatable (22) |
| --- | --- | --- | --- |
| Verdict by the rule's pattern (before) | 37 confirmed | 12 called false, 14 confirmed | 22 confirmed |
| Verdict by what is at stake (now) | 37 confirmed | 14 called false, 12 confirmed | 22 confirmed |

So in this set a dismissal was always right (14 of 14, and no real or
debatable finding was dismissed; that is one model and one run, a strong sign
and not a guarantee), and a confirmation means that nothing the
model was shown contradicts the rule: it still confirmed 12 of 26 false
alarms. Those are the ones whose falseness is not in the code at the location:
seven are two version ranges that resolve to one version (the old drift rule's
defect, since fixed in the rule), two are packages a library loads as a peer,
one a migration applied long ago; the other two are judgments on code (a
flat chain of tests counted as complex, a traversal whose reads gain nothing
from running together). The first ten are the rules' work, done with facts
about the whole project, and the reason today's rules flag 2 false alarms
among the corpus's 41 true or false locations they still flag. Three labeled
locations have no line to read (a missing file) and get no verdict.

Excerpts and the debate's evidence come from `readCheckoutLines`, which reads
only regular files inside the checkout and never follows a symbolic link (the engine's inventory does not
follow them either, and server clones check them out as plain files), and are
sent to the provider with the rest. The step reads what it needs first, a few
files at a time and without holding the thread (a `Checkout`: the files the
opportunities point at, and the code files a debate's lookups search when a
debate is held or checked), then serves them from memory; a file it did not
load is refused, never read on the spot. A lookup searches all of them and
shows lines of a few, so a file is searched as it is written and redacted
when its lines are asked for, a search never answers with what is there, and a
small table of the runs of three characters each file is made of
(`runs-of-three.ts`) rules out the files that cannot hold the text. A file
that is not text (a zero byte in its first 8,000) is not read further. On a server the step runs beside the
requests it answers, and `performance.blocking-work` found it reading every
file with `readFileSync` there. Every line it reads is redacted first
(`redactSecretLines` in `@recurrsive/core`): a token of a known format (the
`SECRET_PATTERNS` the engine's secret scanner reports, one list for both), what
`credentialsWritten` finds (one reader for both, so a finding never hands out
the credential it is about) and any quoted value assigned to a secret's name
become their length and first characters, four at most and never more than a quarter (`AKIA… (20 chars)`), and a private key keeps its header while
each line of its material is replaced. A secret finding points at the secret's
own line, so without this its excerpt would hand the credential to the
provider; a debater cannot look it up either, since lookups search the
redacted lines. Claude is called through the official SDK
(`claude-opus-5-5` by default, explicit effort, no sampling parameters), with
structured outputs for the answer's shape and server-side refusal fallbacks; a
declined or cut-off answer is a failure, never a partial one. Every answer is
validated with zod; `ungroundedFigures` rejects one that contains a number not
present in its input, an explanation must read each shown location exactly
once, and a brief must name only open opportunities; a rejected answer gets one
more try, told why.

Every call of the step goes through the adapter it is given, so a spending
limit is an adapter too (`withTokenBudget`): it is checked before each call,
and once the tokens it was given are used up every further call is refused
before it reaches the provider (calls already on their way finish). The step
then holds no debate, the brief is not written, and the run's record says why.
The server gives it what is left of the day's budget
(`RECURRSIVE_LLM_DAILY_TOKENS`, `model-budget.ts`). Every call adds what it
used to the day's count in the store (`model_usage`) as soon as it answers,
so the count survives a restart mid-reasoning, history pruned to its last
runs and a deleted project; a provider that reports no usage is estimated at
four characters a token.

Each explanation and brief carries the SHA-256 of its input, an explanation's
without the numbers of the lines. A later run reuses it while the input says
the same (the model is not asked again) and drops it once it does not, even
when the step is off, so nothing describes code or numbers that are no longer
there. Code that only moved says the same: every line the explanation names
(`src/a.ts:12`, `a.ts:12/40`, "lines 12 and 14") is then named where it stands now, and
where one cannot be told for certain the explanation is dropped, for it would
point at the wrong code (`moved.ts`). A reading belongs to its place: it
carries the SHA-256 of what it rests on (the rule, what that says is at stake,
the code there and beside it, the way to it), so when the explanation goes
because the opportunity gained a place or a number in it moved, the readings
of the other places stay, with their debates, and the next explanation is
written with them (`readingsThatStand`). The server reports progress and records what
the step did with each run (`explanations` in the analysis history: written,
reused, failed, stale dropped, model, first error, each failure with its
opportunity, the brief's status, and the tokens the model read and wrote). An
open opportunity without an explanation says why on its page. Nothing else
depends on it.

**A fix, written and proven (`fix.ts`; `proof.ts` in the engine).** Asked
for one case of an opportunity, the model is shown what is wrong there, what
the rule advises with its example, and the files of the case by line (six at
most; of one longer than 600 lines its beginning and 80 lines around each
place), and answers with whole lines to replace. It is also shown how the rest
of the project does the same thing (`look.ts`): where the project's own code
uses the names the rule's advice gives and its example brings, by the lookups a
debate is given evidence by; and it may ask twice for more, a definition or
every line that has a text, before it writes. The places are kept with the fix
(`seen`). `proveFix` makes the change on
a worktree of the commit analyzed and has `analyzeChange` judge it against that
commit: proven means that the finding is gone (not merely out of its rule's
sight), no rule finds anything new, nothing was suppressed, every file it
touches still parses (`syntax.ts`) and no import is left leading to no file
(`leadsNowhere` of any change's report). A file whose last line goes is deleted,
unless an empty one of its name says something (`__init__.py`). What does not hold is told to the model,
which has three answers in all; what still does not is given back as unproven,
with why. The diff that is shown and kept is of the files' redacted lines, and
says when it is therefore no patch (`applies`); the raw one stays with whoever
makes the change on that machine. Before the model is asked at all, the rules confirm that the case is
in the commit. None is written where a command makes the fix, where the git
history judges it, or of a case in more than six files (`whyNoFix`,
`whyNoFixOf`). The server fetches that one commit into a directory of the
fix's own (`filesAt`), asks the rules and looks into the project in a job
(`fix-worker.ts`), and only between two analyses (`turns.ts`): each reading
takes what an analysis takes, while the model's writing holds nothing up. The
tokens count toward the half of the day's budget that people's own requests
have.

**Where a team works (`apps/server/src/connections/`).** Two contracts
(`system.ts`): a `Tracker`, where work is tracked (look, open, say, settle), and
`Reviews`, where code is reviewed (look, open). A system is a row that fulfills
one or both (`github.ts`, `gitlab.ts`, `bitbucket.ts`, `azure.ts`, `jira.ts`,
`linear.ts`, listed in `systems.ts`; the pages that name them read
`packages/core/src/team-systems.ts`), and what is done with them is written once (`issues.ts`,
`pull-requests.ts`). `accounts.ts` has one token for each host, the one way a
system is asked, and a refusal that names what the token lacks for the use it
is asked for. What is said there is written as paragraphs, points, code and
links (`words.ts`) and given to each in its own notation: Markdown, HTML or
Atlassian's document format, in no more characters than it takes. What a team made its own is read and not assumed:
which fields a Jira project asks for and which way leads to a status of the
kind "done", which of a Linear team's states is one, and which kinds of work
item an Azure DevOps project has, with the states of each. The tests hold every
request, and every answer of the stand-in, to what the system's maker publishes
of its API (`__tests__/descriptions/`, written by `scripts/described.mjs`).

**A proven fix opened for review (`openFix` in `fixes.ts`;
`connections/pull-requests.ts`).** The kept patch is committed in a fresh
checkout of the commit it was proven on, and git pushes that commit, to every
host the same way, so what is opened is what was proven, to the byte. Its only
parent is the commit it was proven on and its branch is new: the push holds a
lease on nothing, which a branch of that name refuses. When the request cannot
be opened the branch is removed. The model's
words are kept as text (`asText`): no name in them is called, no issue is
closed and no command of GitLab's is obeyed. What it opened is kept with the fix;
what becomes of it there is not
followed, for the next analysis is what says that a fix landed.

**Debate on verdicts (`debate.ts`, `context.ts`).** A verdict is the
reading most worth checking when a wrong one costs the most: a dismissal
(a real problem ignored), an "unclear" (the first reading could not tell) and
a confirmation of a critical or high finding (the costliest work for
nothing). Those, at most 24 per analysis in rank order, are debated against
more of the repository than their first reading saw. A round is worth having
only when it adds evidence: asking again about the same lines was measured to
change nothing (0 of 95 verdicts), and the July debate, whose rounds re-argued
the same context and averaged the models' own confidence, moved numbers
without changing a conclusion. So each round shows code the earlier ones had
not: the first, chosen by rule, the definitions of the names the construct
uses, resolved as the language does (a declaration the line can see in its
own file, then the module a named import brings it from; a member or a
common name is not guessed), and every other place that names a text the line
names (a package, a route, a key), spread over code, tests, configuration,
lockfiles and docs, with where each line sits (its function, or its keys in
a JSON or YAML document) and saying so when there is none, since an absence
is evidence; later rounds answer the lookups the debaters ask for (the
definition of a name, or every place a text appears). A challenger tries to
prove the verdict wrong from that evidence, and when it proposes another
verdict the holder answers.

The judge is a rule, not a model. A citation names a line that was shown
(`path:line`) and words copied from it, checked mechanically; an objection
without one does not count, a defense without one counts as conceding (each
after one more try, told why). A conceded challenge changes the verdict; two
grounded readings that still disagree when nothing new can be shown leave it
"unclear" (disputed) with both arguments; an exchange that fails leaves the
first reading (unresolved, held again by the next run), never counted as
agreement. Every debate keeps its first reading and its rounds, and the
SHA-256 of what it rests on: a later run asks its lookups again and keeps the
debate while they show the same words in the same files, moving the lines it
cites with the code, and drops it, restoring the first reading, once they do
not. How many files were searched, and how many more lines there are than
those shown, is said to the debaters and is no ground: it moves with every
commit, and nobody can cite it (`groundOf`). No number, rank or severity is
touched. Measured with the real model (2026-12-08, `docs/ROADMAP.md`): on
chatbot-ui all 7 "unclear" readings were settled, each right against the code
and the same in a second run; on private project B 16 verdicts were upheld. On the
labeled corpus the debate settled every "unclear": the 5 there were before
the verdict's meaning changed (4 to the label, 1 against it) and the 1 left
after (to the label). Debating
every verdict instead of the ones chosen was tried (`--debate-all`): 57 more
debates, each upheld, no verdict changed, right or wrong. The choice of
verdicts leaves nothing on the table; what the model still confirms wrongly
needs facts a lookup of a name or a text does not bring.

Explanations, the debate and the brief are one step for every surface
(`reasonOverAnalysis` in `step.ts`), run by the server, by MCP and by the CLI
(`recurrsive analyze --explain`), with one run record. Every run calls it,
asked or not: what was written about code that changed is dropped either way,
and the model is asked only when the run asks for it.

## Server (`apps/server`)

Fastify 5. `createServer()` in `src/index.ts`:

- **Configuration**: in production it refuses to boot with missing, weak or
  placeholder `JWT_SECRET` / `SECRETS_ENCRYPTION_KEY` (`config/security.ts`);
  it has no built-in accounts. It trusts `TRUST_PROXY` hops for client IPs, each only
  when it is on a private network (or the listed proxy addresses), and applies
  a strict CSP.
- **Access**: deny by default. Every route gets an access check from its path
  and method (`middleware/access.ts`): public, viewer, analyst or admin. The
  route catalog drives both enforcement and the generated OpenAPI document
  (`routes/openapi.ts`).
- **What an operation answers** is read from the types of what its route
  sends (`apps/server/scripts/answers.mjs`, with the TypeScript compiler, into
  `routes/answers.ts`): statuses, shapes, and the refusals thrown on the way.
  The OpenAPI document, the page at `/api/docs` and the website print it, and
  every answer given in the server's tests is held to it
  (`src/__tests__/helpers/answers-as-described.ts`).
- **Sessions**: every JWT is a session's: it carries a server-side session ID with an absolute lifetime, and a token without one, or whose session is not active, is refused.
  Sessions are revoked on logout, password change, role change (an admin's or
  an SSO sign-in's) or disable (`middleware/sessions.ts`). A session token
  acts with the account's current role, and refresh signs that role. One
  predicate, `accountMayAct` (status `active`), decides whether an account
  acts at all, for sign-in, session tokens, refresh, API keys and the event
  stream. Also: API keys, SAML SSO via `@node-saml` (`sso/saml.ts`), and
  first-run setup gated by `SETUP_TOKEN` with an atomic claim.
- **Errors**: what the server refuses, or cannot do, is thrown as an
  `HttpError` whose message was written to be read, and answered with those
  words whether or not the route catches it. Any other 5xx answer never
  carries an error's own text. The global
  handler and `sendError` (for routes that catch) log the detail
  under the request's id (the address with its credentials
  redacted) and answer what failed with that id; a guard test
  reads every source file's syntax tree and refuses a caught error in a 5xx
  reply body (another 5xx may name one only for an error class written to be
  read, such as `SSOConfigurationError`).
- **Validation**: JSON schemas on write endpoints (`schemas.ts` holds the shared
  fragments and password policy). Unknown fields are rejected, not stripped.
- **Outbound**: every user-supplied URL (webhooks, git clones, production metrics)
  goes through `security/outbound.ts`. It allows only public addresses, checks
  them at connect time, and follows no redirects.
- **Configuration limits** (`config/limits.ts`): every numeric limit comes
  from one environment variable with a default, and a value that is not a
  whole number at or above its minimum (and at or below its maximum, where
  the server could not keep a larger one) stops the boot, naming the
  variable.
- **State** (`state.ts`): runs analyses and applies the stored analysis
  defaults, disabled rules and calibration. It reconciles with the previous run,
  records outcomes, persists decisions and emits events (`events/bus.ts`: to
  the dashboards listening, and to webhooks).
- **What is kept of a project's past** (`run-history.ts`): the newest runs as
  they are and, before them, the last completed one of each week, by a rule
  that gives the same whether it is applied after every run or once; and the
  ledger of what was verified, one record per project, so no project's
  outcomes push out another's. Both are filed under the analyzed path with the
  analysis itself, move with it and go with it. `timeline.ts` reads the two
  together: runs, events and months.
- **Checkout** (`checkout.ts`): the clone an analysis reads, and what a remote
  holds now, over the transports and addresses allowed. It is made without the
  older contents of files; the few the analysis compares are fetched after it,
  in one request with the same token (1 to 6 s on the public histories
  measured, a tenth more to keep), and where that fails the analysis goes on
  and names the rule that could not run. A clone larger than
  `RECURRSIVE_MAX_REPOSITORY_FILES` files or `RECURRSIVE_MAX_REPOSITORY_MB`
  megabytes (measured without `.git`, never following a link) is removed and
  refused before anything reads it.
- **The analysis queue** (`project-states.ts`): every analysis starts through
  `ProjectStates`, one at a time. The others wait their turn, whoever asked, at most
  `RECURRSIVE_MAX_QUEUED_ANALYSES` of them (default 20; 429 `QUEUE_FULL`
  beyond, checked and counted with nothing awaited between). There is no
  other list of analyses: several projects are analyzed by asking for each.
  One that waits is recorded (`waiting_analyses`) until its turn comes, and the
  analysis running from then (`running_analyses`) until it ends. Work the server does after answering (an analysis, a
  push's delivery, a schedule's run) runs through `background.ts`,
  which tracks it to its end; a closing server (`preClose` in `index.ts`)
  starts nothing new (`503 SERVER_STOPPING`), stops the jobs running beside
  it (`stopJobs` in `jobs.ts`) and waits up to 5 s for that work to
  record how it ended, before its stores close; what it stopped, and what
  waited, the next server asks for again (`askAgain`). Each process holds a lease in
  the store (`instance.ts`, renewed every 15 s, lapsed after 60 s, given up
  on close), and the work it records names it (`instance`). At boot, and
  again as another process's lease lapses, `boot-recovery.ts` closes what a
  process whose lease has lapsed left open (a crash, a kill, a reasoning step
  still waiting on its model) as a failed run in the project's history, with
  the schedule runs
  and push deliveries the restart interrupted, and prunes sessions
  that ended more than a day ago (an hourly timer does too, cleared when the
  server closes).
- **Events** (`deliveries/`): what happens is told one way, by webhooks
  (retried, logged). `events.ts` says each event twice, from the same facts:
  as data for a system, and in words for people. `formats.ts` writes the body:
  the event as JSON (signed), or a message as Slack, Microsoft Teams, Google
  Chat or Discord documents it, recognized by the address. A webhook says
  which events, of which projects and from which severity it wants; when
  nobody says, a channel gets what somebody has something to do about and a
  system everything. Its address is kept encrypted and never returned whole.
- **Store** (`store.ts`): a document store with one contract and two backends:
  SQLite (default, a file on a volume) and PostgreSQL (`DATABASE_URL`). Both run
  the same contract tests (`__tests__/store-contract.test.ts`).

## Dashboard, CLI, MCP, website

- `apps/dashboard`: Next.js. It talks to the server through its own `/api/v1`
  proxy route.
- `apps/cli`: commander. `analyze` runs the engine locally and writes
  `.recurrsive/`. Local commands read those outputs, and server commands ask
  the server through `packages/client`.
- `change` in a pipeline (`apps/cli/src/local/pipeline.ts`): one row for each
  pipeline says how it is recognized, what it knows of the change it checks and
  how it is told. The base is the first parent of the merge a pipeline made
  of the change, read from the commit itself since a checkout of one commit says
  it has none; else where HEAD leaves the commit or the branch the change goes
  to. What the checkout lacks is fetched from its `origin`, as much as that
  takes. What is found goes beside its lines in each maker's own form
  (`packages/presentation/src/annotations.ts`): every finding once before any
  twice, since a pipeline shows only so many, and what fails the gate first.
  A pipeline reads what its programs print for commands, and the code under
  review is somebody else's: in one, everything the command line prints is made
  to command nothing but what it says itself (`commandNoPipeline`, as it starts).
- How the command line reaches a person: a server hands out the one that matches
  it (`apps/server/src/command-line.ts`, `routes/install.ts`). `GET /install.sh`
  and `GET /install.ps1` are the two files of `apps/server/install`, with the
  address they were asked at, the archive's name and its SHA-256 written in;
  `GET /install/<archive>` is the archive. The dashboard passes all three on, so
  the address a person knows is the one they use, and the website sends
  `/install.sh` and `/install.ps1` to its maker's own server. The archive is made
  with the server's image (`node scripts/packages.mjs bundle`): the command line,
  the server and the dashboard with every package they need at the lockfile's
  versions, only what Node.js runs of each, and the builds of the four native
  modules for every system. Links are laid out as folders, since Windows unpacks
  none for a person who is not its administrator. An
  installer puts nothing in place before the archive's sum is checked and its
  native modules were loaded once on that computer.
- One person's own copy (`apps/cli/src/local/own-server.ts`, `commands/open.ts`):
  `open` starts the server and the dashboard as they are hosted, on `127.0.0.1`,
  with settings of its own (none of the shell's that are another program's: a
  `DATABASE_URL` above all), secrets made once under `~/.recurrsive/open`, and
  `RECURRSIVE_PERSONAL=1`. They end with the command; where its terminal was
  killed, the next `open` ends them first. Where the person is signed in to a
  server that has this repository's project, `open` goes there and starts nothing.
- What `RECURRSIVE_PERSONAL` changes in the server (`apps/server/src/personal.ts`):
  it may analyze any folder its person can read, and a folder's results are read
  and written in the folder, by the one module the command line uses
  (`engine/src/project-folder.ts`). The store holds a working copy of them. A
  stamp of two files tells when the folder holds something else; it is asked
  before anything is read or decided, and the folder is watched for the pages
  that are open. A run settles with the decisions made while it ran on either
  side. The dashboard leaves out what is for several people or for a hosted
  server (`lib/personal.tsx`).
- How its person gets in with no password: `node dist/bin.js let-in`, run with
  the server's settings, writes a link of the kind an invitation is, good for one
  browser and five minutes (`middleware/links.ts`). It is refused on a server that
  is not personal. Whoever can run it can read the store already.
- `apps/mcp`: MCP over stdio, also started by the command line's `mcp`. Local tools run the same engine in the
  MCP process and read its graph; the server's tools, resources and prompts
  are those of `packages/tools`. They are tested against the real server
  started in the test process.
- `POST /mcp` on the server (`apps/server/src/routes/mcp.ts`): the same tools,
  resources and prompts at an address. Each exchange is one request, by the
  protocol's 2026-07-28 version; a client of an earlier one is served by the
  same code. The MCP server of an exchange is made for it, with what the role
  of whoever the key is of may use, and asks this server's own routes as them
  (`as-person.ts`, as the assistant does): authentication, limits and the
  audit trail are those of the API. Nothing is kept between two exchanges.
- How an agent is let in (`apps/server/src/agents`, `routes/agents.ts`):
  OAuth 2.1, with this server as the one that gives and the one that takes. Who
  asks is read from its description at an https address, or from an id that is
  what it registered, signed, so that asking leaves nothing here. Its person
  answers on the dashboard's `/connect`. A code is spent once, by the program
  that can show what its challenge was made of; the pass it gets lasts an hour
  and is traded for the next, and a traded one that comes back later ends the
  agent. A pass opens what was asked for: `/mcp` alone (the requests the server
  makes of itself carry a mark that nothing outside has, `within.ts`), or the
  whole API, for a program that is answered on the person's own computer: the
  command line (`apps/cli/src/sign-in.ts`). What is given is given
  for an address that is known to be this server's (`isOwnAddress`), whatever a
  request says of itself. The dashboard passes `/mcp`, `/oauth/*` and the two
  documents under `/.well-known` on, never with the browser's session.
- `packages/client`: how a program on a person's computer asks a server, for
  the command line and `apps/mcp` alike: which server and as whom (the
  environment, else what `recurrsive login` kept in `~/.recurrsive/config`,
  traded for the next before it ends), about which project (the one named, else
  the one whose repository the program runs in: by its remotes, or by having the
  commit the project was last analyzed at), and what comes back (the
  envelope, a refusal with its code, no answer in time). What carries a request
  is a `Connection`, so the server's own routes are asked by the same code. The
  program beside an agent offers what reads and decides with a person's
  sign-in; the tools of the admin role take a key given to it.
- `packages/tools`: what can be asked of a server, as tools: each with its
  arguments (one it does not take is refused by name), whether it reads,
  writes or removes, and the role it needs. A tool asks whatever connection
  the work it is part of runs through (`connection.ts`), and is refused where
  there is none: a server never asks as the machine it runs on. An
  unreachable server, 401, 403 or `NO_ANALYSIS` becomes a message saying what
  whoever asks can do. A tool about a project takes `project`.
  `@recurrsive/tools/mcp` puts them on an MCP server, for both of the above,
  with a page of every project as a resource template
  (`recurrsive://projects/{project}/summary`) and the three prompts.
- `apps/website`: the public site and docs.

## Deployment

`docker/Dockerfile` builds the server with `pnpm deploy` onto `node:22-alpine`,
running as a non-root user. `compose.yaml` runs PostgreSQL for server state,
the server and the dashboard (and the website, as a profile), with the settings
of `.env`; CI runs it as docs/DEPLOYMENT.md says to (`scripts/self-host.mjs`). `easypanel.json` is the
EasyPanel template. See [DEPLOYMENT.md](DEPLOYMENT.md).

`docker/Dockerfile.package` builds the two things people install, the CLI and
the MCP server, for a repository mounted at `/repo`. The container runs as
whoever owns that repository (`--user`), so its home can be written by any
user and git is told that a repository another user owns is safe to read:
the only one there is the one that was mounted. A small init is the first
process, because a container's first process ignores Ctrl-C unless it handles
it. `scripts/images.mjs` holds the rule the images keep, and compares them with
the checkout's builds by the same code as the npm packages
(`scripts/lib/answers.mjs`). See [RELEASING.md](RELEASING.md).

`scripts/installed.mjs` holds the line people install the command line with to
the same comparison, on Linux (Alpine too), macOS and Windows, x64 and ARM: run
by a shell or by PowerShell, with the Node.js that is there and with none.

## Tests

`pnpm turbo run build typecheck lint test` runs everything, half the cores'
worth of packages at a time (`concurrency` in `turbo.json`, so every way of
starting it runs the same); CI runs it with a PostgreSQL service. The tests exercise real behavior: the engine on a fixture
application, the server end to end (analyze, decide, fix, re-analyze, outcome
validated), graph queries on SQLite, the store on both backends, SARIF against
the OASIS schema, and webhooks with only the network boundary replaced.
