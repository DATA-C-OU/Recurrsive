/**
 * NestJS controllers, read for the routes they declare.
 */

import ts from 'typescript';
import { appendAll, stableId } from '@recurrsive/core';
import type { KeptStepsFact, PassedFact } from '@recurrsive/core';
import { MAX_ROUTES } from '../reading.js';
import { checkedParameters, checksInput, handsBodyTo } from './ts-input.js';
import { objectProps, propName } from './ts-options.js';
import { isConditional, setUpBy, stepsOf, type StepReader } from './ts-passed.js';
import { bindingNames, constantOf, declarationOf, isCallback, keptAs, moduleOf, stringValue, unwrap } from './ts-syntax.js';
import type { FileFacts } from './file-facts.js';

const NEST_ROUTE = /^(Get|Post|Put|Patch|Delete|Head|Options|All)$/;

/** A decorator of a Nest package as its import names it (an alias read through), or undefined: another package's `@Get` is not a route. */
function nestDecorator(d: ts.Decorator, from: '@nestjs/common' | '@nestjs/swagger' = '@nestjs/common'): { name: string; arg?: ts.Expression } | undefined {
  if (!ts.isCallExpression(d.expression) || !ts.isIdentifier(d.expression.expression)) return undefined;
  const binding = declarationOf(d.expression.expression);
  if (!binding || !ts.isImportSpecifier(binding) || moduleOf(binding) !== from) return undefined;
  return { name: (binding.propertyName ?? binding.name).text, arg: d.expression.arguments[0] };
}

/** Whether a class or a method says it is not in the description @nestjs/swagger builds (`@ApiExcludeController()`, `@ApiExcludeEndpoint()`; given `false`, it is). */
const saysExcluded = (node: ts.HasDecorators): boolean => (ts.getDecorators(node) ?? []).some((d) => {
  const said = nestDecorator(d, '@nestjs/swagger');
  return said !== undefined && /^ApiExclude(Controller|Endpoint)$/.test(said.name) && said.arg?.kind !== ts.SyntaxKind.FalseKeyword;
});

/** The paths a Nest decorator is given: none is the empty path, a list is each of them, an object says it as `path`. Undefined when they cannot be read here. */
function nestPaths(arg: ts.Expression | undefined): string[] | undefined {
  if (!arg) return [''];
  const node = unwrap(arg);
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isIdentifier(node)) {
    const value = constantOf(node);
    return value && nestPaths(value);
  }
  if (ts.isArrayLiteralExpression(node)) {
    const each = node.elements.map(nestPaths);
    return each.every((p) => p !== undefined) ? each.flat() : undefined;
  }
  if (ts.isObjectLiteralExpression(node)) {
    const given = node.properties.find((p) => p.name && propName(p.name) === 'path');
    if (!given) return [''];
    return ts.isPropertyAssignment(given) ? nestPaths(given.initializer) : undefined;
  }
  return undefined;
}

/** The texts a decorator is given: one, or each of a list. None when it is given none that can be read here. */
function nestTexts(arg: ts.Expression | undefined): string[] {
  const node = arg && unwrap(arg);
  if (!node) return [];
  if (ts.isStringLiteralLike(node)) return [node.text];
  return ts.isArrayLiteralExpression(node) ? node.elements.flatMap((e) => nestTexts(e)) : [];
}

/** The version a controller or a method answers under: `@Version('2')`, or `version` in what `@Controller({ … })` is given. */
function nestVersion(node: ts.HasDecorators): string | undefined {
  for (const d of ts.getDecorators(node) ?? []) {
    const said = nestDecorator(d);
    const given = said?.name === 'Version' ? said.arg : said?.name === 'Controller' ? objectProps(said.arg).get('version') : undefined;
    const versions = nestTexts(given);
    if (versions.length > 0) return versions.join(',');
  }
  return undefined;
}

/** What runs around a handler, in the order NestJS runs them, with the method of each that does. */
const RUNS = { Guards: 'canActivate', Interceptors: 'intercept', Pipes: 'transform' } as const;
type Runs = (typeof RUNS)[keyof typeof RUNS];

/**
 * The steps made of what NestJS is given to run: a class, an object of one,
 * or what a function gives (`AuthGuard('jwt')`), each by the method that
 * runs (`TrimPipe.transform`).
 */
function classSteps(given: readonly ts.Expression[], method: Runs | 'use', reader: StepReader): PassedFact[] {
  return given.flatMap((one): PassedFact[] => {
    const e = unwrap(ts.isSpreadElement(one) ? one.expression : one);
    if (ts.isArrayLiteralExpression(e)) return classSteps(e.elements, method, reader);
    const kept = ts.isIdentifier(e) ? constantOf(e) : undefined;
    if (kept && ts.isNewExpression(unwrap(kept))) return classSteps([kept], method, reader);
    // Middleware may be a function too, and is then read as any other's
    if (method === 'use' && !ts.isIdentifier(e)) return stepsOf([e], reader);
    const [step] = stepsOf([e], reader);
    if (!step) return [];
    const { given: _madeWith, ...written } = step;
    return [{ ...written, name: ts.isCallExpression(e) ? step.name : `${step.name.replace(/\(\)$/, '')}.${method}` }];
  });
}

/**
 * What a controller or a method makes a request pass through
 * (`@UseGuards(AuthGuard('jwt'))`, `@UsePipes(new ValidationPipe())`), and
 * the decorators of its own that may (`@Auth('admin')`, made with
 * `applyDecorators`), which another file says.
 */
const decoratedSteps = (node: ts.HasDecorators, reader: StepReader): PassedFact[] => (ts.getDecorators(node) ?? []).flatMap((d): PassedFact[] => {
  const kind = nestDecorator(d)?.name.match(/^Use(Guards|Interceptors|Pipes)$/)?.[1] as keyof typeof RUNS | undefined;
  if (kind) return ts.isCallExpression(d.expression) ? classSteps(d.expression.arguments, RUNS[kind], reader) : [];
  const own = ts.isCallExpression(d.expression) ? d.expression.expression : d.expression;
  const binding = ts.isIdentifier(own) ? declarationOf(own) : undefined;
  const from = binding && moduleOf(binding);
  return binding && !from?.startsWith('@nestjs/') ? [{ name: `@${(own as ts.Identifier).text}`, loc: reader.loc(d) }] : [];
});

/** Types nothing is known of when the code runs, but for their kind: a pipe has nothing to check a value declared as one against. */
const SAYS_NOTHING: ReadonlySet<string> = new Set(['any', 'unknown', 'object', 'Object', 'string', 'String', 'number', 'Number', 'boolean', 'Boolean', 'Array', 'Record', 'Partial', 'Pick', 'Omit', 'Buffer', 'never', 'void']);

/** Whether a declared type is a shape by how it is written: a list, a union, one written in place, a type of the language, or a name imported as a type alone, which is gone when the code runs. */
function isShape(type: ts.TypeNode | undefined): boolean {
  if (!type || !ts.isTypeReferenceNode(type)) return true;
  let root = type.typeName;
  while (ts.isQualifiedName(root)) root = root.left;
  if (SAYS_NOTHING.has(root.text)) return true;
  const binding = declarationOf(root);
  if (!binding) return false;
  return (ts.isImportSpecifier(binding) && (binding.isTypeOnly || binding.parent.parent.isTypeOnly)) || (ts.isImportClause(binding) && binding.isTypeOnly) || (ts.isNamespaceImport(binding) && binding.parent.isTypeOnly);
}

/** What a method takes of the request's body: at which of its parameters, declared as what, and through which pipes of the parameter's own (`@Body('age', ParseIntPipe) age: number`). */
function bodyTaken(m: ts.MethodDeclaration): Array<{ parameter: ts.ParameterDeclaration; at: number; pipes: readonly ts.Expression[] }> {
  return m.parameters.flatMap((parameter, at) => (ts.getDecorators(parameter) ?? []).flatMap((d) => {
    if (nestDecorator(d)?.name !== 'Body' || !ts.isCallExpression(d.expression)) return [];
    // `@Body('name', …pipes)` takes one value of the body; `@Body(…pipes)` the whole of it
    return [{ parameter, at, pipes: d.expression.arguments.filter((a) => stringValue(a) === undefined && !ts.isObjectLiteralExpression(unwrap(a))) }];
  }));
}

/** A controller as its methods' routes need it: the class, the name its routes are grouped under, and the paths it is mounted at. */
interface Controller {
  cls: ts.ClassDeclaration;
  router: string;
  prefixes: string[];
}

/** What a method says of every route it declares: its handler, what a request passes through before it, whether it reads a body and checks it, its version, whether it is hidden. */
function methodSays(sf: ts.SourceFile, path: string, { cls }: Controller, m: ts.MethodDeclaration, reader: StepReader) {
  const given = m.parameters.flatMap((p, at) => ((ts.getDecorators(p) ?? []).some((pd) => /^@(Body|Query|Param|Headers)\b/.test(pd.getText(sf))) ? [at] : []));
  const version = nestVersion(m) ?? nestVersion(cls);
  const body = bodyTaken(m);
  // The method's own code may say what a body may be: a schema's check, or a check of what it was handed
  const checked = checksInput(m) || checkedParameters(m).some((c) => body.some((b) => b.at === c.parameter));
  const names = body.flatMap(({ parameter }) => bindingNames(parameter.name));
  const handed = body.length > 0 && !checked ? handsBodyTo(m, 'nestjs', names) : [];
  const passed = [...decoratedSteps(cls, reader), ...decoratedSteps(m, reader), ...body.flatMap((b) => classSteps(b.pipes, RUNS.Pipes, reader).map((step) => ({ ...step, parameter: b.at })))];
  return {
    handler: `${path}#${cls.name?.text ?? 'Controller'}.${propName(m.name) ?? ''}`,
    ...(saysExcluded(cls) || saysExcluded(m) ? { hidden: true as const } : {}),
    ...(version ? { version } : {}),
    hasValidation: checked,
    passes: [passed],
    ...(body.length > 0 ? { bodyParameters: body.map(({ parameter, at }) => ({ at, type: parameter.type?.getText(sf) ?? 'any', ...(isShape(parameter.type) ? { declares: 'shape' as const } : {}) })) } : {}),
    ...(handed.length > 0 ? { bodyHandedTo: handed } : {}),
    ...(given.length > 0 ? { inputParameters: given } : {}),
    readsBody: body.length > 0 ? 'present' as const : 'absent' as const,
  };
}

/** The routes one method of a controller declares: each of its route decorators, under each of the controller's paths. */
function methodRoutes(sf: ts.SourceFile, path: string, reader: StepReader, out: FileFacts, ctrl: Controller, m: ts.MethodDeclaration): void {
  const routes = (ts.getDecorators(m) ?? []).flatMap((d) => {
    const said = nestDecorator(d);
    return said && NEST_ROUTE.test(said.name) ? [said] : [];
  });
  if (routes.length === 0) return;
  const says = methodSays(sf, path, ctrl, m, reader);
  for (const info of routes) {
    const method = info.name.toUpperCase();
    const owns = nestPaths(info.arg) ?? [];
    // A controller's paths multiply by each method's: past what a whole project is read to have, the file is not one to read route by route
    if (out.endpoints.length + ctrl.prefixes.length * owns.length > MAX_ROUTES) throw new Error(`its controllers lead to more than ${MAX_ROUTES.toLocaleString('en')} routes`);
    for (const prefix of ctrl.prefixes) {
      for (const own of owns) {
        const route = `/${[prefix, own].filter(Boolean).join('/')}`.replace(/\/+/g, '/');
        // Two versions of one path are two routes: the version is part of which route it is
        const id = says.version ? stableId('endpoint', path, method, route, says.version) : stableId('endpoint', path, method, route);
        out.endpoints.push({ id, method, path: route, framework: 'nestjs', router: ctrl.router, loc: reader.loc(m), ...says });
      }
    }
  }
}

/**
 * NestJS: `@Controller('x')` on a class and `@Get('y')` on its methods, by
 * what the decorators are, not by what else the file imports (a controller
 * often takes express's `Response`). A controller's path that cannot be read
 * here (a value of another file) is left out of its routes' paths, as a
 * router's mount path is; a method's own makes the route unreadable.
 */
export function extractNest(sf: ts.SourceFile, path: string, reader: StepReader, out: FileFacts): void {
  for (const st of sf.statements) {
    if (!ts.isClassDeclaration(st)) continue;
    const said = ts.getDecorators(st)?.map((d) => nestDecorator(d)).find((d) => d?.name === 'Controller');
    if (!said) continue;
    const ctrl: Controller = { cls: st, router: `${st.name?.text ?? 'Controller'}@${reader.loc(st).line}`, prefixes: nestPaths(said.arg) ?? [''] };
    for (const m of st.members) {
      if (ts.isMethodDeclaration(m)) methodRoutes(sf, path, reader, out, ctrl, m);
    }
  }
}

/** What NestJS gives a file under a name, by its import: `APP_PIPE` of `@nestjs/core`, whatever the file calls it. */
function fromNest(name: ts.Expression): string | undefined {
  const x = unwrap(name);
  const binding = ts.isIdentifier(x) ? declarationOf(x) : undefined;
  return binding && ts.isImportSpecifier(binding) && moduleOf(binding)?.startsWith('@nestjs/') ? (binding.propertyName ?? binding.name).text : undefined;
}

/** What makes an application answer requests, called on it. */
const STARTS: ReadonlySet<string> = new Set(['listen', 'listenAsync', 'init', 'getHttpAdapter', 'getHttpServer', 'startAllMicroservices']);

/**
 * Whether an application made here answers requests, as far as the file
 * shows: it is started, or given to whoever called. One only looked at (to
 * write the description of the API, to seed a database) answers none.
 */
function answersRequests(made: ts.CallExpression): boolean {
  let at: ts.Node = made;
  while (ts.isAwaitExpression(at.parent) || ts.isParenthesizedExpression(at.parent) || ts.isAsExpression(at.parent)) at = at.parent;
  const kept = at.parent;
  if (!ts.isVariableDeclaration(kept) || !ts.isIdentifier(kept.name)) return true;
  const name = kept.name;
  let answers = false;
  const visit = (n: ts.Node): void => {
    if (answers) return;
    if (ts.isIdentifier(n) && n !== name && n.text === name.text && declarationOf(n) === kept) {
      const use = n.parent;
      answers = ts.isPropertyAccessExpression(use) ? STARTS.has(use.name.text) : !ts.isCallExpression(use);
    }
    ts.forEachChild(n, visit);
  };
  visit(made.getSourceFile());
  return answers;
}

/** The properties a provider is written with: `provide`, what it uses, `inject`, `scope`, and room for more. */
const MOST_OF_A_PROVIDER = 8;

/** What a provider's factory gives, where it is written: what it returns, or nothing when that is not made there. */
function givenByFactory(factory: ts.Expression | undefined): ts.Expression[] {
  const fn = factory && unwrap(factory);
  if (!fn || !isCallback(fn)) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  return fn.body.statements.flatMap((st) => (ts.isReturnStatement(st) && st.expression ? [st.expression] : []));
}

type ApplicationFacts = Pick<FileFacts, 'routers' | 'runsFirst' | 'keptSteps'>;

/** What a provider of `APP_GUARD`, `APP_PIPE` or `APP_INTERCEPTOR`, in any module, has every request pass through. */
function providedSteps(node: ts.ObjectLiteralExpression, reader: StepReader): PassedFact[] {
  const provider = objectProps(node);
  const provided = provider.get('provide');
  const kind = provided && fromNest(provided)?.match(/^APP_(GUARD|INTERCEPTOR|PIPE)$/)?.[1];
  if (!kind) return [];
  const method = kind === 'GUARD' ? RUNS.Guards : kind === 'PIPE' ? RUNS.Pipes : RUNS.Interceptors;
  const one = provider.get('useClass') ?? provider.get('useValue') ?? provider.get('useExisting');
  const steps = classSteps(one ? [one] : givenByFactory(provider.get('useFactory')), method, reader);
  return steps.length > 0 ? steps : [{ name: '', loc: reader.loc(node) }];
}

/** What a decorator of the project's own is made of (`applyDecorators(UseGuards(AuthGuard), …)`), under its name. */
function composedDecorator(call: ts.CallExpression, reader: StepReader): KeptStepsFact[] {
  const name = madeInside(call);
  const steps = call.arguments.flatMap((a) => {
    const said = unwrap(a);
    const kind = ts.isCallExpression(said) ? fromNest(said.expression)?.match(/^Use(Guards|Interceptors|Pipes)$/)?.[1] as keyof typeof RUNS | undefined : undefined;
    return kind && ts.isCallExpression(said) ? classSteps(said.arguments, RUNS[kind], reader) : [];
  });
  return name !== undefined && steps.length > 0 ? [{ name, steps, loc: reader.loc(call) }] : [];
}

/** What a module's `consumer.apply(Logger).exclude(…).forRoutes('cats', CatsController)` has requests pass through: for which routes is NestJS's to say, unless it is all. */
function consumerSteps(forRoutes: ts.CallExpression, on: ts.Expression, reader: StepReader): PassedFact[] {
  let from: ts.Expression = on;
  let excluded = false;
  while (ts.isCallExpression(from) && ts.isPropertyAccessExpression(from.expression) && from.expression.name.text !== 'apply') {
    excluded ||= from.expression.name.text === 'exclude';
    from = from.expression.expression;
  }
  if (!ts.isCallExpression(from) || !ts.isPropertyAccessExpression(from.expression)) return [];
  const forAll = !excluded && forRoutes.arguments.some((a) => /^\/?(\*|\{\*\w+\}|\(\.\*\))$/.test(stringValue(a) ?? ''));
  return classSteps(from.arguments, 'use', reader).map((step) => (forAll ? step : { ...step, maybe: true as const }));
}

/** What a method called on an application, or on a module's consumer, has requests pass through (`app.useGlobalPipes(…)`, `app.use('/cats', check)`). */
function calledSteps(call: ts.CallExpression, name: string, on: ts.Expression, reader: StepReader): PassedFact[] {
  const kind = name.match(/^useGlobal(Guards|Interceptors|Pipes)$/)?.[1] as keyof typeof RUNS | undefined;
  if (kind) return classSteps(call.arguments, RUNS[kind], reader);
  if (name === 'forRoutes') return consumerSteps(call, on, reader);
  if (name !== 'use' || !isApplication(on)) return [];
  return stepsOf(call.arguments, reader).map((step) => (stringValue(call.arguments[0]) === undefined ? step : { ...step, maybe: true }));
}

/** What a class runs by the methods it has from another (`class GlobalPipe extends ValidationPipe`), under its own name: what it writes itself comes before. */
function inheritedSteps(cls: ts.ClassLikeDeclaration, reader: StepReader): KeptStepsFact[] {
  const base = cls.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression;
  if (!base || !cls.name) return [];
  const loc = reader.loc(cls);
  return Object.values(RUNS).map((method) => ({ name: `${cls.name!.text}.${method}`, steps: classSteps([base], method, reader), loc }));
}

/** Whether an application is handed to a function for what that does to it: it may be made to run anything first. */
const isSetUp = (call: ts.CallExpression): boolean =>
  call.arguments[0] !== undefined && isApplication(call.arguments[0]) && (ts.isExpressionStatement(call.parent) || ts.isAwaitExpression(call.parent));

/**
 * What a file says of a whole NestJS application: that it makes one, which
 * answers with the controllers its modules load, and what every request
 * passes through (`app.useGlobalPipes(…)`, `app.use(…)`, a provider of
 * `APP_GUARD` in any module, a module's `consumer.apply(…)`); and what a
 * decorator of the project's own is made of, and a class of its own runs by
 * the one it is made from. Asked of each node of the file.
 */
export function nestApplication(node: ts.Node, reader: StepReader, out: ApplicationFacts): void {
  const everywhere = (steps: readonly PassedFact[]): void => { for (const step of steps) out.runsFirst.push({ step: isConditional(node) ? { ...step, maybe: true } : step, loc: reader.loc(node) }); };
  if (ts.isObjectLiteralExpression(node)) {
    if (node.properties.length <= MOST_OF_A_PROVIDER) everywhere(providedSteps(node, reader));
    return;
  }
  if (ts.isClassLike(node)) appendAll(out.keptSteps, inheritedSteps(node, reader));
  if (!ts.isCallExpression(node)) return;
  if (ts.isIdentifier(node.expression) && fromNest(node.expression) === 'applyDecorators') {
    appendAll(out.keptSteps, composedDecorator(node, reader));
    return;
  }
  if (isSetUp(node)) for (const step of setUpBy(node, reader)) out.runsFirst.push({ setsUp: true, step, loc: reader.loc(node) });
  if (!ts.isPropertyAccessExpression(node.expression)) return;
  const { name, expression: on } = node.expression;
  if (name.text === 'create' && fromNest(on) === 'NestFactory') {
    if (answersRequests(node)) out.routers.push({ router: `NestFactory@${reader.loc(node).line}`, known: [], loadsRoutes: true, loc: reader.loc(node) });
  } else everywhere(calledSteps(node, name.text, on, reader));
}

/** The function a call is what it gives, by its name: the decorator `applyDecorators` makes. */
function madeInside(call: ts.CallExpression): string | undefined {
  for (let at: ts.Node | undefined = call.parent; at; at = at.parent) {
    if (ts.isFunctionDeclaration(at)) return at.name?.text;
    if (isCallback(at) || ts.isVariableDeclaration(at)) {
      const [name] = ts.isVariableDeclaration(at) && ts.isIdentifier(at.name) ? [at.name.text] : keptAs(at);
      if (name !== undefined) return name;
    }
  }
  return undefined;
}

/** Whether a name is a NestJS application: what `NestFactory.create` gave, or a parameter declared as one. */
function isApplication(e: ts.Expression): boolean {
  const x = unwrap(e);
  const binding = ts.isIdentifier(x) ? declarationOf(x) : undefined;
  if (!binding) return false;
  if (ts.isParameter(binding)) return /^Nest\w*Application|^INestApplication/.test(binding.type?.getText() ?? '');
  let made = ts.isVariableDeclaration(binding) ? binding.initializer : undefined;
  while (made && (ts.isAwaitExpression(made) || ts.isParenthesizedExpression(made))) made = made.expression;
  return made !== undefined && ts.isCallExpression(made) && ts.isPropertyAccessExpression(made.expression) && fromNest(made.expression.expression) === 'NestFactory';
}
