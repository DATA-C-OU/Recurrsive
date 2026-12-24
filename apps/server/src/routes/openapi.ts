/**
 * @module @recurrsive/server/routes/openapi
 *
 * Auto-generated OpenAPI 3.1 specification for the Recurrsive API.
 * Serves the spec at /api/v1/openapi.json and a simple Swagger UI at /api/docs.
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import { VERSION, inTextOrder } from '@recurrsive/core';
import { createHash } from 'node:crypto';
import { routeCatalog } from '../middleware/access.js';

/**
 * The OpenAPI document is generated from the routes actually registered
 * (method, path, access level, request schemas), so it cannot drift from
 * the implementation.
 */
function buildSpec(): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  const routes = [...routeCatalog]
    .filter((r) => r.url.startsWith('/api/') || r.url === '/health')
    .filter((r) => r.url !== '/api/docs')
    .sort((x, y) => inTextOrder(x.url, y.url) || inTextOrder(x.method, y.method));
  for (const r of routes) {
    const path = r.url.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
    const params = [...r.url.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }));
    const segment = r.url.split('/')[3] ?? 'health';
    const schema = (r.schema ?? {}) as { body?: unknown; querystring?: { properties?: Record<string, unknown>; required?: string[] } };
    const query = Object.entries(schema.querystring?.properties ?? {}).map(([name, s]) => ({
      name, in: 'query', required: schema.querystring?.required?.includes(name) ?? false, schema: s,
    }));
    const op: Record<string, unknown> = {
      operationId: `${r.method.toLowerCase()}_${r.url.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')}`,
      tags: [segment],
      ...(params.length || query.length ? { parameters: [...params, ...query] } : {}),
      ...(schema.body ? { requestBody: { required: true, content: { 'application/json': { schema: schema.body } } } } : {}),
      responses: {
        '200': { description: 'Success' },
        ...(r.access !== 'public' ? { '401': { description: 'Not authenticated' }, '403': { description: `Requires the ${r.access} role` } } : {}),
      },
      ...(r.access === 'public' ? { security: [] } : {}),
      'x-required-role': r.access,
    };
    paths[path] = { ...(paths[path] ?? {}), [r.method.toLowerCase()]: op };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Recurrsive API',
      version: VERSION,
      description: 'Generated from the routes registered on this server. Every operation lists the minimum role it requires (x-required-role). '
        + 'Routes that read analysis results (opportunities, findings, health, the gate, graph, timeline, outcomes, reports, exports, search) accept '
        + '`?project=<id or slug>` to choose the project; without it they read the project analyzed most recently. An unknown project answers 404 with code UNKNOWN_PROJECT.',
    },
    servers: process.env['PUBLIC_URL'] ? [{ url: process.env['PUBLIC_URL'], description: 'This deployment' }] : [],
    tags: [...new Set(routes.map((r) => r.url.split('/')[3] ?? 'health'))].sort().map((name) => ({ name })),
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

export async function registerOpenAPIRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/v1/openapi.json
   *
   * Serves the OpenAPI 3.1 specification.
   */
  app.get('/api/v1/openapi.json', async (_request, reply) => {
    return reply.header('Content-Type', 'application/json').send(buildSpec());
  });

  /**
   * GET /api/docs
   *
   * Serves a minimal Swagger UI page.
   */
  app.get('/api/docs', async (_request, reply) => {
    return reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .header('Content-Security-Policy', DOCS_CSP)
      .send(DOCS_HTML);
  });
}

// ── Swagger UI page with a hash-based CSP ─────────────────────────────────────
const SWAGGER_UI = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14';
const DOCS_STYLE = `
    :root { color-scheme: light; }
    body { margin: 0; background: #f9fafb; }
    .swagger-ui .topbar { display: none; }
    .swagger-ui { max-width: 1200px; margin: 0 auto; padding: 20px; }
  `;
const DOCS_SCRIPT = `
    SwaggerUIBundle({
      url: '/api/v1/openapi.json',
      dom_id: '#swagger-ui',
      deepLinking: true,
      presets: [SwaggerUIBundle.presets.apis],
      layout: 'BaseLayout',
    });
  `;
const sha256 = (text: string): string => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const DOCS_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Recurrsive API — Documentation</title>
  <link rel="stylesheet" href="${SWAGGER_UI}/swagger-ui.css" />
  <style>${DOCS_STYLE}</style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="${SWAGGER_UI}/swagger-ui-bundle.js"></script>
  <script>${DOCS_SCRIPT}</script>
</body>
</html>`;
const DOCS_CSP = [
  "default-src 'none'",
  `script-src https://cdn.jsdelivr.net ${sha256(DOCS_SCRIPT)}`,
  `style-src https://cdn.jsdelivr.net ${sha256(DOCS_STYLE)}`,
  "img-src 'self' data: https://cdn.jsdelivr.net",
  "font-src https://cdn.jsdelivr.net data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
