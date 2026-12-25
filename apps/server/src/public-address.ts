/** Where this server is reached from outside: `PUBLIC_URL`, or the address the request came to. */

import type { FastifyRequest } from 'fastify';

export const publicAddress = (request: FastifyRequest): string => process.env['PUBLIC_URL']?.replace(/\/+$/, '') || `${request.protocol}://${request.host}`;
