/**
 * What a name of a Go file is, where it is written: the language's blocks,
 * read as it reads them (a parameter, a variable of the innermost block that
 * declares it before, a name of the file's top level), and the type of an
 * expression as far as the file says it. Go writes its types down, so most
 * of what a call is made on is known without leaving the file; what another
 * file of the package declares is said by its name, for whoever joins the
 * files to look up.
 */

import { addUnder } from '@recurrsive/core';
import { argumentsOf, calleeOf, functionAround, isFunction, itemType, lastName, listedIn, literalElement, operandOf, parametersOf, pointedAt, receiverOf, resultsOf, typeName, unwrapped } from './go-syntax.js';
import type { SyntaxNode } from './syntax-tree.js';

/** Where a name is given what it is. */
export interface Given {
  /** The name, where it is declared. */
  name: SyntaxNode;
  /** The type it is declared with. */
  type?: SyntaxNode | undefined;
  /** What it is given, and which of the values that gives when it gives several. */
  value?: SyntaxNode | undefined;
  at: number;
  /** It is an item of what is gone through (`for _, item := range items`), or its place in it. */
  of?: 'item' | 'key';
  /** It is a parameter of this function, at this place; the value a method is called on is at none. */
  parameter?: { fn: SyntaxNode; at: number | undefined };
}

/** A variable, by all that its block declares it as; one of the file's top level, or of another file, by its name. */
export type Variable = readonly Given[] | string;

/** What a package gives when one of its functions is called, by the package's path and the function: what the files of a project cannot say. */
const MAKES: ReadonlyMap<string, string> = new Map([
  ['net/http.NewServeMux', 'net/http.ServeMux'], ['net/http.NewRequest', 'net/http.Request'], ['net/http.NewRequestWithContext', 'net/http.Request'],
  ['github.com/gin-gonic/gin.Default', 'github.com/gin-gonic/gin.Engine'], ['github.com/gin-gonic/gin.New', 'github.com/gin-gonic/gin.Engine'],
  ['github.com/labstack/echo.New', 'github.com/labstack/echo.Echo'],
  ['github.com/go-chi/chi.NewRouter', 'github.com/go-chi/chi.Mux'], ['github.com/go-chi/chi.NewMux', 'github.com/go-chi/chi.Mux'],
  ['github.com/gofiber/fiber.New', 'github.com/gofiber/fiber.App'],
  ['github.com/gorilla/mux.NewRouter', 'github.com/gorilla/mux.Router'],
  ['github.com/julienschmidt/httprouter.New', 'github.com/julienschmidt/httprouter.Router'],
  ['database/sql.Open', 'database/sql.DB'], ['database/sql.OpenDB', 'database/sql.DB'],
]);

/** A type that is a router's: one that says so by its name, whichever package it is of, and those of the packages that call theirs otherwise. */
export const ROUTER_TYPE = /(Router|RouterGroup|RouteGroup|IRoutes|Mux|Bundle)$|^github\.com\/(gin-gonic\/gin\.Engine|labstack\/echo\.(Echo|Group)|gofiber\/fiber\.(App|Group))$/;
/** What a router is asked for another of its kind by. */
const GIVES_A_ROUTER = /^(Group|With|Route|Use|Mount|Subrouter)$/;

/** A major version at the end of a module's path (`/v5`), which is not in its packages' names. */
const MAJOR = /\/v\d+(?=\/|$)/;
/** An object kept under another name is followed through this many. */
const MOST_NAMES = 6;
/** How many of the places that give a name a value are asked about, before a use and after it. */
const MOST_GIVEN = 100;
/** The most values one name is followed to: more is a file made to have them. */
const MOST_VALUES = 20;

/** A package's path without its major version: the same package, whichever is used. */
export const withoutMajor = (path: string): string => path.replace(MAJOR, '');

/**
 * The names a file may know a package by when it gives it none: the last
 * part of its path, without a version, and without what a repository's name
 * adds around it (`go-redis`, `yaml.v3`, `resty-go`).
 */
export function namesOfPackage(path: string): string[] {
  const parts = withoutMajor(path).split('/');
  const last = parts[parts.length - 1]!.replace(/\.v\d+$/, '');
  const bare = last.replace(/^go[-_.]/, '').replace(/[-_.]go$/, '');
  return [...new Set([last, bare, bare.replace(/[-_.]/g, ''), bare.split(/[-_.]/).pop()!, last.replace(/[-.]/g, '_')])].filter((name) => /^\w+$/.test(name));
}

/** The node kinds that open a block of their own. */
const BLOCKS: ReadonlySet<string> = new Set([
  'function_declaration', 'method_declaration', 'func_literal', 'block', 'if_statement', 'for_statement', 'expression_switch_statement', 'type_switch_statement', 'select_statement',
  'expression_case', 'default_case', 'type_case', 'communication_case',
]);

export class GoScopes {
  /** Each package the file imports, by the name the file has for it. */
  readonly packages = new Map<string, string>();
  /** What the file's top level declares, by name: a function, a type, a variable, a constant. */
  readonly top = new Map<string, SyntaxNode>();
  /** The methods the file declares, by `Type.name`. */
  readonly methods = new Map<string, SyntaxNode>();
  private readonly blocks = new Map<SyntaxNode, Map<string, Given[]>>();
  /** The nearest block that declares anything, for each: itself, or one around it. */
  private readonly declaring = new Map<SyntaxNode, SyntaxNode | undefined>();
  /** What names are given again after they are declared (`r = r.Subrouter()`): by the list of the block that declares one, or by the name of one of the file's top level. */
  private again: Map<readonly Given[] | string, Given[]> | undefined;
  /** Everything a name of a block is given, in the order it is written, by the list of the block that declares it. */
  private readonly everyValue = new Map<readonly Given[], Given[]>();
  /** The types asked for, by the expression: each is asked by every reader of the file. */
  private readonly types = new Map<SyntaxNode, string | undefined>();

  constructor(private readonly root: SyntaxNode) {
    for (const st of root.namedChildren) {
      if (st.type === 'function_declaration') this.top.set(st.childForFieldName('name')!.text, st);
      else if (st.type === 'method_declaration') this.methods.set(`${receiverOf(st).type ?? ''}.${st.childForFieldName('name')!.text}`, st);
      else for (const spec of specsOf(st)) for (const name of spec.childrenForFieldName('name')) if (name.type !== ',') this.top.set(name.text, spec);
    }
  }

  // ── Names ────────────────────────────────────────────────────────────────

  /** Where a name used here is given what it is, in a function; undefined for one of the file's top level, or of another file. */
  givenTo(use: SyntaxNode): Given | undefined {
    return this.binding(use.text, use)?.given;
  }

  /** The variable a name is where it is used: two of one name in two blocks are two. */
  variable(use: SyntaxNode): Variable {
    return this.binding(use.text, use)?.declared ?? use.text;
  }

  /** The declaration a name means where it is used, with the others its block has of it. */
  private binding(name: string, use: SyntaxNode): { given: Given; declared: readonly Given[] } | undefined {
    for (let at = this.declaringAround(use); at; at = this.declaringAround(at)) {
      const declared = this.declaredIn(at).get(name);
      const given = declared && lastBefore(declared, use);
      if (given) return { given, declared };
    }
    return undefined;
  }

  /** The nearest block around a node that declares anything: most declare nothing, and are passed over once for all who ask. */
  private declaringAround(node: SyntaxNode): SyntaxNode | undefined {
    const passed: SyntaxNode[] = [];
    let at = node.parent;
    for (; at; at = at.parent) {
      if (!BLOCKS.has(at.type)) continue;
      if (this.declaring.has(at)) { at = this.declaring.get(at) ?? null; break; }
      passed.push(at);
      if (this.declaredIn(at).size > 0) break;
    }
    for (const block of passed) this.declaring.set(block, at ?? undefined);
    return at ?? undefined;
  }

  /**
   * What a name may hold where it is used: the value it is given last on the
   * way there, and before it those it may be given besides, in an arm of a
   * condition, a loop, or a function that runs some time (`if c.timeout > 0 {
   * ctx, cancel = context.WithTimeout(…) }`). The type of a name is its
   * declaration's; its value is any of these. Nothing for a name of the
   * file's top level that is never given another value, or of another file.
   */
  heldBy(use: SyntaxNode, name = use.text): Given[] {
    const binding = this.binding(name, use);
    const again = this.givenAgain();
    if (!binding) return again.get(name) ?? [];
    const { declared } = binding;
    let all = this.everyValue.get(declared);
    if (!all) this.everyValue.set(declared, all = [...declared, ...again.get(declared) ?? []].sort((a, b) => a.name.startIndex - b.name.startIndex));
    const next = firstAfter(all, use.startIndex);
    const held: Given[] = [];
    /** Asks one of them, and says whether every way to the use passes it. */
    const passes = (given: Given): boolean => {
      const reaches = reachOf(given, use, declared[0]!);
      if (reaches !== 'never') held.push(reaches === 'around' ? { ...given, value: undefined } : given);
      return reaches === 'always';
    };
    // What is given further on is held here only where a loop comes round, or in a function that runs later
    for (let at = next; at < all.length && at < next + MOST_GIVEN; at++) passes(all[at]!);
    for (let at = next - 1; at >= 0; at--) {
      if (passes(all[at]!)) break;
      // More than anyone follows: it may be anything
      if (next - at > MOST_GIVEN) return [...held, { name: all[at]!.name, at: 0 }];
    }
    return held;
  }

  /** Every assignment to a name the file declares, by its declaration. */
  private givenAgain(): Map<readonly Given[] | string, Given[]> {
    if (this.again) return this.again;
    const again = this.again = new Map<readonly Given[] | string, Given[]>();
    const look = (n: SyntaxNode): void => {
      const written = n.type === 'assignment_statement' ? { left: n.childForFieldName('left'), right: n.childForFieldName('right') }
        // `for _, x = range xs`, `x++`
        : n.type === 'range_clause' && !n.children.some((c) => c.type === ':=') ? { left: n.childForFieldName('left'), right: null }
          : n.type === 'inc_statement' || n.type === 'dec_statement' ? { left: n, right: null } : undefined;
      if (written) {
        // `path += "/v1"` gives what no one expression says
        const values = n.childForFieldName('operator')?.type === '=' ? listedIn(written.right) : [];
        for (const given of paired(listedIn(written.left), values)) {
          if (given.name.type !== 'identifier') continue;
          const key = this.binding(given.name.text, given.name)?.declared ?? (this.top.has(given.name.text) ? given.name.text : undefined);
          if (key !== undefined) addUnder(again, key, given);
        }
      }
      for (const c of n.namedChildren) look(c);
    };
    look(this.root);
    return again;
  }

  /**
   * The expressions a value may come from, through the names it is kept
   * under: undefined among them for one the file does not say (what a
   * function is handed, a name of another file, a value given in a way
   * nobody can read).
   */
  origins(e: SyntaxNode): Array<SyntaxNode | undefined> {
    const found = new Set<SyntaxNode | undefined>();
    // Names given each other's values lead to one value many ways: each is followed once
    const followed = new Set<SyntaxNode>();
    const follow = (at: SyntaxNode): void => {
      if (followed.has(at)) return;
      followed.add(at);
      const x = pointedAt(at);
      if (x.type !== 'identifier') found.add(x);
      else if (followed.size > MOST_VALUES) found.add(undefined);
      else for (const value of this.valuesOf(x)) if (value) follow(value); else found.add(undefined);
    };
    follow(e);
    return [...found];
  }

  /** What a name is given, wherever it may get its value from: undefined for a way nobody can read. */
  private valuesOf(x: SyntaxNode): Array<SyntaxNode | undefined> {
    const top = this.binding(x.text, x) ? undefined : this.valueAtTop(x.text);
    const held = this.heldBy(x);
    const valued = held.filter((g) => g.value || g.parameter || !g.type);
    const from = [...(top ? [top] : []), ...(valued.length > 0 ? valued : held).map((g) => (g.of || g.parameter || g.at !== 0 ? undefined : g.value))];
    return from.length === 0 || from.length > MOST_VALUES ? [undefined] : from;
  }

  /** What each name a block declares is given, in the order it is written. */
  private declaredIn(block: SyntaxNode): Map<string, Given[]> {
    let names = this.blocks.get(block);
    if (names) return names;
    this.blocks.set(block, names = new Map<string, Given[]>());
    for (const given of declarationsOf(block)) if (given.name.text !== '_') addUnder(names, given.name.text, given);
    return names;
  }

  /** What a variable or a constant of the file's top level is given. */
  valueAtTop(name: string): SyntaxNode | undefined {
    const spec = this.top.get(name);
    if (spec?.type !== 'var_spec' && spec?.type !== 'const_spec') return undefined;
    const at = spec.childrenForFieldName('name').filter((n) => n.type !== ',').findIndex((n) => n.text === name);
    return listedIn(spec.childForFieldName('value'))[at];
  }

  /** The package a name used here is, by its path: nothing when a variable has the name there. */
  packageOf(use: SyntaxNode | undefined): string | undefined {
    if (use?.type !== 'identifier' || this.top.has(use.text) || !this.packages.has(use.text)) return undefined;
    return this.givenTo(use) ? undefined : this.packages.get(use.text);
  }

  /** What a call calls when it is a package's own function, with the package's path: `net/http.Get`. */
  packageFunction(callee: SyntaxNode): string | undefined {
    const path = this.packageOf(operandOf(callee));
    return path === undefined ? undefined : `${withoutMajor(path)}.${lastName(callee) ?? ''}`;
  }

  // ── Types ────────────────────────────────────────────────────────────────

  /** A type named in the file, with its package's path in place of the file's name for it: `github.com/go-chi/chi.Router`; one of the package itself as it is. */
  fullType(name: string | undefined): string | undefined {
    const dot = name?.indexOf('.') ?? -1;
    if (name === undefined || dot < 0) return name;
    const path = this.packages.get(name.slice(0, dot));
    return path === undefined ? name : `${withoutMajor(path)}${name.slice(dot)}`;
  }

  /**
   * The type of an expression, with its package's path. What another file
   * says is named, for whoever joins the files: a field of a type declared
   * there (`Server.store`), what a function there gives (`NewStore`,
   * `example.com/shop/store.Open`), and what a method of either gives.
   */
  typeOf(e: SyntaxNode, deep = MOST_NAMES): string | undefined {
    const x = pointedAt(e);
    if (deep < MOST_NAMES) return this.readType(x, deep);
    if (!this.types.has(x)) this.types.set(x, this.readType(x, deep));
    return this.types.get(x);
  }

  private readType(x: SyntaxNode, deep: number): string | undefined {
    if (deep <= 0) return undefined;
    switch (x.type) {
      case 'composite_literal':
        return this.fullType(typeName(x.childForFieldName('type')));
      case 'type_assertion_expression':
      case 'type_conversion_expression':
        return this.fullType(typeName(x.childForFieldName('type')));
      case 'identifier':
        return this.typeOfName(x, deep);
      case 'selector_expression':
        return this.typeOfField(x, deep);
      case 'index_expression': {
        const items = this.writtenType(x.childForFieldName('operand')!, deep - 1);
        return this.fullType(typeName(itemType(items)));
      }
      case 'call_expression':
        return this.typeGiven(x, 0, deep);
      default:
        return undefined;
    }
  }

  private typeOfName(name: SyntaxNode, deep: number): string | undefined {
    const given = this.givenTo(name);
    if (given) return this.typeOfGiven(given, deep);
    const spec = this.top.get(name.text);
    // Declared by another file of the package: said by its name, for whoever joins the files
    if (!spec && !this.packages.has(name.text) && !BUILT_IN.has(name.text)) return name.text;
    if (spec?.type !== 'var_spec') return undefined;
    const declared = spec.childForFieldName('type');
    const value = this.valueAtTop(name.text);
    return declared ? this.fullType(typeName(declared)) : value && this.typeOf(value, deep - 1);
  }

  private typeOfGiven(given: Given, deep: number): string | undefined {
    if (given.type) return this.fullType(typeName(given.type));
    if (!given.value) return undefined;
    if (given.of) return given.of === 'item' ? this.fullType(typeName(itemType(this.writtenType(given.value, deep - 1)))) : undefined;
    const value = unwrapped(given.value);
    return value.type === 'call_expression' ? this.typeGiven(value, given.at, deep) : given.at === 0 ? this.typeOf(value, deep - 1) : undefined;
  }

  /** The type an expression is declared with, as it is written: for what holds others (`[]Order`, `map[string]*Conn`), which no name says. */
  private writtenType(e: SyntaxNode, deep: number): SyntaxNode | undefined {
    const x = pointedAt(e);
    if (deep <= 0) return undefined;
    if (x.type === 'composite_literal') return x.childForFieldName('type') ?? undefined;
    if (x.type === 'identifier') {
      const given = this.givenTo(x);
      if (given) return given.type ?? (given.value && !given.of && given.at === 0 ? this.writtenType(given.value, deep - 1) : undefined);
      return this.top.get(x.text)?.childForFieldName('type') ?? undefined;
    }
    if (x.type === 'selector_expression') return this.fieldType(this.typeOf(operandOf(x)!, deep - 1), lastName(x) ?? '');
    if (x.type !== 'call_expression') return undefined;
    const callee = calleeOf(x);
    if (callee.type === 'identifier' && callee.text === 'make' && !this.givenTo(callee)) return argumentsOf(x)[0];
    const fn = this.functionCalled(callee, deep);
    return fn && resultsOf(fn)[0];
  }

  /** The type of a field a type of this file declares. */
  private fieldType(type: string | undefined, field: string): SyntaxNode | undefined {
    const struct = type === undefined ? undefined : structOf(this.top.get(type));
    return struct && fieldsOf(struct).find((f) => f.name === field)?.type;
  }

  /** The type of another package a type of this file has as its own (`type API struct { chi.Router }`): its methods are the type's. */
  private embedded(type: string): string | undefined {
    const struct = structOf(this.top.get(type));
    return struct && fieldsOf(struct).filter((f) => f.embedded).map((f) => this.fullType(typeName(f.type))).find((t) => t?.includes('/'));
  }

  private typeOfField(e: SyntaxNode, deep: number): string | undefined {
    const operand = operandOf(e)!;
    const of = this.packageFunction(e) === undefined ? this.typeOf(operand, deep - 1) : undefined;
    if (of === undefined) return this.packageFunction(e);
    const declared = this.fieldType(of, lastName(e) ?? '');
    return declared ? this.fullType(typeName(declared)) : `${of}.${lastName(e) ?? ''}`;
  }

  /** A type as the file writes it: with its own name for the package. */
  written(type: string): string {
    const dot = type.indexOf('.', type.lastIndexOf('/') + 1);
    const path = dot < 0 ? undefined : type.slice(0, dot);
    for (const [name, imported] of this.packages) if (withoutMajor(imported) === path) return `${name}${type.slice(dot)}`;
    return type;
  }

  /** The type of one of the values a call gives. */
  private typeGiven(call: SyntaxNode, nth: number, deep: number): string | undefined {
    const callee = calleeOf(call);
    if (callee.type === 'identifier' && !this.givenTo(callee)) {
      if (callee.text === 'new' && nth === 0) return this.fullType(typeName(argumentsOf(call)[0] ?? null));
      // A type written like a function: `Server(x)`
      if (this.top.get(callee.text)?.type === 'type_spec') return callee.text;
    }
    const fn = this.functionCalled(callee, deep);
    if (fn) return this.fullType(typeName(resultsOf(fn)[nth]));
    const named = this.packageFunction(callee);
    if (named !== undefined) return nth === 0 ? MAKES.get(named) ?? named : undefined;
    const operand = operandOf(callee);
    const on = operand && this.typeOf(operand, deep - 1);
    if (on !== undefined) {
      const method = lastName(callee) ?? '';
      const router = ROUTER_TYPE.test(on) ? on : this.embedded(on);
      return nth === 0 ? (GIVES_A_ROUTER.test(method) && router !== undefined && ROUTER_TYPE.test(router) ? router : `${on}.${method}`) : undefined;
    }
    // A function of another file of the package
    return callee.type === 'identifier' && nth === 0 && !this.givenTo(callee) && !BUILT_IN.has(callee.text) ? callee.text : undefined;
  }

  /** The function or the method of this file a call calls. */
  functionCalled(callee: SyntaxNode, deep = MOST_NAMES): SyntaxNode | undefined {
    if (callee.type === 'identifier') {
      const given = this.givenTo(callee);
      const fn = given ? given.value && unwrapped(given.value) : this.top.get(callee.text);
      return fn?.type === 'function_declaration' || fn?.type === 'func_literal' ? fn : undefined;
    }
    const operand = operandOf(callee);
    const on = operand && this.packageOf(operand) === undefined ? this.typeOf(operand, deep - 1) : undefined;
    return on === undefined ? undefined : this.methods.get(`${on}.${lastName(callee) ?? ''}`);
  }
}

/** The first parts of the standard library's paths. */
export const STANDARD: ReadonlySet<string> = new Set(('archive bufio builtin bytes cmp compress container context crypto database debug embed encoding errors expvar flag fmt go hash html image index internal io iter log maps math mime net os path plugin reflect regexp runtime slices sort strconv strings structs sync syscall testing text time unicode unique unsafe weak C').split(' '));

/** The functions the language gives every file. */
export const BUILT_IN: ReadonlySet<string> = new Set([
  'append', 'cap', 'clear', 'close', 'complex', 'copy', 'delete', 'imag', 'len', 'make', 'max', 'min', 'new', 'panic', 'print', 'println', 'real', 'recover',
  'bool', 'byte', 'error', 'float32', 'float64', 'int', 'int8', 'int16', 'int32', 'int64', 'rune', 'string', 'uint', 'uint8', 'uint16', 'uint32', 'uint64', 'uintptr', 'any',
  'complex64', 'complex128', 'comparable', 'true', 'false', 'nil', 'iota', '_',
]);

/** Of what one block declares a name as, the last written before a use of it, and not the one whose value the use is in: `x := f(); x, err := g(x)`. */
function lastBefore(declared: readonly Given[], use: SyntaxNode): Given | undefined {
  const next = firstAfter(declared, use.startIndex);
  const last = declared[next - 1];
  return last && isInside(use, last.value) ? declared[next - 2] : last;
}

/** Of what is written in order, the place of the first after an index into the file. */
function firstAfter(given: readonly Given[], index: number): number {
  let low = 0;
  let high = given.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (given[middle]!.name.startIndex <= index) low = middle + 1;
    else high = middle;
  }
  return low;
}

const isInside = (n: SyntaxNode, around: SyntaxNode | undefined): boolean => around !== undefined && n.startIndex >= around.startIndex && n.endIndex <= around.endIndex;

/** The nearest node around one that opens a block of names. */
function blockAround(n: SyntaxNode): SyntaxNode | undefined {
  let at = n.parent;
  while (at && !BLOCKS.has(at.type)) at = at.parent;
  return at ?? undefined;
}

/** Whether a block's end is never passed: it returns, or stops the program. */
function leaves(block: SyntaxNode | undefined): boolean {
  const last = block && listedIn(block).at(-1);
  if (last?.type === 'return_statement') return true;
  const call = last?.type === 'expression_statement' ? last.namedChildren[0] : undefined;
  return call?.type === 'call_expression' && /^(panic|os\.Exit|log\.(Fatal|Panic)(f|ln)?)$/.test(calleeOf(call).text);
}

/** Whether two places are in arms of one condition of which one runs. */
function inOtherArm(a: SyntaxNode, b: SyntaxNode): boolean {
  for (let at = a; at.parent; at = at.parent) {
    const above = at.parent;
    if (!isInside(b, above)) continue;
    if (above.type === 'if_statement') return above.childForFieldName('consequence') === at && isInside(b, above.childForFieldName('alternative') ?? undefined);
    if (!/_switch_statement$|^select_statement$/.test(above.type) || !/_case$/.test(at.type) || isInside(b, at)) return false;
    let arm = b;
    while (arm.parent && arm.parent !== above) arm = arm.parent;
    return /_case$/.test(arm.type);
  }
  return false;
}

/**
 * Whether what a name is given somewhere is what it holds where it is used:
 * `always` when every way there passes it, `perhaps`, `never`, or `around`
 * when a loop makes it of what it was before.
 */
function reachOf(given: Given, use: SyntaxNode, first: Given): 'always' | 'perhaps' | 'never' | 'around' {
  const at = given.name;
  const loop = loopAround(at, use);
  const again = loop !== undefined && !isInside(first.name, loop);
  // `r = r.Subrouter()`: what is on the right is what it was before, but where a loop comes round
  if (isInside(use, given.value)) return again ? 'around' : 'never';
  if (at.startIndex > use.startIndex) return again || functionAround(at) !== functionAround(use) ? 'perhaps' : 'never';
  const block = blockAround(at);
  if (block && isInside(use, block) && at.parent?.parent?.type !== 'for_clause') return 'always';
  return inOtherArm(at, use) || (block !== undefined && functionAround(at) === functionAround(use) && leaves(block)) ? 'never' : 'perhaps';
}

/** The nearest loop that holds two places of one function. */
function loopAround(a: SyntaxNode, b: SyntaxNode): SyntaxNode | undefined {
  for (let at = a.parent; at && !isFunction(at); at = at.parent) if (at.type === 'for_statement' && isInside(b, at)) return at;
  return undefined;
}

/** The names a declaration of variables, constants or types writes down, one node for each line of it. */
export function specsOf(st: SyntaxNode): SyntaxNode[] {
  if (st.type !== 'var_declaration' && st.type !== 'const_declaration' && st.type !== 'type_declaration') return [];
  return st.namedChildren.flatMap((c) => (c.type === 'var_spec_list' ? c.namedChildren : [c])).filter((c) => /_(spec|alias)$/.test(c.type));
}

/** The struct a type is declared as. */
export const structOf = (spec: SyntaxNode | undefined): SyntaxNode | undefined => {
  const type = spec?.type === 'type_spec' ? spec.childForFieldName('type') : undefined;
  return type?.type === 'struct_type' ? type : undefined;
};

/** A field of a struct. */
export interface GoField { name: string; type: SyntaxNode; tag?: SyntaxNode; embedded: boolean; at: SyntaxNode }

/** The fields of a struct: each name with its type and its tag. One that is embedded has its type's own name. */
export function fieldsOf(struct: SyntaxNode): GoField[] {
  return listedIn(struct.namedChildren[0]).flatMap((f): GoField[] => {
    const type = f.childForFieldName('type');
    if (f.type !== 'field_declaration' || !type) return [];
    const tag = f.childForFieldName('tag');
    const names = f.childrenForFieldName('name');
    const rest = { type, ...(tag ? { tag } : {}), at: f };
    return names.length > 0 ? names.map((name) => ({ name: name.text, ...rest, embedded: false }))
      : [{ name: typeName(type)?.split('.').pop() ?? '', ...rest, embedded: true }];
  });
}

/** What a list of names is given: one value each, or one call that gives them all. */
function paired(names: readonly SyntaxNode[], values: readonly SyntaxNode[], type?: SyntaxNode | null): Given[] {
  return names.map((name, i) => ({ name, ...(type ? { type } : {}), value: values.length === names.length ? values[i] : values[0], at: values.length === names.length ? 0 : i }));
}

/** What a block declares itself, in the order it is written. */
function declarationsOf(block: SyntaxNode): Given[] {
  if (block.childForFieldName('parameters')) {
    const receiver = listedIn(block.childForFieldName('receiver'))[0];
    const self = receiver?.childForFieldName('name');
    const results = block.childForFieldName('result');
    return [
      ...(self ? [{ name: self, type: receiver!.childForFieldName('type') ?? undefined, at: 0, parameter: { fn: block, at: undefined } }] : []),
      ...parametersOf(block).flatMap((p, at) => (p.name ? [{ name: p.name, type: p.type, at: 0, parameter: { fn: block, at } }] : [])),
      ...(results?.type === 'parameter_list' ? listedIn(results).flatMap((r) => r.childrenForFieldName('name').map((name) => ({ name, type: r.childForFieldName('type') ?? undefined, at: 0 }))) : []),
    ];
  }
  if (block.type === 'for_statement') {
    const range = block.namedChildren.find((c) => c.type === 'range_clause');
    const over = range?.childForFieldName('right') ?? undefined;
    // `for _, x = range xs` gives a value to names declared before it
    if (range) return !range.children.some((c) => c.type === ':=') ? [] : listedIn(range.childForFieldName('left')).map((name, i) => ({ name, value: over, at: 0, of: i === 0 ? 'key' : 'item' }));
    const starts = block.namedChildren.find((c) => c.type === 'for_clause')?.childForFieldName('initializer');
    return starts ? declaredBy(starts) : [];
  }
  const alias = block.type === 'type_switch_statement' ? listedIn(block.childForFieldName('alias')).map((name) => ({ name, at: 0 })) : [];
  const initializer = block.childForFieldName('initializer');
  const received = block.childForFieldName('communication');
  return [...alias, ...(initializer ? declaredBy(initializer) : []), ...(received?.type === 'receive_statement' ? paired(listedIn(received.childForFieldName('left')), listedIn(received.childForFieldName('right'))) : []), ...block.namedChildren.flatMap(declaredBy)];
}

/** What a statement declares. */
function declaredBy(st: SyntaxNode): Given[] {
  if (st.type === 'short_var_declaration') return paired(listedIn(st.childForFieldName('left')), listedIn(st.childForFieldName('right')).map(literalElement));
  return specsOf(st).flatMap((spec) => paired(spec.childrenForFieldName('name').filter((n) => n.type !== ','), listedIn(spec.childForFieldName('value')), spec.childForFieldName('type')));
}
