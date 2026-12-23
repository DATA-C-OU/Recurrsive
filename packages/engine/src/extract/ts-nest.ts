/**
 * NestJS controllers, read for the routes they declare.
 */

import ts from 'typescript';
import { stableId } from '@recurrsive/core';
import type { FactLocation } from '@recurrsive/core';
import { MAX_ROUTES } from '../reading.js';
import { objectProps, propName } from './ts-options.js';
import { constantOf, declarationOf, moduleOf, unwrap } from './ts-syntax.js';
import type { TsFileFacts } from './typescript.js';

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

/** Whether a controller or a method sends what it is given through a pipe: `@UsePipes(new ValidationPipe())`. */
const usesPipes = (node: ts.HasDecorators): boolean => (ts.getDecorators(node) ?? []).some((d) => {
  const said = nestDecorator(d);
  return said?.name === 'UsePipes' && said.arg !== undefined;
});

/** A controller as its methods' routes need it: the class, the name its routes are grouped under, and the paths it is mounted at. */
interface Controller {
  cls: ts.ClassDeclaration;
  router: string;
  prefixes: string[];
}

/** What a method says of every route it declares: its handler, whether what it is given is checked, whether it reads a body, its version, whether it is hidden. */
function methodSays(sf: ts.SourceFile, path: string, { cls }: Controller, m: ts.MethodDeclaration) {
  const params = m.parameters.map((p) => ({ text: p.getText(sf), decorators: (ts.getDecorators(p) ?? []).map((pd) => pd.getText(sf)) }));
  const given = params.flatMap((p, at) => (p.decorators.some((pd) => /^@(Body|Query|Param|Headers)\b/.test(pd)) ? [at] : []));
  const version = nestVersion(m) ?? nestVersion(cls);
  return {
    handler: `${path}#${cls.name?.text ?? 'Controller'}.${propName(m.name) ?? ''}`,
    ...(saysExcluded(cls) || saysExcluded(m) ? { hidden: true as const } : {}),
    ...(version ? { version } : {}),
    // A pipe on the parameter, on the method or on the controller is what checks what the route is given
    hasValidation: usesPipes(cls) || usesPipes(m) || params.some((p) => p.decorators.some((pd) => /Body|Query|Param/.test(pd)) && /Pipe|Dto/.test(p.text)),
    ...(given.length > 0 ? { inputParameters: given } : {}),
    readsBody: params.some((p) => p.decorators.some((pd) => /^@Body\b/.test(pd))) ? 'present' as const : 'absent' as const,
  };
}

/** The routes one method of a controller declares: each of its route decorators, under each of the controller's paths. */
function methodRoutes(sf: ts.SourceFile, path: string, loc: (n: ts.Node) => FactLocation, out: TsFileFacts, ctrl: Controller, m: ts.MethodDeclaration): void {
  const routes = (ts.getDecorators(m) ?? []).flatMap((d) => {
    const said = nestDecorator(d);
    return said && NEST_ROUTE.test(said.name) ? [said] : [];
  });
  if (routes.length === 0) return;
  const says = methodSays(sf, path, ctrl, m);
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
        out.endpoints.push({ id, method, path: route, framework: 'nestjs', router: ctrl.router, loc: loc(m), ...says });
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
export function extractNest(sf: ts.SourceFile, path: string, loc: (n: ts.Node) => FactLocation, out: TsFileFacts): void {
  for (const st of sf.statements) {
    if (!ts.isClassDeclaration(st)) continue;
    const said = ts.getDecorators(st)?.map((d) => nestDecorator(d)).find((d) => d?.name === 'Controller');
    if (!said) continue;
    const ctrl: Controller = { cls: st, router: `${st.name?.text ?? 'Controller'}@${loc(st).line}`, prefixes: nestPaths(said.arg) ?? [''] };
    for (const m of st.members) {
      if (ts.isMethodDeclaration(m)) methodRoutes(sf, path, loc, out, ctrl, m);
    }
  }
}
