// @vitest-environment node
/**
 * A page leaves the server saying that nothing on the way may change it
 * (`packages/pages/unaltered.ts`), whatever made it and whatever its
 * status. Held on a real HTTP server: the answers are read off the wire.
 * Seen in production on 2026-12-25: a CDN's analytics script in the pages
 * of people signed in, and in the website's "no page here".
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, get, ServerResponse, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import compression from 'next/dist/compiled/compression';
import { keepPagesUnaltered, unaltered, UNALTERED } from '../../../../../packages/pages/unaltered';

describe('a Cache-Control that refuses changes on the way', () => {
  it('adds the directive where it is not said, and leaves a value that says it as it was', () => {
    expect(UNALTERED).toBe('no-transform');
    expect(unaltered(undefined)).toBe('no-transform');
    expect(unaltered('')).toBe('no-transform');
    expect(unaltered('private, no-cache, no-store, max-age=0, must-revalidate')).toBe('private, no-cache, no-store, max-age=0, must-revalidate, no-transform');
    expect(unaltered('s-maxage=31536000, no-transform')).toBe('s-maxage=31536000, no-transform');
    expect(unaltered('public,  No-Transform ,max-age=0')).toBe('public, No-Transform, max-age=0');
  });
});

describe('every page a process answers with', () => {
  let server: Server;
  let base = '';
  let restore = (): void => undefined;

  beforeAll(async () => {
    restore = keepPagesUnaltered(ServerResponse);
    server = createServer((req, res) => {
      const html = 'text/html; charset=utf-8';
      switch (req.url) {
        // as a route sets its headers one by one
        case '/page': res.setHeader('Content-Type', html); res.setHeader('Cache-Control', 'private, no-store'); res.end('<p>a page</p>'); break;
        // as the framework answers a page that is not there: its own Cache-Control, set last
        case '/missing': res.statusCode = 404; res.setHeader('Content-Type', html); res.setHeader('Cache-Control', 'private, no-cache, no-store, max-age=0, must-revalidate'); res.end('<p>no page here</p>'); break;
        // headers handed to writeHead itself: an object, with a status message, names and values in turn, pairs
        case '/handed': res.writeHead(200, { 'Content-Type': html, 'Cache-Control': 'public, max-age=0' }); res.end('<p>a file</p>'); break;
        case '/handed-message': res.writeHead(500, 'Broken', { 'content-type': html }); res.end('<p>an error</p>'); break;
        case '/handed-flat': res.writeHead(200, ['Content-Type', html, 'X-Kept', 'yes']); res.end('<p>flat</p>'); break;
        case '/handed-pairs': res.writeHead(200, [['Content-Type', html], ['Cache-Control', 's-maxage=60, no-transform']]); res.end('<p>pairs</p>'); break;
        case '/said': res.setHeader('Content-Type', html); res.setHeader('Cache-Control', 's-maxage=31536000, no-transform'); res.end('<p>says it</p>'); break;
        case '/none': res.setHeader('Content-Type', html); res.end('<p>no caching said</p>'); break;
        // that nothing changed: no type to tell a page by, and headers that replace those kept with it
        case '/unchanged': res.statusCode = 304; res.setHeader('Cache-Control', 's-maxage=60'); res.end(); break;
        case '/unchanged-handed': res.writeHead(304, { 'Cache-Control': 's-maxage=60' }); res.end(); break;
        // through the compression Next.js answers with: it decides by the headers there are when the first is written
        case '/packed': compression()(req, res, () => { res.setHeader('Content-Type', html); res.setHeader('Cache-Control', 's-maxage=60'); res.end('<p>long</p>'.repeat(1_000)); }); break;
        // what is not a page is left as it is
        case '/data': res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end('{}'); break;
        case '/moved': res.writeHead(307, { Location: '/page' }); res.end(); break;
        case '/script': res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'public, max-age=31536000, immutable' }); res.end(''); break;
        default: res.statusCode = 204; res.end();
      }
    });
    await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    restore();
    await new Promise((closed) => server.close(closed));
  });

  /** An answer read off the wire by Node's own client: the suite's `fetch` is a stand-in, and this is about real headers. */
  const answered = (path: string) => new Promise<{ status: number | undefined; caching: string | null; kept: string | null; packed: string | null; body: string }>((done, failed) => {
    get(`${base}${path}`, { headers: { 'accept-encoding': 'gzip' } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => { body += chunk; });
      res.on('end', () => done({ status: res.statusCode, caching: res.headers['cache-control'] ?? null, kept: (res.headers['x-kept'] as string | undefined) ?? null, packed: res.headers['content-encoding'] ?? null, body }));
    }).on('error', failed);
  });

  it('says so, whatever made the page and whatever its status', async () => {
    expect(await answered('/page')).toMatchObject({ status: 200, caching: 'private, no-store, no-transform', body: '<p>a page</p>' });
    expect(await answered('/missing')).toMatchObject({ status: 404, caching: 'private, no-cache, no-store, max-age=0, must-revalidate, no-transform' });
    expect(await answered('/handed')).toMatchObject({ status: 200, caching: 'public, max-age=0, no-transform', body: '<p>a file</p>' });
    expect(await answered('/handed-message')).toMatchObject({ status: 500, caching: 'no-transform', body: '<p>an error</p>' });
    expect(await answered('/handed-flat')).toMatchObject({ status: 200, caching: 'no-transform', kept: 'yes', body: '<p>flat</p>' });
    expect(await answered('/none')).toMatchObject({ status: 200, caching: 'no-transform' });
  });

  it('says so of an answer that nothing changed, which replaces what was said of the page before', async () => {
    expect(await answered('/unchanged')).toMatchObject({ status: 304, caching: 's-maxage=60, no-transform' });
    expect(await answered('/unchanged-handed')).toMatchObject({ status: 304, caching: 's-maxage=60, no-transform' });
  });

  it('says so late enough that the page is compressed all the same', async () => {
    expect(await answered('/packed')).toMatchObject({ status: 200, caching: 's-maxage=60, no-transform', packed: 'gzip' });
  });

  it('leaves a page that says it already as it was', async () => {
    expect((await answered('/said')).caching).toBe('s-maxage=31536000, no-transform');
    expect((await answered('/handed-pairs')).caching).toBe('s-maxage=60, no-transform');
  });

  it('leaves what is not a page alone: data, a redirect, a script', async () => {
    expect(await answered('/data')).toMatchObject({ status: 200, caching: 'no-store' });
    expect(await answered('/moved')).toMatchObject({ status: 307, caching: null });
    expect((await answered('/script')).caching).toBe('public, max-age=31536000, immutable');
  });

  it('is what both web apps start with, and the API server says of its own pages', () => {
    const root = join(__dirname, '../../../../..');
    for (const app of ['dashboard', 'website']) {
      const start = readFileSync(join(root, 'apps', app, 'src/instrumentation.ts'), 'utf8');
      expect(start, app).toContain("await import('../../../packages/pages/unaltered')");
      expect(start, app).toContain('keepPagesUnaltered(ServerResponse)');
      expect(start, app).toMatch(/export async function register\(\)/);
    }
    // The two start the same way: one file, twice
    expect(readFileSync(join(root, 'apps/dashboard/src/instrumentation.ts'), 'utf8')).toBe(readFileSync(join(root, 'apps/website/src/instrumentation.ts'), 'utf8'));
    expect(readFileSync(join(root, 'apps/server/src/index.ts'), 'utf8')).toContain("'no-store, no-transform'");
  });
});
