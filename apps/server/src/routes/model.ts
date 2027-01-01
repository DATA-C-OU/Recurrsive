/**
 * @module server/routes/model
 *
 * The language model this server asks (admin only):
 *
 * - GET    /api/v1/model          the one in use, and who one can be had from
 * - POST   /api/v1/model/offers   the models a key opens; nothing is kept, and nothing is spent
 * - PUT    /api/v1/model          choose one: refused when the provider does not take the key, or has no such model
 * - DELETE /api/v1/model          forget it
 *
 * No answer holds a key.
 */

import type { FastifyInstance, FastifyReply } from 'fastify';
import { NoModelsError, PROVIDERS, usualOf, type ModelChoice } from '#reasoning';
import { PRODUCT } from '#core';
import { isPersonal } from '../config/personal.js';
import { authMiddleware, type AuthUser } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { forgetModel, modelInUse, modelJson, offered, saveModel } from '../model.js';
import { OutboundBlockedError } from '../security/outbound.js';

/** Those a person may choose here: a model on "this computer" is one of a person's own server alone. */
const offeredHere = () => PROVIDERS.filter((p) => !p.isUnlisted && (!p.isLocal || isPersonal()));

const asked = {
  provider: { type: 'string', enum: PROVIDERS.filter((p) => !p.isUnlisted).map((p) => p.id), description: 'Who the model is had from' },
  key: { type: 'string', minLength: 8, maxLength: 1000, pattern: '^\\S+$', description: 'Its key. Left out, the one saved for the same provider is meant' },
  base_url: { type: 'string', minLength: 8, maxLength: 500, pattern: '^https?://\\S+$', description: 'Its address, for a provider that has none of its own' },
} as const;
interface Asked { provider: string; key?: string; base_url?: string }

const choiceOf = ({ provider, key, base_url: baseUrl }: Asked): Omit<ModelChoice, 'model'> => ({ provider, ...(key ? { key } : {}), ...(baseUrl ? { baseUrl } : {}) });

/** What a provider refused, in its words or ours. */
function refused(reply: FastifyReply, err: unknown) {
  if (err instanceof NoModelsError) return reply.status(422).send({ error: 'Unprocessable Entity', message: err.message, code: `MODEL_${err.reason.toUpperCase() as 'KEY' | 'ADDRESS' | 'ANSWER'}` as const });
  if (err instanceof OutboundBlockedError) return reply.status(422).send({ error: 'Unprocessable Entity', message: `${err.message}. Whoever runs this server can allow it (OUTBOUND_ALLOWED_HOSTS).`, code: 'MODEL_ADDRESS' as const });
  throw err;
}

/** A choice is the environment's to make where it makes one. */
async function inEnvironment(reply: FastifyReply) {
  if ((await modelInUse())?.from !== 'environment') return null;
  return reply.status(409).send({ error: 'Conflict', message: `The model is set where this server runs (${PRODUCT.setting('LLM_API_KEY')} and what goes with it), and is changed there.`, code: 'SET_BY_ENVIRONMENT' as const });
}

export async function registerModelRoutes(app: FastifyInstance): Promise<void> {
  const admin = [authMiddleware, requireRole('admin')];

  app.get('/api/v1/model', { preHandler: admin }, async (_request, reply) => reply.send({
    data: {
      in_use: modelJson(await modelInUse()),
      providers: offeredHere().map((p) => ({ id: p.id, name: p.name, needs_key: !p.isLocal, needs_address: !p.baseUrl && p.id !== 'anthropic', keys_at: p.keysAt ?? null })),
    },
  }));

  app.post<{ Body: Asked }>('/api/v1/model/offers', {
    // It keeps nothing, and is the admin's alone for the key it carries
    preHandler: admin, config: { changes: false },
    schema: { body: { type: 'object', required: ['provider'], additionalProperties: false, properties: asked } },
  }, async (request, reply) => {
    try {
      const models = await offered(choiceOf(request.body));
      return await reply.send({ data: { models, usual: usualOf(request.body.provider, models) } });
    } catch (err) {
      return refused(reply, err);
    }
  });

  app.put<{ Body: Asked & { model: string } }>('/api/v1/model', {
    preHandler: admin,
    schema: { body: { type: 'object', required: ['provider', 'model'], additionalProperties: false, properties: { ...asked, model: { type: 'string', minLength: 1, maxLength: 200, description: 'Which of the models it lists' } } } },
  }, async (request, reply) => {
    const fixed = await inEnvironment(reply);
    if (fixed) return fixed;
    const { model } = request.body;
    const choice = choiceOf(request.body);
    try {
      const models = await offered(choice);
      if (!models.some(({ id }) => id === model)) {
        return await reply.status(422).send({ error: 'Unprocessable Entity', message: `There is no model "${model}" for this key. Choose one it lists, such as ${usualOf(choice.provider, models) ?? models[0]!.id}.`, code: 'MODEL_UNKNOWN' as const });
      }
    } catch (err) {
      return refused(reply, err);
    }
    const { user } = request as typeof request & { user: AuthUser };
    return reply.send({ data: modelJson(await saveModel({ ...choice, model }, user.username ?? user.id))! });
  });

  app.delete('/api/v1/model', { preHandler: admin }, async (_request, reply) => {
    const fixed = await inEnvironment(reply);
    if (fixed) return fixed;
    if (!(await forgetModel())) return reply.status(404).send({ error: 'Not Found', message: 'No model was saved here.' });
    return reply.status(204).send();
  });
}
