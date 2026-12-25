/**
 * How a question is answered: a model looks up what it needs through this
 * server's own routes, as the person who asks and with no more rights than
 * theirs, and says it. What would change something becomes a card, which
 * runs through the same route as the page's button if its person presses it.
 */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { createLogger, generateId, nowISO, VERSION } from '@recurrsive/core';
import { answer, type Answer, type AnswerEvent, type AnsweringTool, type Converser, type Turn } from '@recurrsive/reasoning';
import { about, apiGet, serverTools, through, type Connection, type Tool } from '@recurrsive/tools';
import { askingBudget } from '../model-budget.js';
import type { AuthUser } from '../middleware/auth.js';
import { hasMinRole } from '../middleware/rbac.js';
import { findProject, type ProjectRecord } from '../project-records.js';
import { store } from '../store.js';
import { type AnswerMessage, type Card, type Conversation, keepConversation, type Message, type Step } from './conversations.js';
import { instructions } from './instructions.js';
import { withTrueLinks } from './pages.js';

const logger = createLogger({ context: { component: 'server:ask' } });

/** What happens while an answer is made, as whoever asked is told of it. */
export type AskEvent =
  /** The conversation the question is in: its first question makes one. */
  | { is: 'conversation'; id: string; title: string }
  /** More of the answer. */
  | { is: 'text'; piece: string }
  /** What was written so far was said on the way to a look-up: the answer begins again. */
  | { is: 'aside' }
  /** Something is looked up. */
  | { is: 'step'; step: Step }
  /** It was, or could not be (`ok`). */
  | { is: 'step_done'; id: string; ok: boolean }
  /** A change is proposed. */
  | { is: 'card'; card: Card }
  /** The answer as it is kept. */
  | { is: 'done'; message: AnswerMessage };

/** Who asks, and how the server is reached as them. */
export interface Person {
  id: string;
  role: AuthUser['role'];
  connection: Connection;
}

/** What the assistant is not given: an address that lets anyone post, and a secret, do not go through a conversation. */
const LEFT_OUT: ReadonlySet<string> = new Set(['register_webhook']);

/** Earlier questions and answers the model reads, at most, the latest. */
const REMEMBERED = 12;

const WHY: Readonly<Record<NonNullable<Answer['unfinished']>, string>> = {
  stopped: 'You stopped it.',
  too_long: 'It grew too long and was cut. Ask for one part of it.',
  too_many_steps: 'It looked up as much as one answer may and had not finished. Ask something narrower.',
  budget_spent: '',
};

/** The person a request is made by, and a connection to this server's routes with their own credentials. */
export function personOf(app: FastifyInstance, request: FastifyRequest): Person {
  const { user } = request as typeof request & { user: AuthUser };
  const { authorization, 'x-api-key': key } = request.headers;
  const own = { ...(authorization ? { authorization } : {}), ...(typeof key === 'string' ? { 'x-api-key': key } : {}) };
  return {
    id: user.id,
    role: user.role,
    connection: {
      address: 'here',
      as: 'person',
      async send({ method, path, headers, body }) {
        const res = await app.inject({
          method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).parse(method), url: path, remoteAddress: request.ip,
          // Named, so that the audit trail says where a change came from
          headers: { ...headers, ...own, 'user-agent': `recurrsive-assistant/${VERSION}` },
          ...(body === undefined ? {} : { payload: body }),
        });
        return { status: res.statusCode, statusText: res.statusMessage, text: res.body };
      },
    },
  };
}

/** The same, for what a model reads: not of a project whose admin said that none may. */
const forModels = (its: Connection): Connection => ({ ...its, send: async (request) => (await notForModels(request.path)) ?? its.send(request) });

/** The refusal of a request about a project whose admin said that no model reads it; null for every other. */
async function notForModels(path: string): Promise<{ status: number; statusText: string; text: string } | null> {
  const selector = new URL(path, 'http://here').searchParams.get('project');
  const asked = selector ? await findProject(selector) : await onlyProject();
  if (asked?.modelReads !== false) return null;
  const message = `No model may read ${asked.name}: its settings say so. Its own pages hold what was found in it.`;
  return { status: 409, statusText: 'Conflict', text: JSON.stringify({ error: 'Conflict', message, code: 'NOT_FOR_MODELS' }) };
}

/** The project a request that names none is about: the only one there is. */
async function onlyProject(): Promise<ProjectRecord | null> {
  const [first, ...others] = (await store.list<ProjectRecord>('projects', { limit: 2 })).data;
  return first && others.length === 0 ? first : null;
}

/** The opportunities a change is about, by their titles, each linked to its page. Rejects when one is not there. */
async function subjects({ ids }: Record<string, unknown>, project: string | undefined): Promise<Card['about']> {
  const named = z.array(z.string()).optional().parse(ids) ?? [];
  const [one] = named.length > 0 && !project ? (await apiGet<ProjectRecord[]>('/api/v1/projects')) : [];
  const slug = project ?? one?.slug ?? '';
  return about(project, () => Promise.all(named.map(async (id) => {
    const { title, id: whole } = await apiGet<{ title: string; id: string }>(`/api/v1/opportunities/${encodeURIComponent(id)}`);
    return { title, page: `/projects/${encodeURIComponent(slug)}/opportunities/${encodeURIComponent(whole)}` };
  })));
}

/** One question being answered: what was looked up and proposed so far. */
class Answering {
  readonly message: AnswerMessage = { id: generateId(), by: 'assistant', text: '', at: nowISO(), steps: [], cards: [], model: null, unfinished: null, why: null };
  /** Everything the model has read: what a link must lead to. */
  private read: string;
  private readonly tools: ReadonlyMap<string, Tool>;

  constructor(private readonly conversation: Conversation, private readonly person: Person, private readonly tell: (event: AskEvent) => void) {
    this.tools = new Map(serverTools().filter((t) => !LEFT_OUT.has(t.name) && hasMinRole(person.role, t.nature.role ?? 'viewer')).map((t) => [t.name, t]));
    this.read = [conversation.project?.slug ?? '', ...conversation.messages.map((m) => (m.by === 'person' ? m.page ?? '' : m.text))].join('\n');
  }

  /** A tool as the model is given it: what only reads runs, and what changes something becomes a card. */
  private given(tool: Tool): AnsweringTool {
    const { name, description, input } = tool;
    return {
      name,
      description,
      input: z.toJSONSchema(input, { io: 'input' }),
      run: async (args) => {
        if (tool.nature.effect !== 'reads') return { text: await this.propose(tool, tool.nature.effect, input.parse(args)) };
        const { content, isError } = await tool.run(args);
        const text = content.map((c) => c.text).join('\n');
        this.read += `\n${text}`;
        return { text, ...(isError ? { failed: true } : {}) };
      },
    };
  }

  /** Puts a change before the person, and says to the model that it is only that. */
  private async propose(tool: Tool, effect: Card['effect'], args: Record<string, unknown>): Promise<string> {
    const project = z.string().optional().parse(args['project']) ?? (args['repository'] === undefined ? this.conversation.project?.slug : undefined);
    // Said whole now: what is pressed later is what was read, whatever the conversation turns to
    const whole = { ...args, ...(project ? { project } : {}) };
    const about = await subjects(whole, project);
    const reason = z.string().optional().parse(args['reason']) ?? null;
    const card: Card = { id: generateId(), says: tool.says(whole), effect, about, reason, tool: tool.name, args: whole, state: 'open', why: null };
    this.message.cards.push(card);
    this.tell({ is: 'card', card });
    return `Nothing has changed. A card "${card.says}"${about.length > 0 ? ` (${about.map((a) => a.title).join('; ')})` : ''} is under your answer; it happens only if the person presses it.`;
  }

  private onEvent(event: AnswerEvent): void {
    if (event.is === 'step') {
      const step: Step = { id: event.id, says: this.inWords(event.tool, event.input), ok: null };
      this.message.steps.push(step);
      this.tell({ is: 'step', step });
    } else if (event.is === 'step_done') {
      const step = this.message.steps.find((s) => s.id === event.id);
      if (step) step.ok = !event.failed;
      this.tell({ is: 'step_done', id: event.id, ok: !event.failed });
    } else {
      this.tell(event);
    }
  }

  private inWords(name: string, input: unknown): string {
    try {
      return this.tools.get(name)?.says(input) ?? name;
    } catch {
      return this.tools.get(name)?.title ?? name;
    }
  }

  /** Answers the conversation's last question. What goes wrong is said in the message: it never rejects. */
  async run(converser: Converser, signal: AbortSignal): Promise<AnswerMessage> {
    const { conversation, person, message } = this;
    const { project } = conversation;
    try {
      const budget = await askingBudget();
      const made = await through({ ...forModels(person.connection), ...(project ? { project: project.slug } : {}) }, () => answer(converser, {
        system: instructions({ role: person.role, project, today: nowISO().slice(0, 10) }),
        turns: turnsOf(conversation.messages),
        tools: [...this.tools.values()].map((t) => this.given(t)),
        budget, signal, onEvent: (event) => this.onEvent(event),
      }));
      message.text = made.unfinished === 'stopped' ? '' : withTrueLinks(made.text, this.read);
      message.model = made.model;
      message.unfinished = made.unfinished;
      message.why = made.unfinished === 'budget_spent' ? sentence(budget.reason) : made.unfinished ? WHY[made.unfinished] : null;
      if (message.unfinished === null && message.text.trim() === '') this.failed('The model said nothing. Ask again.');
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      logger.warn(`A question could not be answered: ${why}`);
      this.failed(`The model could not be asked: ${why}`);
    }
    message.at = nowISO();
    return message;
  }

  private failed(why: string): void {
    this.message.unfinished = 'failed';
    this.message.why = why;
  }
}

const sentence = (text: string): string => `${text[0]!.toUpperCase()}${text.slice(1)}.`;

/** What was said before, as the model reads it: the words, and what became of each card. */
function turnsOf(messages: readonly Message[]): Turn[] {
  const became = { open: 'not pressed', done: 'pressed, and done', failed: 'pressed, and it failed', dismissed: 'set aside' };
  const recent = messages.slice(-REMEMBERED * 2);
  // It begins with a question, whatever is left out before it
  return recent.slice(recent.findIndex((m) => m.by === 'person')).map((m) => {
    if (m.by === 'person') return { by: 'person', text: m.page ? `${m.text}\n\n(Asked from the page ${m.page})` : m.text };
    const cards = m.cards.map((c) => `[A card "${c.says}": ${became[c.state]}${c.why ? ` (${c.why})` : ''}]`);
    return { by: 'model', text: [m.text || `[No answer: ${m.why ?? 'it was cut short'}]`, ...cards].join('\n\n'), calls: [] };
  });
}

/** An answer being made: how to stop it, and whose it is. */
interface Made {
  person: string;
  stop: AbortController;
  done: Promise<AnswerMessage>;
}

const underWay = new Map<string, Made>();

/** Answers one person may have made at the same time. */
export const AT_ONCE = 3;

/** Whether an answer to this conversation is being made. */
export const isAnswering = (conversation: string): boolean => underWay.has(conversation);

/** How many answers are being made for a person. */
export const answeringFor = (person: string): number => [...underWay.values()].filter((m) => m.person === person).length;

/** Ends the answer being made in a conversation, and waits until it is kept as one that was stopped. */
export async function stopAnswer(conversation: string): Promise<AnswerMessage | null> {
  const made = underWay.get(conversation);
  if (!made) return null;
  made.stop.abort();
  return made.done;
}

/** Ends every answer being made: the server closes, or a conversation's person or project goes. */
export async function stopAnswers(): Promise<void> {
  await Promise.all([...underWay.keys()].map(stopAnswer));
}

/**
 * Answers a question and keeps both with its conversation. The question is
 * kept before it is answered, and the answer whether anyone still listens:
 * who comes back finds it.
 */
export async function ask(converser: Converser, person: Person, conversation: Conversation, question: { text: string; page: string | null }, tell: (event: AskEvent) => void): Promise<void> {
  const stop = new AbortController();
  const asked: Conversation = { ...conversation, updatedAt: nowISO(), messages: [...conversation.messages, { id: generateId(), by: 'person', at: nowISO(), ...question }] };
  const answering = new Answering(asked, person, tell);
  const done = (async () => {
    await keepConversation(asked);
    tell({ is: 'conversation', id: asked.id, title: asked.title });
    const message = await answering.run(converser, stop.signal);
    await keepConversation({ ...asked, updatedAt: message.at, messages: [...asked.messages, message] });
    return message;
  })().finally(() => underWay.delete(asked.id));
  underWay.set(asked.id, { person: person.id, stop, done });
  tell({ is: 'done', message: await done });
}

/** Does what a card says, as its person, through the route of the page's own button. */
export async function press(person: Person, card: Card): Promise<Card> {
  const tool = serverTools().find((t) => t.name === card.tool);
  if (!tool) return { ...card, state: 'failed', why: 'This server no longer does that.' };
  try {
    const { content, isError } = await through(person.connection, () => tool.run(card.args));
    return isError ? { ...card, state: 'failed', why: content.map((c) => c.text).join('\n').replace(/^Error: /, '') } : { ...card, state: 'done', why: null };
  } catch (err) {
    return { ...card, state: 'failed', why: err instanceof Error ? err.message : String(err) };
  }
}
