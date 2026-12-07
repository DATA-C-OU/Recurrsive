/**
 * Shared error replies, so the same situation always looks the same to
 * clients.
 */

import type { FastifyReply } from 'fastify';

/** The client asked for analysis results before any analysis has run. */
export function sendNoAnalysis(reply: FastifyReply): FastifyReply {
  return reply.status(404).send({
    error: 'Not Found',
    code: 'NO_ANALYSIS',
    message: 'No analysis yet. Run POST /api/v1/analyze first.',
  });
}
