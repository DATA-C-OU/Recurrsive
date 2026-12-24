/**
 * @module @recurrsive/server/routes/openapi
 *
 * The API's description, for a program and for a person: an OpenAPI 3.1
 * document at `/api/v1/openapi.json` and a page at `/api/docs`. Both are
 * printed from the routes registered on this server and the table of what
 * they do (`../reference.ts`), so they cannot drift from it. The page is one
 * file that loads nothing, from here or from elsewhere: any API client
 * imports the document to try a request.
 *
 * @packageDocumentation
 */

import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { VERSION, inTextOrder, type SchemaField } from '@recurrsive/core';
import { esc, htmlTable, inline, pageStyle, standalonePage } from '@recurrsive/presentation';
import { routeCatalog, type CatalogRoute } from '../middleware/access.js';
import { buildReference, declared, type ApiArea, type ApiOperation } from '../reference.js';
import { AREAS } from './operations.js';

/** What holds for every operation. */
const FOR_ALL = 'Every operation states the least role it needs. A request says who asks with `Authorization: Bearer <session token>` or `X-API-Key: <key>`. '
  + 'What is about a project takes `?project=<id or slug>`: a server with one project reads it without, and a server with several answers 400 `PROJECT_REQUIRED` naming them. '
  + 'A parameter or a field an operation does not take is a 400 that names it. An error is `{ error, message }`, some with a `code`.';

interface ObjectSchema { properties?: Record<string, unknown>; required?: string[] }

/** The parameters of a route's address and of its query string. */
function parameters(route: CatalogRoute): unknown[] {
  const { query, params } = declared(route) as { query?: ObjectSchema; params?: ObjectSchema };
  const inPath = [...route.url.matchAll(/:([A-Za-z0-9_]+)/g)].map(([, name = '']) => ({ name, in: 'path', required: true, schema: params?.properties?.[name] ?? { type: 'string' } }));
  const inQuery = Object.entries(query?.properties ?? {}).map(([name, schema]) => ({ name, in: 'query', required: query?.required?.includes(name) ?? false, schema }));
  return [...inPath, ...inQuery];
}

function operation(route: CatalogRoute, area: string | undefined, says: string | undefined): Record<string, unknown> {
  const { body } = declared(route);
  const takes = parameters(route);
  return {
    operationId: `${route.method.toLowerCase()}_${route.url.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')}`,
    ...(says ? { summary: says } : {}),
    ...(area ? { tags: [area] } : {}),
    ...(takes.length > 0 ? { parameters: takes } : {}),
    ...(body ? { requestBody: { required: true, content: { 'application/json': { schema: body } } } } : {}),
    responses: {
      '200': { description: 'Success' },
      ...(route.access !== 'public' ? { '401': { description: 'Not authenticated' }, '403': { description: `Requires the ${route.access} role` } } : {}),
    },
    ...(route.access === 'public' ? { security: [] } : {}),
    'x-required-role': route.access,
  };
}

/** The description as an OpenAPI document. */
function buildSpec(): Record<string, unknown> {
  const about = new Map(AREAS.flatMap((area) => Object.entries(area.operations).map(([key, says]) => [key, { area: area.name, says }] as const)));
  const paths: Record<string, Record<string, unknown>> = {};
  const routes = routeCatalog
    // The page is the document for a person, and the event stream is not an operation OpenAPI describes
    .filter((r) => (r.url.startsWith('/api/') || r.url === '/health') && r.url !== '/api/docs')
    .sort((x, y) => inTextOrder(x.url, y.url) || inTextOrder(x.method, y.method));
  for (const route of routes) {
    const said = about.get(`${route.method} ${route.url}`);
    const path = route.url.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
    paths[path] = { ...(paths[path] ?? {}), [route.method.toLowerCase()]: operation(route, said?.area, said?.says) };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Recurrsive API', version: VERSION, description: `Printed from the routes registered on this server. ${FOR_ALL}` },
    servers: process.env['PUBLIC_URL'] ? [{ url: process.env['PUBLIC_URL'], description: 'This deployment' }] : [],
    tags: AREAS.map(({ name, says }) => ({ name, description: says })),
    security: [{ bearerAuth: [] }, { apiKey: [] }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        apiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
      },
    },
    paths,
  };
}

/** What the page has beyond what every page has. */
const CSS = `
nav ul { display: flex; flex-wrap: wrap; gap: 0.35rem 1.1rem; padding: 0; list-style: none; margin-bottom: 1.5rem; }
.operation { padding: 1rem 0; border-top: 1px solid var(--rc-border-subtle); }
.operation h3 { font-size: 0.95rem; font-weight: 500; }
.operation h3 code { background: none; padding: 0; }
.method { display: inline-block; min-width: 4.2rem; font-weight: 700; }
.code { padding: 0.8rem 1rem; }
`;

function takes(title: string, fields: readonly SchemaField[]): string {
  if (fields.length === 0) return '';
  return htmlTable([title, 'Takes', 'What it is for'], fields.map((f) => [`<code>${esc(f.name)}</code>${f.required ? ' <span class="muted">required</span>' : ''}`, esc(f.takes), f.says ? inline(f.says) : '']));
}

function operationHtml(o: ApiOperation): string {
  return `<section class="operation"><h3><code><span class="method">${esc(o.method)}</span>${esc(o.path)}</code></h3>
<p>${inline(o.says)} <span class="muted">${o.role === 'public' ? 'Needs no account.' : `Needs the ${esc(o.role)} role.`}</span></p>
${takes('In the address', o.query)}${takes('In the body', o.body)}</section>`;
}

const areaHtml = (area: ApiArea): string => `<h2 id="${esc(area.id)}">${esc(area.name)}</h2>\n<p>${inline(area.says)}</p>\n${area.operations.map(operationHtml).join('\n')}`;

/** The description as a page. */
function buildPage(): string {
  const areas = buildReference();
  return standalonePage('Recurrsive API', `<h1>Recurrsive API</h1>
<p class="muted">Version ${esc(VERSION)}, printed from the routes registered on this server.</p>
<p>${inline(FOR_ALL)}</p>
<pre class="code" tabindex="0" role="region" aria-label="A request">curl -s "$SERVER/api/v1/opportunities?status=open&amp;project=web" -H "x-api-key: $API_KEY"</pre>
<p>To try requests, import <a href="/api/v1/openapi.json">the OpenAPI document</a> into the API client you use.</p>
<nav aria-label="Areas"><ul>${areas.map((a) => `<li><a href="#${esc(a.id)}">${esc(a.name)}</a></li>`).join('')}</ul></nav>
${areas.map(areaHtml).join('\n')}`, CSS);
}

/** Nothing but the page's own style and the mark in the browser's tab. */
const PAGE_POLICY = `default-src 'none'; style-src 'sha256-${createHash('sha256').update(pageStyle(CSS)).digest('base64')}'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`;

export async function registerOpenAPIRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/openapi.json', async (_request, reply) => reply.header('Content-Type', 'application/json').send(buildSpec()));

  app.get('/api/docs', async (_request, reply) => reply
    .header('Content-Type', 'text/html; charset=utf-8')
    .header('Content-Security-Policy', PAGE_POLICY)
    .send(buildPage()));
}
