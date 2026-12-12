/**
 * How every route reads its query string, held on the real server: a route
 * takes the parameters it declares and no others, a filter takes a value of
 * its vocabulary, a number stays within its bounds. Anything else is a 400
 * that names it. Before this a misspelled filter answered with everything
 * (`?sevrity=high`), a misspelled value with nothing (`?severity=hihg` read as
 * "no findings"), and `?limit=abc` with an empty page.
 *
 * The first two tests go over every registered route, so a route added
 * later is held to the rule without anyone remembering it.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createServer } from '../index.js';
import { routeCatalog } from '../middleware/access.js';
import { signIn } from './helpers/sign-in.js';

/** Routes whose query string stays open, each with why. */
const OPEN_QUERY: Record<string, string> = {
  'GET /ws': 'a socket is refused in its own protocol (close code 4001, naming where a ticket comes from), not by a 400 to the upgrade request',
};

interface QuerySchema {
  additionalProperties?: boolean;
  required?: string[];
  properties?: Record<string, { enum?: string[]; type?: string; minimum?: number; pattern?: string }>;
}

let app: FastifyInstance;
const savedEnv = { ...process.env };
const admin = { authorization: `Bearer ${(await signIn('admin', 'q-admin')).token}` };

const queryOf = (route: { schema?: unknown }): QuerySchema | undefined => (route.schema as { querystring?: QuerySchema } | undefined)?.querystring;

/** A value a required parameter accepts, from its own schema. */
function valueFor(name: string, schema: NonNullable<QuerySchema['properties']>[string]): string {
  if (schema.enum?.[0]) return schema.enum[0];
  if (schema.type === 'integer') return String(schema.minimum ?? 1);
  if (schema.type === 'boolean') return 'true';
  // The one pattern a required parameter has: the sign-in's state, 43 base64url characters
  return name === 'state' ? 'A'.repeat(43) : 'x';
}

beforeAll(async () => {
  delete process.env['DATABASE_URL'];
  app = await createServer({ logger: false, rateLimitMax: 0 });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  process.env = savedEnv;
});

describe('every route', () => {
  it('declares a closed query string, or is listed here with the reason it is open', () => {
    expect(routeCatalog.length).toBeGreaterThan(120);
    const open: string[] = [];
    for (const route of routeCatalog) {
      const key = `${route.method} ${route.url}`;
      const query = queryOf(route);
      expect(query, key).toBeDefined();
      if (query?.additionalProperties !== false) open.push(key);
    }
    expect([...new Set(open)].sort()).toEqual(Object.keys(OPEN_QUERY).sort());
  });

  it('answering GET refuses a parameter it does not take, by name, before it does anything', async () => {
    const wrong: string[] = [];
    const routes = routeCatalog.filter((r) => r.method === 'GET' && !OPEN_QUERY[`GET ${r.url}`]);
    expect(routes.length).toBeGreaterThan(60);
    for (const route of routes) {
      const query = queryOf(route);
      const needed = (query?.required ?? []).map((name) => `${name}=${encodeURIComponent(valueFor(name, query?.properties?.[name] ?? {}))}`);
      const url = `${route.url.replace(/:[A-Za-z_]+/g, 'x').replace(/\*/g, 'x')}?${[...needed, 'not_a_parameter=1'].join('&')}`;
      const res = await app.inject({ method: 'GET', url, headers: admin });
      const message = res.statusCode === 400 ? (res.json() as { message?: string }).message : undefined;
      if (message !== 'Unknown query parameter "not_a_parameter".') wrong.push(`${route.url} -> ${res.statusCode} ${message ?? res.body.slice(0, 80)}`);
    }
    expect(wrong).toEqual([]);
  });

  it('still takes ?project= beside its own parameters: the one every route takes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/findings?project=no-such-project&limit=5', headers: admin });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'UNKNOWN_PROJECT' });
  });
});

describe('a list', () => {
  const get = (url: string) => app.inject({ method: 'GET', url, headers: admin });
  const refusal = async (url: string): Promise<string> => {
    const res = await get(url);
    expect(res.statusCode, `${url}: ${res.body}`).toBe(400);
    return (res.json() as { message: string }).message;
  };

  it('refuses a misspelled filter instead of answering with everything', async () => {
    expect(await refusal('/api/v1/findings?sevrity=high')).toBe('Unknown query parameter "sevrity".');
    expect(await refusal('/api/v1/opportunities?categroy=security')).toBe('Unknown query parameter "categroy".');
    expect(await refusal('/api/v1/audit?user=someone')).toBe('Unknown query parameter "user".');
  });

  it('refuses a value outside the vocabulary with the vocabulary, instead of answering "none"', async () => {
    expect(await refusal('/api/v1/findings?severity=hihg')).toBe('Query parameter "severity" must be one of: critical, high, medium, low, info.');
    expect(await refusal('/api/v1/findings?dimension=speed')).toMatch(/^Query parameter "dimension" must be one of: [a-z_]+(, [a-z_]+)+\.$/);
    expect(await refusal('/api/v1/opportunities?status=done')).toBe(
      'Query parameter "status" must be one of: proposed, accepted, rejected, in_progress, implemented, validated, archived, open, closed.',
    );
    expect(await refusal('/api/v1/search?q=x&scope=everything')).toBe('Query parameter "scope" must be one of: findings, opportunities, entities, all.');
    expect(await refusal('/api/v1/graph/entities?type=thing')).toMatch(/^Query parameter "type" must be one of: repository, file, function, /);
    expect(await refusal('/api/v1/graph/entities/x/relationships?direction=sideways')).toBe('Query parameter "direction" must be one of: in, out, both.');
    expect(await refusal('/api/v1/audit?status=200')).toBe('Query parameter "status" must be one of: 2xx, 3xx, 4xx, 5xx.');
    expect(await refusal('/api/v1/audit?method=get')).toBe('Query parameter "method" must be one of: GET, POST, PUT, PATCH, DELETE.');
  });

  it('refuses a page that is not a whole number within bounds, instead of clamping it or answering an empty page', async () => {
    expect(await refusal('/api/v1/opportunities?limit=abc')).toBe('Query parameter "limit" must be integer.');
    expect(await refusal('/api/v1/opportunities?limit=0')).toBe('Query parameter "limit" must be >= 1.');
    expect(await refusal('/api/v1/opportunities?limit=501')).toBe('Query parameter "limit" must be <= 500.');
    expect(await refusal('/api/v1/findings?offset=-1')).toBe('Query parameter "offset" must be >= 0.');
    expect(await refusal('/api/v1/findings?limit=2.5')).toBe('Query parameter "limit" must be integer.');
    expect(await refusal('/api/v1/audit?limit=1001')).toBe('Query parameter "limit" must be <= 1000.');
    expect(await refusal('/api/v1/notifications/history?limit=51')).toBe('Query parameter "limit" must be <= 50.');
    expect(await refusal('/api/v1/outcomes?limit=0')).toBe('Query parameter "limit" must be >= 1.');
  });

  it('refuses a moment that is not one', async () => {
    expect(await refusal('/api/v1/audit?from=yesterday')).toBe('Query parameter "from" must match format "date-time".');
  });

  it('fills in the page that was not asked for, and says which page it answered', async () => {
    const audit = (await get('/api/v1/audit')).json() as { limit: number; offset: number };
    expect(audit).toMatchObject({ limit: 100, offset: 0 });
    const some = (await get('/api/v1/audit?limit=3&offset=1')).json() as { data: unknown[]; limit: number; offset: number };
    expect(some).toMatchObject({ limit: 3, offset: 1 });
    expect(some.data.length).toBeLessThanOrEqual(3);
  });

  it('reads moments as moments: the same instant written with an offset filters the same', async () => {
    const all = (await get('/api/v1/audit?limit=1000')).json() as { data: Array<{ timestamp: string }>; total: number };
    expect(all.total).toBeGreaterThan(0);
    const newest = all.data[0]!.timestamp;
    const shifted = new Date(Date.parse(newest) + 2 * 3600_000).toISOString().replace('Z', '+02:00');
    const utc = (await get(`/api/v1/audit?from=${encodeURIComponent(newest)}&limit=1000`)).json() as { data: Array<{ timestamp: string }> };
    const offset = (await get(`/api/v1/audit?from=${encodeURIComponent(shifted)}&limit=1000`)).json() as { data: Array<{ timestamp: string }> };
    const before = (ts: string) => (rows: Array<{ timestamp: string }>) => rows.filter((r) => r.timestamp >= ts).length;
    // Requests made by this test itself are later than `newest`: both answers hold only events at or after it
    expect(utc.data.every((e) => e.timestamp >= newest)).toBe(true);
    expect(offset.data.every((e) => e.timestamp >= newest)).toBe(true);
    expect(before(newest)(offset.data)).toBeGreaterThanOrEqual(before(newest)(utc.data));
  });
});

describe('what the outcomes route says', () => {
  it('never tells where on the server a project is kept', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/outcomes', headers: admin });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toMatch(/"project"/);
  });
});
