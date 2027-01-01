/**
 * @module server/routes/ask
 *
 * A question asked in words, answered by the configured model from what the
 * person who asks may read (`ask/answering.ts`). The answer is streamed as it
 * is made and kept with its conversation, which is its person's own: every
 * route here reads and changes only the conversations of who calls it.
 */

import { Readable } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { PRODUCT, createLogger, generateId, nowISO, redactSecretLines, VERSION } from '#core';
import { getAnalysisSettings } from '../analysis-settings.js';
import { answeringFor, ask, type AskEvent, AT_ONCE, isAnswering, press, stopAnswer } from '../ask/answering.js';
import { personOf } from '../as-person.js';
import { type Card, type Conversation, conversationFor, conversationsOf, forgetConversation, keepConversation, pruneConversations, titleOf } from '../ask/conversations.js';
import { namesIn } from '../ask/pages.js';
import { HttpError } from '../http-error.js';
import type { AuthUser } from '../middleware/auth.js';
import { modelInUse, serverModel } from '../model.js';
import { findProject } from '../project-records.js';
import * as Q from './query.js';

const logger = createLogger({ context: { component: 'server:routes:ask' } });

/** What a change made here is said to come from, in the audit trail. */
const CLIENT = `${PRODUCT.id}-assistant/${VERSION}`;
/** A question is a question: a file does not go through it. */
const LONGEST_QUESTION = 4_000;
/** While the model thinks nothing is said: a line every so often keeps what stands between from closing the connection. */
const ALIVE_EVERY_MS = 15_000;

interface Question {
  question: string;
  conversation?: string;
  project?: string;
  page?: string;
}

/** Why nothing can be asked here, or null when it can. */
async function whyNot(): Promise<{ why: string; code: 'NO_MODEL' | 'ASSISTANT_OFF' } | null> {
  if (!(await modelInUse())) return { why: `No language model is configured here, so nothing answers questions: an admin chooses one under Settings, Language model. The search finds projects, opportunities and code by their words.`, code: 'NO_MODEL' };
  if ((await getAnalysisSettings()).assistant === false) return { why: 'An admin turned the assistant off, under Settings. The search finds projects, opportunities and code by their words.', code: 'ASSISTANT_OFF' };
  return null;
}

const personId = (request: FastifyRequest): string => (request as typeof request & { user: AuthUser }).user.id;

/** The conversation a request names, when it is the person's own; another's is as if it were not there. */
async function ownConversation(request: FastifyRequest, id: string): Promise<Conversation> {
  const found = await conversationFor(personId(request), id);
  if (!found) throw new HttpError(404, 'There is no such conversation of yours.', 'UNKNOWN_CONVERSATION');
  return found;
}

/** The conversation a question goes on with, or a new one about the project it names. */
async function conversationOf(request: FastifyRequest, { question, conversation, project: named }: Question): Promise<Conversation> {
  if (conversation !== undefined) {
    if (isAnswering(conversation)) throw new HttpError(409, 'An answer to this conversation is still being made. Stop it, or wait for it.', 'ANSWERING');
    return ownConversation(request, conversation);
  }
  const record = named === undefined ? null : await findProject(named);
  if (named !== undefined && !record) throw new HttpError(404, `No project with id or slug "${named}".`, 'UNKNOWN_PROJECT');
  const at = nowISO();
  return { id: generateId(), person: personId(request), title: titleOf(question), project: record ? { id: record.id, slug: record.slug, name: record.name } : null, createdAt: at, updatedAt: at, messages: [] };
}

export async function registerAskRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/ask', async (_request, reply) => {
    const not = await whyNot();
    const used = not ? null : await modelInUse();
    return reply.send({
      data: {
        /** Whether a question is answered. */
        answers: not === null,
        /** Why none is. */
        why: not?.why ?? null,
        /** The same for a program: whether there is a model to choose, or the assistant to turn on. */
        not: not?.code ?? null,
        /** Who reads what is asked, and what is looked up for it. */
        model: used && { provider: used.choice.provider, name: used.choice.model },
      },
    });
  });

  app.post<{ Body: Question }>('/api/v1/ask', {
    // Asking changes nothing: who may read may ask
    config: { access: 'viewer', changes: false },
    schema: {
      body: {
        type: 'object', required: ['question'], additionalProperties: false,
        properties: {
          question: { type: 'string', minLength: 1, maxLength: LONGEST_QUESTION, pattern: '\\S', description: 'What is asked, in any language' },
          conversation: { type: 'string', minLength: 1, maxLength: 100, description: 'The conversation it goes on with; left out, it begins one' },
          project: { type: 'string', minLength: 1, maxLength: 200, description: 'The project a new conversation is about, by id or slug; left out, the workspace' },
          page: { type: 'string', minLength: 1, maxLength: 1000, description: 'The path of the dashboard’s page it is asked from: what “this” means' },
        },
      },
    },
  }, async (request, reply) => {
    const not = await whyNot();
    const llm = not ? null : await serverModel();
    if (not || !llm) throw new HttpError(409, not?.why ?? 'No language model is configured here.', not?.code ?? 'NO_MODEL');
    const person = personOf(app, request, CLIENT);
    if (answeringFor(person.id) >= AT_ONCE) throw new HttpError(429, `${AT_ONCE} answers of yours are being made. Stop one, or wait for it.`, 'ANSWERING');
    // A credential typed into a question is kept nowhere and sent to nobody
    const question = redactSecretLines(request.body.question.trim().split('\n')).join('\n');
    const conversation = await conversationOf(request, { ...request.body, question });
    const { page } = request.body;

    const stream = new Readable({ read: () => undefined });
    // Who asked can leave: the answer is made to its end and kept, and only the telling ends
    const say = (line: string): void => {
      if (!stream.destroyed && !stream.readableEnded) stream.push(`${line}\n\n`);
    };
    const alive = setInterval(() => say(': …'), ALIVE_EVERY_MS);
    ask(llm.adapter, person, conversation, { text: question, page: page && namesIn(page) ? page : null }, (event: AskEvent) => say(`data: ${JSON.stringify(event)}`))
      .then(() => pruneConversations(person.id))
      .catch((err: unknown) => {
        logger.error(`A question was lost: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        clearInterval(alive);
        if (!stream.destroyed) stream.push(null);
      });
    // Told as it happens: nothing on the way gathers it or packs it
    return reply.type('text/event-stream').header('Cache-Control', 'no-cache, no-transform').header('X-Accel-Buffering', 'no').send(stream);
  });

  app.get<{ Querystring: { limit: number; offset: number } }>('/api/v1/ask/conversations', { schema: { querystring: Q.queryOf(Q.page(20, 100)) } }, async (request, reply) => {
    const own = await conversationsOf(personId(request));
    const { limit, offset } = request.query;
    return reply.send({ data: own.slice(offset, offset + limit), total: own.length, limit, offset });
  });

  app.get<{ Params: { id: string } }>('/api/v1/ask/conversations/:id', async (request, reply) => {
    const { person: _person, ...conversation } = await ownConversation(request, request.params.id);
    return reply.send({ data: { ...conversation, /** Whether its last question is being answered now. */ answering: isAnswering(conversation.id) } });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/ask/conversations/:id', { config: { access: 'viewer' } }, async (request, reply) => {
    const { id } = await ownConversation(request, request.params.id);
    await stopAnswer(id);
    await forgetConversation(id);
    return reply.status(204).send();
  });

  app.post<{ Params: { id: string } }>('/api/v1/ask/conversations/:id/stop', { config: { access: 'viewer' } }, async (request, reply) => {
    const { id } = await ownConversation(request, request.params.id);
    return reply.send({ data: { stopped: (await stopAnswer(id)) !== null } });
  });

  app.post<{ Params: { id: string; card: string }; Body: { do: 'press' | 'dismiss' } }>('/api/v1/ask/conversations/:id/cards/:card', {
    // What the card does asks for its own role, on its own route
    config: { access: 'viewer' },
    schema: { body: { type: 'object', required: ['do'], additionalProperties: false, properties: { do: { type: 'string', enum: ['press', 'dismiss'], description: '`press` does what the card says, as you; `dismiss` sets it aside' } } } },
  }, async (request, reply) => {
    const { id, card } = request.params;
    const settled = await settleCard(await ownConversation(request, id), card, (open) => (request.body.do === 'press' ? press(personOf(app, request, CLIENT), open) : Promise.resolve({ ...open, state: 'dismissed' })));
    return reply.send({ data: settled });
  });
}

/** Cards something is being done with: a second press finds it, and does nothing. */
const pressed = new Set<string>();

/** Settles a card that is open, once, and keeps what became of it. */
async function settleCard(conversation: Conversation, id: string, settle: (card: Card) => Promise<Card>): Promise<Card> {
  const card = conversation.messages.flatMap((m) => (m.by === 'assistant' ? m.cards : [])).find((c) => c.id === id);
  if (!card) throw new HttpError(404, 'There is no such card in this conversation.', 'UNKNOWN_CARD');
  if (card.state === 'done' || card.state === 'dismissed' || pressed.has(id)) throw new HttpError(409, 'This card was settled already.', 'CARD_SETTLED');
  pressed.add(id);
  try {
    const settled = await settle(card);
    // Read again: the conversation can have gone on meanwhile
    const now = (await conversationFor(conversation.person, conversation.id)) ?? conversation;
    await keepConversation({ ...now, messages: now.messages.map((m) => (m.by === 'assistant' ? { ...m, cards: m.cards.map((c) => (c.id === id ? settled : c)) } : m)) });
    return settled;
  } finally {
    pressed.delete(id);
  }
}
