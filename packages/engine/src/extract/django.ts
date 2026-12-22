/**
 * A Django project's routes, from what each file says of them
 * (./python-django.ts): the lists of URL patterns followed from the ones
 * Django starts at through every `include()`, each pattern joined to the
 * view it names in another module, and each view asked which methods it
 * answers and what it does with a request's body.
 *
 * A function view answers the methods a decorator restricts it to
 * (`require_http_methods`, `require_POST`, `api_view`, or any decorator
 * given only method names), and every method otherwise. A class answers the
 * methods it and its base classes define; the classes of Django and of the
 * REST framework are known by name. A viewset on a router has the routes
 * the router makes of its actions.
 */

import { stableId, inTextOrder } from '@recurrsive/core';
import type { EndpointFact, FactLocation, ImportFact, Presence } from '@recurrsive/core';
import { PythonModules, sharedDirectories } from './python-modules.js';
import { HTTP_METHODS, VIEWSET_ACTIONS } from './python-django.js';
import type { PyRef, UrlEntry, UrlListFact, ViewFact, ViewHandler } from './python-django.js';

/** What answers one method of a route, and what it does with the body. */
interface Answer {
  readsBody: Presence;
  hasValidation: boolean;
  /** `app/views.py#ArticleView.post`: the function, as a symbol is named. */
  handler?: string;
  loc?: FactLocation;
}

/** The framework's own handler checks the body against the form or the serializer the class declares. */
const CHECKED: Answer = { readsBody: 'present', hasValidation: true };
/** The framework's own handler takes nothing from the body. */
const PLAIN: Answer = { readsBody: 'absent', hasValidation: false };

interface FrameworkClass { verbs?: Record<string, Answer>; actions?: Record<string, Answer> }
const reads = (...verbs: string[]): FrameworkClass => ({ verbs: Object.fromEntries(verbs.map((v) => [v, PLAIN])) });
const FORM: FrameworkClass = { verbs: { GET: PLAIN, POST: CHECKED, PUT: CHECKED } };

/** What the classes of Django and the REST framework answer, by name. A class not listed that a project extends is not known. */
const FRAMEWORK: Readonly<Record<string, FrameworkClass>> = {
  // django.views
  View: {}, TemplateView: reads('GET'), RedirectView: reads('GET', 'POST', 'PUT', 'PATCH', 'DELETE'),
  ListView: reads('GET'), DetailView: reads('GET'), ArchiveIndexView: reads('GET'), YearArchiveView: reads('GET'), MonthArchiveView: reads('GET'),
  WeekArchiveView: reads('GET'), DayArchiveView: reads('GET'), TodayArchiveView: reads('GET'), DateDetailView: reads('GET'),
  FormView: FORM, CreateView: FORM, UpdateView: FORM, DeleteView: reads('GET', 'POST', 'DELETE'),
  // django.contrib.auth.views
  LoginView: FORM, LogoutView: reads('POST'), PasswordChangeView: FORM, PasswordResetView: FORM, PasswordResetConfirmView: FORM,
  PasswordChangeDoneView: reads('GET'), PasswordResetDoneView: reads('GET'), PasswordResetCompleteView: reads('GET'),
  // rest_framework.views, rest_framework.generics
  APIView: {}, GenericAPIView: {},
  ListAPIView: reads('GET'), RetrieveAPIView: reads('GET'), DestroyAPIView: reads('DELETE'),
  CreateAPIView: { verbs: { POST: CHECKED } }, UpdateAPIView: { verbs: { PUT: CHECKED, PATCH: CHECKED } },
  ListCreateAPIView: { verbs: { GET: PLAIN, POST: CHECKED } }, RetrieveUpdateAPIView: { verbs: { GET: PLAIN, PUT: CHECKED, PATCH: CHECKED } },
  RetrieveDestroyAPIView: reads('GET', 'DELETE'), RetrieveUpdateDestroyAPIView: { verbs: { GET: PLAIN, PUT: CHECKED, PATCH: CHECKED, DELETE: PLAIN } },
  ObtainAuthToken: { verbs: { POST: CHECKED } },
  // rest_framework.mixins, rest_framework.viewsets
  ListModelMixin: { actions: { list: PLAIN } }, RetrieveModelMixin: { actions: { retrieve: PLAIN } }, DestroyModelMixin: { actions: { destroy: PLAIN } },
  CreateModelMixin: { actions: { create: CHECKED } }, UpdateModelMixin: { actions: { update: CHECKED, partial_update: CHECKED } },
  ViewSetMixin: {}, ViewSet: {}, GenericViewSet: {},
  ReadOnlyModelViewSet: { actions: { list: PLAIN, retrieve: PLAIN } },
  ModelViewSet: { actions: { list: PLAIN, create: CHECKED, retrieve: PLAIN, update: CHECKED, partial_update: CHECKED, destroy: PLAIN } },
  // What only says who may ask
  LoginRequiredMixin: {}, PermissionRequiredMixin: {}, UserPassesTestMixin: {}, AccessMixin: {}, object: {},
};

/** The route a router makes for each action of a viewset: its method, and whether it is on one object. */
const ROUTER_ROUTES: ReadonlyArray<{ action: string; method: string; detail: boolean }> = [
  { action: 'list', method: 'GET', detail: false }, { action: 'create', method: 'POST', detail: false },
  { action: 'retrieve', method: 'GET', detail: true }, { action: 'update', method: 'PUT', detail: true },
  { action: 'partial_update', method: 'PATCH', detail: true }, { action: 'destroy', method: 'DELETE', detail: true },
];

/** What a view class answers, with what it takes from the classes it extends. */
interface ClassAnswers {
  verbs: Map<string, Answer>;
  actions: Map<string, Answer>;
  extra: Array<{ name: string; answer: Answer; action: NonNullable<ViewHandler['action']> }>;
  allowed?: string[];
  lookup?: string;
}

/** How far lists are followed into one another: Django projects nest a few levels, a loop of includes never ends. */
const MAX_DEPTH = 12;
/** How many modules a view's name is followed through, from one that imports it to the one that defines it. */
const MAX_HOPS = 4;
/**
 * How many routes one repository's URL configurations are read into, and
 * how many patterns are visited to find them. Lists that mount one another
 * at several prefixes multiply: twelve lists that each take the next in ten
 * times are a trillion routes in three kilobytes. The largest project
 * measured has 878 routes; past these the rest is not read, and said.
 */
const MAX_ROUTES = 50_000;
const MAX_VISITS = 500_000;
/** How many classes a view's bases are followed through. */
const MAX_BASES = 64;
/** How many URL configurations, equally near a test, its requests are taken to reach. */
const MAX_NEAREST = 8;

/** What a module's `from … import` statements bind: each name to where it is from, and the modules taken whole (`*`). */
interface ImportedNames {
  named: Map<string, string[]>;
  whole: string[];
}

/** What a class hands to those made from it. */
type Inherited = Pick<ClassAnswers, 'verbs' | 'actions'> & Partial<ClassAnswers>;

/** What a class does not define itself it takes from what it extends, the first base first. */
function inherit(answers: ClassAnswers, from: Inherited): void {
  for (const [verb, answer] of from.verbs) if (!answers.verbs.has(verb)) answers.verbs.set(verb, answer);
  for (const [action, answer] of from.actions) if (!answers.actions.has(action)) answers.actions.set(action, answer);
  for (const extra of from.extra ?? []) if (!answers.extra.some((x) => x.name === extra.name)) answers.extra.push(extra);
  answers.allowed ??= from.allowed;
  answers.lookup ??= from.lookup;
}

/** A prefix without the slashes around it. */
function withoutSlashes(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === '/') start++;
  while (end > start && text[end - 1] === '/') end--;
  return text.slice(start, end);
}

const dottedOf = (ref: PyRef): string => (ref.from === undefined ? ref.path.join('.') : `${ref.from}${ref.from.endsWith('.') || ref.path.length === 0 ? '' : '.'}${ref.path.join('.')}`);

class DjangoProject {
  private readonly modules: PythonModules;
  private readonly lists = new Map<string, Map<string, UrlListFact>>();
  private readonly views = new Map<string, Map<string, ViewFact>>();
  private readonly classes = new Map<string, ClassAnswers>();
  private readonly classesNamed = new Map<string, ViewFact[]>();
  private readonly out = new Map<string, EndpointFact>();
  /** The routes read so far, by list, method, path and handler. */
  private readonly named = new Set<string>();
  /** The patterns visited so far, the URL configuration being read, and the one whose reading left a pattern out when it ran out of what it is given. */
  private visits = 0;
  private reading = '';
  private stoppedAt: string | undefined;
  private readonly importsOf = new Map<string, ImportedNames>();
  private readonly constantsOf = new Map<string, Map<string, string>>();

  constructor(lists: readonly UrlListFact[], views: readonly ViewFact[], private readonly sources: ReadonlyMap<string, string>) {
    this.modules = new PythonModules(sources.keys());
    for (const list of lists) (this.lists.get(list.file) ?? this.lists.set(list.file, new Map()).get(list.file)!).set(list.name, list);
    for (const view of views) {
      const ofFile = this.views.get(view.loc.file) ?? this.views.set(view.loc.file, new Map()).get(view.loc.file)!;
      if (ofFile.has(view.name)) continue;
      ofFile.set(view.name, view);
      if (view.kind === 'class') this.classesNamed.set(view.name, [...(this.classesNamed.get(view.name) ?? []), view]);
    }
  }

  /** Every list of the repository, and those Django starts at. */
  private roots(): { all: UrlListFact[]; roots: UrlListFact[] } {
    const all = [...this.lists.values()].flatMap((ofFile) => [...ofFile.values()]);
    const mounted = new Set<UrlListFact>();
    for (const list of all) for (const entry of list.entries) for (const inner of this.listsOf(entry, list)) mounted.add(inner);
    // Django starts at a `urlpatterns` no other list takes in; a router nothing takes in is still its viewsets' routes
    const roots = all.filter((list) => !mounted.has(list) && (list.name === 'urlpatterns' || list.router))
      .sort((a, b) => inTextOrder(a.file, b.file) || inTextOrder(a.name, b.name));
    return { all, roots };
  }

  endpoints(): EndpointFact[] {
    for (const root of this.roots().roots) {
      this.reading = root.file;
      this.walk(root, '', root.router?.trailingSlash ?? true, []);
    }
    return [...this.out.values()];
  }

  /** Whether as many routes were read, or patterns visited, as one repository is given. */
  private full(): boolean {
    return this.out.size >= MAX_ROUTES || this.visits >= MAX_VISITS;
  }

  /** The URL configuration whose routes were not all read, with why; none when they all were. */
  unread(): Array<{ file: string; error: string }> {
    return this.stoppedAt === undefined ? [] : [{ file: this.stoppedAt, error: `its URL patterns lead to more than ${MAX_ROUTES.toLocaleString('en')} routes, or ${MAX_VISITS.toLocaleString('en')} patterns followed to find them: the rest were not read` }];
  }

  /**
   * What Django loads by a name the code writes, as the imports they are
   * when the project runs: `include('app.urls')` loads that module from the
   * list that includes it, and a test that asks the test client for a URL
   * goes through the project's URL configuration, which no `import` in the
   * test says. Without them the views a test exercises through requests
   * look as if no test reached them. Each is made when a URL is first
   * resolved, not when a module is loaded, and so makes no import cycle.
   */
  loads(requestingTests: readonly string[]): ImportFact[] {
    const { all, roots } = this.roots();
    const loaded = (from: string, to: string, specifier: string, loc: FactLocation): ImportFact => (
      { file: from, specifier, kind: 'relative', resolved: to, typeOnly: false, dynamic: true, loc }
    );
    const out: ImportFact[] = [];
    for (const list of all) {
      for (const entry of list.entries) {
        const target = entry.target;
        if (target.kind !== 'module' && target.kind !== 'ref') continue;
        for (const inner of this.listsOf(entry, list)) {
          if (inner.file !== list.file) out.push(loaded(list.file, inner.file, target.kind === 'module' ? target.module : dottedOf(target.ref), entry.loc));
        }
      }
    }
    // A test's requests go to the project it is in: the URL configuration nearest to it
    const configurations = [...new Set(roots.filter((list) => list.name === 'urlpatterns').map((list) => list.file))];
    for (const test of requestingTests) {
      const near = configurations.map((file) => ({ file, shared: sharedDirectories(file, test) }));
      let nearest = 0;
      for (const c of near) nearest = Math.max(nearest, c.shared);
      // Several projects equally near share the test; more than a few is not a layout the nearest one can be read from
      for (const { file } of near.filter((c) => c.shared === nearest).slice(0, MAX_NEAREST)) out.push(loaded(test, file, 'ROOT_URLCONF', { file: test, line: 1, column: 1 }));
    }
    return out;
  }

  // ── Names across files ─────────────────────────────────────────────────

  /** The file a reference leads to and the names inside it. */
  private resolve(ref: PyRef, from: string): { file: string; names: string[] } | undefined {
    if (ref.from === undefined) return { file: from, names: ref.path };
    return this.modules.split(dottedOf(ref), from);
  }

  /**
   * A view by its name in a module: one the module defines, or one it
   * imports under that name from another module of the project (a `views`
   * module that gathers the views of several).
   */
  private viewIn(file: string, name: string, hops = 0): ViewFact | undefined {
    const own = this.views.get(file)?.get(name);
    if (own || hops >= MAX_HOPS) return own;
    const imports = this.imported(file);
    const named = imports.named.get(name) ?? [];
    // `from .views import *`: the name may be any of that module's
    for (const from of [...named, ...imports.whole.map((module) => `${module}${module.endsWith('.') ? '' : '.'}${name}`)]) {
      const at = this.modules.split(from, file);
      const found = at && at.names.length === 1 ? this.viewIn(at.file, at.names[0]!, hops + 1) : undefined;
      if (found) return found;
    }
    // A module that hands names on without importing them (a lazy `__getattr__`): the one class of that name in the
    // project. A name the module does import is what it imports, the project's or not (Django's own `LoginView`).
    const classes = hops === 0 && named.length === 0 && /^[A-Z]/.test(name) ? (this.classesNamed.get(name) ?? []) : [];
    return classes.length === 1 ? classes[0] : undefined;
  }

  /** What a module's `from … import` statements bind, read once for the module: `from .api import UserViewSet as name`. */
  private imported(file: string): ImportedNames {
    const known = this.importsOf.get(file);
    if (known) return known;
    const imports: ImportedNames = { named: new Map(), whole: [] };
    for (const statement of (this.sources.get(file) ?? '').matchAll(/^[ \t]*from[ \t]+([.\w]+)[ \t]+import[ \t]+(\([^()]*\)|[^\n]*)/gm)) {
      const module = statement[1]!;
      for (const item of statement[2]!.replace(/[()]/g, '').split(',')) {
        const [original, , alias] = item.replace(/#.*$/gm, '').trim().split(/\s+/);
        if (original === '*') imports.whole.push(module);
        else if (original) {
          const local = alias ?? original;
          const from = imports.named.get(local) ?? [];
          if (from.length === 0) imports.named.set(local, from);
          from.push(`${module}${module.endsWith('.') ? '' : '.'}${original}`);
        }
      }
    }
    this.importsOf.set(file, imports);
    return imports;
  }

  /** The value of a name a module binds to a plain string. */
  private constant(ref: PyRef, from: string): string | undefined {
    const at = this.resolve(ref, from);
    return at && at.names.length === 1 ? this.constants(at.file).get(at.names[0]!) : undefined;
  }

  /** The names a module binds to a plain string, each to its first value, read once for the module. */
  private constants(file: string): Map<string, string> {
    let constants = this.constantsOf.get(file);
    if (!constants) {
      constants = new Map();
      for (const bound of (this.sources.get(file) ?? '').matchAll(/^(\w+)[ \t]*(?::[^=\n]+)?=[ \t]*[rRuUbB]{0,2}(["'])([^"'\n]*)\2[ \t]*(?:#.*)?$/gm)) {
        if (!constants.has(bound[1]!)) constants.set(bound[1]!, bound[3]!);
      }
      this.constantsOf.set(file, constants);
    }
    return constants;
  }

  /** The lists an entry takes in. */
  private listsOf(entry: UrlEntry, list: UrlListFact): UrlListFact[] {
    const target = entry.target;
    if (target.kind === 'list') return [this.lists.get(list.file)?.get(target.list)].filter((l): l is UrlListFact => l !== undefined);
    if (target.kind === 'module') {
      const file = this.modules.resolve(target.module, list.file);
      return [file ? this.lists.get(file)?.get('urlpatterns') : undefined].filter((l): l is UrlListFact => l !== undefined);
    }
    if (target.kind !== 'ref') return [];
    const at = this.resolve(target.ref, list.file);
    if (!at) return [];
    const name = at.names[0] ?? 'urlpatterns';
    const found = this.lists.get(at.file)?.get(target.argument === undefined ? name : `${name}(${target.argument})`);
    return found ? [found] : [];
  }

  // ── Views ──────────────────────────────────────────────────────────────

  /** What a class defines itself: its handlers, by verb, by a router's action, or as an action of its own. */
  private ownAnswers(view: ViewFact, key: string): ClassAnswers {
    const answers: ClassAnswers = { verbs: new Map(), actions: new Map(), extra: [], ...(view.allowed ? { allowed: view.allowed } : {}), ...(view.lookup ? { lookup: view.lookup } : {}) };
    for (const h of view.handlers ?? []) {
      const answer: Answer = { readsBody: h.readsBody, hasValidation: h.hasValidation, handler: `${key}.${h.name}`, loc: h.loc };
      if (h.action) answers.extra.push({ name: h.name, answer, action: h.action });
      else if (VIEWSET_ACTIONS.has(h.name)) answers.actions.set(h.name, answer);
      else answers.verbs.set(h.name.toUpperCase(), answer);
    }
    return answers;
  }

  /** What one base of a class answers: a class of the project's, read the same way, or the framework's by its name. */
  private baseAnswers(base: PyRef, view: ViewFact, key: string, seen: ReadonlySet<string>): Inherited | undefined {
    const at = this.resolve(base, view.loc.file);
    const inProject = at && at.names.length === 1 ? this.viewIn(at.file, at.names[0]!) : undefined;
    if (inProject?.kind === 'class') {
      return seen.has(`${inProject.loc.file}#${inProject.name}`) ? undefined : this.classAnswers(inProject, new Set([...seen, key]));
    }
    const framework = FRAMEWORK[base.path.at(-1) ?? ''];
    if (!framework) return undefined;
    const built = { handler: dottedOf(base) };
    return {
      verbs: new Map(Object.entries(framework.verbs ?? {}).map(([verb, answer]) => [verb, { ...answer, ...built }])),
      actions: new Map(Object.entries(framework.actions ?? {}).map(([action, answer]) => [action, { ...answer, ...built }])),
    };
  }

  private classAnswers(view: ViewFact, seen: ReadonlySet<string> = new Set()): ClassAnswers {
    const key = `${view.loc.file}#${view.name}`;
    const known = this.classes.get(key);
    if (known) return known;
    // Classes that each extend the next are followed as far as a hierarchy goes, the same in every process
    const followed = seen.size < MAX_BASES;
    const answers = this.ownAnswers(view, key);
    for (const base of followed ? view.bases ?? [] : []) {
      const from = this.baseAnswers(base, view, key, seen);
      if (from) inherit(answers, from);
    }
    // What was read short of its bases is not kept for a view that reaches the class by a shorter way
    if (followed) this.classes.set(key, answers);
    return answers;
  }

  // ── Routes ─────────────────────────────────────────────────────────────

  private add(entry: UrlEntry, list: UrlListFact, method: string, route: string, answer: Answer | undefined): void {
    const path = `/${route}`.replace(/\/{2,}/g, '/');
    const id = stableId('endpoint', entry.loc.file, method, path, `${entry.loc.line}:${entry.loc.column}`);
    if (this.out.has(id)) return;
    // The same pattern written again in a list for the same view gives the route another name (`name=`): it is one route
    const router = `${list.name}${entry.variant ? `#${entry.variant}` : ''}${entry.arm ? `?${entry.arm}` : ''}`;
    const same = `${list.file}|${router}|${method}|${path}|${answer?.handler ?? ''}`;
    if (answer?.handler && this.named.has(same)) return;
    this.named.add(same);
    // Where the handler is written, when it is not the line that registers the route
    const elsewhere = answer?.loc && (answer.loc.file !== entry.loc.file || answer.loc.line !== entry.loc.line) ? { handlerLoc: answer.loc } : {};
    this.out.set(id, {
      id, method, path, framework: 'django', loc: entry.loc,
      ...(answer?.handler ? { handler: answer.handler } : {}),
      // The list the pattern is in; one of several a module binds to the name, or an arm of a condition, is its own
      router,
      ...(entry.pattern !== undefined ? { pattern: entry.pattern } : {}),
      ...elsewhere,
      hasValidation: answer?.hasValidation ?? false,
      readsBody: answer?.readsBody ?? 'unknown',
    });
  }

  /** The endpoints of a pattern that names a view. */
  private view(entry: UrlEntry, list: UrlListFact, route: string, target: Extract<UrlEntry['target'], { kind: 'view' }>): void {
    const at = this.resolve(target.ref, list.file);
    const view = at && at.names.length === 1 ? this.viewIn(at.file, at.names[0]!) : undefined;
    if (!view) {
      // Not a view of this project: one of the framework's by its name, or another package's, which answers what cannot be seen
      const framework = FRAMEWORK[target.ref.path.at(-1) ?? '']?.verbs;
      const handler = dottedOf(target.ref);
      if (framework && Object.keys(framework).length > 0) for (const [verb, answer] of Object.entries(framework)) this.add(entry, list, verb, route, { ...answer, handler });
      else this.add(entry, list, 'ALL', route, { readsBody: 'unknown', hasValidation: false, handler });
      return;
    }
    if (view.kind === 'function') {
      const answer: Answer = { readsBody: view.readsBody ?? 'unknown', hasValidation: view.hasValidation ?? false, handler: `${view.loc.file}#${view.name}`, loc: view.loc };
      for (const method of view.methods ?? ['ALL']) this.add(entry, list, method, route, answer);
      return;
    }
    const answers = this.classAnswers(view);
    const ofClass: Answer = { readsBody: 'unknown', hasValidation: false, handler: `${view.loc.file}#${view.name}`, loc: view.loc };
    const allowed = (verb: string): boolean => !answers.allowed || answers.allowed.includes(verb);
    if (target.actions) {
      // A viewset bound by hand: each method answers with the action it is given
      for (const [verb, action] of Object.entries(target.actions)) {
        this.add(entry, list, verb, route, answers.actions.get(action) ?? answers.extra.find((x) => x.name === action)?.answer ?? ofClass);
      }
      return;
    }
    const verbs = [...answers.verbs].filter(([verb]) => HTTP_METHODS.has(verb) && allowed(verb));
    if (verbs.length === 0) this.add(entry, list, 'ALL', route, ofClass);
    for (const [verb, answer] of verbs) this.add(entry, list, verb, route, { ...answer, loc: answer.loc ?? view.loc });
  }

  /** The routes a router makes of a viewset registered under a prefix. */
  private viewset(entry: UrlEntry, list: UrlListFact, route: string, ref: PyRef, trailingSlash: boolean): void {
    const at = this.resolve(ref, list.file);
    const view = at && at.names.length === 1 ? this.viewIn(at.file, at.names[0]!) : undefined;
    const slash = trailingSlash ? '/' : '';
    let end = route.length;
    while (end > 0 && route[end - 1] === '/') end--;
    const collection = route.slice(0, end);
    // A viewset registered under no prefix answers where the router is mounted
    const under = (rest: string): string => (collection === '' || collection.endsWith('/') ? `${collection}${rest}` : `${collection}/${rest}`);
    if (view?.kind !== 'class') {
      this.add(entry, list, 'ALL', `${collection}${slash}`, { readsBody: 'unknown', hasValidation: false, handler: dottedOf(ref) });
      return;
    }
    const answers = this.classAnswers(view);
    const allowed = (verb: string): boolean => !answers.allowed || answers.allowed.includes(verb);
    const one = `<${answers.lookup ?? 'pk'}>`;
    let any = false;
    for (const { action, method, detail } of ROUTER_ROUTES) {
      const answer = answers.actions.get(action);
      if (!answer || !allowed(method)) continue;
      any = true;
      this.add(entry, list, method, detail ? `${under(one)}${slash}` : `${collection}${slash}`, { ...answer, loc: answer.loc ?? view.loc });
    }
    for (const extra of answers.extra) {
      const name = extra.action.path ?? extra.name;
      for (const method of extra.action.methods.filter(allowed)) {
        any = true;
        this.add(entry, list, method, `${under(extra.action.detail ? `${one}/${name}` : name)}${slash}`, extra.answer);
      }
    }
    // A viewset whose actions come from a class that is not the project's nor the framework's: the route is there, what it answers is not seen
    if (!any) this.add(entry, list, 'ALL', `${collection}${slash}`, { readsBody: 'unknown', hasValidation: false, handler: `${view.loc.file}#${view.name}`, loc: view.loc });
  }

  /**
   * A router's place among the routers it is nested in (drf-nested-routers):
   * what its routes are under (its parent's own nesting, the prefix it hangs
   * from and the parent's object, named `<lookup>_<the parent viewset's
   * lookup field>` as the package names it), how deep it is nested, and
   * whether its routes end with a slash, which is its parent's way unless it
   * says. A router nested in none is under nothing.
   */
  private nested(list: UrlListFact, depth = 0): { under: string; count: number; trailingSlash: boolean } {
    const router = list.router;
    const under = router?.under;
    if (!router || !under || depth >= MAX_DEPTH) return { under: '', count: 0, trailingSlash: router?.trailingSlash ?? true };
    const parent = this.lists.get(list.file)?.get(under.parent);
    const above = parent ? this.nested(parent, depth + 1) : { under: '', count: 0, trailingSlash: true };
    const registered = parent?.entries.find((entry) => entry.target.kind === 'viewset' && withoutSlashes(entry.route) === withoutSlashes(under.prefix));
    const at = registered?.target.kind === 'viewset' ? this.resolve(registered.target.ref, list.file) : undefined;
    const view = at && at.names.length === 1 ? this.viewIn(at.file, at.names[0]!) : undefined;
    const field = view?.kind === 'class' ? this.classAnswers(view).lookup ?? 'pk' : 'pk';
    const count = above.count + 1;
    return {
      under: `${above.under}${withoutSlashes(under.prefix)}/<${under.lookup ?? `nested_${count}`}_${field}>/`,
      count,
      trailingSlash: under.saysSlash ? router.trailingSlash : above.trailingSlash,
    };
  }

  private walk(list: UrlListFact, prefix: string, trailingSlash: boolean, within: readonly UrlListFact[]): void {
    if (within.includes(list) || within.length >= MAX_DEPTH) return;
    const place = list.router ? this.nested(list) : undefined;
    const slash = place ? place.trailingSlash : trailingSlash;
    const base = place ? `${prefix}${place.under}` : prefix;
    for (const entry of list.entries) {
      if (this.full()) {
        // said only when a pattern is left out: a repository of exactly as many routes as are read was read whole
        this.stoppedAt ??= this.reading;
        return;
      }
      this.visits++;
      const own = entry.routeRef ? this.constant(entry.routeRef, list.file) ?? entry.route : entry.route;
      const route = `${base}${own}`;
      const target = entry.target;
      if (target.kind === 'view') this.view(entry, list, route, target);
      else if (target.kind === 'viewset') this.viewset(entry, list, route, target.ref, slash);
      else if (target.kind === 'opaque') this.add(entry, list, 'ALL', route, undefined);
      else for (const inner of this.listsOf(entry, list)) this.walk(inner, route, slash, [...within, list]);
    }
  }
}

/** How a test asks a running Django project for a URL: its test client, the REST framework's, or a request made by hand. */
const ASKS_FOR_A_URL = /\bself\.client\.(?:get|post|put|patch|delete|head|options)\(|\b(?:Client|APIClient|AsyncClient|RequestFactory|APIRequestFactory)\(/;

/**
 * The routes of the Django projects in a repository, and what Django loads
 * by name when they run.
 *
 * @param sources The repository's Python files that were read, by path: module names are resolved among them.
 * @param tests Those of them that are tests.
 */
export function djangoRoutes(
  lists: readonly UrlListFact[], views: readonly ViewFact[], sources: ReadonlyMap<string, string>, tests: ReadonlySet<string>,
): { endpoints: EndpointFact[]; loads: ImportFact[]; unread: Array<{ file: string; error: string }> } {
  if (lists.length === 0) return { endpoints: [], loads: [], unread: [] };
  const project = new DjangoProject(lists, views, sources);
  const requesting = [...tests].filter((test) => ASKS_FOR_A_URL.test(sources.get(test) ?? '')).sort();
  return { endpoints: project.endpoints(), loads: project.loads(requesting), unread: project.unread() };
}
