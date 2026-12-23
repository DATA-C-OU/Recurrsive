/**
 * @module @recurrsive/server/ws
 *
 * The event stream: `GET /ws?ticket=<one-time ticket>` upgraded to a
 * WebSocket. The ticket comes from `POST /api/v1/auth/ws-ticket`, asked for
 * with a session or an API key as any other request; it works once, for
 * half a minute (`./tickets.ts`). A socket without a valid ticket is closed
 * with code 4001.
 *
 * Messages are JSON, server to client only: first `{ type: "connected" }`,
 * then each event as it happens (`analysis:started`, `analysis:progress`,
 * `analysis:finding`, `analysis:complete`, `analysis:error`,
 * `opportunity:updated`, `opportunity:issue`), with the project it is about. A socket beyond the
 * limits on open streams (per account, and on the server) is closed with
 * code 4029 and a reason naming the limit.
 */

import type { FastifyInstance } from 'fastify';
import websocket from '@fastify/websocket';
import { createLogger } from '@recurrsive/core';
import { setWSBroadcast } from '../events/bus.js';
import { CLOSE_UNAUTHENTICATED, broadcastEvent, registerClient } from './events.js';
import { principalIsCurrent, redeemSocketTicket } from './tickets.js';

const logger = createLogger({ context: { component: 'server:ws' } });

export async function registerWebSocket(app: FastifyInstance): Promise<void> {
  // Clients have nothing to say on this stream: a frame larger than a kilobyte is refused
  await app.register(websocket, { options: { maxPayload: 1024 } });

  // What the projects emit reaches the listeners
  setWSBroadcast(broadcastEvent);

  // The one parameter the stream takes is the ticket that opens it. This route alone leaves its query open: a
  // socket is refused in its own protocol (close code 4001, saying where a ticket comes from), which a client
  // library can show, where a 400 to the upgrade request is only a failed connection
  const query = { type: 'object', additionalProperties: true, properties: { ticket: { type: 'string' } } };
  app.get('/ws', { websocket: true, schema: { querystring: query } }, async (socket, request) => {
    const ticket = new URL(request.url, 'http://localhost').searchParams.get('ticket');
    const principal = ticket ? redeemSocketTicket(ticket) : null;
    if (!principal || !(await principalIsCurrent(principal))) {
      logger.warn(`Event stream refused: ${ticket ? 'the ticket is unknown, used or expired' : 'no ticket'}`);
      socket.close(CLOSE_UNAUTHENTICATED, 'A one-time ticket from POST /api/v1/auth/ws-ticket is required');
      return;
    }
    // The account check waited on the store: a client that left meanwhile takes no place under the caps
    if (socket.readyState !== socket.OPEN) return;
    registerClient(socket, principal);
  });
}
