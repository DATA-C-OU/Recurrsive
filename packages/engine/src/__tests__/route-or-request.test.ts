/**
 * `x.post('/path', …)` is written the same way to register a route and to
 * call one. Which it is does not depend on what the receiver is called: a
 * registration passes what handles the request, a client's call passes data
 * or uses the answer. Found on a product whose app keeps its HTTP client in
 * `api`: 95 of the 760 endpoints the engine saw there were the app's own
 * requests, reported as routes without validation and as routes registered
 * twice.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

const routes = (source: string) => extractTypeScript('src/file.ts', source).endpoints.map((e) => `${e.method} ${e.path}`);

describe('a route is registered where a handler is passed', () => {
  it('reads registrations in every form a handler takes', () => {
    const source = [
      "import express from 'express'",
      'const app = express(); const router = express.Router(); const api = express.Router()',
      "app.get('/inline', (req, res) => res.json({}))",
      "router.post('/function', function (req, res) { res.end() })",
      "api.put('/reference', auth, updateItem)",
      "api.delete('/member', controller.remove)",
      "app.patch('/wrapped', asyncHandler(async (req, res) => res.end()))",
      "const typed = app.post('/kept', createItem) // a chain kept for its type is still a registration",
      'declare const auth: never, updateItem: never, createItem: never, controller: { remove: never }; declare function asyncHandler(f: unknown): never',
    ].join('\n');
    expect(routes(source)).toEqual(['GET /inline', 'POST /function', 'PUT /reference', 'DELETE /member', 'PATCH /wrapped', 'POST /kept']);
  });

  it('reads no route where a client sends data or uses the answer', () => {
    const source = [
      "import { api } from './client'",
      'export const endpoints = {',
      "  create: (title: string) => api.post<{ id: string }>('/conversations', { kind: 'group', title }),",
      "  rename: (id: string, body: { title: string }) => api.patch(`/conversations/${id}`, body),",
      "  remove: (ids: string[]) => api.post('/conversations/remove', ids),",
      "  label: () => api.put('/me/label', 'work'),",
      '}',
      'export async function save(body: unknown) {',
      "  const saved = await api.post('/items', body)",
      "  api.post('/audit', body).then(() => undefined)",
      "  return api.put('/items/1', body)",
      '}',
    ].join('\n');
    expect(routes(source)).toEqual([]);
  });
});
