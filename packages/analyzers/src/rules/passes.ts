/**
 * Questions about what a request passes through before a route's handler
 * (`EndpointFact.passes`). Each rule asks its own (does anything check the
 * body?), of every step on every way to the route, and is answered in one
 * of three: yes, no, or that it is not known. A rule that reports what is
 * missing speaks only of a route where the answer is no.
 *
 * A function of the project is read for what it does, whatever it is
 * called. A package's is known by the package: what it is for is in the
 * table below, and one that is not there is not known.
 */

import { addUnder } from '@recurrsive/core';
import type { EndpointFact, PassedFact, SymbolFact } from '@recurrsive/core';
import type { FactIndex } from './framework.js';

/** An answer nobody guesses: `unknown` where the code does not say. */
export type Answer = 'yes' | 'no' | 'unknown';

/** The answer for a request that has to pass several things: one yes is enough, and what is not known may be one. */
export function anyOf(answers: Iterable<Answer>): Answer {
  let all: Answer = 'no';
  for (const answer of answers) {
    if (answer === 'yes') return 'yes';
    if (answer === 'unknown') all = 'unknown';
  }
  return all;
}

/** The answer for a route that is reached in several ways: one way without is a way in. */
export function everyOf(answers: Iterable<Answer>): Answer {
  let all: Answer = 'yes';
  for (const answer of answers) {
    if (answer === 'no') return 'no';
    if (answer === 'unknown') all = 'unknown';
  }
  return all;
}

/**
 * Whether a request passes something, whichever way it reaches a route, by
 * what is asked of each step. Something that may or may not run there is not
 * known to. Where nothing reads what the framework runs first, nothing is
 * known to be passed.
 */
export function passes(e: EndpointFact, ask: (step: PassedFact) => Answer): Answer {
  if (!e.passes) return 'no';
  const asked = (step: PassedFact): Answer => {
    const answer = ask(step);
    return answer === 'yes' && step.maybe ? 'unknown' : answer;
  };
  return everyOf(e.passes.map((way) => anyOf(way.map(asked))));
}

// ── What packages are for ────────────────────────────────────────────────

/** Packages that check what a request sends, whole or by some of what they give. */
const CHECKS_REQUESTS: ReadonlyMap<string, ReadonlySet<string> | 'all'> = new Map<string, ReadonlySet<string> | 'all'>([
  ...[
    'celebrate', 'express-validator', 'express-openapi-validator', 'openapi-validator-middleware', 'express-zod-safe', 'zod-express-middleware', 'express-zod-api', 'express-joi-validation',
    'express-json-validator-middleware', 'express-jsonschema', 'express-validation', 'koa-body-validator', 'koa-oas3', 'koa-zod-router', 'nestjs-zod',
    '@hono/zod-validator', '@hono/valibot-validator', '@hono/standard-validator', '@hono/typebox-validator', '@hono/arktype-validator', '@hono/effect-validator', '@hono/ajv-validator', '@hono/conform-validator', '@hono/typia-validator', 'hono-openapi',
  ].map((name): [string, 'all'] => [name, 'all']),
  ['hono', new Set(['validator'])],
]);

/** Packages whose middleware does something else than check a body: what they do is known, and it is not that. */
const DOES_SOMETHING_ELSE: ReadonlySet<string> = new Set([
  // The frameworks, and what reads a body without checking it
  'express', 'koa', '@koa/router', 'koa-router', 'hono', '@hono/node-server', 'fastify', 'fastify-plugin', '@nestjs/core', '@nestjs/platform-express', '@nestjs/platform-fastify',
  'body-parser', 'koa-bodyparser', '@koa/bodyparser', 'koa-body', '@fastify/formbody', '@fastify/multipart', 'multer', '@koa/multer', 'express-fileupload', 'busboy', 'connect-busboy', 'express-xml-bodyparser',
  'express-async-errors', 'express-async-handler', 'express-async-router', 'koa-compose', 'koa-mount', 'koa-convert', 'express-unless', 'express-ws', 'koa-websocket', '@fastify/websocket', '@hono/node-ws', '@fastify/middie', '@fastify/express', '@fastify/sensible', '@fastify/awilix', '@fastify/env', '@fastify/redis', '@fastify/postgres', '@fastify/mongodb', '@fastify/mysql',
  // Headers, compression, limits, files
  'cors', '@koa/cors', '@fastify/cors', 'helmet', 'koa-helmet', '@fastify/helmet', 'hpp', 'nocache', 'compression', 'koa-compress', '@fastify/compress', '@fastify/etag', 'koa-etag', 'koa-conditional-get', '@fastify/caching', '@fastify/accepts',
  'express-rate-limit', 'express-slow-down', 'rate-limiter-flexible', 'koa-ratelimit', '@fastify/rate-limit', 'hono-rate-limiter', '@nestjs/throttler', '@upstash/ratelimit', '@fastify/under-pressure', '@fastify/circuit-breaker', 'connect-timeout', 'timeout-abort-controller',
  'serve-static', 'koa-static', 'koa-send', '@fastify/static', 'serve-favicon', 'koa-favicon', 'serve-index', 'connect-history-api-fallback', 'vite', 'webpack-dev-middleware', 'webpack-hot-middleware', 'connect-livereload',
  'express-http-proxy', 'http-proxy-middleware', '@fastify/http-proxy', '@fastify/reply-from', 'koa-proxies', 'method-override', 'koa-sslify', 'express-sslify', 'express-force-ssl', 'express-enforces-ssl', 'express-useragent', 'request-ip', '@supercharge/request-ip',
  // Who is asking, and what is kept of it
  'cookie-parser', '@fastify/cookie', 'koa-cookie', 'express-session', 'cookie-session', 'koa-session', 'koa-generic-session', '@fastify/session', '@fastify/secure-session', 'connect-flash',
  'passport', 'koa-passport', '@fastify/passport', '@nestjs/passport', '@nestjs/jwt', 'express-jwt', 'koa-jwt', '@fastify/jwt', '@fastify/auth', '@fastify/basic-auth', '@fastify/bearer-auth', '@fastify/oauth2', 'express-basic-auth', 'express-bearer-token', 'express-oauth2-jwt-bearer', 'express-openid-connect',
  '@clerk/express', '@clerk/fastify', '@clerk/hono', '@hono/clerk-auth', '@hono/stytch-auth', '@clerk/nextjs', '@clerk/clerk-sdk-node', 'next-auth', '@auth/express', '@auth/core', '@hono/auth-js', '@hono/oidc-auth', 'better-auth', '@auth0/nextjs-auth0', '@workos-inc/authkit-nextjs', 'iron-session', 'supertokens-node', '@kinde-oss/kinde-node-express',
  'csurf', 'csrf-csrf', 'csrf-sync', 'lusca', 'koa-csrf', '@fastify/csrf-protection', 'express-permissions', 'accesscontrol', '@casl/ability',
  // Logs, traces, descriptions, pages
  'morgan', 'koa-morgan', 'koa-logger', 'pino-http', 'koa-pino-logger', 'hono-pino', 'nestjs-pino', 'express-winston', 'koa-winston', 'express-pino-logger', 'response-time', 'koa-response-time', 'express-request-id', 'koa-requestid', '@fastify/request-context', 'express-http-context', 'cls-hooked', 'cls-rtracer', 'nestjs-cls',
  '@sentry/node', '@sentry/nestjs', '@sentry/hono', '@hono/sentry', 'dd-trace', 'newrelic', 'prom-client', 'express-prom-bundle', 'fastify-metrics', '@hono/prometheus', 'express-status-monitor', '@opentelemetry/instrumentation-express', '@fastify/otel', '@hono/otel',
  'swagger-ui-express', 'swagger-jsdoc', 'koa2-swagger-ui', '@fastify/swagger', '@fastify/swagger-ui', '@nestjs/swagger', '@hono/swagger-ui', '@scalar/express-api-reference', '@scalar/fastify-api-reference', '@scalar/nestjs-api-reference', '@scalar/hono-api-reference', 'redoc-express',
  '@fastify/view', 'express-handlebars', 'express-ejs-layouts', 'koa-views', '@koa/ejs', 'i18next-http-middleware', 'i18n', 'koa-i18n', 'errorhandler', 'koa-onerror', 'koa-json-error', 'koa-json', '@godaddy/terminus',
]);

/** The parts of a request a check is told to read by a word (`zValidator('query', schema)`, `celebrate({ params })`), or is named for (`query('page')`), and those that hold the body. */
const OTHER_PARTS: ReadonlySet<string> = new Set(['query', 'querystring', 'param', 'params', 'header', 'headers', 'cookie', 'cookies', 'signedCookies', 'response', 'path']);
const BODY_PARTS: ReadonlySet<string> = new Set(['body', 'json', 'form', 'formData', 'payload', 'requestBody']);

/** The words that say which part of a request a check reads: what it is made with, and its own name. */
const wordsOf = (step: PassedFact): string[] => [step.name.replace(/\(\)$/, ''), ...(step.with ?? [])];
const namesTheBody = (step: PassedFact): boolean => wordsOf(step).some((word) => BODY_PARTS.has(word));
/** Whether a check is told to read other parts of the request, and not the body. */
const readsAnotherPart = (step: PassedFact): boolean => !namesTheBody(step) && wordsOf(step).some((word) => OTHER_PARTS.has(word));

// ── Does anything check the body? ────────────────────────────────────────

/** What NestJS's own check of the body or do not; the rest of what it gives does something else. */
const NEST_COMMON = '@nestjs/common';
const CHECKS_DECLARED = 'ValidationPipe.transform';
/** It checks against a schema a parameter is given (`@Body({ schema })`) or its class carries, which nothing here reads. */
const CHECKS_A_SCHEMA = 'StandardSchemaValidationPipe.transform';
const CHECKS_A_VALUE = /^Parse\w+Pipe\.transform$/;

type BodyParameter = NonNullable<EndpointFact['bodyParameters']>[number];

/** Whether a check a package gives checks the body, or the one value of it a parameter is given. */
function packageChecks(step: PassedFact, parameter: BodyParameter | undefined): Answer {
  const name = step.name.replace(/\(\)$/, '');
  if (step.package === NEST_COMMON) {
    if (CHECKS_A_VALUE.test(name)) return 'yes';
    // It checks what it is handed against the class it is declared as, and lets through what is declared as none
    if (name === CHECKS_DECLARED) return parameter === undefined || parameter.declares === undefined ? 'unknown' : parameter.declares === 'class' ? 'yes' : 'no';
    return name === CHECKS_A_SCHEMA ? 'unknown' : 'no';
  }
  const checks = CHECKS_REQUESTS.get(step.package!);
  if (checks === 'all' || checks?.has(name)) return readsAnotherPart(step) ? 'no' : 'yes';
  return DOES_SOMETHING_ELSE.has(step.package!) || step.package!.startsWith('node:') ? 'no' : 'unknown';
}

/** Whether a function a request's body is handed to checks it there: the call followed as the call graph follows any, one call on. */
export function checksWhereHanded(handedTo: EndpointFact['bodyHandedTo'], file: string, from: string, ix: FactIndex): boolean {
  return (handedTo ?? []).some((handed) => ix.callGraph.resolve(file, from, handed.to).some((reached) => {
    const checked = ix.symbol(reached)?.checksHanded?.find((c) => c.parameter === handed.argument);
    return checked !== undefined && (handed.property === undefined || checked.properties?.includes(handed.property) === true);
  }));
}

/** What a function of the project takes the body from, or is handed it as: a pipe is handed the value, everything else the request. */
function functionChecks(fn: SymbolFact, step: PassedFact, ix: FactIndex): Answer {
  if (step.name.endsWith('.transform')) return fn.checksHanded?.some((c) => c.parameter === 0) ? 'yes' : 'no';
  const file = fn.loc.file;
  const from = fn.qualifiedName.slice(file.length + 1);
  if (fn.takesBody?.asTold) return readsAnotherPart(step) ? 'no' : namesTheBody(step) ? 'yes' : 'unknown';
  if (fn.takesBody) return (fn.takesBody.checked || checksWhereHanded(fn.takesBody.handedTo, file, from, ix)) && !readsAnotherPart(step) ? 'yes' : 'no';
  // It may leave the check to a function it calls, or give what a package makes (`(schema) => celebrate({ body: schema })`)
  const checking = ix.callGraph.callsOf(fn.qualifiedName).filter((edge) => ix.symbol(edge.to)?.takesBody?.checked === true);
  if (checking.length > 0) return checking.some((edge) => !edge.guessed) ? 'yes' : 'unknown';
  return packagesCalled(ix, fn.qualifiedName).some((name) => CHECKS_REQUESTS.get(name) === 'all') ? 'yes' : 'no';
}

/** The packages whose functions each function of a project calls, read once for a project. */
const packagesOf = new WeakMap<FactIndex, Map<string, string[]>>();
function packagesCalled(ix: FactIndex, fn: string): readonly string[] {
  let called = packagesOf.get(ix);
  if (!called) {
    packagesOf.set(ix, called = new Map());
    const from = new Map<string, string>();
    for (const imp of ix.facts.imports) if (imp.kind === 'package' && imp.packageName) for (const local of Object.keys(imp.bindings ?? {})) from.set(`${imp.file}\0${local}`, imp.packageName);
    for (const call of ix.facts.calls) {
      const name = from.get(`${call.loc.file}\0${call.to.split('.', 1)[0]}`);
      if (name !== undefined) addUnder(called, `${call.loc.file}#${call.from}`, name);
    }
  }
  return called.get(fn) ?? [];
}

/** Whether something a request passes checks the body, or the one value of it a parameter is given. */
function stepChecksBody(step: PassedFact, parameter: BodyParameter | undefined, ix: FactIndex): Answer {
  if (step.beforeBody || (step.parameter !== undefined && step.parameter !== parameter?.at)) return 'no';
  if (step.package !== undefined) return packageChecks(step, parameter);
  // A function of another package of the workspace is the call graph's to find
  const name = step.name.replace(/\(\)$/, '');
  const nodes = step.runs !== undefined ? [step.runs] : name === '' || name.includes('.') ? [] : ix.callGraph.resolve(step.loc.file, '', name);
  const functions = nodes.flatMap((node) => ix.symbol(node) ?? []);
  return functions.length > 0 ? anyOf(functions.map((fn) => functionChecks(fn, step, ix))) : 'unknown';
}

/** Whether something a request passes before the handler checks its body, whichever way it comes: each value of it, where the handler is given several. */
export function bodyCheckedFirst(e: EndpointFact, ix: FactIndex): Answer {
  const parameters = e.bodyParameters?.length ? e.bodyParameters : [undefined];
  return everyOf(parameters.map((parameter) => passes(e, (step) => stepChecksBody(step, parameter, ix))));
}
