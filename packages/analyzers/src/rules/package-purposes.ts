/**
 * What the packages a request passes through are for, said once for each:
 * whether they check what it sends, ask who is calling, or do neither. Each
 * question about a request (`passes.ts`) reads this one table, so a package
 * known to one is known to all. One that is not here is not known.
 */

/** `checks`: refuses a request for what it sends. `asks`: refuses one for who sends it, or for what they may do. `neither`: anything else, a session that is kept or a body that is read included. */
export type Purpose = 'checks' | 'asks' | 'neither';

/** What a package is for, whatever is taken from it; or by the name of what is taken, and `rest` for the others. */
type Purposes = Purpose | { by: Readonly<Record<string, Purpose>>; rest: Purpose };

const all = (purpose: Purposes, names: string): Array<[string, Purposes]> => names.trim().split(/\s+/).map((name) => [name, purpose]);

const PACKAGES: ReadonlyMap<string, Purposes> = new Map([
  ...all('checks', `
    celebrate express-validator express-openapi-validator openapi-validator-middleware express-zod-safe zod-express-middleware express-zod-api express-joi-validation
    express-json-validator-middleware express-jsonschema express-validation koa-body-validator koa-oas3 koa-zod-router nestjs-zod
    @hono/zod-validator @hono/valibot-validator @hono/standard-validator @hono/typebox-validator @hono/arktype-validator @hono/effect-validator @hono/ajv-validator @hono/conform-validator
    @hono/typia-validator hono-openapi`),

  // Who is calling, and what they may do
  ...all('asks', `
    @nestjs/passport express-jwt koa-jwt @fastify/auth @fastify/basic-auth @fastify/bearer-auth express-basic-auth express-oauth2-jwt-bearer express-openid-connect
    @clerk/express @clerk/fastify @clerk/hono @hono/clerk-auth @hono/stytch-auth @clerk/nextjs @clerk/clerk-sdk-node @hono/auth-js @hono/oidc-auth @auth0/nextjs-auth0 @workos-inc/authkit-nextjs
    supertokens-node @kinde-oss/kinde-node-express express-permissions accesscontrol @casl/ability`),
  ...all({ by: { authenticate: 'asks', authorize: 'asks' }, rest: 'neither' }, 'passport koa-passport @fastify/passport'),
  ['hono', { by: { validator: 'checks', basicAuth: 'asks', bearerAuth: 'asks', jwt: 'asks', jwk: 'asks' }, rest: 'neither' }],

  // The frameworks, and what reads a body without checking it
  ...all('neither', `
    express koa @koa/router koa-router @hono/node-server fastify fastify-plugin @nestjs/core @nestjs/platform-express @nestjs/platform-fastify
    body-parser koa-bodyparser @koa/bodyparser koa-body @fastify/formbody @fastify/multipart multer @koa/multer express-fileupload busboy connect-busboy express-xml-bodyparser
    express-async-errors express-async-handler express-async-router koa-compose koa-mount koa-convert express-unless express-ws koa-websocket @fastify/websocket @hono/node-ws
    finale-rest @fastify/middie @fastify/express @fastify/sensible @fastify/awilix @fastify/env @fastify/redis @fastify/postgres @fastify/mongodb @fastify/mysql`),
  // Headers, compression, limits, files
  ...all('neither', `
    cors @koa/cors @fastify/cors helmet koa-helmet @fastify/helmet hpp nocache compression koa-compress @fastify/compress @fastify/etag koa-etag koa-conditional-get @fastify/caching @fastify/accepts
    express-rate-limit express-slow-down rate-limiter-flexible koa-ratelimit @fastify/rate-limit hono-rate-limiter @nestjs/throttler @upstash/ratelimit @fastify/under-pressure @fastify/circuit-breaker
    connect-timeout timeout-abort-controller serve-static koa-static koa-send @fastify/static serve-favicon koa-favicon serve-index connect-history-api-fallback vite webpack-dev-middleware
    webpack-hot-middleware connect-livereload express-http-proxy http-proxy-middleware @fastify/http-proxy @fastify/reply-from koa-proxies method-override
    koa-sslify express-sslify express-force-ssl express-enforces-ssl express-useragent request-ip @supercharge/request-ip`),
  // What is kept of who is calling, which refuses nobody by itself, and where a request may come from
  ...all('neither', `
    cookie-parser @fastify/cookie koa-cookie express-session cookie-session koa-session koa-generic-session @fastify/session @fastify/secure-session connect-flash iron-session
    @nestjs/jwt @fastify/jwt @fastify/oauth2 express-bearer-token next-auth @auth/express @auth/core better-auth
    csurf csrf-csrf csrf-sync lusca koa-csrf @fastify/csrf-protection`),
  // Logs, traces, descriptions, pages
  ...all('neither', `
    morgan koa-morgan koa-logger pino-http koa-pino-logger hono-pino nestjs-pino express-winston koa-winston express-pino-logger response-time koa-response-time express-request-id koa-requestid
    @fastify/request-context express-http-context cls-hooked cls-rtracer nestjs-cls
    @sentry/node @sentry/nestjs @sentry/hono @hono/sentry dd-trace newrelic prom-client express-prom-bundle fastify-metrics @hono/prometheus express-status-monitor
    @opentelemetry/instrumentation-express @fastify/otel @hono/otel
    swagger-ui-express swagger-jsdoc koa2-swagger-ui @fastify/swagger @fastify/swagger-ui @nestjs/swagger @hono/swagger-ui @scalar/express-api-reference @scalar/fastify-api-reference
    @scalar/nestjs-api-reference @scalar/hono-api-reference redoc-express
    express-robots-txt @fastify/view express-handlebars express-ejs-layouts koa-views @koa/ejs i18next-http-middleware i18n koa-i18n errorhandler koa-onerror koa-json-error koa-json @godaddy/terminus`),
]);

/** What something taken from a package is for, by the name it has there (`passport.authenticate`: its last part); nothing where the package is not known. The runtime's own modules do neither. */
export function purposeOf(packageName: string, name: string): Purpose | undefined {
  if (packageName.startsWith('node:')) return 'neither';
  const purposes = PACKAGES.get(packageName);
  if (purposes === undefined || typeof purposes === 'string') return purposes;
  return purposes.by[name.slice(name.lastIndexOf('.') + 1)] ?? purposes.rest;
}
