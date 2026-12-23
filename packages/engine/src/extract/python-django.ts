/**
 * What one Python file says about a Django project's routes: the lists of
 * URL patterns it builds and the views it defines.
 *
 * Django keeps a route and what answers it apart. A URL configuration lists
 * patterns (`path('articles/<int:pk>/', views.detail)`), often in several
 * lists joined through `include()`; the view is a function or a class in
 * another module, and its methods are said there (a decorator, the methods a
 * class defines, what its base classes answer). The REST framework adds
 * routers: `router.register('users', UserViewSet)` makes the routes of a
 * whole resource from the actions a class has. One file therefore knows half
 * of a route. This reads each half as the file writes it; ./django.ts joins
 * them across files into endpoints.
 */

import type { FactLocation, Presence } from '@recurrsive/core';
import { bodyUse } from './python-input.js';
import { keywordArguments, positional, pythonCodeText, strValue } from './python-syntax.js';
import type { PyNode } from './python-tree.js';

/** A name as a file refers to it: the module its first part was imported from, and the names after. */
export interface PyRef {
  /** The module as the import writes it (`.`, `..api`, `app.views`); absent for a name the file binds itself. */
  from?: string;
  /** `['views', 'index']` of `views.index`; `['ArticleView']`. */
  path: string[];
}

/** What a URL pattern leads to. */
export type UrlTarget =
  /** A function, or a class through `as_view()` (with the actions a viewset is given there: `{'get': 'list'}`). */
  | { kind: 'view'; ref: PyRef; actions?: Record<string, string> }
  /** A viewset registered on a router. */
  | { kind: 'viewset'; ref: PyRef }
  /** Another list of the same file: one written in place, a variable, a router's `urls`. */
  | { kind: 'list'; list: string }
  /** The `urlpatterns` of a module named by a string. */
  | { kind: 'module'; module: string }
  /**
   * A list bound in another file: an imported list, an imported router's
   * `urls`, an imported module, or what a function does to the router it is
   * given as its argument at `argument`.
   */
  | { kind: 'ref'; ref: PyRef; argument?: number }
  /** Something that answers and cannot be read: a lambda, a call that returns a view. */
  | { kind: 'opaque' };

/** One pattern of a list. */
export interface UrlEntry {
  /** The route as a path: `articles/<int:pk>/`; a regular expression's groups written the same way. */
  route: string;
  /** The route is one imported name whose value another file holds. */
  routeRef?: PyRef;
  target: UrlTarget;
  loc: FactLocation;
  /**
   * Which of the lists a module binds to the name the entry is in, when it
   * binds several (`if NEW_NAMES: urlpatterns = […] else: urlpatterns = […]`):
   * one of them is the list when the project runs, so their entries are not
   * each other's neighbors.
   */
  variant?: number;
  /**
   * The arm of the `if` the entry is written in, when it is in one (`if
   * DEBUG: urlpatterns += […] else: urlpatterns += […]`): the entries of
   * another arm are not in the list when these are.
   */
  arm?: string;
  /** A regular expression's route as it is written, which `route` is a reading of. */
  pattern?: string;
}

/** A list of URL patterns a file builds, under the name it binds it to. */
export interface UrlListFact {
  file: string;
  /** `urlpatterns`, `router`; `@412` for a list written in place; `add_urls(0)` for what a function registers on its first parameter. */
  name: string;
  /**
   * The list is a REST framework router; whether its routes end with a
   * slash, and for a router nested in another (drf-nested-routers:
   * `NestedSimpleRouter(router, 'domains', lookup='domain')`) the router it
   * is under, the prefix it hangs from, what the parent's object is called
   * in its routes, and whether it says itself how its routes end (it ends
   * them as its parent does otherwise).
   */
  router?: { trailingSlash: boolean; under?: { parent: string; prefix: string; lookup?: string; saysSlash: boolean } };
  entries: UrlEntry[];
}

/** A handler a view class defines. */
export interface ViewHandler {
  /** `get`, `post`; a viewset's `list`, `create`; or the name of an extra action. */
  name: string;
  loc: FactLocation;
  readsBody: Presence;
  hasValidation: boolean;
  /** An extra action of a viewset (`@action`): on one object or on the collection, its methods, and its path when it sets one. */
  action?: { detail: boolean; methods: string[]; path?: string };
}

/** A function or a class a URL pattern may name. */
export interface ViewFact {
  name: string;
  loc: FactLocation;
  kind: 'function' | 'class';
  /** A function: the methods it is restricted to; absent when it answers every method. */
  methods?: string[];
  /** A function: what it does with the request's body. */
  readsBody?: Presence;
  hasValidation?: boolean;
  /** A class: what it extends, in the order written. */
  bases?: PyRef[];
  /** A class: the handlers it defines itself. */
  handlers?: ViewHandler[];
  /** A class: `http_method_names`, when it sets it. */
  allowed?: string[];
  /** A class: the URL parameter that names one object, when it sets it (`lookup_url_kwarg`, `lookup_field`). */
  lookup?: string;
}

export const HTTP_METHODS: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
/** The actions a router makes routes for. */
export const VIEWSET_ACTIONS: ReadonlySet<string> = new Set(['list', 'create', 'retrieve', 'update', 'partial_update', 'destroy']);

const PATTERN_CALLS: ReadonlySet<string> = new Set(['path', 're_path', 'url']);
const FROM_DJANGO = /^django(\.|$)/;
/** What a module or a name is called when it holds URL patterns. */
const NAMES_URLS = /url|route|pattern/i;
/** What grows a list in place. */
const GROWS: ReadonlySet<string> = new Set(['append', 'extend', 'insert']);
/** Decorators that restrict a view to methods without being given them. */
const RESTRICTS: ReadonlyMap<string, string[]> = new Map([
  ['require_GET', ['GET']], ['require_POST', ['POST']], ['require_safe', ['GET', 'HEAD']],
]);

/** The dotted name an expression is, when it is one: `a`, `a.b.c`. */
function dotted(n: PyNode | null | undefined): string[] | undefined {
  if (!n) return undefined;
  if (n.type === 'identifier') return [n.text];
  if (n.type !== 'attribute') return undefined;
  const object = dotted(n.childForFieldName('object'));
  const attribute = n.childForFieldName('attribute')?.text;
  return object && attribute ? [...object, attribute] : undefined;
}

/** The method names an expression lists: `"GET"`, `["GET", "POST"]`, `("post",)`; undefined when it is anything else. */
function methodsListed(nodes: readonly PyNode[]): string[] | undefined {
  const items = nodes.length === 1 && (nodes[0]!.type === 'list' || nodes[0]!.type === 'tuple' || nodes[0]!.type === 'set') ? nodes[0]!.namedChildren : nodes;
  const methods = items.map((item) => strValue(item)?.toUpperCase());
  return methods.length > 0 && methods.every((m): m is string => m !== undefined && HTTP_METHODS.has(m)) ? methods : undefined;
}

/** Where a regular expression goes on after the quantifier at an index, when there is one (`+`, `*?`, `{2,4}`). */
function pastQuantifier(source: string, at: number): number {
  const quantifier = /^(?:[+*?]|\{\d+(?:,\d*)?\})\??/.exec(source.slice(at));
  return at + (quantifier ? quantifier[0].length : 0);
}

/** One step through a regular expression: the text of a path what stands at an index is, and where the expression goes on. */
interface Step { text: string; next: number }
const MAY_BE_ABSENT = /^[?*]|^\{0/;

/** `\.` is the sign itself; a class (`\d`, `\w`) stands for a parameter's worth of text; an anchor (`\Z`, `\b`) for nothing. */
function escapeAt(source: string, at: number): Step {
  const next = source[at + 1] ?? '';
  if (/[dwsDWS]/.test(next)) return { text: '<_>', next: pastQuantifier(source, at + 2) };
  return { text: /[AZbB]/.test(next) ? '' : next, next: at + 2 };
}

/** A group, to its own closing parenthesis: a parameter, named when the group is (`(?P<name>…)`). */
function groupAt(source: string, at: number): Step {
  let depth = 1;
  let end = at + 1;
  for (; end < source.length && depth > 0; end++) {
    if (source[end] === '\\') end++;
    else if (source[end] === '(') depth++;
    else if (source[end] === ')') depth--;
  }
  const opening = /^\((\?P<(\w+)>|\?:|\?[=!]|\?<[=!])?/.exec(source.slice(at))!;
  const name = opening[2];
  const inner = source.slice(at + opening[0].length, end - 1);
  const next = pastQuantifier(source, end);
  const lookaround = opening[1] !== undefined && name === undefined && opening[1] !== '?:';
  // A group of plain text is that text; one an address may do without (`(?:/)?`, `(/|$)`) is nothing
  const plain = name === undefined && /^[\w/.\-|$]*$/.test(inner);
  const nothing = lookaround || (plain && (MAY_BE_ABSENT.test(source.slice(end, next)) || inner.includes('|')));
  return { text: nothing ? '' : plain ? inner : `<${name ?? '_'}>`, next };
}

/** A class of characters (`[0-9a-f]+`): a parameter's worth of text. */
function classAt(source: string, at: number): Step {
  const end = source.indexOf(']', at + 2);
  return { text: '<_>', next: end === -1 ? source.length : pastQuantifier(source, end + 1) };
}

/** Any other sign is itself, unless it may be absent (`/?`). */
function signAt(source: string, at: number): Step {
  const next = pastQuantifier(source, at + 1);
  return { text: MAY_BE_ABSENT.test(source.slice(at + 1, next)) ? '' : source[at]!, next };
}

const CONSTRUCTS: Readonly<Record<string, (source: string, at: number) => Step>> = {
  '\\': escapeAt,
  '(': groupAt,
  '[': classAt,
  '^': (_source, at) => ({ text: '', next: at + 1 }),
  '$': (_source, at) => ({ text: '', next: at + 1 }),
  '.': (source, at) => ({ text: '<_>', next: pastQuantifier(source, at + 1) }),
};

/** A regular expression's route as a path: anchors dropped, a group or a class of characters written as a parameter. */
function regexAsPath(source: string): string {
  let out = '';
  for (let at = 0; at < source.length;) {
    const step = (CONSTRUCTS[source[at]!] ?? signAt)(source, at);
    out += step.text;
    at = step.next;
  }
  return out.replace(/(<_>)+/g, '<_>');
}

/**
 * The arm of the nearest `if` a node is written in, as that statement's
 * place and the arm's number; undefined for a node in none.
 */
function armOf(n: PyNode): string | undefined {
  for (let at = n; at.parent; at = at.parent) {
    const above = at.parent;
    if (above.type !== 'if_statement') continue;
    if (at.type === 'block') return `${above.startIndex}:0`;
    if (at.type === 'elif_clause' || at.type === 'else_clause') return `${above.startIndex}:${above.namedChildren.filter((c) => c.type === 'elif_clause' || c.type === 'else_clause').indexOf(at) + 1}`;
    // the condition itself is in no arm
    return undefined;
  }
  return undefined;
}

/** A function or a class with its decorators, when it has any. */
function definitionOf(n: PyNode): { definition: PyNode; decorators: PyNode[] } | undefined {
  if (n.type === 'function_definition' || n.type === 'class_definition') return { definition: n, decorators: [] };
  if (n.type !== 'decorated_definition') return undefined;
  const definition = n.childForFieldName('definition');
  return definition ? { definition, decorators: n.namedChildren.filter((c) => c.type === 'decorator') } : undefined;
}

/** The names of a function's parameters, in order. */
function parameterNames(fn: PyNode): string[] {
  return (fn.childForFieldName('parameters')?.namedChildren ?? []).flatMap((p) => {
    if (p.type === 'identifier') return [p.text];
    const name = p.childForFieldName('name') ?? p.namedChildren.find((c) => c.type === 'identifier');
    return name && (p.type === 'typed_parameter' || p.type === 'default_parameter' || p.type === 'typed_default_parameter') ? [name.text] : [];
  });
}

/** The statements of a module or a block, with those of the conditions and `try` blocks written at the same level. */
function statementsOf(block: PyNode): PyNode[] {
  return block.namedChildren.flatMap((statement): PyNode[] => {
    if (statement.type === 'if_statement' || statement.type === 'try_statement' || statement.type === 'with_statement') {
      return statement.namedChildren.flatMap((part) => {
        if (part.type === 'block') return statementsOf(part);
        const inner = part.namedChildren.find((c) => c.type === 'block');
        return inner && (part.type === 'elif_clause' || part.type === 'else_clause' || part.type === 'except_clause' || part.type === 'finally_clause') ? statementsOf(inner) : [];
      });
    }
    return [statement];
  });
}

class DjangoFile {
  private readonly imports = new Map<string, PyRef>();
  /** Module-level names bound to a plain string. */
  private readonly strings = new Map<string, string>();
  /** Module-level names and the expression each is bound to first. */
  private readonly bound = new Map<string, PyNode>();
  /** The functions and classes the module defines. */
  private readonly defined = new Set<string>();
  private readonly lists = new Map<string, UrlListFact>();
  /** Where in the file each entry is written. */
  private readonly writtenAt = new Map<UrlEntry, number>();
  readonly views: ViewFact[] = [];

  constructor(private readonly path: string, private readonly root: PyNode) {}

  read(): { urlLists: UrlListFact[]; views: ViewFact[] } {
    this.readImports(this.root);
    const statements = statementsOf(this.root);
    for (const statement of statements) this.bind(statement);
    for (const statement of statements) this.view(statement);
    if (this.mayRoute()) {
      this.routers(statements);
      this.patterns(this.root);
      this.registrations(this.root);
      for (const statement of statements) this.joins(statement);
      this.variants(statements);
    }
    return { urlLists: [...this.lists.values()].filter((list) => list.entries.length > 0 || list.router), views: this.views };
  }

  /** Whether the file can build routes at all: it imports from Django or the REST framework, or registers on something. */
  private mayRoute(): boolean {
    return [...this.imports.values()].some((ref) => /^(django|rest_framework|rest_framework_nested)(\.|$)/.test(ref.from ?? ''))
      || /\.register\(/.test(this.root.text);
  }

  private loc(n: PyNode): FactLocation {
    return { file: this.path, line: n.startPosition.row + 1, column: n.startPosition.column + 1, endLine: n.endPosition.row + 1 };
  }

  private list(name: string): UrlListFact {
    let list = this.lists.get(name);
    if (!list) this.lists.set(name, (list = { file: this.path, name, entries: [] }));
    return list;
  }

  /** An entry takes its place in a list. */
  private enter(list: string, entry: UrlEntry, written: PyNode): void {
    const arm = armOf(written);
    const placed = arm === undefined ? entry : { ...entry, arm };
    this.list(list).entries.push(placed);
    this.writtenAt.set(placed, written.startIndex);
  }

  /**
   * A name bound to a list more than once holds one of them when the project
   * runs: each entry is given the binding it follows, so that a rule which
   * compares the entries of a list compares those of one binding.
   */
  private variants(statements: readonly PyNode[]): void {
    const boundAt = new Map<string, number[]>();
    for (const statement of statements) {
      const assignment = statement.type === 'expression_statement' ? statement.namedChildren[0] : undefined;
      const name = assignment?.type === 'assignment' ? assignment.childForFieldName('left') : undefined;
      if (name?.type !== 'identifier' || !this.lists.has(name.text)) continue;
      const starts = boundAt.get(name.text) ?? [];
      if (starts.length === 0) boundAt.set(name.text, starts);
      starts.push(assignment!.startIndex);
    }
    for (const [name, starts] of boundAt) {
      if (starts.length < 2) continue;
      // Both in the order of the file: each entry's binding is the last one before it
      const entries = [...this.lists.get(name)!.entries].sort((a, b) => (this.writtenAt.get(a) ?? 0) - (this.writtenAt.get(b) ?? 0));
      let variant = 0;
      for (const entry of entries) {
        while (variant < starts.length && starts[variant]! <= (this.writtenAt.get(entry) ?? 0)) variant++;
        if (variant > 0) entry.variant = variant;
      }
    }
  }

  // ── Names ──────────────────────────────────────────────────────────────

  /** Every import of the file, wherever it is written: the local name and what it stands for. */
  private readImports(root: PyNode): void {
    const open: PyNode[] = [root];
    for (let n = open.pop(); n; n = open.pop()) {
      if (n.type === 'import_statement' || n.type === 'import_from_statement') this.readImport(n);
      // In the order they are written: a later import of a name is the one the name holds
      else for (let i = n.namedChildren.length - 1; i >= 0; i--) open.push(n.namedChildren[i]!);
    }
  }

  private readImport(n: PyNode): void {
    if (n.type === 'import_statement') {
      for (const c of n.namedChildren) {
        const aliased = c.type === 'aliased_import';
        const name = aliased ? c.childForFieldName('name')?.text : c.text;
        const alias = aliased ? c.childForFieldName('alias')?.text : undefined;
        if (!name) continue;
        // `import a.b.c` binds `a`; `import a.b.c as x` binds the module itself
        if (alias) this.imports.set(alias, { from: name, path: [] });
        else this.imports.set(name.split('.')[0]!, { from: name.split('.')[0]!, path: [] });
      }
      return;
    }
    if (n.type === 'import_from_statement') {
      const module = n.childForFieldName('module_name')?.text;
      if (!module) return;
      for (const c of n.namedChildren.slice(1)) {
        if (c.type === 'wildcard_import') continue;
        const name = c.type === 'aliased_import' ? c.childForFieldName('name')?.text : c.text;
        const local = c.type === 'aliased_import' ? c.childForFieldName('alias')?.text : c.text;
        if (name && local) this.imports.set(local, { from: module, path: [name] });
      }
    }
  }

  /** What a module-level statement binds: a string, an expression, a definition. */
  private bind(statement: PyNode): void {
    const defined = definitionOf(statement)?.definition.childForFieldName('name')?.text;
    if (defined) this.defined.add(defined);
    const assignment = statement.type === 'expression_statement' ? statement.namedChildren[0] : undefined;
    if (assignment?.type !== 'assignment') return;
    const name = assignment.childForFieldName('left');
    const value = assignment.childForFieldName('right');
    if (name?.type !== 'identifier' || !value || this.bound.has(name.text)) return;
    this.bound.set(name.text, value);
    const text = strValue(value);
    if (text !== undefined) this.strings.set(name.text, text);
  }

  /** The reference an expression is: a name through the file's imports, with the attributes after it. */
  private ref(n: PyNode | null | undefined): PyRef | undefined {
    const names = dotted(n);
    if (!names) return undefined;
    const imported = this.imports.get(names[0]!);
    return imported ? { from: imported.from, path: [...imported.path, ...names.slice(1)] } : { path: names };
  }

  private fromDjango(name: string): boolean {
    return FROM_DJANGO.test(this.imports.get(name)?.from ?? '');
  }

  /** The name of what a call calls, when it is a plain name. */
  private called(call: PyNode): string | undefined {
    const callee = call.childForFieldName('function');
    return callee?.type === 'identifier' ? callee.text : undefined;
  }

  // ── Routes ─────────────────────────────────────────────────────────────

  /**
   * A route as text. What the file knows is written out (a string, a name
   * bound to one); what is only known when the project runs is left out at
   * the start, where it is a prefix a deployment sets, and written as a
   * parameter elsewhere.
   */
  private route(n: PyNode | undefined, regex: boolean): { route: string; routeRef?: PyRef; pattern?: string } {
    if (!n) return { route: '' };
    type Part = { text: string } | { unknown: string };
    const parts = (node: PyNode): Part[] => {
      const plain = strValue(node);
      if (plain !== undefined) return [{ text: plain }];
      if (node.type === 'string') {
        // An f-string: its text, and each value it writes in
        return node.namedChildren.flatMap((c): Part[] => {
          if (c.type === 'string_content') return [{ text: c.text }];
          if (c.type !== 'interpolation') return [];
          const value = c.childForFieldName('expression') ?? c.namedChildren[0];
          return value ? parts(value) : [];
        });
      }
      if (node.type === 'concatenated_string') return node.namedChildren.flatMap(parts);
      if (node.type === 'binary_operator' && node.childForFieldName('operator')?.text === '+') {
        return [...parts(node.childForFieldName('left')!), ...parts(node.childForFieldName('right')!)];
      }
      if (node.type === 'parenthesized_expression' && node.namedChildren.length === 1) return parts(node.namedChildren[0]!);
      if (node.type === 'identifier') {
        const known = this.strings.get(node.text);
        return known !== undefined ? [{ text: known }] : [{ unknown: node.text }];
      }
      if (node.type === 'call') {
        // "…{}…".format(values): the text with each value written in
        const callee = node.childForFieldName('function');
        const template = callee?.type === 'attribute' && callee.childForFieldName('attribute')?.text === 'format' ? strValue(callee.childForFieldName('object')) : undefined;
        if (template !== undefined) {
          const values = positional(node);
          let next = 0;
          return template.split(/(\{[^{}]*\})/).filter((piece) => piece !== '').flatMap((piece): Part[] => {
            if (!/^\{[^{}]*\}$/.test(piece)) return [{ text: piece }];
            const index = /^\{(\d+)/.exec(piece)?.[1];
            const value = values[index !== undefined ? Number(index) : next++];
            return value ? parts(value) : [{ unknown: '_' }];
          });
        }
      }
      return [{ unknown: dotted(node)?.at(-1) ?? '_' }];
    };
    const read = parts(n);
    if (read.length === 1 && 'unknown' in read[0]! && n.type === 'identifier' && this.imports.has(n.text)) {
      return { route: `<${n.text}>`, routeRef: this.ref(n)! };
    }
    let route = '';
    for (const part of read) {
      if ('text' in part) route += regex ? regexAsPath(part.text) : part.text;
      else if (route !== '') route += `<${part.unknown}>`;
    }
    return regex ? { route, pattern: read.map((part) => ('text' in part ? part.text : `<${part.unknown}>`)).join('') } : { route };
  }

  /**
   * What each module-level name leads to, found once. A name bound to what
   * wraps other names is followed as often as there are names: followed
   * afresh from each place it is written, twenty names that each wrap the
   * next one twice took half a minute, and forty would not have ended.
   */
  private readonly leadsTo = new Map<string, UrlTarget | undefined>();

  /** What a pattern's second argument leads to. */
  private target(n: PyNode | undefined): UrlTarget | undefined {
    if (!n) return undefined;
    if (n.type === 'string') {
      // A view named by a string, as old projects wrote them: `'app.views.index'`
      const name = strValue(n)?.split('.') ?? [];
      return name.length >= 2 && name.every((part) => /^\w+$/.test(part)) ? { kind: 'view', ref: { from: name.slice(0, -1).join('.'), path: [name.at(-1)!] } } : undefined;
    }
    if (n.type === 'lambda') return { kind: 'opaque' };
    if (n.type === 'parenthesized_expression' && n.namedChildren.length === 1) return this.target(n.namedChildren[0]);
    if (n.type === 'call') return this.targetOfCall(n);
    const names = dotted(n);
    if (!names) return undefined;
    // `router.urls`, `admin.site.urls`: the routes of what the name before it is
    if (names.length > 1 && names.at(-1) === 'urls') return this.listNamed(n.childForFieldName('object')!);
    if (names.length === 1 && !this.imports.has(names[0]!) && !this.defined.has(names[0]!)) {
      // A name the module binds to a view it wraps (`token_view = ratelimit(…)(TokenView.as_view())`)
      const name = names[0]!;
      if (this.leadsTo.has(name)) return this.leadsTo.get(name);
      // Nothing, while it is being followed: a name that leads back to itself leads nowhere
      this.leadsTo.set(name, undefined);
      const found = this.target(this.bound.get(name));
      this.leadsTo.set(name, found);
      return found;
    }
    return { kind: 'view', ref: this.ref(n)! };
  }

  private targetOfCall(call: PyNode): UrlTarget | undefined {
    const callee = call.childForFieldName('function');
    if (callee?.type === 'identifier' && callee.text === 'include' && (this.fromDjango('include') || !this.imports.has('include'))) return this.included(call);
    if (callee?.type === 'attribute' && callee.childForFieldName('attribute')?.text === 'as_view') {
      const ref = this.ref(callee.childForFieldName('object'));
      if (!ref) return { kind: 'opaque' };
      // A viewset bound by hand: `UserViewSet.as_view({'get': 'list', 'post': 'create'})`
      const mapping = positional(call)[0];
      const actions: Record<string, string> = {};
      if (mapping?.type === 'dictionary') {
        for (const pair of mapping.namedChildren.filter((c) => c.type === 'pair')) {
          const method = strValue(pair.childForFieldName('key'));
          const action = strValue(pair.childForFieldName('value'));
          if (method && action) actions[method.toUpperCase()] = action;
        }
      }
      return { kind: 'view', ref, ...(Object.keys(actions).length > 0 ? { actions } : {}) };
    }
    // A view given to what wraps it: `login_required(views.index)`, `cache_page(60)(views.index)`
    for (const argument of positional(call)) {
      const inner = this.target(argument);
      if (inner && inner.kind !== 'opaque') return inner;
    }
    return { kind: 'opaque' };
  }

  /** What `include(…)` takes in. */
  private included(call: PyNode): UrlTarget | undefined {
    let what = positional(call)[0] ?? keywordArguments(call).get('arg');
    // `include((patterns, 'app_name'), namespace=…)`: the patterns are the first of the pair
    if (what?.type === 'tuple' && what.namedChildren.length >= 1) what = what.namedChildren[0];
    if (!what) return undefined;
    const module = strValue(what);
    if (module !== undefined) return { kind: 'module', module };
    if (what.type === 'list') return { kind: 'list', list: `@${call.startIndex}` };
    return this.listNamed(what);
  }

  /** The list an expression names: one of this file, or one bound in another. */
  private listNamed(n: PyNode): UrlTarget | undefined {
    const names = dotted(n);
    if (!names) {
      // `router.get_urls()`
      const callee = n.type === 'call' ? n.childForFieldName('function') : undefined;
      return callee?.type === 'attribute' && callee.childForFieldName('attribute')?.text === 'get_urls' ? this.listNamed(callee.childForFieldName('object')!) : undefined;
    }
    if (names.at(-1) === 'urls' && names.length > 1) return this.listNamed(n.childForFieldName('object')!);
    if (names.length === 1 && !this.imports.has(names[0]!)) return { kind: 'list', list: names[0]! };
    const ref = this.ref(n)!;
    return ref.from === undefined ? undefined : { kind: 'ref', ref };
  }

  /** The list a pattern is written in, from where it stands in the file. */
  private listOf(pattern: PyNode): string | undefined {
    for (let at = pattern.parent, below: PyNode = pattern; at; below = at, at = at.parent) {
      if (at.type === 'call') {
        const callee = at.childForFieldName('function');
        // In a list written inside `include([...])`
        if (callee?.type === 'identifier' && callee.text === 'include' && below !== callee) return `@${at.startIndex}`;
        // `urlpatterns.append(path(…))`, `urlpatterns.extend([…])`
        if (callee?.type === 'attribute' && GROWS.has(callee.childForFieldName('attribute')?.text ?? '') && below !== callee) {
          const grown = callee.childForFieldName('object');
          return grown?.type === 'identifier' ? this.nameIn(grown.text, at) : undefined;
        }
      }
      if (at.type === 'assignment' || at.type === 'augmented_assignment') {
        const name = at.childForFieldName('left');
        return name?.type === 'identifier' && below !== name ? this.nameIn(name.text, at) : undefined;
      }
      if (at.type === 'function_definition' || at.type === 'class_definition' || at.type === 'lambda' || at.type === 'return_statement') return undefined;
    }
    return undefined;
  }

  /**
   * A list's name where a statement stands: the name itself at module
   * level; inside a function, only a parameter of it, which is the list its
   * caller hands over (`add_urls(0)`).
   */
  private nameIn(name: string, at: PyNode): string | undefined {
    let fn: PyNode | null = at.parent;
    while (fn && fn.type !== 'function_definition' && fn.type !== 'class_definition') fn = fn.parent;
    if (!fn) return name;
    if (fn.type !== 'function_definition' || fn.parent?.type === 'block') return undefined;
    const index = this.parameterIndex(fn).get(name);
    const fnName = fn.childForFieldName('name')?.text;
    return index !== undefined && fnName ? `${fnName}(${index})` : undefined;
  }

  /** Where each parameter of a function stands, listed once for the function. */
  private readonly parametersOf = new Map<PyNode, Map<string, number>>();
  private parameterIndex(fn: PyNode): Map<string, number> {
    let index = this.parametersOf.get(fn);
    if (!index) {
      index = new Map();
      for (const [at, name] of parameterNames(fn).entries()) if (!index.has(name)) index.set(name, at);
      this.parametersOf.set(fn, index);
    }
    return index;
  }

  /** Every `path()`, `re_path()` and `url()` of the file, each in the list it is written in. */
  private patterns(n: PyNode): void {
    if (n.type === 'call') {
      const name = this.called(n);
      if (name && PATTERN_CALLS.has(name) && this.fromDjango(name)) {
        const list = this.listOf(n);
        const args = positional(n);
        const kw = keywordArguments(n);
        const target = this.target(args[1] ?? kw.get('view'));
        if (list && target) this.enter(list, { ...this.route(args[0] ?? kw.get('route') ?? kw.get('regex'), name !== 'path'), target, loc: this.loc(n) }, n);
      }
    }
    for (const c of n.namedChildren) this.patterns(c);
  }

  /** The routers the module makes: `router = DefaultRouter()`. */
  private routers(statements: readonly PyNode[]): void {
    for (const statement of statements) {
      const assignment = statement.type === 'expression_statement' ? statement.namedChildren[0] : undefined;
      const name = assignment?.type === 'assignment' ? assignment.childForFieldName('left') : undefined;
      const made = assignment?.childForFieldName('right');
      if (name?.type !== 'identifier' || made?.type !== 'call' || this.lists.get(name.text)?.router) continue;
      const kind = dotted(made.childForFieldName('function'))?.at(-1) ?? '';
      if (!/Router$/.test(kind)) continue;
      const kw = keywordArguments(made);
      const [parent, prefix] = positional(made);
      const hangsFrom = /^Nested/.test(kind) && parent?.type === 'identifier' ? strValue(prefix ?? kw.get('parent_prefix')) : undefined;
      const lookup = strValue(kw.get('lookup'));
      this.list(name.text).router = {
        trailingSlash: kw.get('trailing_slash')?.text !== 'False',
        ...(hangsFrom !== undefined ? { under: { parent: parent!.text, prefix: hangsFrom, ...(lookup !== undefined ? { lookup } : {}), saysSlash: kw.has('trailing_slash') } } : {}),
      };
    }
  }

  /** Every `x.register(prefix, ViewSet)`: a viewset on the router `x` is, or on the one a function is handed. */
  private registrations(n: PyNode): void {
    const callee = n.type === 'call' ? n.childForFieldName('function') : undefined;
    if (callee?.type === 'attribute' && callee.childForFieldName('attribute')?.text === 'register') {
      const on = callee.childForFieldName('object');
      const args = positional(n);
      const kw = keywordArguments(n);
      const viewset = this.ref(args[1] ?? kw.get('viewset'));
      const list = on?.type === 'identifier' ? this.nameIn(on.text, n) : undefined;
      // On a router this module makes, or a class registered on a parameter: `admin.site.register(Model)` and the like are neither
      const isRouter = list !== undefined && (list.endsWith(')') ? /^[A-Z]/.test(viewset?.path.at(-1) ?? '') : this.lists.get(list)?.router !== undefined);
      if (isRouter && viewset && args.length >= 2) {
        // A router's prefix is written into its routes: it is no pattern of its own
        const { pattern: _prefix, ...route } = this.route(args[0], true);
        this.enter(list, { ...route, target: { kind: 'viewset', ref: viewset }, loc: this.loc(n) }, n);
      }
    }
    for (const c of n.namedChildren) this.registrations(c);
  }

  /**
   * What a module-level statement joins to a list without a pattern of its
   * own: another list added to it (`urlpatterns += api_urls`, `urlpatterns =
   * router.urls`), or a function handed the router to register on
   * (`router = add_user_urls(router)`).
   */
  private joins(statement: PyNode): void {
    const expression = statement.type === 'expression_statement' ? statement.namedChildren[0] : undefined;
    if (!expression) return;
    const add = (list: string, value: PyNode): void => {
      for (const operand of this.operands(value)) {
        const target = this.joined(list, operand);
        if (target && !(target.kind === 'list' && target.list === list)) this.enter(list, { route: '', target, loc: this.loc(operand) }, operand);
      }
    };
    if (expression.type === 'assignment' || expression.type === 'augmented_assignment') {
      const name = expression.childForFieldName('left');
      const value = expression.childForFieldName('right');
      if (name?.type === 'identifier' && value) add(name.text, value);
      return;
    }
    if (expression.type !== 'call') return;
    const callee = expression.childForFieldName('function');
    // `urlpatterns.extend(other)`
    if (callee?.type === 'attribute' && callee.childForFieldName('attribute')?.text === 'extend') {
      const grown = callee.childForFieldName('object');
      const value = positional(expression)[0];
      if (grown?.type === 'identifier' && value) add(grown.text, value);
      return;
    }
    // `add_urls(router)` alone on its line
    for (const [index, argument] of positional(expression).entries()) {
      if (argument.type === 'identifier' && this.lists.get(argument.text)?.router) add(argument.text, expression);
      if (index > 4) break;
    }
  }

  /** The values added together in an expression: `a + b + c`, or the one value it is. */
  private operands(value: PyNode): PyNode[] {
    if (value.type === 'binary_operator' && value.childForFieldName('operator')?.text === '+') {
      return [...this.operands(value.childForFieldName('left')!), ...this.operands(value.childForFieldName('right')!)];
    }
    if (value.type === 'parenthesized_expression' && value.namedChildren.length === 1) return this.operands(value.namedChildren[0]!);
    return [value];
  }

  /** What one value added to a list brings into it. */
  private joined(list: string, value: PyNode): UrlTarget | undefined {
    if (value.type === 'call') {
      const callee = value.childForFieldName('function');
      // A router made from another (one nested in it) is a list of its own: it does not take the other's routes in
      if (/Router$/.test(dotted(callee)?.at(-1) ?? '')) return undefined;
      // A function given the router as an argument registers on it
      const index = positional(value).findIndex((argument) => argument.type === 'identifier' && argument.text === list);
      const fn = this.ref(callee);
      if (index >= 0 && fn && this.lists.get(list)?.router) return { kind: 'ref', ref: fn, argument: index };
      if (callee?.type === 'attribute' && callee.childForFieldName('attribute')?.text === 'get_urls') return this.listNamed(value);
      // What wraps a list hands it on: `format_suffix_patterns(router.urls)`, `i18n_patterns(*api_urls)`
      for (const argument of positional(value)) {
        const inner = argument.type === 'list_splat' ? argument.namedChildren[0] : argument;
        const target = inner && inner.type !== 'list' && inner.type !== 'call' ? this.joined(list, inner) : undefined;
        if (target) return target;
      }
      return undefined;
    }
    const names = dotted(value);
    if (!names) return undefined;
    const target = this.listNamed(value);
    // A name of this module is a list only when the module builds one under it
    if (target?.kind === 'list') return this.lists.has(target.list) ? target : undefined;
    // A name from another module, when it says it is one: `router.urls`, `urlpatterns`, what `blog.urls` exports
    const saysSo = names.at(-1) === 'urls' || (target?.kind === 'ref' && NAMES_URLS.test(`${target.ref.from}.${target.ref.path.join('.')}`));
    return saysSo ? target : undefined;
  }

  // ── Views ──────────────────────────────────────────────────────────────

  /**
   * A module-level function that takes a request, or a class that extends
   * something or defines a handler. A class that extends nothing and answers
   * a method is a mixin: the view that lists it first answers with it.
   */
  private view(statement: PyNode): void {
    const found = definitionOf(statement);
    const name = found?.definition.childForFieldName('name')?.text;
    if (!found || !name) return;
    const { definition, decorators } = found;
    if (definition.type === 'function_definition') {
      if (parameterNames(definition)[0] !== 'request') return;
      const methods = this.restrictedTo(decorators);
      this.views.push({ name, kind: 'function', loc: this.loc(definition), ...(methods ? { methods } : {}), ...this.body(definition) });
      return;
    }
    const bases = (definition.childForFieldName('superclasses')?.namedChildren ?? []).flatMap((base) => {
      const ref = base.type === 'keyword_argument' ? undefined : this.ref(base.type === 'subscript' ? base.childForFieldName('value') : base);
      return ref ? [ref] : [];
    });
    const view: ViewFact = { name, kind: 'class', loc: this.loc(definition), bases, handlers: [] };
    for (const member of definition.childForFieldName('body')?.namedChildren ?? []) this.member(member, view);
    if (bases.length > 0 || view.handlers!.length > 0) this.views.push(view);
  }

  /** The methods a function's decorators restrict it to. */
  private restrictedTo(decorators: readonly PyNode[]): string[] | undefined {
    for (const decorator of decorators) {
      const written = decorator.namedChildren[0];
      const name = dotted(written?.type === 'call' ? written.childForFieldName('function') : written)?.at(-1);
      if (name && RESTRICTS.has(name)) return RESTRICTS.get(name);
      if (written?.type !== 'call') continue;
      // `@api_view()` answers GET alone; any decorator given only method names restricts to them
      const byName = name === 'api_view' ? keywordArguments(written).get('http_method_names') : undefined;
      if (name === 'api_view' && positional(written).length === 0 && !byName) return ['GET'];
      const listed = methodsListed(byName ? [byName] : positional(written));
      if (listed) return [...new Set(listed)];
    }
    return undefined;
  }

  /** What a handler's code does with the request's body. */
  private body(fn: PyNode): { readsBody: Presence; hasValidation: boolean } {
    const use = bodyUse(pythonCodeText(fn.childForFieldName('body') ?? fn), '');
    return { readsBody: use.reads ? 'present' : 'absent', hasValidation: use.checks };
  }

  /** One member of a view class: a handler, or a setting a router or the dispatch reads. */
  private member(member: PyNode, view: ViewFact): void {
    const found = definitionOf(member);
    if (found?.definition.type === 'function_definition') {
      const name = found.definition.childForFieldName('name')?.text;
      if (!name) return;
      // A method named for an HTTP method or a router's action is that, whatever decorates it
      const named = HTTP_METHODS.has(name.toUpperCase()) || VIEWSET_ACTIONS.has(name);
      const action = named ? undefined : this.extraAction(found.decorators);
      const handles = action !== undefined || (named && parameterNames(found.definition)[1] === 'request');
      if (handles) view.handlers!.push({ name, loc: this.loc(found.definition), ...this.body(found.definition), ...(action ? { action } : {}) });
      return;
    }
    const assignment = member.type === 'expression_statement' ? member.namedChildren[0] : undefined;
    if (assignment?.type !== 'assignment') return;
    const name = assignment.childForFieldName('left')?.text;
    const value = assignment.childForFieldName('right');
    if (!name || !value) return;
    if (name === 'http_method_names' && (value.type === 'list' || value.type === 'tuple')) {
      view.allowed = value.namedChildren.flatMap((item) => strValue(item)?.toUpperCase() ?? []);
    }
    // The URL's own name for the object wins over the field it is looked up by
    const text = strValue(value);
    if (text !== undefined && (name === 'lookup_url_kwarg' || (name === 'lookup_field' && view.lookup === undefined))) view.lookup = text;
  }

  /** `@action(detail=True, methods=['post'], url_path='set-password')` on a viewset's method. */
  private extraAction(decorators: readonly PyNode[]): ViewHandler['action'] | undefined {
    for (const decorator of decorators) {
      const call = decorator.namedChildren[0];
      if (call?.type !== 'call' || dotted(call.childForFieldName('function'))?.at(-1) !== 'action') continue;
      const kw = keywordArguments(call);
      const methods = kw.has('methods') ? methodsListed([kw.get('methods')!]) : undefined;
      const path = strValue(kw.get('url_path'));
      return { detail: kw.get('detail')?.text === 'True', methods: methods ?? ['GET'], ...(path !== undefined ? { path } : {}) };
    }
    return undefined;
  }
}

/** The lists of URL patterns a Python file builds and the views it defines. */
export function readDjango(path: string, root: PyNode): { urlLists: UrlListFact[]; views: ViewFact[] } {
  return new DjangoFile(path, root).read();
}
