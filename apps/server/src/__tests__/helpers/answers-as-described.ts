/**
 * Every answer the server gives in any of its tests is what the API's
 * description says that operation answers (`routes/answers.ts`): the status,
 * the kind of content, and each field, none missing and none that is not
 * described. The description is read from the types; this holds it to what is
 * sent, in every suite, without a suite asking for it.
 */

import { subscribe } from 'node:diagnostics_channel';
import type { FastifyInstance } from 'fastify';
import { afterAll, expect } from 'vitest';
import { ANSWERS } from '../../routes/answers.js';
import { mismatches } from './described.js';

const found = new Set<string>();

subscribe('fastify.initialization', (message) => {
  const { fastify } = message as { fastify: FastifyInstance };
  // The first hook of every server: it sees what the route sent, before it is compressed
  fastify.addHook('onSend', async (request, reply, payload) => {
    const key = `${request.method} ${request.routeOptions.url ?? ''}`;
    const described = ANSWERS[key];
    // Not a route of this server, or a small server of a test's own that has one at the same address
    if (!described || !fastify.hasRoute({ method: 'GET', url: '/api/v1/openapi.json' })) return payload;
    for (const problem of mismatches(described, reply.statusCode, String(reply.getHeader('content-type') ?? ''), payload)) found.add(`${key} ${reply.statusCode}: ${problem}`);
    return payload;
  });
});

afterAll(() => {
  expect([...found].sort(), 'answers that are not as the API describes them (run apps/server/scripts/answers.mjs, or say in the type what is sent)').toEqual([]);
});
