/**
 * Search and audit trail on the server.
 *
 * - `search` — keyword search over a project's latest analysis on the server
 * - `list_audit_events` — the server's audit log (admin)
 */

import { z } from 'zod';
import { apiGetEnvelope, apiErrorResult } from '../api.js';
import { jsonResult } from './result.js';
import { defineTool, ofProject, onServer, type Toolbox } from './define.js';
import { PRODUCT } from '#core';

/** A search hit (apps/server/src/routes/search.ts). */
interface SearchHit {
  type: string;
  id: string;
  name: string;
  /** What holds the query: the name, or the text or file that does when the name has none of it. */
  match: string;
  place: string | null;
  severity?: string;
  status?: string;
  entity_type?: string;
}

/**
 * Put the search and audit tools in a box.
 *
 * @param box - Where they are put.
 */
export function registerSearchTools(box: Toolbox): void {
  defineTool(
    box,
    'search',
    ofProject('viewer'),
    `Search a project's latest analysis on the ${PRODUCT.name} server: opportunities and findings by title, text, file or id (the whole ` +
    'id or its first part), and files, functions and other entities by name or path. Each comes with its place, and its ' +
    'severity, decision or kind. A name or a path that is the query comes first, then names that hold it, then what ' +
    'only a text or a file mentions. A project not analyzed ' +
    'yet has nothing to search.',
    {
      query: z.string().min(1).max(200).describe('What to look for: a word, several (any of them matches), a file such as src/auth.ts, or an id'),
      scope: z
        .enum(['all', 'findings', 'opportunities', 'entities'])
        .optional()
        .describe('Limit the search to one kind of result (default: all)'),
      limit: z.number().int().min(1).max(50).optional().describe('Results of each kind, at most (default 10)'),
    },
    async ({ query, scope, limit }) => {
      try {
        const params = new URLSearchParams({ q: query, limit: String(limit ?? 10) });
        if (scope) params.set('scope', scope);
        const { data, meta } = await apiGetEnvelope<SearchHit[]>(`/api/v1/search?${params.toString()}`);
        return jsonResult({
          query: typeof meta['query'] === 'string' ? meta['query'] : query,
          scope: scope ?? 'all',
          results: data,
          total: typeof meta['total'] === 'number' ? meta['total'] : data.length,
        });
      } catch (error) {
        return apiErrorResult(error, `search for "${query}"`);
      }
    },
    ({ query }) => `A search for “${query}”`,
  );

  defineTool(
    box,
    'list_audit_events',
    onServer('admin'),
    `Read the ${PRODUCT.name} server's audit log, newest first: one event per API request with its time, user, role, ` +
    'method, path, status code, action class and client.',
    {
      action: z
        .enum(['read', 'write', 'delete', 'auth', 'admin'])
        .optional()
        .describe('Only events of this action class'),
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional().describe('Only requests with this HTTP method'),
      status: z.enum(['2xx', '3xx', '4xx', '5xx']).optional().describe('Only responses in this status class'),
      user_id: z.string().optional().describe('Only events of this user ID'),
      limit: z.number().int().min(1).max(1000).optional().describe('Maximum events to return (default 20)'),
    },
    async ({ action, method, status, user_id, limit }) => {
      try {
        const params = new URLSearchParams({ limit: String(limit ?? 20) });
        if (action) params.set('action', action);
        if (method) params.set('method', method);
        if (status) params.set('status', status);
        if (user_id) params.set('userId', user_id);
        const { data, meta } = await apiGetEnvelope<unknown[]>(`/api/v1/audit?${params.toString()}`);
        return jsonResult({ events: data, returned: data.length, total_matching: meta['total'] ?? data.length });
      } catch (error) {
        return apiErrorResult(error, 'read the audit log');
      }
    },
    () => 'The audit trail',
  );
}
