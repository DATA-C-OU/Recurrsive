/**
 * @module server/routes/links
 *
 * The one way in for people (`middleware/links.ts`): an admin invites an
 * address, or makes a link to a new password for an account; whoever holds
 * the link opens it and chooses. The link that signs in with nothing to
 * choose is made by no route (`let-in` in `bin.ts`), and used by the same one.
 */

import type { FastifyInstance, FastifyReply } from 'fastify';
import { createLogger } from '#core';
import { authMiddleware, issueSessionToken, type AuthUser } from '../middleware/auth.js';
import { hasExpired, inviteToJoin, linkAddress, LinkError, linkToNewPassword, listInvitations, openLink, PasswordNeededError, useLink, withdrawInvitation, type JoinLink, type Link } from '../middleware/links.js';
import { clearFailures } from '../middleware/login-throttle.js';
import { requireRole, type Role } from '../middleware/rbac.js';
import { AccountConflictError, findUserById, listUsers } from '../middleware/users.js';
import type { Session } from '../middleware/sessions.js';
import * as S from '../schemas.js';

const logger = createLogger({ context: { component: 'server:routes:links' } });

/** An invitation as the API shows it: never its token, nor the token's hash. */
function invitation(link: JoinLink, names: ReadonlyMap<string, string>) {
  return {
    id: link.id, email: link.email, role: link.role, invitedBy: link.madeBy === null ? null : (names.get(link.madeBy) ?? null),
    status: hasExpired(link) ? 'expired' as const : 'pending' as const, createdAt: link.createdAt, expiresAt: link.expiresAt,
  };
}

const usernames = async (): Promise<Map<string, string>> => new Map((await listUsers()).map((u) => [u.id, u.username]));

/** What a link refused is answered with: 410 when its time ran out, 404 when there is none, 409 when the account is in the way. */
function refused(reply: FastifyReply, err: unknown) {
  if (err instanceof AccountConflictError) return reply.status(409).send({ error: 'Conflict', message: err.message, code: err.code });
  if (err instanceof LinkError) {
    return err.reason === 'expired'
      ? reply.status(410).send({ error: 'Gone', message: err.message, code: 'LINK_EXPIRED' as const })
      : reply.status(404).send({ error: 'Not Found', message: err.message, code: 'LINK_UNKNOWN' as const });
  }
  if (err instanceof PasswordNeededError) return reply.status(400).send({ error: 'Bad Request', message: err.message });
  throw err;
}

/** How a session began, by the link that began it, and what the log says of it. */
const BY: Readonly<Record<Link['kind'], { method: Session['method']; says: string }>> = {
  join: { method: 'invite', says: 'joined by an invitation' },
  password: { method: 'link', says: 'has a new password, by a link' },
  'sign-in': { method: 'terminal', says: 'opened the dashboard from a terminal' },
};

const token = { type: 'string', minLength: 1, maxLength: 256, description: 'What follows the # in the link' } as const;
const madeOf = (request: unknown): string => (request as { user: AuthUser }).user.id;

export async function registerLinkRoutes(app: FastifyInstance): Promise<void> {
  /** Invite an address: a link to join with a role, in place of any it had. */
  app.post<{ Body: { email: string; role: Role } }>('/api/v1/invites', {
    preHandler: [authMiddleware, requireRole('admin')],
    schema: { body: { type: 'object', required: ['email', 'role'], additionalProperties: false, properties: { email: S.email, role: S.role } } },
  }, async (request, reply) => {
    try {
      const { link, token: once } = await inviteToJoin(request.body.email, request.body.role, madeOf(request));
      logger.info(`Admin '${madeOf(request)}' made invitation '${link.id}' (${link.role})`);
      return await reply.status(201).send({ data: { ...invitation(link, await usernames()), token: once, url: linkAddress(once) } });
    } catch (err) {
      return refused(reply, err);
    }
  });

  app.get('/api/v1/invites', { preHandler: [authMiddleware, requireRole('admin')] }, async (_request, reply) => {
    const names = await usernames();
    const data = (await listInvitations()).map((link) => invitation(link, names));
    return reply.status(200).send({ data, total: data.length });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/invites/:id', { preHandler: [authMiddleware, requireRole('admin')] }, async (request, reply) => {
    if (!(await withdrawInvitation(request.params.id))) return reply.status(404).send({ error: 'Not Found', message: 'No such invitation: it was used, replaced or withdrawn.' });
    return reply.status(200).send({ data: { id: request.params.id }, message: 'Invitation withdrawn' });
  });

  /** A link by which the person of an account chooses a new password. */
  app.post<{ Params: { id: string } }>('/api/v1/users/:id/password-link', { preHandler: [authMiddleware, requireRole('admin')] }, async (request, reply) => {
    const user = await findUserById(request.params.id);
    if (!user) return reply.status(404).send({ error: 'Not Found', message: 'User not found' });
    try {
      const { link, token: once } = await linkToNewPassword(user, madeOf(request));
      logger.info(`Admin '${madeOf(request)}' made a password link for account '${user.id}'`);
      return await reply.status(201).send({ data: { id: link.id, userId: user.id, createdAt: link.createdAt, expiresAt: link.expiresAt, token: once, url: linkAddress(once) } });
    } catch (err) {
      return refused(reply, err);
    }
  });

  /** What a link is for, asked by whoever holds it. The token is in the body: an address is logged on its way, a body is not. */
  app.post<{ Body: { token: string } }>('/api/v1/links/open', {
    schema: { body: { type: 'object', required: ['token'], additionalProperties: false, properties: { token } } },
  }, async (request, reply) => {
    try {
      const opened = await openLink(request.body.token);
      const { kind, expiresAt } = opened.link;
      const data = 'user' in opened
        ? { kind, email: opened.user.email, role: opened.user.role, username: opened.user.username, expiresAt }
        : { kind, email: opened.link.email, role: opened.link.role, username: null, expiresAt };
      return await reply.status(200).send({ data });
    } catch (err) {
      return refused(reply, err);
    }
  });

  /** Use a link: the account it makes, the one it gives a new password, or the one it is to, is signed in. */
  app.post<{ Body: { token: string; password?: string; username?: string; displayName?: string } }>('/api/v1/links/use', {
    schema: {
      body: {
        type: 'object', required: ['token'], additionalProperties: false,
        properties: {
          token, password: { ...S.newPassword, description: 'Needed by an invitation and by a link to a new password' },
          username: { ...S.username, description: 'Needed by an invitation, which makes an account; not read otherwise' },
          displayName: { ...S.displayName, description: 'With an invitation: the name shown, the username when not given' },
        },
      },
    },
  }, async (request, reply) => {
    const { token: held, password, username, displayName } = request.body;
    try {
      if ((await openLink(held)).link.kind === 'join' && username === undefined) {
        return await reply.status(400).send({ error: 'Bad Request', message: 'An invitation makes an account: choose its "username" too.' });
      }
      const { user, by } = await useLink(held, { password, username, displayName });
      clearFailures(user.id); // the password that was guessed at, or forgotten, is no longer there
      const { token: session } = await issueSessionToken({ id: user.id, role: user.role, username: user.username }, request, BY[by].method);
      logger.info(`Account '${user.id}' ${BY[by].says}`);
      return await reply.status(201).send({ data: { token: session, user } });
    } catch (err) {
      return refused(reply, err);
    }
  });
}
