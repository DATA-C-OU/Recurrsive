/**
 * @module @recurrsive/server/routes/production
 *
 * A project's production metrics (runtime evidence), per `?project=`.
 *
 * - GET    /api/v1/production         the source (never its token) and the latest read
 * - PUT    /api/v1/production/source  set { url, token? } and read at once (admin)
 * - DELETE /api/v1/production/source  remove the source and its reads (admin)
 * - POST   /api/v1/production/read    read now (analyst)
 */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { projects } from '../project-states.js';
import { HttpError } from '../http-error.js';
import { findProject, type ProjectRecord } from '../project-records.js';
import {
  deleteProductionSource, getProductionSource, latestProductionSignals, ProductionSourceError, readProduction, setProductionSource,
} from '../production.js';

/** The project a request names, or the current one; production settings belong to a project record, analyzed or not. */
async function projectRecordOf(request: FastifyRequest): Promise<ProjectRecord> {
  const selector = request.projectSelector;
  if (selector) {
    const record = await findProject(selector);
    if (!record) throw new HttpError(404, `No project with id or slug "${selector}".`, 'UNKNOWN_PROJECT');
    return record;
  }
  const id = (await projects.resolve(undefined)).getProjectId();
  const record = id ? await findProject(id) : null;
  if (!record) throw new HttpError(404, 'Name the project with ?project=<id or slug>.', 'NO_PROJECT');
  return record;
}

export async function registerProductionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/production', { preHandler: [authMiddleware] }, async (request, reply) => {
    const record = await projectRecordOf(request);
    return reply.send({
      data: {
        project: { id: record.id, name: record.name },
        source: await getProductionSource(record.id),
        signals: await latestProductionSignals(record.id),
      },
    });
  });

  app.put<{ Body: { url: string; token?: string | null } }>('/api/v1/production/source', {
    preHandler: [authMiddleware],
    schema: {
      body: {
        type: 'object', required: ['url'], additionalProperties: false,
        properties: {
          url: { type: 'string', minLength: 8, maxLength: 2048, description: 'The Prometheus endpoint of the project’s deployment' },
          token: { anyOf: [{ type: 'string', minLength: 1, maxLength: 4096, pattern: '^\\S+$' }, { type: 'null' }], description: 'Sent as a bearer token; null removes the one stored' },
        },
      },
    },
  }, async (request, reply) => {
    const record = await projectRecordOf(request);
    const user = (request as typeof request & { user: AuthUser }).user;
    let source;
    try {
      source = await setProductionSource(record.id, request.body, user.username ?? user.id);
    } catch (err) {
      if (err instanceof ProductionSourceError) throw new HttpError(400, err.message, 'INVALID_METRICS_URL');
      throw err;
    }
    // Read at once, so whoever saved it sees whether it works
    const signals = await readProduction(record.id);
    return reply.send({ data: { project: { id: record.id, name: record.name }, source, signals } });
  });

  app.delete('/api/v1/production/source', { preHandler: [authMiddleware] }, async (request, reply) => {
    const record = await projectRecordOf(request);
    if (!(await deleteProductionSource(record.id))) throw new HttpError(404, `${record.name} has no production metrics source.`, 'NO_PRODUCTION_SOURCE');
    return reply.status(204).send();
  });

  app.post('/api/v1/production/read', { preHandler: [authMiddleware] }, async (request, reply) => {
    const record = await projectRecordOf(request);
    const signals = await readProduction(record.id);
    if (!signals) throw new HttpError(404, `${record.name} has no production metrics source; an admin can add one.`, 'NO_PRODUCTION_SOURCE');
    return reply.send({ data: signals });
  });
}
