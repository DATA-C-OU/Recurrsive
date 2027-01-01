/**
 * The model this server asks, for everything it asks one: explanations, the
 * answers of the assistant, and fixes. What the environment names comes
 * first, as whoever runs the server set it; else what an admin chose in the
 * dashboard, kept here with its key encrypted. On a person's own server that
 * is the one their terminal uses too (`reasoning`'s chosen.ts).
 */

import { askedName, choiceInEnvironment, choiceKept, forgetChoice, keepChoice, modelOf, modelsOf, type Fetch, type ListedModel, type Model, type ModelChoice } from '#reasoning';
import { nowISO } from '#core';
import { isPersonal } from './config/personal.js';
import { decryptSecret, encryptSecret } from './secret-box.js';
import { guardedFetch } from './security/outbound.js';
import { store } from './store.js';

const TABLE = 'model';
const CHOSEN = 'chosen';

interface Kept { provider: string; model: string; baseUrl?: string; /** Encrypted. */ key?: string; by: string; at: string }

export interface InUse {
  choice: ModelChoice;
  from: 'environment' | 'saved';
  /** Who saved it, and when; null for the environment's, and for what was chosen in a terminal. */
  by: string | null;
  at: string | null;
}

async function kept(): Promise<InUse | null> {
  if (isPersonal()) {
    const choice = await choiceKept();
    return choice && { choice, from: 'saved', by: null, at: null };
  }
  const saved = await store.get<Kept>(TABLE, CHOSEN);
  if (!saved) return null;
  const { key, by, at, ...choice } = saved;
  let opened: string | undefined;
  try {
    opened = key && decryptSecret(key);
  } catch {
    throw new Error('The saved key of the language model cannot be read (SECRETS_ENCRYPTION_KEY changed since it was saved). An admin must save it again under Settings, Language model.');
  }
  return { choice: { ...choice, ...(opened ? { key: opened } : {}) }, from: 'saved', by, at };
}

/** What is asked, and where that was said; null when no model is configured. */
export async function modelInUse(): Promise<InUse | null> {
  const choice = choiceInEnvironment();
  return choice ? { choice, from: 'environment', by: null, at: null } : kept();
}

/**
 * How a saved choice goes out. An address somebody typed in a page is a
 * stranger's as far as this server knows: it is asked as a webhook is, and
 * never an address of the server's own network. On a person's own computer it
 * is their own.
 */
const through = ({ baseUrl }: Pick<ModelChoice, 'baseUrl'>): Fetch | undefined => (baseUrl && !isPersonal() ? guardedFetch : undefined);

/** The model this server asks; null when none is configured. */
export async function serverModel(): Promise<Model | null> {
  const used = await modelInUse();
  return used && modelOf(used.choice, used.from === 'saved' ? through(used.choice) : undefined);
}

/** What an admin typed, with the key kept before when they typed none for the same provider and address. */
async function completed(asked: Omit<ModelChoice, 'model'>): Promise<Omit<ModelChoice, 'model'>> {
  if (asked.key) return asked;
  const before = (await kept())?.choice;
  return before?.key && before.provider === asked.provider && before.baseUrl === asked.baseUrl ? { ...asked, key: before.key } : asked;
}

/** The models a choice may be of: asking proves the key. @throws {NoModelsError} */
export async function offered(asked: Omit<ModelChoice, 'model'>): Promise<ListedModel[]> {
  return modelsOf(await completed(asked), through(asked));
}

/** Keep a choice: the key is asked for again only when the provider or its address is another. */
export async function saveModel(asked: ModelChoice, by: string): Promise<InUse> {
  const choice: ModelChoice = { ...(await completed(asked)), model: asked.model };
  if (isPersonal()) await keepChoice(choice);
  else {
    const { key, ...rest } = choice;
    await store.set<Kept>(TABLE, CHOSEN, { ...rest, ...(key ? { key: encryptSecret(key) } : {}), by, at: nowISO() });
  }
  return (await modelInUse())!;
}

/** Forget what was saved. Whether there was anything. */
export async function forgetModel(): Promise<boolean> {
  const was = (await kept().catch(() => ({}))) !== null;
  if (isPersonal()) await forgetChoice();
  else await store.delete(TABLE, CHOSEN);
  return was;
}

/** How the API and the pages say it: never the key. */
export function modelJson(used: InUse | null) {
  return used && {
    provider: { id: used.choice.provider, name: askedName(used.choice) },
    name: used.choice.model,
    base_url: used.choice.baseUrl ?? null,
    has_key: used.choice.key !== undefined,
    from: used.from, saved_by: used.by, saved_at: used.at,
  };
}
