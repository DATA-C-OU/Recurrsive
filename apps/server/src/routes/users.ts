/**
 * @module @recurrsive/server/routes/users
 *
 * The accounts, for an admin: who they are, what each may do, and what each
 * can still get in with (open sessions and API keys). An account is made by
 * the person who opens an invitation (`routes/links.ts`), never here.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import * as S from '../schemas.js';
import { createLogger, plural } from '@recurrsive/core';
import { agentsOf, endAgentsOf } from '../agents/grants.js';
import { forgetConversationsOf } from '../ask/conversations.js';
import { shownAgent } from './agents.js';
import { listApiKeys } from '../middleware/api-keys.js';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { forgetLinksOf } from '../middleware/links.js';
import { requireRole } from '../middleware/rbac.js';
import { lastSignIns, openSessions, revokeUserSessions, sessionShown } from '../middleware/sessions.js';
import { AccountConflictError, deleteUser, findUserById, listUsers, toPublicUser, updateUser, type UpdateUserInput } from '../middleware/users.js';
import { sendError } from '../middleware/error-handler.js';

const logger = createLogger({ context: { component: 'server:routes:users' } });

/** A change the accounts do not allow as they stand: 409 with the reason and its code. */
function conflict(reply: FastifyReply, err: AccountConflictError) {
  return reply.status(409).send({ error: 'Conflict', message: err.message, code: err.code });
}

const notFound = (reply: FastifyReply) => reply.status(404).send({ error: 'Not Found', message: 'User not found' });
const asker = (request: FastifyRequest): AuthUser => (request as FastifyRequest & { user: AuthUser }).user;

export async function registerUserRoutes(app: FastifyInstance): Promise<void> {
  const admin = { preHandler: [authMiddleware, requireRole('admin')] };

  /** Every account, with when it last signed in and how much it can get in with now. */
  app.get('/api/v1/users', admin, async (_request, reply) => {
    const [users, signedIn, sessions, keys] = await Promise.all([listUsers(), lastSignIns(), openSessions(), listApiKeys()]);
    const data = users.map((u) => ({
      ...u,
      // An account that has not signed in since this is recorded: its newest open session says when it did
      lastSignInAt: signedIn.get(u.id) ?? sessions.filter((s) => s.userId === u.id).map((s) => s.createdAt).sort().at(-1) ?? null,
      sessions: sessions.filter((s) => s.userId === u.id).length,
      apiKeys: keys.filter((k) => k.userId === u.id).length,
    }));
    return reply.status(200).send({ data, total: data.length });
  });

  app.get<{ Params: { id: string } }>('/api/v1/users/:id', admin, async (request, reply) => {
    const user = await findUserById(request.params.id);
    return user ? reply.status(200).send({ data: toPublicUser(user) }) : notFound(reply);
  });

  /** What an account can get in with now: each open session, each API key. Each is ended where the person's own are. */
  app.get<{ Params: { id: string } }>('/api/v1/users/:id/access', admin, async (request, reply) => {
    const user = await findUserById(request.params.id);
    if (!user) return notFound(reply);
    const [sessions, apiKeys, agents] = await Promise.all([openSessions(user.id), listApiKeys(user.id), agentsOf(user.id)]);
    return reply.status(200).send({ data: { sessions: sessions.map((s) => sessionShown(s, asker(request).sessionId)), apiKeys: apiKeys.map((k) => ({ ...k, owner: user.username })), agents: agents.map(shownAgent) } });
  });

  /** Sign an account out of every browser it is signed in to. Its API keys go on. */
  app.delete<{ Params: { id: string } }>('/api/v1/users/:id/sessions', admin, async (request, reply) => {
    const user = await findUserById(request.params.id);
    if (!user) return notFound(reply);
    const revoked = await revokeUserSessions(user.id, asker(request).sessionId);
    logger.info(`Admin signed account '${user.id}' out of ${plural(revoked, 'session')}`);
    return reply.status(200).send({ data: { revoked } });
  });

  /** Change an account's names, its role, or whether it may act. */
  app.put<{ Params: { id: string }; Body: UpdateUserInput }>('/api/v1/users/:id', {
    ...admin,
    schema: {
      body: {
        type: 'object',
        properties: { username: S.username, email: S.email, role: S.role, displayName: S.displayName, status: { type: 'string', enum: ['active', 'disabled'] } },
        additionalProperties: false,
      },
    },
  }, async (request, reply) => {
    try {
      const { id } = request.params;
      const updates = request.body;

      // Another admin changes an admin's own role or status: nobody removes their own access by a slip
      const lowersSelf = (updates.role !== undefined && updates.role !== 'admin') || (updates.status !== undefined && updates.status !== 'active');
      if (asker(request).id === id && lowersSelf) {
        return conflict(reply, new AccountConflictError('You cannot change your own role or disable your own account. Another admin can.', 'OWN_ACCOUNT'));
      }

      const user = await updateUser(id, updates);
      if (!user) return notFound(reply);
      if (user.status === 'disabled') await forgetLinksOf(id);

      logger.info(`Admin updated user '${id}'`);
      return reply.status(200).send({ data: user });
    } catch (err) {
      if (err instanceof AccountConflictError) return conflict(reply, err);
      return sendError(request, reply, err, 'Failed to update user');
    }
  });

  /** Delete an account: sessions ended, API keys revoked, username and email freed. (Disabling, which keeps it, is `PUT` with `status`.) */
  app.delete<{ Params: { id: string } }>('/api/v1/users/:id', admin, async (request, reply) => {
    const { id } = request.params;
    if (asker(request).id === id) {
      return conflict(reply, new AccountConflictError('You cannot delete your own account. Another admin can.', 'OWN_ACCOUNT'));
    }
    try {
      if (!(await deleteUser(id))) return notFound(reply);
    } catch (err) {
      if (err instanceof AccountConflictError) return conflict(reply, err);
      throw err;
    }
    await Promise.all([forgetLinksOf(id), forgetConversationsOf(id), endAgentsOf(id)]);

    logger.info(`Admin deleted user '${id}'`);
    return reply.status(200).send({ data: { id }, message: 'User deleted' });
  });
}
