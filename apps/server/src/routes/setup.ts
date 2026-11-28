/**
 * @module @recurrsive/server/routes/setup
 *
 * First-run setup wizard routes.
 *
 * Provides endpoints for checking setup status and creating the initial
 * admin user. These routes require NO authentication — they are only
 * functional when the system has zero users (first-run state).
 *
 * @packageDocumentation
 */

import type { FastifyInstance } from 'fastify';
import * as S from '../schemas.js';
import { timingSafeEqual } from 'node:crypto';
import { createLogger } from '@recurrsive/core';
import { issueSessionToken } from '../middleware/auth.js';
import { store } from '../store.js';
import { createUser, countUsers } from '../middleware/users.js';

const logger = createLogger({ context: { component: 'server:routes:setup' } });

// ---------------------------------------------------------------------------
// Request body types
// ---------------------------------------------------------------------------

interface SetupBody {
  username: string;
  email: string;
  password: string;
  displayName?: string;
  setupToken?: string;
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register setup wizard routes.
 *
 * These routes are always available (no auth required) but only perform
 * actions when the system has no users (initial setup).
 *
 * @param app - Fastify instance.
 */
/** Setup needs a token in production, or whenever SETUP_TOKEN is configured. */
export function setupTokenRequired(): boolean {
  return process.env['NODE_ENV'] === 'production' || !!process.env['SETUP_TOKEN'];
}

export async function registerSetupRoutes(app: FastifyInstance): Promise<void> {
  // ─────────────────────────────────────────────────────────────────────────
  // GET /api/v1/setup/status
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Check whether initial setup is required.
   *
   * Returns whether the system has any users and whether setup is needed.
   * No authentication required.
   */
  app.get('/api/v1/setup/status', async (_request, reply) => {
    const userCount = await countUsers();
    return reply.status(200).send({
      data: {
        setupRequired: userCount === 0,
        hasUsers: userCount > 0,
        tokenRequired: setupTokenRequired(),
      },
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // POST /api/v1/setup
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Create the first admin user (initial setup).
   *
   * Only works when the system has zero users. After the first admin is
   * created, subsequent calls return 409 Conflict.
   */
  app.post<{ Body: SetupBody }>('/api/v1/setup', {
    schema: {
      body: {
        type: 'object', required: ['username', 'email', 'password'], additionalProperties: false,
        properties: { username: S.username, email: S.email, password: S.newPassword, displayName: S.displayName, setupToken: { type: 'string', maxLength: 512 } },
      },
    },
  }, async (request, reply) => {
    // Check if setup is already complete
    if ((await countUsers()) > 0) {
      return reply.status(409).send({
        error: 'Conflict',
        message: 'Setup has already been completed. Use the admin panel to manage users.',
      });
    }

    const { username, email, password, displayName, setupToken } = request.body ?? {};

    // In production the first admin can only be created by someone who can
    // read the server's SETUP_TOKEN (i.e. the operator), never by whoever
    // reaches a fresh deployment first.
    if (setupTokenRequired()) {
      const expected = process.env['SETUP_TOKEN'];
      if (!expected) {
        return reply.status(403).send({
          error: 'Forbidden',
          message: 'First-run setup is locked: set SETUP_TOKEN in the server environment, then enter it here.',
        });
      }
      const given = Buffer.from(String(setupToken ?? ''));
      const want = Buffer.from(expected);
      if (given.length !== want.length || !timingSafeEqual(given, want)) {
        return reply.status(403).send({ error: 'Forbidden', message: 'Invalid setup token.' });
      }
    }

    if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string' || !username || !email || !password) {
      return reply.status(400).send({
        error: 'Bad Request',
        message: '"username", "email", and "password" are required for initial setup',
      });
    }
    if (password.length < S.PASSWORD_MIN_LENGTH) {
      return reply.status(400).send({ error: 'Bad Request', message: `The admin password must be at least ${S.PASSWORD_MIN_LENGTH} characters` });
    }

    // Atomic claim: of concurrent setup requests exactly one proceeds.
    const claimed = await store.insertIfAbsent('system', 'setup', { claimedAt: new Date().toISOString(), username });
    if (!claimed) {
      return reply.status(409).send({
        error: 'Conflict',
        message: 'Setup has already been completed. Use the admin panel to manage users.',
      });
    }

    try {
      const user = await createUser({
        username,
        email,
        password,
        role: 'admin',
        displayName: displayName ?? username,
      });

      const { token } = await issueSessionToken({ id: user.id, role: 'admin', username: user.username }, request, 'setup');

      logger.info(`Initial setup completed — admin user '${username}' created`);

      return reply.status(201).send({
        data: {
          token,
          user,
        },
        message: 'Setup complete — first admin user created',
      });
    } catch (err) {
      // Release the claim so setup can be retried after a failure.
      await store.delete('system', 'setup');
      logger.error(`Setup failed: ${err instanceof Error ? err.message : String(err)}`);
      return reply.status(500).send({
        error: 'Internal Server Error',
        message: err instanceof Error ? err.message : 'Failed to create admin user',
      });
    }
  });
}
