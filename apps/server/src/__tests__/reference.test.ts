/**
 * The API described as it is: every route registered has its sentence and
 * every sentence its route, a request is held to what the description says a
 * route takes, what it says of an answer is read from the code that answers (and
 * held to every answer given in these tests: helpers/answers-as-described.ts),
 * the page at /api/docs loads nothing, and the website prints this and
 * nothing else.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { routeCatalog } from '../middleware/access.js';
import { buildDeliveries, buildReference, buildShapes, declared } from '../reference.js';
import { SHAPES } from '../routes/answers.js';
import { AREAS } from '../routes/operations.js';
import { answersFile, FILE, readAnswers } from '../../scripts/answers.mjs';
import { mismatches } from './helpers/described.js';
import { signIn } from './helpers/sign-in.js';

/** Routes whose body is not closed, each with why. */
const OPEN_BODY: Record<string, string> = {
  'POST /api/v1/hooks/push': 'each git host chooses what it sends; that it has the secret is what is checked',
  'POST /api/v1/hooks/github': 'the same',
  'POST /oauth/register': 'OAuth says that what a server does not know of a program is left aside (RFC 7591)',
  'POST /oauth/token': 'the same of what a program asks with (RFC 6749)',
  'POST /oauth/revoke': 'the same (RFC 7009)',
};

/** Operations no request is answered well by, each with why it is there. */
const NEVER_ANSWERED: Record<string, string> = {
  'GET /ws': 'the event stream answers no request; its events are described where it is',
  'GET /mcp': 'the protocol asks for a 405 of a server that says nothing unasked',
  'DELETE /mcp': 'the same of one that keeps no session',
};

/** What an answer may hold of any kind, each with why its type cannot say more. */
const OF_ANY_KIND: Record<string, string> = {
  'Entity.properties.*': 'what an entity has depends on what it is',
  'Relationship.properties.*': 'what a relationship has depends on what it is',
  'Evidence.data.*': 'the structured part of an evidence is its rule’s own',
  'Finding.metadata.*': 'what a rule keeps beside a finding is its own',
  'GET /api/v1/findings/:id 200.data.metadata.*': 'the same, of one finding',
  'TimelineEvent.metadata.*': 'what an event has depends on what happened',
  'Card.args.*': 'what a change is asked with depends on the change',
  'McpAnswer.result.*': 'the protocol says what each method gives',
  'McpAnswer.error.data': 'the same, of what an error carries',
  'GET /api/v1/openapi.json 200.*': 'the document itself: OpenAPI says what it holds',
};

let app: FastifyInstance;
const savedEnv = { ...process.env };
const admin = { authorization: `Bearer ${(await signIn('admin', 'reference-admin')).token}` };

beforeAll(async () => {
  delete process.env['DATABASE_URL'];
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  process.env = savedEnv;
});

const operations = () => buildReference().flatMap((area) => area.operations);

describe('the description of the API', () => {
  it('has one sentence for every route, and none for a route that is not there', () => {
    const described = AREAS.flatMap((area) => Object.keys(area.operations));
    expect(described.filter((key, i) => described.indexOf(key) !== i), 'described twice').toEqual([]);
    expect([...described].sort()).toEqual([...new Set(routeCatalog.map((r) => `${r.method} ${r.url}`))].sort());
    expect(operations()).toHaveLength(described.length);
    for (const area of AREAS) {
      for (const [key, says] of [[area.name, area.says], ...Object.entries(area.operations)]) expect(says, key).toMatch(/^[A-Z].*\.$/);
    }
  });

  it('is what the website prints (run apps/website/scripts/references.mjs after a change)', () => {
    const published = JSON.parse(readFileSync(resolve(__dirname, '../../../website/src/data/api.json'), 'utf8')) as unknown;
    expect(published).toEqual(JSON.parse(JSON.stringify({ areas: buildReference(), shapes: buildShapes(), deliveries: buildDeliveries() })));
  });

  it('names what each operation does in the OpenAPI document, by its area', async () => {
    const document = (await app.inject({ method: 'GET', url: '/api/v1/openapi.json' })).json() as { tags: Array<{ name: string }>; paths: Record<string, Record<string, { summary?: string; tags?: string[]; requestBody?: unknown }>> };
    const tags = document.tags.map((t) => t.name);
    for (const [path, methods] of Object.entries(document.paths)) {
      for (const [method, op] of Object.entries(methods)) {
        expect(op.summary, `${method} ${path}`).toBeTruthy();
        expect(tags, `${method} ${path}`).toContain(op.tags?.[0]);
      }
    }
    // What takes no body says none
    expect(document.paths['/api/v1/backups']!['post']!.requestBody).toBeUndefined();
    expect(document.paths['/api/v1/webhooks']!['post']!.requestBody).toMatchObject({ content: { 'application/json': { schema: { required: ['url'], additionalProperties: false } } } });
  });
});

describe('what an operation answers', () => {
  const read = readAnswers();

  it('is what the code of its route answers (run node apps/server/scripts/answers.mjs after a change)', () => {
    expect(read.unread, 'a status or a kind of content the type leaves open').toEqual([]);
    expect(readFileSync(FILE, 'utf8')).toBe(answersFile(read));
  });

  it('is said of every operation, down to each field, or is listed here with why it is not', () => {
    expect(operations().filter((o) => !o.answers.some((a) => a.status < 400)).map((o) => `${o.method} ${o.path}`).sort()).toEqual(Object.keys(NEVER_ANSWERED).sort());
    expect(read.unsaid).toEqual(Object.keys(OF_ANY_KIND).sort());
  });

  it('has a name where several operations answer it, so that it is described once', () => {
    const seen = new Map<string, Set<string>>();
    const look = (schema: unknown, where: string): void => {
      if (typeof schema !== 'object' || schema === null) return;
      const { properties } = schema as { properties?: object };
      if (properties && Object.keys(properties).length >= 5) seen.set(JSON.stringify(schema), (seen.get(JSON.stringify(schema)) ?? new Set()).add(where));
      for (const part of Object.values(schema)) look(part, where);
    };
    for (const [name, described] of [...Object.entries(read.operations), ...Object.entries(read.shapes)]) look(described, name);
    expect([...seen.values()].filter((where) => where.size > 1).map((where) => [...where])).toEqual([]);
  });

  it('is in the OpenAPI document by status, with every shape it refers to', async () => {
    const text = (await app.inject({ method: 'GET', url: '/api/v1/openapi.json' })).body;
    const document = JSON.parse(text) as { servers: Array<{ url: string }>; components: { schemas: Record<string, unknown> }; paths: Record<string, Record<string, { responses: Record<string, unknown> }>> };
    const referred = new Set([...text.matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map(([, name = '']) => name));
    expect([...referred].filter((name) => !(name in document.components.schemas))).toEqual([]);
    expect(Object.keys(SHAPES).filter((name) => !referred.has(name)), 'described, and answered by nothing').toEqual([]);
    // A server with no public address of its own is where the document was read from: a client has an address either way
    expect(document.servers.map((s) => s.url)).toEqual(['/']);
    const of = (method: string, path: string) => document.paths[path]![method]!.responses;
    expect(of('get', '/api/v1/opportunities')['200']).toMatchObject({ description: 'OK', content: { 'application/json': { schema: { properties: { data: { type: 'array', items: { $ref: '#/components/schemas/RankedOpportunity' } } } } } } });
    // Taken, not done: it was described as a success with 200
    expect(Object.keys(of('post', '/api/v1/analyze'))).toEqual(['202', '400', '401', '403', '404', '409', '422', '429', '503', 'default']);
    expect(of('get', '/api/v1/findings')['404']).toMatchObject({ description: 'Not Found: `NO_ANALYSIS`, `UNKNOWN_PROJECT`' });
    // Nothing in it, and a file: neither is said to be an object
    expect(of('delete', '/api/v1/schedules/{id}')['204']).toEqual({ description: 'No Content' });
    expect(Object.keys((of('get', '/api/v1/reports/{format}')['200'] as { content: object }).content)).toEqual(['application/json', 'application/sarif+json', 'text/html', 'text/markdown']);
  });

  it('is held to every answer these tests are given: whatever is not as described is found', () => {
    const project = { '200': { media: ['application/json'], schema: { type: 'object', properties: { data: { $ref: '#/components/schemas/Fix' }, note: { type: ['string', 'null'] } }, required: ['data'] } }, '204': {} };
    const of = (status: number, body: unknown, kind = 'application/json; charset=utf-8') => mismatches(project, status, kind, typeof body === 'string' ? body : JSON.stringify(body));
    const fix = { prompt: 'Do this', github: null };
    expect(of(200, { data: fix, note: null })).toEqual([]);
    expect(of(200, { data: { ...fix, password_hash: 'x' } }), 'a field nobody described, which is how one leaks').toEqual(['data.password_hash is not described']);
    expect(of(200, { data: { prompt: 'Do this' } })).toEqual(['data.github is not there']);
    expect(of(200, { data: { prompt: 7, github: null } })).toEqual(['data.prompt is not string']);
    expect(of(202, { data: fix })).toEqual(['this status is not described']);
    expect(of(200, 'a,b', 'text/csv')).toEqual(['it is text/csv, not application/json']);
    expect(of(204, { data: fix })).toEqual(['something is in it, and nothing is described']);
    // A refusal says what is wrong and nothing of its own invention; one no operation gives has to be described
    expect(of(400, { error: 'Bad Request', message: 'Field "name" is required.' })).toEqual([]);
    expect(of(400, { error: 'Bad Request', stack: 'at …' })).toEqual(['message is not there', 'stack is not described']);
    expect(of(409, { error: 'Conflict', message: 'Taken.' })).toEqual(['this status is not described']);
  });
});

describe('a body', () => {
  const taking = () => routeCatalog.filter((r) => r.method !== 'GET');

  it('is closed on every route, or is listed here with the reason it is open', () => {
    const open = taking().filter((r) => ((r.schema?.body ?? {}) as { additionalProperties?: unknown }).additionalProperties !== false).map((r) => `${r.method} ${r.url}`);
    expect([...new Set(open)].sort()).toEqual(Object.keys(OPEN_BODY).sort());
  });

  it('with a field the route does not take is refused before the route does anything, by its name', async () => {
    const wrong: string[] = [];
    for (const route of new Map(taking().map((r) => [`${r.method} ${r.url}`, r])).values()) {
      if (OPEN_BODY[`${route.method} ${route.url}`]) continue;
      const res = await app.inject({ method: route.method as 'POST', url: route.url.replace(/:[A-Za-z_]+/g, 'x'), headers: admin, payload: { not_a_field: 1 } });
      const { message = '' } = res.json() as { message?: string };
      const needs = ((declared(route).body ?? {}) as { required?: string[] }).required ?? [];
      // A field that is missing may be named first
      if (res.statusCode !== 400 || !(message.includes('not_a_field') || needs.some((name) => message.includes(`"${name}"`)))) wrong.push(`${route.method} ${route.url} -> ${res.statusCode} ${message}`);
    }
    expect(wrong).toEqual([]);
  });

  it('of a webhook is refused when a field is of another kind, or is one that a change does not take', async () => {
    const send = async (method: 'POST' | 'PATCH', url: string, payload: object) => {
      const res = await app.inject({ method, url, headers: admin, payload });
      return [res.statusCode, (res.json() as { message: string }).message];
    };
    // It was taken: any value was kept as whether it is active
    expect(await send('PATCH', '/api/v1/webhooks/x', { active: 'sometimes' })).toEqual([400, 'Field "active" must be boolean in the body.']);
    expect(await send('PATCH', '/api/v1/webhooks/x', { signature: 'another' })).toEqual([400, 'Unknown field "signature" in the body.']);
    expect(await send('POST', '/api/v1/webhooks', { url: 'https://example.com/hook', events: ['analysis.done'] })).toEqual([400, expect.stringMatching(/^Field "events\.0" in the body must be one of: analysis\.complete, /)]);
    expect(await send('POST', '/api/v1/webhooks', { events: ['analysis.complete'] })).toEqual([400, 'Field "url" is required in the body.']);
  });
});

describe('the page at /api/docs', () => {
  it('describes every operation, runs nothing and loads nothing', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/docs' });
    expect(res.headers['content-type']).toContain('text/html');
    for (const o of operations()) expect(res.body).toContain(`<span class="method">${o.method}</span>${o.path}</code>`);
    // What each answers, down to the shapes it is made of, each a link away
    for (const { name } of buildShapes()) expect(res.body).toContain(`id="shape-${name}"`);
    const places = new Set([...res.body.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id));
    expect([...res.body.matchAll(/href="#([^"]+)"/g)].map(([, to]) => to).filter((to) => !places.has(to))).toEqual([]);
    expect(res.body).toContain('Refused with <strong>400</strong> <code>PROJECT_REQUIRED</code>, <strong>404</strong> <code>NO_ANALYSIS</code> <code>UNKNOWN_PROJECT</code>');
    expect(res.body).not.toMatch(/<(script|iframe|img)\b/i);
    expect([...res.body.matchAll(/\b(?:src|href)="([^"]*)"/g)].map(([, to = '']) => to).filter((to) => !/^(#|data:image|\/api\/v1\/openapi\.json$)/.test(to))).toEqual([]);
    const style = /<style>([\s\S]*?)<\/style>/.exec(res.body)![1]!;
    const policy = String(res.headers['content-security-policy']);
    expect(policy).toContain(`style-src 'sha256-${createHash('sha256').update(style).digest('base64')}'`);
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toMatch(/https?:|unsafe/);
    // Nor does a CDN on the way write a script of its own into it
    expect(String(res.headers['cache-control'])).toContain('no-transform');
  });
});

describe('every answer', () => {
  it('is kept by nobody on the way, and is compressed for whoever reads it so', async () => {
    const asked = async (headers: Record<string, string>) => app.inject({ method: 'GET', url: '/api/v1/openapi.json', headers });
    const plain = await asked({});
    expect(plain.headers['cache-control']).toBe('no-store');
    expect(plain.headers['content-encoding']).toBeUndefined();
    const small = await asked({ 'accept-encoding': 'gzip' });
    expect(small.headers['content-encoding']).toBe('gzip');
    expect(small.headers['vary']).toMatch(/accept-encoding/i);
    expect(gunzipSync(small.rawPayload).toString()).toBe(plain.body);
    expect(small.rawPayload.length * 4).toBeLessThan(plain.rawPayload.length);
    // Too short to be worth it; and an answer that is refused is no more to be kept than another
    expect((await app.inject({ method: 'GET', url: '/health', headers: { 'accept-encoding': 'gzip' } })).headers['content-encoding']).toBeUndefined();
    const refused = await app.inject({ method: 'GET', url: '/api/v1/findings' });
    expect([refused.statusCode, refused.headers['cache-control']]).toEqual([401, 'no-store']);
  });
});
