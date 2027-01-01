import { apiFetch, apiFetchPage, apiSend, apiStream, query, seg, type Page } from './client';

/** Something looked up for an answer. */
export interface AskStep {
  id: string;
  says: string;
  /** null while it is being looked up. */
  ok: boolean | null;
}

/** A change an answer proposes: it happens only when it is pressed. */
export interface AskCard {
  id: string;
  says: string;
  effect: 'writes' | 'removes';
  about: Array<{ title: string; page: string }>;
  reason: string | null;
  state: 'open' | 'done' | 'failed' | 'dismissed';
  why: string | null;
}

export interface AskQuestion {
  id: string;
  by: 'person';
  text: string;
  at: string;
  page: string | null;
}

export interface AskAnswer {
  id: string;
  by: 'assistant';
  /** Markdown. */
  text: string;
  at: string;
  steps: AskStep[];
  cards: AskCard[];
  model: string | null;
  /** Why it is not whole; null when it is. */
  unfinished: 'stopped' | 'too_long' | 'too_many_steps' | 'budget_spent' | 'failed' | null;
  why: string | null;
}

export type AskMessage = AskQuestion | AskAnswer;

export interface AskConversationInShort {
  id: string;
  title: string;
  project: { id: string; slug: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
  messages: number;
}

export type AskConversation = Omit<AskConversationInShort, 'messages'> & { messages: AskMessage[]; answering: boolean };

/** Whether questions are answered here, and by which model; or why they are not. */
export interface Assistant {
  answers: boolean;
  why: string | null;
  /** The same for the page: whether there is a model to choose, or the assistant to turn on. */
  not: 'NO_MODEL' | 'ASSISTANT_OFF' | null;
  model: { provider: string; name: string } | null;
}

/** What is told while an answer is made. */
export type AskEvent =
  | { is: 'conversation'; id: string; title: string }
  | { is: 'text'; piece: string }
  | { is: 'aside' }
  | { is: 'step'; step: AskStep }
  | { is: 'step_done'; id: string; ok: boolean }
  | { is: 'card'; card: AskCard }
  | { is: 'done'; message: AskAnswer };

/** `GET /api/v1/ask` — whether questions are answered here. */
export function getAssistant(): Promise<Assistant> {
  return apiFetch('/api/v1/ask');
}

/** `POST /api/v1/ask` — asks; `onEvent` hears of the answer as it is made. */
export function askQuestion(asked: { question: string; conversation?: string; project?: string; page?: string }, onEvent: (event: AskEvent) => void): Promise<void> {
  return apiStream('/api/v1/ask', { method: 'POST', body: asked }, onEvent);
}

/** `GET /api/v1/ask/conversations` — your own, the latest first. */
export function getConversations(params: { limit?: number; offset?: number } = {}): Promise<Page<AskConversationInShort>> {
  return apiFetchPage(`/api/v1/ask/conversations${query({ ...params })}`);
}

/** `GET /api/v1/ask/conversations/:id` */
export function getConversation(id: string): Promise<AskConversation> {
  return apiFetch(`/api/v1/ask/conversations/${seg(id)}`);
}

/** `DELETE /api/v1/ask/conversations/:id` */
export function deleteConversation(id: string): Promise<void> {
  return apiSend(`/api/v1/ask/conversations/${seg(id)}`, { method: 'DELETE' });
}

/** `POST /api/v1/ask/conversations/:id/stop` — ends the answer being made. */
export function stopAnswer(id: string): Promise<{ stopped: boolean }> {
  return apiFetch(`/api/v1/ask/conversations/${seg(id)}/stop`, { method: 'POST' });
}

/** `POST /api/v1/ask/conversations/:id/cards/:card` — `press` does what the card says, as you; `dismiss` sets it aside. */
export function settleCard(conversation: string, card: string, what: 'press' | 'dismiss'): Promise<AskCard> {
  return apiFetch(`/api/v1/ask/conversations/${seg(conversation)}/cards/${seg(card)}`, { method: 'POST', body: { do: what } });
}
