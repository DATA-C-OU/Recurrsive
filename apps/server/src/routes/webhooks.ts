/**
 * @module @recurrsive/server/routes/webhooks
 *
 * The webhooks of the server: where it sends what happens, which of it, and
 * in which form (a system's JSON, or a message in a team's channel). An
 * address and an event are enough to register one; an address alone is, since
 * the form is that of the service the address is one of, and what is sent
 * follows from who reads it.
 *
 * @packageDocumentation
 */

import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { nowISO, SeveritySchema, type Severity } from '@recurrsive/core';
import { askedByDefault, askedInWords, EVENT_KINDS, WEBHOOK_EVENTS, type WebhookEvent } from '../deliveries/events.js';
import { CHAT_SERVICES, formatFor, nameOf, readByPeople, WEBHOOK_FORMATS, type WebhookFormat } from '../deliveries/formats.js';
import { keptAddress, testWebhook, type DeliveryLogEntry, type DeliveryResult, type WebhookRegistration } from '../deliveries/webhooks.js';
import { HttpError } from '../http-error.js';
import { authMiddleware } from '../middleware/auth.js';
import { findProject, type ProjectRecord } from '../project-records.js';
import { encryptSecret } from '../secret-box.js';
import { assertPublicUrl } from '../security/outbound.js';
import { store } from '../store.js';
import { bodyOf } from './query.js';

/** What a webhook is registered or changed with. */
const URL_FIELD = { type: 'string', minLength: 1, maxLength: 2048, description: 'Where it posts, an address the internet reaches: an incoming webhook of Slack, Microsoft Teams, Google Chat or Discord, or an address of your own. Stored encrypted and never returned whole' } as const;
const SETTINGS = {
  format: { type: 'string', enum: WEBHOOK_FORMATS, description: 'What it posts: `json`, the event itself, or a message as a chat service takes it. That of the service the address is one of, when not given' },
  events: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: WEBHOOK_EVENTS }, description: 'The events it is sent. When not given: every one as JSON, and in a channel those somebody has something to do about' },
  min_severity: { type: 'string', enum: SeveritySchema.options, description: 'The least severe of the new or grown opportunities it is sent: `info` for all of them. When not given: all as JSON, and in a channel `high`' },
  projects: { type: ['array', 'null'], minItems: 1, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 200 }, description: 'The projects it is about, each by its id or slug; null, or not given, for every one' },
  secret: { type: 'string', minLength: 1, maxLength: 512, description: 'Signs every delivery of the event as JSON; stored encrypted and never returned' },
} as const;

interface Settings {
  format?: WebhookFormat;
  events?: WebhookEvent[];
  min_severity?: Severity;
  projects?: string[] | null;
  secret?: string;
}

/** A webhook as the API returns it: never its secret, nor what would let anyone post to its address. */
export type PublicWebhook = Omit<WebhookRegistration, 'secretEnc' | 'addressEnc' | 'projects'> & {
  /** Whether its deliveries are signed. */
  signed: boolean;
  /** The projects it is about; null for every one. */
  projects: Array<Pick<ProjectRecord, 'id' | 'name' | 'slug'>> | null;
  /** What it is sent, in a sentence. */
  sends: string;
};

async function publicWebhook(hook: WebhookRegistration): Promise<PublicWebhook> {
  const { secretEnc, addressEnc: _address, projects, ...rest } = hook;
  const about = projects && (await Promise.all(projects.map((id) => findProject(id)))).flatMap((p) => (p ? [{ id: p.id, name: p.name, slug: p.slug }] : []));
  return { ...rest, signed: Boolean(secretEnc), projects: about, sends: askedInWords(hook, about && about.map((p) => p.name)) };
}

/** @throws {HttpError} 400 when the server may not post there. */
async function assertPostable(url: string): Promise<void> {
  try {
    await assertPublicUrl(url); // resolves the host and refuses an address that is not public (SSRF)
  } catch (err) {
    throw new HttpError(400, `url rejected: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The ids of the projects named. @throws {HttpError} 400 for one the server does not have. */
async function projectIds(named: readonly string[] | null): Promise<string[] | null> {
  if (!named) return null;
  const found = await Promise.all(named.map(async (name) => ({ name, project: await findProject(name) })));
  const unknown = found.filter((f) => !f.project).map((f) => f.name);
  if (unknown.length > 0) throw new HttpError(400, `The server has no project "${unknown.join('", "')}".`, 'UNKNOWN_PROJECT');
  return [...new Set(found.flatMap((f) => (f.project ? [f.project.id] : [])))];
}

/** @throws {HttpError} 400: a signature is over the event as JSON, and no chat service reads one. */
function assertSignable(format: WebhookFormat, signed: boolean): void {
  if (signed && readByPeople(format)) throw new HttpError(400, `A secret signs the event as JSON; ${nameOf(format)} does not read a signature. Leave the secret out, or send json.`);
}

/** The webhook an address names. @throws {HttpError} 404. */
async function registered(id: string): Promise<WebhookRegistration> {
  const hook = await store.get<WebhookRegistration>('webhooks', id);
  if (!hook) throw new HttpError(404, `Webhook ${id} not found.`);
  return hook;
}

/** Send a webhook a test, and return it as it stands after. */
async function tried(hook: WebhookRegistration): Promise<{ webhook: PublicWebhook; delivery: DeliveryResult }> {
  const delivery = await testWebhook(hook, (await publicWebhook(hook)).sends);
  return { webhook: await publicWebhook((await store.get<WebhookRegistration>('webhooks', hook.id)) ?? hook), delivery };
}

/**
 * Register webhook management routes.
 *
 * @param app - Fastify instance.
 */
export async function registerWebhookRoutes(app: FastifyInstance): Promise<void> {
  /** GET /api/v1/webhooks: every webhook, the oldest first. */
  app.get('/api/v1/webhooks', { preHandler: [authMiddleware] }, async (_request, reply) => {
    const hooks = (await store.all<WebhookRegistration>('webhooks')).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    return reply.send({ data: await Promise.all(hooks.map(publicWebhook)), total: hooks.length });
  });

  /**
   * POST /api/v1/webhooks: register one, and send it a test at once, which its
   * `last_delivery` tells of. One that does not answer yet is registered all
   * the same.
   */
  app.post<{ Body: Settings & { url: string } }>('/api/v1/webhooks', { preHandler: [authMiddleware], schema: { body: bodyOf({ url: URL_FIELD, ...SETTINGS }, ['url']) } }, async (request, reply) => {
    const { url, format = formatFor(url), secret, projects = null, ...asked } = request.body;
    assertSignable(format, secret !== undefined);
    await assertPostable(url);
    const hook: WebhookRegistration = {
      id: `wh_${randomBytes(8).toString('hex')}`,
      ...keptAddress(url),
      format,
      ...askedByDefault(format),
      ...asked,
      projects: await projectIds(projects),
      active: true,
      ...(secret ? { secretEnc: encryptSecret(secret) } : {}),
      created_at: nowISO(),
      delivery_count: 0,
      failure_count: 0,
      last_delivery: null,
    };
    await store.set('webhooks', hook.id, hook);
    return reply.status(201).send({ data: (await tried(hook)).webhook });
  });

  /** PATCH /api/v1/webhooks/:id: change what is given, and nothing else. An address of another service brings its form. */
  app.patch<{ Params: { id: string }; Body: Settings & { url?: string; active?: boolean } }>(
    '/api/v1/webhooks/:id',
    { preHandler: [authMiddleware], schema: { body: bodyOf({ active: { type: 'boolean', description: 'false pauses its deliveries' }, url: URL_FIELD, ...SETTINGS }) } },
    async (request, reply) => {
      const hook = await registered(request.params.id);
      const { url, secret, projects, ...given } = request.body;
      const format = given.format ?? (url === undefined ? hook.format : formatFor(url));
      // What is read by people is not signed: the secret of what it was goes
      const { secretEnc, ...unsigned } = hook;
      assertSignable(format, secret !== undefined);
      if (url !== undefined) await assertPostable(url);
      const changed: WebhookRegistration = {
        ...unsigned,
        ...given,
        format,
        ...(url === undefined ? {} : keptAddress(url)),
        ...(projects === undefined ? {} : { projects: await projectIds(projects) }),
        ...(readByPeople(format) ? {} : secret ? { secretEnc: encryptSecret(secret) } : secretEnc ? { secretEnc } : {}),
      };
      await store.set('webhooks', changed.id, changed);
      return reply.send({ data: await publicWebhook(changed) });
    },
  );

  /** DELETE /api/v1/webhooks/:id: its delivery log goes with it. */
  app.delete<{ Params: { id: string } }>('/api/v1/webhooks/:id', { preHandler: [authMiddleware] }, async (request, reply) => {
    const { id } = await registered(request.params.id);
    await store.delete('webhooks', id);
    for (const [entryId, entry] of await store.entries<DeliveryLogEntry>('webhook_deliveries')) {
      if (entry.webhook_id === id) await store.delete('webhook_deliveries', entryId);
    }
    return reply.send({ data: { id, deleted: true } });
  });

  /** POST /api/v1/webhooks/:id/test: send it a test now, paused or not, and say how it went. */
  app.post<{ Params: { id: string } }>('/api/v1/webhooks/:id/test', { preHandler: [authMiddleware] }, async (request, reply) => {
    return reply.send({ data: await tried(await registered(request.params.id)) });
  });

  /** GET /api/v1/webhooks/:id/deliveries: newest first. */
  app.get<{ Params: { id: string } }>('/api/v1/webhooks/:id/deliveries', { preHandler: [authMiddleware] }, async (request, reply) => {
    const { id } = await registered(request.params.id);
    // As they are kept, the oldest first; read the other way round, as every record of the server is
    const history = (await store.all<DeliveryLogEntry>('webhook_deliveries')).filter((d) => d.webhook_id === id).reverse();
    return reply.send({ data: history, total: history.length });
  });

  /** GET /api/v1/webhooks/events: what a webhook may ask for. */
  app.get('/api/v1/webhooks/events', { preHandler: [authMiddleware] }, async (_request, reply) => {
    return reply.send({
      data: WEBHOOK_EVENTS.map((event) => ({ event, name: EVENT_KINDS[event].of, description: EVENT_KINDS[event].description, by_severity: EVENT_KINDS[event].by_severity })),
    });
  });

  /** GET /api/v1/webhooks/formats: the forms a delivery takes, how the addresses of each look, and what each is sent when nobody says. */
  app.get('/api/v1/webhooks/formats', { preHandler: [authMiddleware] }, async (_request, reply) => {
    return reply.send({
      data: WEBHOOK_FORMATS.map((format) => {
        const asked = askedByDefault(format);
        return { format, name: nameOf(format), address: readByPeople(format) ? CHAT_SERVICES[format].address.source : null, events: asked.events, min_severity: asked.min_severity, sends: askedInWords(asked, null) };
      }),
    });
  });
}
