/**
 * What a TypeScript or JavaScript file mounts where: `app.use('/api',
 * users)` (Express, Koa, Hono), `app.route('/api', users)` (Hono),
 * `app.register(plugin, { prefix: '/v1' })` (Fastify); what runs before a
 * router's routes (`app.use('/cats', validate(Cat))`,
 * `app.addHook('preValidation', check)`); and the names that lead another
 * file to each of its routers. ./mounted-routes.ts and ./passes.ts join
 * them.
 */

import ts from 'typescript';
import { addUnder } from '@recurrsive/core';
import type { HttpFramework, KeptStepsFact, PassedFact, RouterFact, RouterMountFact, RunsFirstFact } from '@recurrsive/core';
import { calleeRef } from './ts-calls.js';
import { isConditional, setUpBy, stepsOf, type StepReader } from './ts-passed.js';
import { ROUTE_HOOKS, ROUTER_RECEIVER, hookSteps, type RouteFile } from './ts-route-calls.js';
import { answersByItself, madeInPlace, routerFramework, routerOf } from './ts-routes.js';
import { constantOf, declarationOf, initialOf, parameterFor, isModuleItself, keptAs, moduleOf, returnedFrom, rootNameOf, stringValue, turnsAround, unwrap } from './ts-syntax.js';

/** The arguments of a call, and the properties of one, read for a router handed to it. */
const MOST_HANDED = 8;

/** The last name of what a method is called on: `app` in `app.use(…)` and `this.app.use(…)`. */
const lastNameOf = (e: ts.Expression): string => { const x = unwrap(e); return ts.isIdentifier(x) ? x.text : ts.isPropertyAccessExpression(x) ? x.name.text : ''; };

interface MountFacts {
  routers: RouterFact[];
  mounts: RouterMountFact[];
  runsFirst: RunsFirstFact[];
  keptSteps: KeptStepsFact[];
}

/** The function a plugin is made of, when `fastify-plugin` makes it: what it is handed is then the instance it is registered on, not one of its own. */
function madeAsPlugin(fn: ts.Node): ts.CallExpression | undefined {
  const made = fn.parent as ts.Node | undefined;
  if (!made || !ts.isCallExpression(made) || made.arguments[0] !== fn) return undefined;
  const maker = unwrap(made.expression);
  const binding = ts.isIdentifier(maker) ? declarationOf(maker) : undefined;
  return binding && moduleOf(binding) === 'fastify-plugin' ? made : undefined;
}

/** What a mounted router is written as, past what only asks it for its middleware (`users.routes()` in Koa). */
function mountedAs(e: ts.Expression): ts.Expression {
  const x = unwrap(e);
  return ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression) && x.expression.name.text === 'routes' && x.arguments.length === 0 ? unwrap(x.expression.expression) : x;
}

/** What `mount('/api', api)` of koa-mount places, and where; `mount(api)` places it where its parent is. */
function placedByKoaMount(e: ts.Expression): { at?: ts.Expression; router: ts.Expression } | undefined {
  const x = unwrap(e);
  if (!ts.isCallExpression(x) || !ts.isIdentifier(x.expression)) return undefined;
  const binding = declarationOf(x.expression);
  if (!binding || moduleOf(binding) !== 'koa-mount') return undefined;
  const [first, second] = x.arguments;
  return second && first ? { at: first, router: second } : first && { router: first };
}

/** The module loaded in place by `require('./users')` or `import('./users')`, and what of it is taken (`require('./users').router`). */
function loadedInPlace(e: ts.Expression): Pick<RouterMountFact, 'router' | 'loads' | 'member'> | undefined {
  const members: string[] = [];
  let at = e;
  while (ts.isPropertyAccessExpression(at)) {
    members.unshift(at.name.text);
    at = unwrap(at.expression);
  }
  if (!ts.isCallExpression(at) || at.arguments.length !== 1) return undefined;
  const loads = at.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(at.expression) && at.expression.text === 'require');
  const router = loads ? stringValue(at.arguments[0]) : undefined;
  return router === undefined ? undefined : { router, loads: true, ...(members.length > 0 ? { member: members.join('.') } : {}) };
}

/** The names a function is reached by: its own, the variable's that keeps it, or those of the module that gives it. */
function namesOfFunction(fn: ts.Node): string[] {
  if ((ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) && fn.name) return isDefault(fn) ? [fn.name.text, 'default'] : [fn.name.text, ...(ts.isFunctionExpression(fn) ? keptAs(fn) : [])];
  if (ts.isFunctionDeclaration(fn)) return isDefault(fn) ? ['default'] : [];
  return keptAs(madeAsPlugin(fn) ?? fn);
}

/** The calls that make a plugin of a function with `fastify-plugin`: where it is written, or where it is handed over by its name. */
function pluginsMadeOf(fn: ts.Node): ts.CallExpression[] {
  const there = madeAsPlugin(fn);
  if (there) return [there];
  const names = new Set(namesOfFunction(fn));
  const made: ts.CallExpression[] = [];
  const visit = (n: ts.Node): void => {
    const by = ts.isIdentifier(n) && names.has(n.text) ? madeAsPlugin(n) : undefined;
    if (by) made.push(by);
    ts.forEachChild(n, visit);
  };
  if (names.size > 0) visit(fn.getSourceFile());
  return made;
}

const isDefault = (fn: ts.FunctionDeclaration | ts.FunctionExpression): boolean => ts.isFunctionDeclaration(fn) && fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) === true;

/** The name `module.exports` is given in a file, when it is given one. */
function moduleIs(sf: ts.SourceFile): string | undefined {
  for (const st of sf.statements) {
    if (!ts.isExpressionStatement(st) || !ts.isBinaryExpression(st.expression) || !isModuleItself(st.expression.left)) continue;
    const value = unwrap(st.expression.right);
    if (ts.isIdentifier(value)) return value.text;
  }
  return undefined;
}

/** What a function gives back, as what makes it: the chain a router is made in, or the binding of the name it starts from. */
function madeWhere(given: ts.Expression): ts.Node | undefined {
  const chain = madeInPlace(given);
  if (chain) return chain;
  const root = rootNameOf(given);
  return root && declarationOf(root);
}

/** What the reader of a file gives the reader of its mounts. */
type MountsFile = Pick<RouteFile, 'loc' | 'placed' | 'steps'>;

export class MountRecorder {
  private readonly seen = new Set<string>();
  private readonly module: string | undefined;
  private readonly loc: MountsFile['loc'];
  private readonly placed: MountsFile['placed'];
  private readonly steps: StepReader;
  /** The functions of the file that give back what is made somewhere in it, by where: read once, when something is first asked for. */
  private givers: Map<ts.Node, ts.FunctionLikeDeclaration[]> | undefined;

  constructor(private readonly sf: ts.SourceFile, private readonly out: MountFacts, file: MountsFile) {
    this.module = moduleIs(sf);
    ({ loc: this.loc, placed: this.placed, steps: this.steps } = file);
  }

  /** Something is registered on a router: another file reaches it by these names. */
  registeredOn(receiver: ts.Expression): void {
    const { router } = routerOf(receiver);
    const chain = madeInPlace(receiver);
    if (chain && router !== undefined) {
      if (this.seen.has(router)) return;
      this.seen.add(router);
      this.out.routers.push({ router, known: this.names(keptAs(chain)), ...this.givenBackBy(chain), ...(answersByItself(receiver) ? {} : { needsMount: true as const }), loc: this.loc(chain) });
      return;
    }
    let root = unwrap(receiver);
    while (ts.isCallExpression(root) || ts.isPropertyAccessExpression(root)) root = unwrap(root.expression);
    const binding = ts.isIdentifier(root) ? declarationOf(root) : undefined;
    if (router === undefined || !binding || this.seen.has(router)) return;
    this.seen.add(router);
    // One another file makes is that file's, by the name it is imported under
    if (moduleOf(binding) !== undefined && !ts.isCallExpression(unwrap(receiver))) return;
    let known: string[] = [];
    if (ts.isVariableDeclaration(binding) && ts.isIdentifier(binding.name)) known = [binding.name.text, ...keptAs(initialOf(binding) ?? binding)];
    // Handed to a function, it is what the function is mounted as
    const handed = parameterFor(binding);
    if (handed) known = namesOfFunction(handed.fn);
    const plugins = ts.isParameter(binding) ? pluginsMadeOf(binding.parent) : [];
    this.derived(binding, router);
    this.out.routers.push({
      router, known: this.names([...known, ...plugins.flatMap(keptAs)]), ...(answersByItself(receiver) ? {} : { needsMount: true as const }),
      ...(handed?.argument !== undefined ? { argument: handed.argument } : {}),
      ...(ts.isVariableDeclaration(binding) ? this.givenBackBy(binding) : {}),
      ...(plugins.length > 0 ? { isParents: true as const } : {}), loc: this.loc(binding),
    });
  }

  /** The functions that give a router back, whether they make it or it is made outside them: what is mounted by calling one is that router. */
  private givenBackBy(made: ts.Node): Pick<RouterFact, 'returnedBy'> {
    const givers = this.givers ??= this.readGivers();
    const names = this.names((givers.get(made) ?? []).flatMap(namesOfFunction));
    return names.length > 0 ? { returnedBy: names } : {};
  }

  private readGivers(): Map<ts.Node, ts.FunctionLikeDeclaration[]> {
    const givers = new Map<ts.Node, ts.FunctionLikeDeclaration[]>();
    const visit = (n: ts.Node): void => {
      if (ts.isFunctionLike(n) && 'body' in n) {
        for (const made of new Set(returnedFrom(n).map(madeWhere))) if (made) addUnder(givers, made, n);
      }
      ts.forEachChild(n, visit);
    };
    visit(this.sf);
    return givers;
  }

  /** The names that lead to what is kept under some: the module's own among them, when it gives what one of them keeps. */
  private names(known: readonly string[]): string[] {
    return [...new Set([...known, ...(this.module !== undefined && known.includes(this.module) ? ['*'] : [])])];
  }

  /** One made of another (Hono's `app.basePath('/v1')`) answers under it, past what runs first there. */
  private derived(binding: ts.Node, router: string): void {
    const made = ts.isVariableDeclaration(binding) ? initialOf(binding) : undefined;
    if (!made || !ts.isCallExpression(made) || !ts.isPropertyAccessExpression(made.expression) || made.expression.name.text !== 'basePath' || routerFramework(made) !== 'hono') return;
    const on = made.expression.expression;
    const [first] = made.arguments;
    const onto = madeInPlace(made) ? undefined : routerOf(on).router;
    if (!first || onto === undefined) return;
    const prefix = stringValue(first) ?? this.text(first);
    this.out.mounts.push({ router, onto, ...(prefix !== undefined ? { prefix } : {}), loc: this.loc(made) });
    this.registeredOn(on);
  }

  /** A router handed to a function that registers on it (`addRoutes(app)`, `require('./routes')(app)`). */
  handed(call: ts.CallExpression, framework: HttpFramework): void {
    // In a file that imports no framework, only a name says that something is a router
    const mayBe = (name: ts.Identifier): boolean => framework !== 'unknown' || ROUTER_RECEIVER.test(name.text);
    call.arguments.slice(0, MOST_HANDED).forEach((given, at) => {
      const x = unwrap(given);
      if (ts.isIdentifier(x) && mayBe(x)) this.handedAs(call, x, at === 0 ? undefined : `${at}`);
      // `start({ app, port })`: each property by its name
      else if (ts.isObjectLiteralExpression(x)) {
        for (const p of x.properties.slice(0, MOST_HANDED)) {
          const value = ts.isShorthandPropertyAssignment(p) ? p.name : ts.isPropertyAssignment(p) ? unwrap(p.initializer) : undefined;
          if (value && ts.isIdentifier(value) && mayBe(value)) this.handedAs(call, value, `${at}.${p.name!.getText()}`);
        }
      }
    });
  }

  private handedAs(call: ts.CallExpression, router: ts.Identifier, argument: string | undefined): void {
    const binding = declarationOf(router);
    const isRouter = routerFramework(router) !== undefined || (binding !== undefined && parameterFor(binding) !== undefined && ROUTER_RECEIVER.test(router.text));
    const onto = isRouter ? routerOf(router).router : undefined;
    if (onto === undefined) return;
    const callee = unwrap(call.expression);
    // What a router is given is mounted on it, or a step of its (`app.use('/users', users)`), which `call` reads
    if (ts.isPropertyAccessExpression(callee) && (routerFramework(callee.expression) !== undefined || ROUTER_RECEIVER.test(lastNameOf(callee.expression)))) return;
    const loaded = loadedInPlace(callee);
    const name = loaded === undefined ? calleeRef(callee) : undefined;
    const to = loaded ?? (name === undefined || name.startsWith('.') || name === 'require' ? undefined : { router: name });
    if (!to) return;
    this.out.mounts.push({ ...to, onto, prefix: '', whole: true, ...(argument !== undefined ? { argument } : {}), loc: this.placed(call) });
    // Called for what it does to the router, a function of a package's may put anything before what follows
    if (ts.isExpressionStatement(call.parent) || ts.isAwaitExpression(call.parent)) this.runsFirst(onto, call, setUpBy(call, this.steps), { inOrder: true, setsUp: true });
    this.registeredOn(router);
  }

  /** A call that may mount something: what, on what, and under which prefix. */
  call(call: ts.CallExpression, on: ts.Expression, method: string, framework: HttpFramework): void {
    for (const turn of turnsAround(call)) this.givenTo(call, call.arguments.map(turn), on, method, framework);
  }

  private givenTo(call: ts.CallExpression, all: readonly ts.Expression[], on: ts.Expression, method: string, framework: HttpFramework): void {
    const [first, second] = all;
    if (!first) return;
    const onto = routerOf(on).router;
    if (onto === undefined) return;
    if (method === 'register' && framework === 'fastify') {
      const prefix = this.prefixOption(second);
      this.mount(call, onto, first, prefix);
      // A plugin of a package's adds what hooks it likes
      if (!ts.isFunctionLike(unwrap(first))) this.runsFirst(onto, call, setUpBy(first, this.steps), { setsUp: true });
    } else if (method === 'use' || (method === 'route' && framework === 'hono' && second)) {
      const at = stringValue(first) ?? this.text(first);
      // What is not a path is middleware, or a router mounted where its parent is
      const isPath = at !== undefined || (all.length > 1 && !ts.isIdentifier(unwrap(first)) && !ts.isCallExpression(unwrap(first)) && !ts.isFunctionLike(unwrap(first)));
      const given = all.slice(isPath ? 1 : 0);
      for (const mounted of given) {
        const placed = placedByKoaMount(mounted);
        if (placed) this.mount(call, onto, placed.router, placed.at === undefined ? '' : stringValue(placed.at) ?? this.text(placed.at));
        else this.mount(call, onto, mounted, isPath ? at : '');
      }
      if (method === 'use') this.runsFirst(onto, call, stepsOf(given, isPath ? this.steps : { ...this.steps, forEvery: true }), { inOrder: true }, isPath ? this.pathsOf(first, framework) : undefined);
    } else if (method === 'addHook' && framework === 'fastify' && second && ROUTE_HOOKS.some((hook) => hook === stringValue(first))) {
      this.runsFirst(onto, call, hookSteps(stringValue(first)!, [second], { ...this.steps, forEvery: true }), {});
    } else if (method === 'decorate' && framework === 'fastify' && second && stringValue(first) !== undefined) {
      const steps = stepsOf([second], { ...this.steps, inPlace: (fn, step) => this.steps.inPlace(fn, step, false) });
      if (steps.length > 0) this.out.keptSteps.push({ name: stringValue(first)!, onServer: true, steps, loc: this.loc(call) });
    } else return;
    this.registeredOn(on);
  }

  /** What is given to run before the routes of a router: under which paths, and whether only for what is registered after it. */
  private runsFirst(onto: string, call: ts.CallExpression, steps: readonly PassedFact[], how: Pick<RunsFirstFact, 'inOrder' | 'setsUp'>, paths?: Array<string | undefined>): void {
    const written = paths?.filter((path) => path !== undefined);
    // Under a path the code makes, or in one arm of a condition, it may run for a route or not
    const maybe = isConditional(call) || written?.length !== paths?.length;
    const loc = this.placed(call);
    for (const step of steps) this.out.runsFirst.push({ onto, ...(written && !maybe ? { paths: written } : {}), ...how, step: maybe ? Object.assign(step, { maybe: true as const }) : step, loc });
  }

  /** The paths something runs for, ending in `*` where what follows is theirs too: always, but in Hono, which says it. Undefined for one the code makes. */
  private pathsOf(first: ts.Expression, framework: HttpFramework): Array<string | undefined> {
    const x = unwrap(first);
    return (ts.isArrayLiteralExpression(x) ? [...x.elements] : [x]).map((e) => {
      const path = stringValue(e) ?? this.text(e);
      return path === undefined || framework === 'hono' || /\*\w*$/.test(path) ? path : `${path.replace(/\/$/, '')}/*`;
    });
  }

  /** The text a name of the file's is a constant for. */
  private text(e: ts.Expression): string | undefined {
    const x = unwrap(e);
    const kept = ts.isIdentifier(x) ? constantOf(x) : undefined;
    return kept && stringValue(kept);
  }

  private prefixOption(options: ts.Expression | undefined): string | undefined {
    if (!options) return '';
    const x = unwrap(options);
    if (!ts.isObjectLiteralExpression(x)) return undefined;
    for (const p of x.properties) {
      if (ts.isPropertyAssignment(p) && p.name.getText() === 'prefix') return stringValue(p.initializer) ?? this.text(p.initializer);
      if (ts.isShorthandPropertyAssignment(p) && p.name.text === 'prefix') return this.text(p.name);
      if (ts.isSpreadAssignment(p)) return undefined;
    }
    return '';
  }

  private mount(call: ts.CallExpression, onto: string, mounted: ts.Expression, prefix: string | undefined): void {
    const x = mountedAs(mounted);
    const as = this.namedAs(x);
    if (as) this.out.mounts.push({ ...as, onto, ...(prefix !== undefined ? { prefix } : {}), loc: this.placed(call) });
  }

  /** How what is mounted is found: by its key when the file makes it, by its name or its module when another does. */
  private namedAs(x: ts.Expression, followed = 0): Pick<RouterMountFact, 'router' | 'loads' | 'member' | 'returned'> | undefined {
    // What a function gives back, called there or where the name it is kept under is (`const api = routes()`)
    if (ts.isCallExpression(x) && routerFramework(x) === undefined && loadedInPlace(x) === undefined) {
      const maker = loadedInPlace(unwrap(x.expression)) ?? { router: calleeRef(x.expression) ?? '.' };
      return maker.router.startsWith('.') && !('loads' in maker) ? undefined : { ...maker, returned: true };
    }
    const made = ts.isIdentifier(x) && followed === 0 ? constantOf(x) : undefined;
    const value = made && unwrap(made);
    if (value && ts.isCallExpression(value) && routerFramework(value) === undefined && loadedInPlace(value) === undefined) return this.namedAs(value, followed + 1);
    const loaded = loadedInPlace(x);
    if (loaded !== undefined) return loaded;
    if (ts.isArrowFunction(x) || ts.isFunctionExpression(x)) {
      const handed = x.parameters[0];
      return handed && ts.isIdentifier(handed.name) ? { router: `${handed.name.text}@${this.loc(handed).line}` } : undefined;
    }
    if (madeInPlace(x)) {
      this.registeredOn(x);
      return { router: routerOf(x).router! };
    }
    let root: ts.Expression = x;
    while (ts.isPropertyAccessExpression(root)) root = unwrap(root.expression);
    const binding = ts.isIdentifier(root) ? declarationOf(root) : undefined;
    if (!binding) return undefined;
    if (moduleOf(binding) !== undefined || ts.isFunctionLike(binding)) return { router: x.getText() };
    // `const plugin = async (app) => …`: a function of the file, by its name
    if (ts.isVariableDeclaration(binding) && binding.initializer && ts.isFunctionLike(unwrap(binding.initializer))) return { router: x.getText() };
    const { router } = routerOf(x);
    return router === undefined || routerFramework(x) === undefined ? undefined : { router };
  }
}
