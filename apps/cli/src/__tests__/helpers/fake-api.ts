/**
 * A loopback HTTP server that stands in for the Recurrsive API in tests.
 * Routes are keyed by "METHOD /path" (query string excluded); every request
 * is recorded so tests can assert on method, path, headers and body.
 */

import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedRequest {
  method: string;
  path: string;
  query: string;
  headers: IncomingHttpHeaders;
  body: unknown;
}

export interface FakeResponse {
  status?: number;
  body?: unknown;
  contentType?: string;
  /** Take the request and never answer it: `headers` sends the status line and headers first, then nothing. */
  stall?: 'at once' | 'after headers';
}

export type RouteHandler = (req: RecordedRequest) => FakeResponse;

export interface FakeApi {
  url: string;
  requests: RecordedRequest[];
  routes: Map<string, RouteHandler>;
  /** Register a route; `response` may be a fixed response or a handler. */
  on(route: string, response: FakeResponse | RouteHandler): void;
  close(): Promise<void>;
}

export async function startFakeApi(): Promise<FakeApi> {
  const routes = new Map<string, RouteHandler>();
  const requests: RecordedRequest[] = [];

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8');
      const [path = '', query = ''] = (req.url ?? '').split('?');
      let body: unknown = undefined;
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          body = raw;
        }
      }
      const recorded: RecordedRequest = { method: req.method ?? 'GET', path, query, headers: req.headers, body };
      requests.push(recorded);

      const handler = routes.get(`${recorded.method} ${path}`);
      const response: FakeResponse = handler
        ? handler(recorded)
        : { status: 404, body: { error: 'Not Found', message: 'The requested endpoint does not exist', statusCode: 404 } };
      const status = response.status ?? 200;
      if (response.stall) {
        if (response.stall === 'after headers') {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.flushHeaders();
        }
        return;
      }
      if (status === 204 || response.body === undefined) {
        res.writeHead(status);
        res.end();
        return;
      }
      const isText = typeof response.body === 'string';
      res.writeHead(status, { 'content-type': response.contentType ?? (isText ? 'text/plain' : 'application/json') });
      res.end(isText ? (response.body as string) : JSON.stringify(response.body));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    routes,
    on(route, response) {
      routes.set(route, typeof response === 'function' ? response : () => response);
    },
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      // A stalled request holds its connection open: closing waits for none of them
      server.closeAllConnections();
    }),
  };
}

/** A port on which nothing listens (for connection-failure tests). */
export async function unusedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}
