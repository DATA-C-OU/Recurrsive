/**
 * What a TypeScript or JavaScript file mounts where: `app.use('/api',
 * users)` (Express, Koa, Hono), `app.route('/api', users)` (Hono),
 * `app.register(plugin, { prefix: '/v1' })` (Fastify); and the names that
 * lead another file to each of its routers. ./mounted-routes.ts joins them.
 */

import ts from 'typescript';
import type { FactLocation, HttpFramework, RouterFact, RouterMountFact } from '@recurrsive/core';
import { routerFramework, routerOf } from './ts-routes.js';
import { constantOf, declarationOf, moduleOf, stringValue, unwrap } from './ts-syntax.js';

interface MountFacts {
  routers: RouterFact[];
  mounts: RouterMountFact[];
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

/** The module loaded in place by `require('./users')` or `import('./users')`. */
function loadedInPlace(e: ts.Expression): string | undefined {
  if (!ts.isCallExpression(e) || e.arguments.length !== 1) return undefined;
  const loads = e.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(e.expression) && e.expression.text === 'require');
  return loads ? stringValue(e.arguments[0]) : undefined;
}

/** The names a function is reached by: its own, the variable's that keeps it, or those of the module that gives it. */
function namesOfFunction(fn: ts.Node): string[] {
  if ((ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) && fn.name) return isDefault(fn) ? [fn.name.text, 'default'] : [fn.name.text, ...(ts.isFunctionExpression(fn) ? givenBy(fn) : [])];
  if (ts.isFunctionDeclaration(fn)) return isDefault(fn) ? ['default'] : [];
  return givenBy(fn);
}

const isDefault = (fn: ts.FunctionDeclaration | ts.FunctionExpression): boolean => ts.isFunctionDeclaration(fn) && fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) === true;

/** What an expression is kept as where it is written: `const routes = …`, `export default …`, `module.exports = …`. */
function givenBy(e: ts.Node): string[] {
  const parent = e.parent as ts.Node | undefined;
  if (!parent) return [];
  if (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent)) return givenBy(parent);
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return [parent.name.text];
  if (ts.isExportAssignment(parent)) return ['default'];
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && isModuleItself(parent.left)) return ['*'];
  return [];
}

/** `module.exports`, given the whole of what the module is. */
const isModuleItself = (e: ts.Expression): boolean => ts.isPropertyAccessExpression(e) && e.name.text === 'exports' && ts.isIdentifier(e.expression) && e.expression.text === 'module';

/** The name `module.exports` is given in a file, when it is given one. */
function moduleIs(sf: ts.SourceFile): string | undefined {
  for (const st of sf.statements) {
    if (!ts.isExpressionStatement(st) || !ts.isBinaryExpression(st.expression) || !isModuleItself(st.expression.left)) continue;
    const value = unwrap(st.expression.right);
    if (ts.isIdentifier(value)) return value.text;
  }
  return undefined;
}

export class MountRecorder {
  private readonly seen = new Set<string>();
  private readonly module: string | undefined;

  constructor(sf: ts.SourceFile, private readonly out: MountFacts, private readonly loc: (node: ts.Node) => FactLocation) {
    this.module = moduleIs(sf);
  }

  /** Something is registered on a router: another file reaches it by these names. */
  registeredOn(receiver: ts.Expression): void {
    const { router } = routerOf(receiver);
    let root = unwrap(receiver);
    while (ts.isCallExpression(root) || ts.isPropertyAccessExpression(root)) root = unwrap(root.expression);
    const binding = ts.isIdentifier(root) ? declarationOf(root) : undefined;
    if (router === undefined || !binding || this.seen.has(router)) return;
    this.seen.add(router);
    let known: string[] = [];
    if (ts.isVariableDeclaration(binding) && ts.isIdentifier(binding.name)) known = [binding.name.text];
    // Handed to a function, it is what the function is mounted as
    else if (ts.isParameter(binding)) known = binding.parent.parameters[0] === binding ? namesOfFunction(binding.parent) : [];
    if (this.module !== undefined && known.includes(this.module)) known.push('*');
    this.out.routers.push({ router, known, loc: this.loc(binding) });
  }

  /** A call that may mount something: what, on what, and under which prefix. */
  call(call: ts.CallExpression, on: ts.Expression, method: string, framework: HttpFramework): void {
    const [first, second] = call.arguments;
    if (!first) return;
    const onto = routerOf(on).router;
    if (onto === undefined) return;
    if (method === 'register' && framework === 'fastify') {
      const prefix = this.prefixOption(second);
      this.mount(call, onto, first, prefix);
    } else if (method === 'use' || (method === 'route' && framework === 'hono' && second)) {
      const at = stringValue(first) ?? this.text(first);
      // What is not a path is middleware, or a router mounted where its parent is
      const isPath = at !== undefined || (call.arguments.length > 1 && !ts.isIdentifier(unwrap(first)) && !ts.isCallExpression(unwrap(first)) && !ts.isFunctionLike(unwrap(first)));
      for (const mounted of call.arguments.slice(isPath ? 1 : 0)) {
        const placed = placedByKoaMount(mounted);
        if (placed) this.mount(call, onto, placed.router, placed.at === undefined ? '' : stringValue(placed.at) ?? this.text(placed.at));
        else this.mount(call, onto, mounted, isPath ? at : '');
      }
    } else return;
    this.registeredOn(on);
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
    if (as) this.out.mounts.push({ ...as, onto, ...(prefix !== undefined ? { prefix } : {}), loc: this.loc(call) });
  }

  /** How what is mounted is found: by its key when the file makes it, by its name or its module when another does. */
  private namedAs(x: ts.Expression): Pick<RouterMountFact, 'router' | 'loads'> | undefined {
    const loaded = loadedInPlace(x);
    if (loaded !== undefined) return { router: loaded, loads: true };
    if (ts.isArrowFunction(x) || ts.isFunctionExpression(x)) {
      const handed = x.parameters[0];
      return handed && ts.isIdentifier(handed.name) ? { router: `${handed.name.text}@${this.loc(handed).line}` } : undefined;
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
