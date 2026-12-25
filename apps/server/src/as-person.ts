/**
 * This server's own routes, asked as somebody: what acts for a person inside
 * the server (the assistant, an agent connected over MCP) goes through the
 * routes everything else goes through, with the credentials of the request
 * it acts on. Authentication, role, validation, limits and the audit trail
 * are the ones there are, and no second way in has to be kept as strict.
 */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Connection } from '@recurrsive/tools';
import type { AuthUser } from './middleware/auth.js';
import { FROM_WITHIN } from './within.js';

/** Who a request is made by, and a connection to this server's routes as them. */
export interface Person {
  id: string;
  role: AuthUser['role'];
  connection: Connection;
}

const METHOD = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * The person a request is made by.
 *
 * @param client - What acts for them, by the name the audit trail shows (`recurrsive-assistant/0.5.7`).
 * @param address - This server's address as a message names it.
 */
export function personOf(app: FastifyInstance, request: FastifyRequest, client: string, address = 'here'): Person {
  const { user } = request as typeof request & { user: AuthUser };
  const { authorization, 'x-api-key': key } = request.headers;
  const own = { ...(authorization ? { authorization } : {}), ...(typeof key === 'string' ? { 'x-api-key': key } : {}) };
  return {
    id: user.id,
    role: user.role,
    connection: {
      address,
      as: 'person',
      async send({ method, path, headers, body }) {
        const res = await app.inject({
          method: METHOD.parse(method), url: path, remoteAddress: request.ip,
          headers: { ...headers, ...own, ...FROM_WITHIN, 'user-agent': client },
          ...(body === undefined ? {} : { payload: body }),
        });
        return { status: res.statusCode, statusText: res.statusMessage, text: res.body };
      },
    },
  };
}
