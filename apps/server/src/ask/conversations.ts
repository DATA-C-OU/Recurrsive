/**
 * What people asked and were answered. A conversation is its person's own:
 * nobody else reads it, an admin included; it goes when they delete it, with
 * their account, with the project it was about, and when they have a hundred
 * newer ones.
 */

import { inTextOrder } from '@recurrsive/core';
import type { ToolNature } from '@recurrsive/tools';
import type { Unfinished } from '@recurrsive/reasoning';
import { store } from '../store.js';

/** Where conversations are kept. */
export const CONVERSATIONS = 'conversations';

/** Conversations kept of one person, the newest. */
export const CONVERSATIONS_KEPT = 100;

/** Something looked up for an answer, in words. */
export interface Step {
  id: string;
  says: string;
  /** null while it is being looked up. */
  ok: boolean | null;
}

/** A change an answer proposes: what it would do, which happens only if its person presses it. */
export interface Card {
  id: string;
  /** What it does, in the words of the button that does the same. */
  says: string;
  /** Whether it changes something or removes it. */
  effect: Exclude<ToolNature['effect'], 'reads'>;
  /** What it is about, each a page to read first. */
  about: Array<{ title: string; page: string }>;
  /** The reason that would be written with it. */
  reason: string | null;
  tool: string;
  args: Record<string, unknown>;
  state: 'open' | 'done' | 'failed' | 'dismissed';
  /** Why it failed. */
  why: string | null;
}

export interface QuestionMessage {
  id: string;
  by: 'person';
  text: string;
  at: string;
  /** The page it was asked from. */
  page: string | null;
}

export interface AnswerMessage {
  id: string;
  by: 'assistant';
  /** Markdown; its links are pages of the dashboard, or addresses that were read. */
  text: string;
  at: string;
  steps: Step[];
  cards: Card[];
  /** The model that wrote it; null when none answered. */
  model: string | null;
  /** Why it is not whole; null when it is. */
  unfinished: Unfinished | 'failed' | null;
  /** The same, in words. */
  why: string | null;
}

export type Message = QuestionMessage | AnswerMessage;

export interface Conversation {
  id: string;
  /** The account whose it is. */
  person: string;
  /** Its first question, in short. */
  title: string;
  /** The project it is about; null when it is about the workspace. */
  project: { id: string; slug: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
}

/** A conversation in the list of its person's. */
export type ConversationInShort = Omit<Conversation, 'messages' | 'person'> & { messages: number };

const LONGEST_TITLE = 80;

/** A question as a title: its first line, cut at a word. */
export function titleOf(question: string): string {
  const line = question.trim().split('\n')[0]!.replace(/\s+/g, ' ');
  if (line.length <= LONGEST_TITLE) return line;
  const cut = line.slice(0, LONGEST_TITLE);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : LONGEST_TITLE)}…`;
}

const everyone = (): Promise<Conversation[]> => store.all<Conversation>(CONVERSATIONS);
const newestFirst = (a: Conversation, b: Conversation): number => inTextOrder(b.updatedAt, a.updatedAt) || inTextOrder(b.id, a.id);

/** A person's conversations, the latest first. */
export async function conversationsOf(person: string): Promise<ConversationInShort[]> {
  return (await everyone()).filter((c) => c.person === person).sort(newestFirst)
    .map(({ messages, person: _person, ...c }) => ({ ...c, messages: messages.length }));
}

/** A conversation, for the person whose it is; null for anybody else. */
export async function conversationFor(person: string, id: string): Promise<Conversation | null> {
  const found = await store.get<Conversation>(CONVERSATIONS, id);
  return found?.person === person ? found : null;
}

export const keepConversation = (conversation: Conversation): Promise<void> => store.set(CONVERSATIONS, conversation.id, conversation);

export const forgetConversation = (id: string): Promise<boolean> => store.delete(CONVERSATIONS, id);

const forgetEach = async (gone: readonly Conversation[]): Promise<void> => {
  await Promise.all(gone.map((c) => forgetConversation(c.id)));
};

/** What a person asked goes with their account. */
export const forgetConversationsOf = async (person: string): Promise<void> => forgetEach((await everyone()).filter((c) => c.person === person));

/** What was asked about a project goes with it. */
export const forgetConversationsAbout = async (project: string): Promise<void> => forgetEach((await everyone()).filter((c) => c.project?.id === project));

/** Of one person, the newest are kept. */
export const pruneConversations = async (person: string): Promise<void> => forgetEach((await everyone()).filter((c) => c.person === person).sort(newestFirst).slice(CONVERSATIONS_KEPT));
