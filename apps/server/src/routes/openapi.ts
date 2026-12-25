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
import { STATUS_CODES } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { VERSION, inTextOrder, type SchemaField } from '@recurrsive/core';
import { esc, htmlTable, inline, pageStyle, standalonePage } from '@recurrsive/presentation';
import { routeCatalog, type CatalogRoute } from '../middleware/access.js';
import { buildReference, buildShapes, declared, type ApiAnswer, type ApiArea, type ApiOperation, type ApiShape } from '../reference.js';
import { ANSWERS, SHAPES, type Answer } from './answers.js';
import { AREAS } from './operations.js';

/** What holds for every operation. */
const FOR_ALL = 'Every operation states the least role it needs. A request says who asks with `Authorization: Bearer <session token or API key>` or `X-API-Key: <key>`. '
  + 'What is about a project takes `?project=<id or slug>`: a server with one project reads it without, and a server with several answers 400 `PROJECT_REQUIRED` naming them. '
  + 'A parameter or a field an operation does not take is a 400 that names it. What is refused, or fails, is an `ErrorResponse`: `{ error, message }`, with a `code` for a program where there is a reason to tell from another.';

interface ObjectSchema { properties?: Record<string, unknown>; required?: string[] }

/** The parameters of a route's address and of its query string. */
function parameters(route: CatalogRoute): unknown[] {
  const { query, params } = declared(route) as { query?: ObjectSchema; params?: ObjectSchema };
  const inPath = [...route.url.matchAll(/:([A-Za-z0-9_]+)/g)].map(([, name = '']) => ({ name, in: 'path', required: true, schema: params?.properties?.[name] ?? { type: 'string' } }));
  const inQuery = Object.entries(query?.properties ?? {}).map(([name, schema]) => ({ name, in: 'query', required: query?.required?.includes(name) ?? false, schema }));
  return [...inPath, ...inQuery];
}

/** What every error is, as an answer. */
const refused = (description: string): Record<string, unknown> => ({ description, content: { 'application/json': { schema: ERROR } } });

const ERROR = { $ref: '#/components/schemas/ErrorResponse' };

/** One answer as OpenAPI says it. */
function response(status: string, { media = [], schema, codes = [] }: Answer): Record<string, unknown> {
  const name = STATUS_CODES[status] ?? status;
  if (Number(status) < 400) return { description: name, ...(media.length > 0 ? { content: Object.fromEntries(media.map((kind) => [kind, schema ? { schema } : {}])) } : {}) };
  // The one every error is, its reasons named; or the shape this operation has for it
  const reasons = codes.length > 0 ? { allOf: [ERROR, { type: 'object', properties: { code: { type: 'string', enum: codes } } }] } : ERROR;
  return { description: codes.length > 0 ? `${name}: ${codes.map((c) => `\`${c}\``).join(', ')}` : name, content: { 'application/json': { schema: schema ? { anyOf: [schema, reasons] } : reasons } } };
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
      ...(route.access !== 'public' ? { '401': refused('Not authenticated'), '403': refused(`Requires the ${route.access} role`) } : {}),
      ...Object.fromEntries(Object.entries(ANSWERS[`${route.method} ${route.url}`] ?? {}).map(([status, answer]) => [status, response(status, answer)])),
      default: refused('Any other refusal or failure'),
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
    .filter((r) => r.url !== '/api/docs' && r.url !== '/ws')
    .sort((x, y) => inTextOrder(x.url, y.url) || inTextOrder(x.method, y.method));
  for (const route of routes) {
    const said = about.get(`${route.method} ${route.url}`);
    const path = route.url.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
    paths[path] = { ...(paths[path] ?? {}), [route.method.toLowerCase()]: operation(route, said?.area, said?.says) };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Recurrsive API', version: VERSION, description: `Printed from the routes registered on this server. ${FOR_ALL}`, license: { name: 'Apache-2.0', identifier: 'Apache-2.0' } },
    // Without a public address of its own: wherever this document was read from
    servers: [{ url: process.env['PUBLIC_URL'] ?? '/', description: 'This deployment' }],
    tags: AREAS.map(({ name, says }) => ({ name, description: says })),
    security: [{ bearerAuth: [] }, { apiKey: [] }],
    components: {
      schemas: SHAPES,
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', description: 'A session token or an API key' },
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
.answer { margin-top: 0.6rem; }
td code { overflow-wrap: break-word; }
`;

/** A shape's place on the page. */
const placeOf = (name: string): string => `shape-${name}`;

/** Words that name shapes, each name a link to it. */
const linked = (text: string): string => esc(text).replace(/\b[A-Z][A-Za-z]+\b/g, (name) => (name in SHAPES ? `<a href="#${placeOf(name)}">${name}</a>` : name));

/** Fields as a table: the name of each (which wraps between its parts), what it is, and what it is for where any says so. */
function fieldTable(head: readonly [string, string, string], fields: readonly SchemaField[], mark: (field: SchemaField) => string, words: (text: string) => string): string {
  if (fields.length === 0) return '';
  const said = fields.some((f) => f.says);
  return htmlTable(said ? head : head.slice(0, 2), fields.map((f) => {
    const note = mark(f);
    return [
      `<code>${esc(f.name).replaceAll('.', '.<wbr>')}</code>${note ? ` <span class="muted">${note}</span>` : ''}`, words(f.takes),
      ...(said ? [f.says ? inline(f.says) : ''] : []),
    ];
  }));
}

const takes = (title: string, fields: readonly SchemaField[]): string => fieldTable([title, 'Takes', 'What it is for'], fields, (f) => (f.required ? 'required' : ''), esc);
/** What an answer or a shape holds, field by field. */
const holds = (title: string, fields: readonly SchemaField[]): string => fieldTable([title, 'Is', 'What it is'], fields, (f) => (f.required ? '' : 'not always there'), linked);

/** What succeeds, each with what it holds; then what is refused, on one line. */
function answersHtml(answers: readonly ApiAnswer[]): string {
  const [done, refusals] = [answers.filter((a) => a.status < 400), answers.filter((a) => a.status >= 400)];
  const kinds = (a: ApiAnswer): string => (a.media.length === 0 ? 'nothing in it' : a.media.join() === 'application/json' ? '' : a.media.join(', '));
  const said = done.map((a) => {
    const about = [a.holds && a.holds !== 'file' ? linked(a.holds) : '', esc(kinds(a))].filter(Boolean).join(', ');
    return `<p class="answer"><strong>${a.status}</strong> ${esc(STATUS_CODES[a.status] ?? '')}${about ? `, ${about}` : ''}</p>${holds('In the answer', a.fields)}`;
  }).join('');
  if (refusals.length === 0) return said;
  const each = refusals.map((a) => `<strong>${a.status}</strong>${a.codes.length > 0 ? ` ${a.codes.map((c) => `<code>${esc(c)}</code>`).join(' ')}` : ''}`);
  return `${said}<p class="answer">Refused with ${each.join(', ')}</p>`;
}

const shapeHtml = (s: ApiShape): string => `<section class="operation" id="${placeOf(s.name)}"><h3><code>${esc(s.name)}</code></h3>
${s.says ? `<p>${inline(s.says)}</p>` : ''}${s.of.length > 0 ? `<p>Every field of ${s.of.map(linked).join(' and ')}, and:</p>` : ''}${holds('Field', s.fields)}</section>`;

function operationHtml(o: ApiOperation): string {
  return `<section class="operation"><h3><code><span class="method">${esc(o.method)}</span>${esc(o.path)}</code></h3>
<p>${inline(o.says)} <span class="muted">${o.role === 'public' ? 'Needs no account.' : `Needs the ${esc(o.role)} role.`}</span></p>
${takes('In the address', o.query)}${takes('In the body', o.body)}${answersHtml(o.answers)}</section>`;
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
<nav aria-label="Areas"><ul>${[...areas, { id: 'shapes', name: 'Shapes' }].map((a) => `<li><a href="#${esc(a.id)}">${esc(a.name)}</a></li>`).join('')}</ul></nav>
${areas.map(areaHtml).join('\n')}
<h2 id="shapes">Shapes</h2>
<p>What answers are made of, each described once.</p>
${buildShapes().map(shapeHtml).join('\n')}`, CSS);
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
