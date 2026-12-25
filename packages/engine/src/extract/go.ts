/**
 * Go fact extraction on the tree-sitter syntax tree.
 *
 * A Go package is a directory: its files see one another's names without an
 * import, and an import names the directory. So a file says here what it
 * declares and which names it uses that it does not declare, and
 * ./go-packages.ts joins the files once every one is read.
 */

import { appendAll, isComplexFunction, stableId } from '@recurrsive/core';
import type { CallFact, CarriedValue, DangerousCallFact, FactLocation, SymbolFact } from '@recurrsive/core';
import { toRequests } from './go-answers.js';
import { goComplexity } from './go-complexity.js';
import { noFacts, type FileFacts } from './file-facts.js';
import { ENV_NAME, envHanded, envOfFlag, envOfTags, envReadBy, envSetBy, readsNamed } from './go-env.js';
import { GRAPHQL_FIELD, REMOTE_CALL, type GoFileFact } from './go-packages.js';
import { GoCarried } from './go-carried.js';
import { queryRun } from './go-database.js';
import { isPlainParameter } from './go-input.js';
import { GoNames } from './go-names.js';
import { GoRequests } from './go-http.js';
import { GoRoutes } from './go-routes.js';
import { GoSql, programStarted } from './go-sinks.js';
import { GoCertificates, VERIFIES_NOTHING } from './go-tls.js';
import { BUILT_IN, fieldsOf, GoScopes, namesOfPackage, specsOf, STANDARD, structOf } from './go-scopes.js';
import { argumentsOf, calleeOf, ERROR_NAME, functionAround, isFunction, lastName, listedIn, literalElement, operandOf, parametersOf, resultsOf, stringValue, typeName, unwrapped } from './go-syntax.js';
import { distinctValues } from './carried-values.js';
import { assignsSecret, redact, scanSecrets } from './secrets.js';
import { holdsSql, runsAsSql } from './sql-text.js';
import type { SyntaxNode } from './syntax-tree.js';
import { treeOf } from './tree-parser.js';
import { UrlGuards } from './url-guard.js';
import { moduleOfGo, writtenGo, type WrittenCode } from './written.js';

/** A function handed the name of a variable takes few arguments. */
const MOST_ASKED = 6;

/** What of the code a finding quotes. */
const SNIPPET = 160;

/** What code gives a variable of the environment a value by. */
const MAY_SET: ReadonlySet<string> = new Set(['interpreted_string_literal', 'binary_expression', 'assignment_statement', 'call_expression']);

const isExported = (name: string): boolean => /^\p{Lu}/u.test(name);

class GoFile {
  readonly out: FileFacts = noFacts();
  private readonly scopes: GoScopes;
  /** What each function's code is, told by the file it is in. */
  private readonly written: WrittenCode;
  private readonly names: GoNames;
  private readonly routes: GoRoutes;
  private readonly requests: GoRequests;
  private readonly certificates: GoCertificates;
  private readonly carried: GoCarried;
  private readonly sql: GoSql;
  private readonly urlGuards: UrlGuards;
  /** What the file takes of each package, by the name it has for it. */
  private readonly taken = new Map<string, Set<string>>();
  private readonly uses = new Set<string>();
  private readonly seen = new Set<string>();
  private readonly itself: GoFileFact;

  constructor(private readonly path: string, private readonly content: string, private readonly root: SyntaxNode, private readonly followed: boolean) {
    this.scopes = new GoScopes(root);
    this.written = moduleOfGo(root);
    this.names = new GoNames(path, this.scopes);
    const loc = (n: SyntaxNode): FactLocation => this.loc(n);
    this.routes = new GoRoutes({ path, names: this.names, loc, out: this.out });
    this.requests = new GoRequests(root, this.scopes);
    this.certificates = new GoCertificates(this.scopes);
    this.carried = new GoCarried(this.scopes, this.names);
    this.sql = new GoSql(this.carried, this.scopes);
    this.urlGuards = new UrlGuards(content, () => ({ text: codeOf(root, content), from: 0 }));
    this.itself = { file: path, package: root.namedChildren.find((c) => c.type === 'package_clause')?.namedChildren[0]?.text ?? '', declares: [], uses: [], readsEnv: [], asksEnv: [], constants: {}, sharedClient: [], serves: [] };
  }

  read(): FileFacts {
    const { root, out, itself } = this;
    const specs = root.namedChildren.filter((c) => c.type === 'import_declaration').flatMap((c) => c.namedChildren.flatMap((s) => (s.type === 'import_spec_list' ? listedIn(s) : [s]))).filter((s) => s.type === 'import_spec');
    this.bindPackages(specs);
    this.declarations();
    this.routes.declared(root);
    for (const c of root.namedChildren) if (c.type !== 'import_declaration' && c.type !== 'package_clause') this.visit(c);
    for (const spec of specs) this.importOf(spec);
    appendAll(out.envVars, envOfTags(root, this.scopes, (n) => this.loc(n)));
    appendAll(out.secrets, scanSecrets(this.path, this.content));
    itself.uses = [...this.uses];
    out.goFiles.push(itself);
    return out;
  }

  private loc(n: SyntaxNode): FactLocation {
    return { file: this.path, line: n.startPosition.row + 1, column: n.startPosition.column + 1, endLine: n.endPosition.row + 1 };
  }

  // ── Packages ─────────────────────────────────────────────────────────────

  /** The name the file has for each package it imports: the one it gives it, or the package's own, which its path only suggests. */
  private bindPackages(specs: readonly SyntaxNode[]): void {
    const unnamed = specs.filter((s) => !s.childForFieldName('name'));
    for (const spec of specs) {
      const name = spec.childForFieldName('name')?.text;
      if (name !== undefined && name !== '_' && name !== '.') this.scopes.packages.set(name, stringValue(spec.childForFieldName('path'))!);
    }
    if (unnamed.length === 0) return;
    // Of the names a path suggests, the one the file writes something after
    const written = new Set([...this.content.matchAll(/\b(\w+)\s*\./g)].map((m) => m[1]!));
    for (const spec of unnamed) {
      const path = stringValue(spec.childForFieldName('path'))!;
      const names = namesOfPackage(path).filter((n) => !this.scopes.packages.has(n));
      const name = names.find((n) => written.has(n)) ?? names[0];
      if (name !== undefined) this.scopes.packages.set(name, path);
    }
  }

  /** An import, with what the file takes of the package. What it names is known when the project's modules are (./go-packages.ts). */
  private importOf(spec: SyntaxNode): void {
    const path = stringValue(spec.childForFieldName('path'))!;
    const given = spec.childForFieldName('name')?.text;
    const local = given === '_' || given === '.' ? undefined : given ?? [...this.scopes.packages].find(([, p]) => p === path)?.[0];
    this.out.imports.push({
      file: this.path, specifier: path,
      // A path whose first part has no dot is the standard library's, or a module's of this repository
      ...(/^[^/]*\./.test(path) ? { kind: 'package' as const, packageName: path } : { kind: 'builtin' as const }),
      typeOnly: false, dynamic: false, names: given === '.' ? ['*'] : [...this.taken.get(local ?? '') ?? []].sort(),
      ...(local !== undefined ? { bindings: { [local]: '*' } } : {}), loc: this.loc(spec),
    });
  }

  // ── Declarations ─────────────────────────────────────────────────────────

  private declarations(): void {
    const { itself, scopes } = this;
    itself.declares = [...scopes.top.keys(), ...scopes.methods.keys()].filter((name) => name !== '_' && name !== 'init');
    for (const [name, fn] of [...scopes.top, ...scopes.methods]) {
      if (!isFunction(fn)) continue;
      for (const reads of readsNamed(fn, scopes, (callee) => this.names.named(callee))) itself.readsEnv.push({ name, ...reads });
    }
    for (const st of this.root.namedChildren) for (const spec of specsOf(st)) this.declaredAtTop(spec);
  }

  /** A type, with what the call graph asks of one; and a variable that holds an object, wherever the package uses it. */
  private declaredAtTop(spec: SyntaxNode): void {
    const name = spec.childForFieldName('name')!;
    if (spec.type === 'var_spec') {
      for (const n of spec.childrenForFieldName('name')) {
        const type = n.type === ',' ? undefined : this.scopes.typeOf(n);
        if (type !== undefined) this.out.objects.push({ name: n.text, of: this.scopes.written(type), loc: this.loc(spec) });
      }
    }
    if (spec.type === 'const_spec') {
      for (const n of spec.childrenForFieldName('name')) {
        const text = n.type === ',' ? undefined : stringValue(this.scopes.valueAtTop(n.text));
        if (text !== undefined && ENV_NAME.test(text)) this.itself.constants[n.text] = text;
      }
    }
    if (!/^type_(spec|alias)$/.test(spec.type)) return;
    const struct = structOf(spec);
    const l = this.loc(spec);
    const fields = struct ? fieldsOf(struct) : [];
    const typed = fields.flatMap((f): NonNullable<SymbolFact['fields']> => {
      const type = typeName(f.type);
      if (f.name === '') return [];
      if (isPlainParameter(f.type, this.scopes)) return [{ name: f.name, plain: true as const, ...(type === undefined || BUILT_IN.has(type) ? {} : { type }) }];
      return type === undefined || BUILT_IN.has(type) ? [] : [{ name: f.name, type }];
    });
    const embedded = fields.filter((f) => f.embedded).flatMap((f) => typeName(f.type) ?? []);
    // What a protocol generates for the methods a service has not: `pb.UnimplementedItemsServer`
    if (embedded.some((of) => /(^|\.)Unimplemented\w+(Server|Handler)$/.test(of))) this.itself.serves.push({ type: name.text, by: REMOTE_CALL, loc: this.loc(spec) });
    // What gqlgen writes for whoever answers a schema's fields
    if (struct && /^(query|mutation)Resolver$/.test(name.text)) this.itself.serves.push({ type: name.text, by: GRAPHQL_FIELD, loc: this.loc(spec) });
    const type = spec.childForFieldName('type');
    const asks = type?.type === 'interface_type' ? type.namedChildren.flatMap((m) => (m.type === 'method_elem' ? [m.childForFieldName('name')!.text] : [])) : [];
    this.out.symbols.push({
      id: stableId('symbol', this.path, name.text), kind: struct ? 'class' : type?.type === 'interface_type' ? 'interface' : 'type',
      name: name.text, qualifiedName: `${this.path}#${name.text}`, loc: l, exported: isExported(name.text), async: false,
      lineCount: (l.endLine ?? l.line) - l.line + 1, complexity: 0, parameterCount: 0,
      ...(typed.length > 0 ? { fields: typed } : {}), ...(embedded.length > 0 ? { extends: embedded } : {}), ...(asks.length > 0 ? { asksFor: asks } : {}),
    });
  }

  /** A function: a symbol when it has a name, or is complex enough to be one's work to change. */
  private functionSymbol(fn: SyntaxNode): SymbolFact | undefined {
    const l = this.loc(fn);
    const complexity = goComplexity(fn);
    const lineCount = (l.endLine ?? l.line) - l.line + 1;
    const q = this.names.ofFunction(fn);
    const last = q.slice(q.lastIndexOf('.') + 1);
    const isNamed = !last.startsWith('<');
    if (!isNamed && !isComplexFunction({ kind: 'function', complexity, lineCount })) return undefined;
    const gives = resultsOf(fn).map(typeName)[0];
    const answers = toRequests(fn, this.scopes);
    const symbol: SymbolFact = {
      id: stableId('symbol', this.path, q), kind: fn.type === 'method_declaration' ? 'method' : 'function',
      name: isNamed ? last : `function at line ${l.line}`, qualifiedName: `${this.path}#${q}`, loc: l,
      exported: fn.type !== 'func_literal' && isExported(last), async: false, lineCount, complexity, parameterCount: parametersOf(fn).length,
      ...writtenGo(fn, last, this.written),
      ...(gives !== undefined && !BUILT_IN.has(gives) && fn.type !== 'func_literal' ? { returns: gives } : {}),
      ...(answers ? { answers } : {}),
    };
    this.out.symbols.push(symbol);
    return symbol;
  }

  /** What the walk through a function's body told of it: what it gives back of what it is handed, and whether it checks where an address goes. */
  private learned(fn: SyntaxNode, symbol: SymbolFact): void {
    Object.assign(symbol, this.carried.factsOf(fn));
    const parameters = parametersOf(fn).map(({ name, type, variadic }) => {
      const named = typeName(type);
      const plain = isPlainParameter(type, this.scopes);
      return { name: name?.text ?? '', ...(plain ? { plain: true as const } : named === undefined || BUILT_IN.has(named) ? {} : { type: named, ...(variadic ? { list: true as const } : {}) }) };
    });
    // What an object of a type holds is asked of the type; a text is a text
    if (parameters.some((p) => 'type' in p)) symbol.parameters = parameters;
    if (this.guards(fn)) symbol.guardsUrl = true;
  }

  /** Whether a function's code shows a check of where an address goes. */
  private guards(fn: SyntaxNode): boolean {
    const body = fn.childForFieldName('body');
    return body !== null && this.urlGuards.within(body.startIndex, body.endIndex);
  }

  /** The same of the function a node stands in, or one that is written in. */
  private guardsAround(n: SyntaxNode): boolean {
    for (let fn = functionAround(n); fn; fn = functionAround(fn)) if (this.guards(fn)) return true;
    return false;
  }

  // ── The walk ─────────────────────────────────────────────────────────────

  private visit(n: SyntaxNode): void {
    let symbol: SymbolFact | undefined;
    if (this.followed) this.carried.enter(n);
    if (MAY_SET.has(n.type)) appendAll(this.itself.asksEnv, envSetBy(n, this.scopes, (x) => this.loc(x)));
    switch (n.type) {
      case 'function_declaration':
      case 'method_declaration':
      case 'func_literal':
        symbol = this.functionSymbol(n);
        if (n.type === 'func_literal') this.within(n);
        break;
      case 'call_expression':
        this.call(n);
        break;
      case 'if_statement':
        this.swallowed(n);
        break;
      case 'return_statement':
        this.routes.returned(n);
        break;
      case 'assignment_statement':
        this.assigned(n);
        break;
      case 'composite_literal':
        this.routes.written(n);
        break;
      case 'short_var_declaration':
      case 'var_spec':
      case 'const_spec':
        this.named(n);
        break;
      case 'keyed_element':
        this.element(n);
        break;
      case 'selector_expression':
        this.selected(n);
        break;
      case 'qualified_type':
        this.take(n.childForFieldName('package')!.text, n.childForFieldName('name')!.text);
        break;
      case 'identifier':
      case 'type_identifier':
        this.used(n);
        break;
      default:
        break;
    }
    for (const c of n.namedChildren) this.visit(c);
    if (!this.followed) return;
    this.carried.leave(n);
    this.sql.leave(n);
    if (symbol) this.learned(n, symbol);
  }

  private take(local: string, name: string): void {
    const taken = this.taken.get(local);
    if (taken) taken.add(name);
    else this.taken.set(local, new Set([name]));
  }

  /** A name the file does not declare is another file's of its package. */
  private used(n: SyntaxNode): void {
    const name = n.text;
    if (this.uses.has(name) || BUILT_IN.has(name) || this.scopes.top.has(name) || this.scopes.packages.has(name)) return;
    // The name of a parameter, a field written in a literal, a label: none is a use of anything
    if (n.type === 'identifier' && (this.scopes.givenTo(n) || /^(parameter_declaration|variadic_parameter_declaration|type_parameter_declaration)$/.test(n.parent?.type ?? '') || isKey(n))) return;
    if (n.type === 'type_identifier' && isTypeParameter(n)) return;
    this.uses.add(name);
  }

  /** What is taken of a package, or a method or a field of a type of this one that another file declares. */
  private selected(n: SyntaxNode): void {
    const operand = operandOf(n)!;
    const name = lastName(n) ?? '';
    if (this.scopes.packageOf(operand) !== undefined) return this.take(operand.text, name);
    const type = this.scopes.typeOf(operand);
    if (type !== undefined && /^\w+$/.test(type) && !this.scopes.methods.has(`${type}.${name}`)) this.uses.add(`${type}.${name}`);
  }

  // ── Calls ────────────────────────────────────────────────────────────────

  private call(n: SyntaxNode): void {
    const callee = calleeOf(n);
    const loc = (x: SyntaxNode): FactLocation => this.loc(x);
    const env = envReadBy(n, callee, this.scopes, loc);
    appendAll(this.out.envVars, env.read);
    appendAll(this.itself.asksEnv, env.asked);
    this.routes.call(n);
    const sent = this.requests.sentBy(n);
    if (sent) {
      const fn = functionAround(n);
      const q = fn && this.names.ofFunction(fn);
      const target = this.routes.text(sent.address);
      const id = stableId('outbound', this.path, n.startIndex);
      const deciding = this.followed ? distinctValues(this.carried.inText(sent.address).filter((v) => v.leads)) : [];
      if (sent.byDefault) this.itself.sharedClient.push(id);
      this.out.outbound.push({
        id, api: 'net/http', ...(target !== undefined ? { target } : {}), timeout: sent.timeout, handled: isAnswerKept(n),
        ...(deciding.some((v) => !v.parameter) ? { targetFromInput: true } : {}), ...(deciding.length > 0 ? { targetCarries: deciding, ...(sent.connects || this.guardsAround(n) ? { targetGuarded: true } : {}) } : {}),
        runsIn: q ?? '<module>', loc: loc(n), ...(q !== undefined ? { enclosingSymbol: q } : {}),
      });
    }
    this.serves(n, callee);
    if (callee.type === 'identifier' && callee.text === 'recover' && !this.scopes.top.has('recover')) this.recovered(n);
    if (env.read.length === 0 && env.asked.length === 0) this.asksForVariable(n, callee);
    if (!this.followed) return;
    this.edges(n, callee);
    this.handsOn(n, callee);
    this.dangerous(n);
  }

  /** What a call hands on of what was read of the request, or of what its function was handed itself. */
  private handsOn(n: SyntaxNode, callee: SyntaxNode): void {
    const fn = functionAround(n);
    const to = fn && this.names.named(callee);
    if (!fn || to === undefined || this.isStandardCall(to)) return;
    const from = this.names.ofFunction(fn);
    argumentsOf(n).forEach((value, at) => {
      // The request itself, handed on, is read by the function it is handed to
      const carries = this.carried.of(value).filter((v) => !v.request || v.through !== undefined);
      if (carries.length === 0) return;
      const key = `${from}\0${to}\0${at}\0${JSON.stringify(carries)}`;
      if (this.seen.has(key)) return;
      this.seen.add(key);
      const built = this.sql.builtAs(value, value);
      this.out.handedOn.push({
        from, to, kind: 'call', at, carries: [...carries], ...(built ? { sql: { text: built.text.slice(0, SNIPPET), loc: this.loc(built) } } : {}),
        ...(carries.some((v) => v.leads) && this.guardsAround(n) ? { guarded: true as const } : {}), loc: this.loc(n),
      });
    });
  }

  /** Calls that start a program, or run a query put together from text. */
  private dangerous(n: SyntaxNode): void {
    const fn = functionAround(n);
    if (!fn) return;
    const record = (kind: DangerousCallFact['kind'], values: readonly CarriedValue[], built: SyntaxNode = n): void => {
      const carries = distinctValues(values);
      this.out.dangerous.push({
        kind, dynamic: true, inputDerived: carries.some((v) => !v.parameter), ...(carries.length > 0 ? { carries, runsIn: this.names.ofFunction(fn) } : {}), snippet: built.text.slice(0, SNIPPET), loc: this.loc(built),
      });
    };
    const program = programStarted(n, this.carried, this.scopes);
    if (program && program.values.length > 0) record('child_process_spawn', program.values);
    const query = queryRun(n, this.scopes);
    if (!query || (query.condition && !this.sql.isCondition(query.text))) return;
    const values = this.carried.freeInText(query.text);
    if (values.length === 0) return;
    const built = this.sql.builtAs(query.text, n, query.typed ? () => true : query.database ? runsAsSql : holdsSql)
      ?? (query.typed && values.some((v) => !v.itself && !v.through) ? n : undefined);
    if (built) record('sql_interpolation', values, built);
    // Run as it was handed over: whoever built it is asked
    else if (!query.piece && query.database && values.some((v) => v.itself && !v.through)) record('sql_handed', values);
    else if (query.piece) record('sql_interpolation', values);
  }

  /** `pb.RegisterItemsServer(server, &items{})`, `itemsconnect.NewItemsHandler(&items{})`: the methods of what is handed over answer remote calls. */
  private serves(n: SyntaxNode, callee: SyntaxNode): void {
    const path = this.scopes.packageOf(operandOf(callee));
    const name = lastName(callee) ?? '';
    if (path === undefined) return;
    const args = argumentsOf(n);
    const service = /^Register\w+Server$/.test(name) && args.length > 1 ? args.at(-1) : /connect$/.test(path) && /^New\w+Handler$/.test(name) ? args[0] : undefined;
    const type = service && this.scopes.typeOf(service);
    if (type !== undefined && !BUILT_IN.has(type)) this.itself.serves.push({ type: this.scopes.written(type), by: REMOTE_CALL, loc: this.loc(n) });
  }

  /** A text written like a variable's name, or a constant, handed to a function of the project: `getEnv("PORT", "8080")`. */
  private asksForVariable(n: SyntaxNode, callee: SyntaxNode): void {
    const args = argumentsOf(n);
    const to = args.length > 0 && args.length <= MOST_ASKED ? this.names.named(callee) : undefined;
    if (to === undefined || to.startsWith('.')) return;
    args.forEach((arg, at) => {
      const asked = envHanded(arg, this.scopes);
      if (asked) this.itself.asksEnv.push({ to, at, ...asked, hasDefault: args.length > at + 1, loc: this.loc(arg) });
    });
  }

  /** The edges a call makes: to what it calls, and to the functions it hands over by their names. */
  private edges(n: SyntaxNode, callee: SyntaxNode): void {
    const fn = functionAround(n);
    if (!fn) return; // code at the file's top level runs once, at start
    const from = this.names.ofFunction(fn);
    this.edge(from, this.names.named(callee), isStarted(n) ? 'reference' : 'call', n);
    for (const arg of argumentsOf(n)) {
      const x = unwrapped(arg);
      if (x.type === 'identifier' || x.type === 'selector_expression') this.edge(from, this.names.named(x), 'reference', n);
    }
  }

  private edge(from: string, to: string | undefined, kind: CallFact['kind'], n: SyntaxNode): void {
    if (to === undefined) return;
    // What the standard library is asked leads nowhere in the project
    if (this.isStandardCall(to)) return;
    const key = `${from}\0${to}\0${kind}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.out.calls.push({ from, to, kind, loc: this.loc(n) });
  }

  private isStandardCall(to: string): boolean {
    const path = this.scopes.packages.get(to.split('.', 1)[0]!);
    return path !== undefined && !/^[^/]*\./.test(path) && STANDARD.has(path.split('/', 1)[0]!);
  }

  /** A function written inside another runs when it does, or later. */
  private within(fn: SyntaxNode): void {
    const outer = functionAround(fn);
    if (outer && this.followed) this.edge(this.names.ofFunction(outer), `${this.path}#${this.names.ofFunction(fn)}`, 'reference', fn);
  }

  // ── Errors ───────────────────────────────────────────────────────────────

  /** `if err != nil { }`: a failure found, and nothing done or said, in the block or on the line above it. */
  private swallowed(n: SyntaxNode): void {
    const block = n.childForFieldName('consequence');
    const condition = n.childForFieldName('condition');
    if (!block || !condition || block.namedChildren.length > 0 || !this.asksOfAnError(condition)) return;
    if (/^\s*\/\/|\*\/\s*$/.test(lineAbove(this.content, n))) return;
    this.out.errorHandling.push({ kind: 'empty_catch', loc: this.loc(n), ...this.enclosing(n) });
  }

  /** Whether a condition is that an error is there: `err != nil`, alone or with more. */
  private asksOfAnError(condition: SyntaxNode): boolean {
    const x = unwrapped(condition);
    if (x.type !== 'binary_expression') return false;
    const operator = x.childForFieldName('operator')?.type;
    const left = unwrapped(x.childForFieldName('left')!);
    const right = unwrapped(x.childForFieldName('right')!);
    if (operator === '&&') return this.asksOfAnError(left) || this.asksOfAnError(right);
    if (operator !== '!=' || right.type !== 'nil') return false;
    return isRecover(left) || (left.type === 'identifier' && (ERROR_NAME.test(left.text) || this.scopes.typeOf(left) === 'error' || isRecover(this.scopes.givenTo(left)?.value)));
  }

  /** `defer func() { recover() }()`: a panic stopped, and nothing done or said with it. */
  private recovered(call: SyntaxNode): void {
    const st = call.parent?.type === 'expression_list' ? call.parent.parent : call.parent;
    const dropped = st?.type === 'expression_statement' || (st?.type === 'assignment_statement' && st.childForFieldName('left')?.text === '_');
    const fn = dropped ? functionAround(call) : undefined;
    // One that goes on says what happened in its own way; a comment says why it does not
    if (!fn || !st || fn.childForFieldName('body')?.namedChildren.length !== 1 || lineOf(this.content, st).includes('//')) return;
    this.out.errorHandling.push({ kind: 'empty_catch', loc: this.loc(st), ...this.enclosing(call) });
  }

  private enclosing(n: SyntaxNode): { enclosingSymbol?: string } {
    const fn = functionAround(n);
    return fn ? { enclosingSymbol: this.names.ofFunction(fn) } : {};
  }

  // ── Values ───────────────────────────────────────────────────────────────

  private assigned(n: SyntaxNode): void {
    const targets = listedIn(n.childForFieldName('left'));
    const values = listedIn(n.childForFieldName('right'));
    targets.forEach((target, i) => {
      const value = values[i];
      if (!value) return;
      this.routes.assigned(target, value);
      if (this.requests.setsShared(target)) this.itself.setsSharedClient = true;
      if (lastName(target) === VERIFIES_NOTHING && value.type === 'true') this.unverified(n);
      this.secret(lastName(target), value);
    });
  }

  private named(n: SyntaxNode): void {
    const names = n.type === 'short_var_declaration' ? listedIn(n.childForFieldName('left')) : n.childrenForFieldName('name').filter((c) => c.type !== ',');
    const values = listedIn(n.childForFieldName(n.type === 'short_var_declaration' ? 'right' : 'value'));
    names.forEach((name, i) => { if (values[i]) this.secret(name.text, values[i]!); });
  }

  private element(n: SyntaxNode): void {
    const key = n.childForFieldName('key');
    const value = literalElement(n.childForFieldName('value')!);
    if (key?.text === VERIFIES_NOTHING && value.type === 'true') this.unverified(n);
    this.secret(key?.text.replace(/^"|"$/g, ''), value);
    appendAll(this.out.envVars, envOfFlag(n, this.scopes.packages.values(), (x) => this.loc(x)));
  }

  private unverified(n: SyntaxNode): void {
    if (this.certificates.isChoice(n)) return;
    this.out.dangerous.push({ kind: 'tls_verification_disabled', dynamic: false, inputDerived: false, snippet: n.text.slice(0, 160), loc: this.loc(n) });
  }

  private secret(name: string | undefined, value: SyntaxNode): void {
    const text = stringValue(value);
    if (name !== undefined && text !== undefined && assignsSecret(name, text)) this.out.secrets.push({ kind: 'password_assignment', preview: redact(text), loc: this.loc(value) });
  }
}

/** The code of a file, with its comments and what its strings say left blank, every character at its place. */
function codeOf(root: SyntaxNode, content: string): string {
  const parts: string[] = [];
  let at = 0;
  const blank = (n: SyntaxNode): void => {
    parts.push(content.slice(at, n.startIndex), ' '.repeat(n.endIndex - n.startIndex));
    at = n.endIndex;
  };
  const look = (n: SyntaxNode): void => {
    if (n.type === 'comment' || /_string_literal$/.test(n.type)) return blank(n);
    for (const c of n.namedChildren) look(c);
  };
  look(root);
  parts.push(content.slice(at));
  return parts.join('');
}

const isRecover = (e: SyntaxNode | undefined): boolean => e?.type === 'call_expression' && calleeOf(e).text === 'recover';

/** The line above the one a node starts on. */
function lineAbove(content: string, n: SyntaxNode): string {
  const starts = content.lastIndexOf('\n', n.startIndex - 1);
  return starts <= 0 ? '' : content.slice(content.lastIndexOf('\n', starts - 1) + 1, starts);
}

/** The line a statement ends on, with what is written after it. */
function lineOf(content: string, st: SyntaxNode): string {
  const end = content.indexOf('\n', st.endIndex);
  return content.slice(st.endIndex, end < 0 ? undefined : end);
}

/** Whether a name is what a field is called where a literal gives it a value: `Name` of `User{Name: n}`. */
const isKey = (n: SyntaxNode): boolean => n.parent?.type === 'literal_element' && n.parent.parent?.type === 'keyed_element' && n.parent.parent.childForFieldName('key') === n.parent;

/** Whether a type is one the function or the type it is written in takes: `T` of `func Map[T any](…)`. */
function isTypeParameter(n: SyntaxNode): boolean {
  for (let at = n.parent; at; at = at.parent) {
    const list = at.childForFieldName('type_parameters');
    if (list?.namedChildren.some((p) => p.childrenForFieldName('name').some((name) => name.text === n.text))) return true;
  }
  return false;
}

/** `go work()`: the caller does not wait. */
const isStarted = (call: SyntaxNode): boolean => call.parent?.type === 'go_statement';

/** Whether the error a call gives is kept by the code, not dropped (`resp, _ :=`) or left. */
function isAnswerKept(call: SyntaxNode): boolean {
  const st = call.parent?.type === 'expression_list' ? call.parent.parent : call.parent;
  if (st?.type !== 'short_var_declaration' && st?.type !== 'assignment_statement') return st?.type !== 'expression_statement';
  const names = listedIn(st.childForFieldName('left'));
  return names[names.length - 1]?.text !== '_';
}

/**
 * The facts of a Go file.
 *
 * @param followed - Whether calls are followed from it: the calls it makes are read only then.
 */
export function extractGo(path: string, content: string, followed = true): FileFacts {
  return new GoFile(path, content, treeOf('go', content), followed).read();
}
