/** A chosen model, ready to be asked; and the models a key opens, which is how a key is checked. */

import Anthropic from '@anthropic-ai/sdk';
import { inTextOrder } from '#core';
import type { LLMAdapter } from './adapter.js';
import type { Converser } from './conversation.js';
import { createLLMAdapter } from './create.js';
import { askedName, providerOf, type ModelChoice, type Provider } from './providers.js';

/** How a request goes out: a server that was given an address by a person checks it on its way. */
export type Fetch = typeof fetch;

/** A model that can be asked. */
export interface Model { adapter: LLMAdapter & Converser; model: string; provider: string }

export function modelOf(choice: ModelChoice, through?: Fetch): Model {
  const adapter = createLLMAdapter({
    llm_provider: choice.provider, llm_model: choice.model,
    ...(choice.key ? { llm_api_key: choice.key } : {}),
    ...(choice.baseUrl ? { llm_base_url: choice.baseUrl } : {}),
    ...(through ? { fetch: through } : {}),
    temperature: 0.2, // OpenAI-compatible providers only; Claude takes no sampling parameters
  });
  return { adapter, model: choice.model, provider: choice.provider };
}

// ── Which models there are ───────────────────────────────────────────────────

/** Why a provider gave no list: in words for whoever typed the key. */
export class NoModelsError extends Error {
  constructor(readonly reason: 'key' | 'address' | 'answer', message: string) {
    super(message);
    this.name = 'NoModelsError';
  }
}

/** Models that answer no question in words at once, by what their makers call them: their lists have them all. */
const NO_ANSWER = /:batch$|embed|whisper|\btts\b|-tts|dall-e|image|imagen|veo|sora|moderation|realtime|transcribe|audio|aqa|babbage|davinci/i;
const LISTED_WITHIN_MS = 15_000;

export interface ListedModel { id: string; name: string }

/** What a request that was not answered means here. */
function unanswered({ id, isLocal }: Provider, address: string, err: unknown): NoModelsError {
  const name = askedName({ provider: id, baseUrl: address });
  if (isLocal) return new NoModelsError('address', `Nothing answers at ${address}. Start ${name} on this computer, then try again.`);
  return new NoModelsError('address', `${name} does not answer at ${address}: ${err instanceof Error ? err.message : String(err)}`);
}

const keyRefused = (choice: Pick<ModelChoice, 'provider' | 'baseUrl'>): NoModelsError => new NoModelsError('key', `${askedName(choice)} does not take this key. Copy it again, whole.`);

async function anthropicModels(provider: Provider, { key = '', baseUrl }: Partial<ModelChoice>, through: Fetch): Promise<ListedModel[]> {
  const client = new Anthropic({ apiKey: key, maxRetries: 0, timeout: LISTED_WITHIN_MS, fetch: through, ...(baseUrl ? { baseURL: baseUrl } : {}) });
  try {
    const { data } = await client.models.list({ limit: 100 });
    return data.map(({ id, display_name: name }) => ({ id, name }));
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) throw keyRefused({ provider: provider.id });
    if (err instanceof Anthropic.APIConnectionError) throw unanswered(provider, client.baseURL, err);
    throw new NoModelsError('answer', err instanceof Error ? err.message : String(err));
  }
}

async function compatibleModels(provider: Provider, { key, baseUrl }: Partial<ModelChoice>, through: Fetch): Promise<ListedModel[]> {
  const address = (baseUrl ?? provider.baseUrl ?? '').replace(/\/+$/, '');
  if (!URL.canParse(address)) throw new NoModelsError('address', 'Give its address, as https://models.example.com/v1.');
  let answer: Response;
  try {
    answer = await through(`${address}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(LISTED_WITHIN_MS) });
  } catch (err) {
    throw unanswered(provider, address, err);
  }
  // Google answers a wrong key with 400
  if (answer.status === 401 || answer.status === 403 || (answer.status === 400 && provider.id === 'google')) throw keyRefused({ provider: provider.id, baseUrl: address });
  const listed = answer.ok ? await answer.json().catch(() => null) as { data?: Array<{ id?: unknown; name?: unknown; supported_parameters?: unknown }> } | null : null;
  if (!Array.isArray(listed?.data)) throw new NoModelsError('answer', `${address}/models does not answer with a list of models (HTTP ${answer.status}). Is this the address of an OpenAI-compatible API?`);
  return listed.data.flatMap(({ id, name, supported_parameters: takes }) => {
    // Where the list says what each takes: the assistant looks things up with tools
    if (typeof id !== 'string' || (Array.isArray(takes) && !takes.includes('tools'))) return [];
    const own = id.replace(/^models\//, '');
    return [{ id: own, name: typeof name === 'string' ? name : own }];
  });
}

/**
 * The models a key opens, those that answer in words, by name. Asking costs
 * nothing and proves the key: a provider that does not take it lists none.
 *
 * @throws {NoModelsError} in words for whoever typed the key or the address.
 */
export async function modelsOf(choice: Omit<ModelChoice, 'model'>, through: Fetch = fetch): Promise<ListedModel[]> {
  const provider = providerOf(choice.provider);
  // OpenRouter lists its models to anyone: a key is asked about first
  if (provider.id === 'openrouter') {
    const known = await through(`${choice.baseUrl ?? provider.baseUrl}/key`, { headers: { Authorization: `Bearer ${choice.key ?? ''}` }, signal: AbortSignal.timeout(LISTED_WITHIN_MS) }).catch((err: unknown) => { throw unanswered(provider, provider.baseUrl!, err); });
    if (!known.ok) throw keyRefused(choice);
  }
  const listed = await (provider.id === 'anthropic' ? anthropicModels : compatibleModels)(provider, choice, through);
  const inWords = listed.filter(({ id }) => !NO_ANSWER.test(id));
  if (inWords.length === 0) {
    throw new NoModelsError('answer', provider.isLocal ? `There is no model yet in ${askedName(choice)}. Fetch one in a terminal, such as: ollama pull qwen3-coder` : `${askedName(choice)} lists no model for this key.`);
  }
  return inWords.sort((a, b) => inTextOrder(a.name, b.name));
}

/** Of the models there are, the one taken unless the person says another: the one measured, or the only one. Of the rest nothing here says which is best, so the person does: null. */
export const usualOf = (provider: string, listed: readonly ListedModel[]): string | null => listed.find(({ id }) => id === providerOf(provider).measured)?.id ?? (listed.length === 1 ? listed[0]!.id : null);
