/**
 * @module @recurrsive/server/routes/git-credentials
 *
 * Read-only tokens for cloning private repositories (admin only).
 *
 * - GET    /api/v1/git-credentials         hosts with a token (never the token)
 * - PUT    /api/v1/git-credentials/:host   add or replace { token, username? }
 * - DELETE /api/v1/git-credentials/:host   remove
 */

import type { FastifyInstance } from 'fastify';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { deleteGitCredential, listGitCredentials, normalizeHost, setGitCredential } from '../git-credentials.js';

export async function registerGitCredentialRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/git-credentials', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const list = await listGitCredentials();
    return reply.send({ data: list, total: list.length });
  });

  app.put<{ Params: { host: string }; Body: { token: string; username?: string } }>('/api/v1/git-credentials/:host', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object', required: ['token'], additionalProperties: false,
        properties: {
          token: { type: 'string', minLength: 8, maxLength: 4096, description: 'One that can read the repositories and nothing else' },
          username: { type: 'string', minLength: 1, maxLength: 200, pattern: '^[^:\\s]+$', description: 'For a host that asks for one beside the token' },
        },
      },
    },
  }, async (request, reply) => {
    const host = normalizeHost(request.params.host);
    if (!host) return reply.status(400).send({ error: 'Bad Request', message: 'Not a host name (e.g. github.com or git.example.com:8443).' });
    const user = (request as typeof request & { user: AuthUser }).user;
    // GitHub, GitLab and Bitbucket accept any non-empty user name with a token
    const saved = await setGitCredential(host, request.body.username ?? 'x-access-token', request.body.token, user.username ?? user.id);
    return reply.send({ data: saved });
  });

  app.delete<{ Params: { host: string } }>('/api/v1/git-credentials/:host', { preHandler: [authMiddleware] }, async (request, reply) => {
    const host = normalizeHost(request.params.host);
    if (!host || !(await deleteGitCredential(host))) return reply.status(404).send({ error: 'Not Found', message: 'No token for that host.' });
    return reply.status(204).send();
  });
}
