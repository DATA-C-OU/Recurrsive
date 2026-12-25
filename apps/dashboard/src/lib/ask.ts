/**
 * @module Ask
 *
 * The conversation that is open, wherever it is shown: the panel beside a
 * page and the page of its own draw the same one, and it goes on while a
 * person walks through the pages an answer links to. The server makes an
 * answer to its end whoever listens, so a connection that breaks is taken up
 * again by reading what was kept.
 */

import { useSyncExternalStore } from 'react';
import {
  askQuestion, getConversation, settleCard, stopAnswer, type AskAnswer, type AskCard, type AskConversationInShort, type AskEvent, type AskMessage, type AskQuestion,
} from '@/lib/api';
import { ApiError, errorMessage } from '@/lib/api/client';
import { dataChanged } from '@/lib/data-changed';

export interface Asked {
  /** The conversation that is open; null for one that is not begun. */
  id: string | null;
  title: string | null;
  project: AskConversationInShort['project'];
  messages: readonly AskMessage[];
  /** The answer being made. */
  answering: AskAnswer | null;
  /** Why it could not be read, or a question could not be asked. */
  error: string | null;
  loading: boolean;
}

const EMPTY: Asked = { id: null, title: null, project: null, messages: [], answering: null, error: null, loading: false };
/** How long before what is still being made elsewhere is read again. */
const AGAIN_MS = 1_500;

let state: Asked = EMPTY;
/** Counts what was opened: what is told of a conversation that was left is not drawn into the next. */
let opened = 0;
const listeners = new Set<() => void>();

function change(next: Partial<Asked>): void {
  state = { ...state, ...next };
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The conversation that is open, kept current. */
export const useAsked = (): Asked => useSyncExternalStore(subscribe, () => state, () => EMPTY);

const blank = (): AskAnswer => ({ id: 'being-made', by: 'assistant', text: '', at: new Date().toISOString(), steps: [], cards: [], model: null, unfinished: null, why: null });

/** An answer with what was just told of it. */
export function told(answer: AskAnswer, event: AskEvent): AskAnswer {
  switch (event.is) {
    case 'text': return { ...answer, text: answer.text + event.piece };
    case 'aside': return { ...answer, text: '' };
    case 'step': return { ...answer, steps: [...answer.steps, event.step] };
    case 'step_done': return { ...answer, steps: answer.steps.map((s) => (s.id === event.id && s.ok === null ? { ...s, ok: event.ok } : s)) };
    case 'card': return { ...answer, cards: [...answer.cards, event.card] };
    default: return answer;
  }
}

/** Leaves the conversation that is open for one that is not begun. */
export function startAnew(): void {
  opened++;
  change(EMPTY);
}

/** Reads a conversation, and again while its answer is made. */
async function follow(id: string, turn: number): Promise<void> {
  for (;;) {
    const { messages, answering, title, project } = await getConversation(id);
    if (turn !== opened) return;
    change({ id, title, project, messages, answering: answering ? (state.answering ?? blank()) : null, loading: false, error: null });
    if (!answering) return;
    await new Promise((r) => setTimeout(r, AGAIN_MS));
    if (turn !== opened) return;
  }
}

/** Opens one of a person's conversations. */
export async function openConversation(id: string): Promise<void> {
  if (state.id === id) return;
  const turn = ++opened;
  change({ ...EMPTY, id, loading: true });
  try {
    await follow(id, turn);
  } catch (err) {
    if (turn === opened) change({ loading: false, error: errorMessage(err) });
  }
}

/** Asks, in the conversation that is open or a new one; about the project when it is a new one, from the page it is asked on. */
export async function askNow(question: string, about: { project?: string | undefined; page?: string | undefined } = {}): Promise<void> {
  if (state.answering) return;
  const turn = ++opened;
  const before = state;
  const asked: AskQuestion = { id: `asked-${turn}`, by: 'person', text: question, at: new Date().toISOString(), page: about.page ?? null };
  change({ messages: [...before.messages, asked], answering: blank(), error: null });
  const on = (event: AskEvent): void => {
    if (turn !== opened) return;
    if (event.is === 'conversation') change({ id: event.id, title: event.title });
    else if (event.is === 'done') change({ messages: [...state.messages, event.message], answering: null });
    else if (state.answering) change({ answering: told(state.answering, event) });
  };
  try {
    await askQuestion({ question, ...(before.id ? { conversation: before.id } : about.project ? { project: about.project } : {}), ...(about.page ? { page: about.page } : {}) }, on);
    // It ended without its last word: what was kept says more
    if (turn === opened && state.answering && state.id) await follow(state.id, turn);
  } catch (err) {
    if (turn !== opened) return;
    const broke = err instanceof ApiError && err.status === 0 && state.id !== null;
    if (broke) return follow(state.id!, turn).catch((again: unknown) => change({ answering: null, error: errorMessage(again) }));
    // It was never asked: the question goes back to where it was written
    change({ messages: before.messages, answering: null, error: errorMessage(err) });
    throw err;
  }
}

/** Ends the answer being made. */
export async function stopNow(): Promise<void> {
  if (state.id) await stopAnswer(state.id);
}

/** Does what a card says, or sets it aside. */
export async function settle(card: AskCard, what: 'press' | 'dismiss'): Promise<void> {
  if (!state.id) return;
  const settled = await settleCard(state.id, card.id, what);
  change({ messages: state.messages.map((m) => (m.by === 'assistant' ? { ...m, cards: m.cards.map((c) => (c.id === card.id ? settled : c)) } : m)) });
  if (settled.state === 'done') dataChanged();
}
