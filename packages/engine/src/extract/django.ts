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

import { stableId } from '@recurrsive/core';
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
      .sort((a, b) => a.file.localeCompare(b.file) || a.name.localeCompare(b.name));
    return { all, roots };
  }

  endpoints(): EndpointFact[] {
    for (const root of this.roots().roots) this.walk(root, '', root.router?.trailingSlash ?? true, []);
    return [...this.out.values()];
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
      const nearest = Math.max(...near.map((c) => c.shared));
      for (const { file } of near.filter((c) => c.shared === nearest)) out.push(loaded(test, file, 'ROOT_URLCONF', { file: test, line: 1, column: 1 }));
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
    for (const from of this.importedFrom(file, name)) {
      const at = this.modules.split(from, file);
      const found = at && at.names.length === 1 ? this.viewIn(at.file, at.names[0]!, hops + 1) : undefined;
      if (found) return found;
    }
    // A module that hands names on without importing them (a lazy `__getattr__`): the one class of that name in the project
    const classes = hops === 0 && /^[A-Z]/.test(name) ? (this.classesNamed.get(name) ?? []) : [];
    return classes.length === 1 ? classes[0] : undefined;
  }

  /** The dotted names a module's `from … import` statements bind a name to: `from .api import UserViewSet as name`. */
  private importedFrom(file: string, name: string): string[] {
    const source = this.sources.get(file);
    if (!source?.includes(name)) return [];
    const found: string[] = [];
    for (const statement of source.matchAll(/^[ \t]*from[ \t]+([.\w]+)[ \t]+import[ \t]+(\([^)]*\)|[^\n]*)/gm)) {
      for (const item of statement[2]!.replace(/[()]/g, '').split(',')) {
        const [original, , alias] = item.replace(/#.*$/gm, '').trim().split(/\s+/);
        if (original && (alias ?? original) === name) found.push(`${statement[1]}${statement[1]!.endsWith('.') ? '' : '.'}${original}`);
        // `from .views import *`: the name may be any of that module's
        else if (original === '*') found.push(`${statement[1]}${statement[1]!.endsWith('.') ? '' : '.'}${name}`);
      }
    }
    return found;
  }

  /** The value of a name a module binds to a plain string. */
  private constant(ref: PyRef, from: string): string | undefined {
    const at = this.resolve(ref, from);
    const source = at && at.names.length === 1 ? this.sources.get(at.file) : undefined;
    if (!source) return undefined;
    return new RegExp(String.raw`^${at!.names[0]}[ \t]*(?::[^=\n]+)?=[ \t]*[rRuUbB]{0,2}(["'])([^"'\n]*)\1[ \t]*(?:#.*)?$`, 'm').exec(source)?.[2];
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

  private classAnswers(view: ViewFact, seen: ReadonlySet<string> = new Set()): ClassAnswers {
    const key = `${view.loc.file}#${view.name}`;
    const known = this.classes.get(key);
    if (known) return known;
    const answers: ClassAnswers = { verbs: new Map(), actions: new Map(), extra: [], ...(view.allowed ? { allowed: view.allowed } : {}), ...(view.lookup ? { lookup: view.lookup } : {}) };
    for (const h of view.handlers ?? []) {
      const answer: Answer = { readsBody: h.readsBody, hasValidation: h.hasValidation, handler: `${key}.${h.name}`, loc: h.loc };
      if (h.action) answers.extra.push({ name: h.name, answer, action: h.action });
      else if (VIEWSET_ACTIONS.has(h.name)) answers.actions.set(h.name, answer);
      else answers.verbs.set(h.name.toUpperCase(), answer);
    }
    // What the class does not define itself it takes from what it extends, the first base first
    const take = (from: Pick<ClassAnswers, 'verbs' | 'actions'> & Partial<ClassAnswers>): void => {
      for (const [verb, answer] of from.verbs) if (!answers.verbs.has(verb)) answers.verbs.set(verb, answer);
      for (const [action, answer] of from.actions) if (!answers.actions.has(action)) answers.actions.set(action, answer);
      for (const extra of from.extra ?? []) if (!answers.extra.some((x) => x.name === extra.name)) answers.extra.push(extra);
      answers.allowed ??= from.allowed;
      answers.lookup ??= from.lookup;
    };
    for (const base of view.bases ?? []) {
      const at = this.resolve(base, view.loc.file);
      const inProject = at && at.names.length === 1 ? this.viewIn(at.file, at.names[0]!) : undefined;
      if (inProject?.kind === 'class') {
        const baseKey = `${inProject.loc.file}#${inProject.name}`;
        if (!seen.has(baseKey)) take(this.classAnswers(inProject, new Set([...seen, key])));
        continue;
      }
      const framework = FRAMEWORK[base.path.at(-1) ?? ''];
      if (framework) {
        const built = { handler: dottedOf(base) };
        take({
          verbs: new Map(Object.entries(framework.verbs ?? {}).map(([verb, answer]) => [verb, { ...answer, ...built }])),
          actions: new Map(Object.entries(framework.actions ?? {}).map(([action, answer]) => [action, { ...answer, ...built }])),
        });
      }
    }
    this.classes.set(key, answers);
    return answers;
  }

  // ── Routes ─────────────────────────────────────────────────────────────

  private add(entry: UrlEntry, list: UrlListFact, method: string, route: string, answer: Answer | undefined): void {
    const path = `/${route}`.replace(/\/{2,}/g, '/');
    const id = stableId('endpoint', entry.loc.file, method, path, `${entry.loc.line}:${entry.loc.column}`);
    if (this.out.has(id)) return;
    // The same pattern written again in a list for the same view gives the route another name (`name=`): it is one route
    const router = entry.variant ? `${list.name}#${entry.variant}` : list.name;
    const same = `${list.file}|${router}|${method}|${path}|${answer?.handler ?? ''}`;
    if (answer?.handler && this.named.has(same)) return;
    this.named.add(same);
    // Where the handler is written, when it is not the line that registers the route
    const elsewhere = answer?.loc && (answer.loc.file !== entry.loc.file || answer.loc.line !== entry.loc.line) ? { handlerLoc: answer.loc } : {};
    this.out.set(id, {
      id, method, path, framework: 'django', loc: entry.loc,
      ...(answer?.handler ? { handler: answer.handler } : {}),
      // The list the pattern is in; one of several a module binds to the name is its own
      router,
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
    const collection = route.replace(/\/+$/, '');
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

  private walk(list: UrlListFact, prefix: string, trailingSlash: boolean, within: readonly UrlListFact[]): void {
    if (within.includes(list) || within.length >= MAX_DEPTH) return;
    const slash = list.router ? list.router.trailingSlash : trailingSlash;
    for (const entry of list.entries) {
      const own = entry.routeRef ? this.constant(entry.routeRef, list.file) ?? entry.route : entry.route;
      const route = `${prefix}${own}`;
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
): { endpoints: EndpointFact[]; loads: ImportFact[] } {
  if (lists.length === 0) return { endpoints: [], loads: [] };
  const project = new DjangoProject(lists, views, sources);
  const requesting = [...tests].filter((test) => ASKS_FOR_A_URL.test(sources.get(test) ?? '')).sort();
  return { endpoints: project.endpoints(), loads: project.loads(requesting) };
}
