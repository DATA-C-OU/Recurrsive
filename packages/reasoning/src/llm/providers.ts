/**
 * Who a person may have a model from, and what they choose: one table for
 * whatever offers it (the dashboard's settings, the command line) and for
 * what the environment names. All but Anthropic are asked at an address that
 * speaks OpenAI's protocol, which a model on the person's own computer does too.
 */

import { PRODUCT } from '#core';
import { DEFAULT_ANTHROPIC_MODEL } from './anthropic-adapter.js';

export interface Provider {
  id: string;
  /** What people call it. */
  name: string;
  /** Where its models are asked; none for Anthropic, whose library knows, and for one whose address the person gives. */
  baseUrl?: string;
  /** The page where its maker gives a key. */
  keysAt?: string;
  /** It runs on the person's own computer, costs nothing to ask and takes no key. */
  isLocal?: true;
  /** Named in a server's environment by whoever runs it, and not offered to choose. */
  isUnlisted?: true;
  /** The model the product's readings were measured with, by this maker's name for it: taken unless the person says another. */
  measured?: string;
}

/** By the id each is kept and named in the environment under, in the order they are offered. */
export const PROVIDERS: readonly Provider[] = [
  { id: 'anthropic', name: 'Anthropic', keysAt: 'https://platform.claude.com/settings/keys', measured: DEFAULT_ANTHROPIC_MODEL },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', keysAt: 'https://platform.openai.com/api-keys' },
  { id: 'google', name: 'Google', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keysAt: 'https://aistudio.google.com/apikey' },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keysAt: 'https://openrouter.ai/settings/keys', measured: 'anthropic/claude-opus-5.5' },
  { id: 'ollama', name: 'Ollama, on this computer', baseUrl: 'http://localhost:11434/v1', isLocal: true },
  { id: 'compatible', name: 'Another, at its address' },
  { id: 'azure', name: 'Azure OpenAI', isUnlisted: true },
  { id: 'litellm', name: 'a LiteLLM proxy', baseUrl: 'http://localhost:4000/v1', isUnlisted: true },
  { id: 'vllm', name: 'vLLM', baseUrl: 'http://localhost:8000/v1', isUnlisted: true },
];

/** One by its id; what the environment names and the table does not have is asked as OpenAI's protocol is, under the name it was given. */
export const providerOf = (id: string): Provider => PROVIDERS.find((p) => p.id === id) ?? { id, name: id, isUnlisted: true };

/** What the one asked is called: its maker, or, where a person gave the address, whoever is at it. */
export function askedName({ provider, baseUrl }: Pick<ModelChoice, 'provider' | 'baseUrl'>): string {
  const { id, name } = providerOf(provider);
  return id === 'compatible' && baseUrl && URL.canParse(baseUrl) ? new URL(baseUrl).host : name.split(',')[0]!;
}

/** The model asked where the environment names a provider and no model. */
export const defaultLLMModel = (provider: string): string => providerOf(provider).measured ?? 'gpt-4.1-mini';

/** What somebody chose: whose model, which, and what it is asked with. */
export interface ModelChoice {
  provider: string;
  model: string;
  key?: string;
  /** Its address, where the provider has none of its own or another stands in for it. */
  baseUrl?: string;
}

/** What the environment names (LLM_*): a key, or a model that needs none at its address; null when it names neither. */
export function choiceInEnvironment(env: NodeJS.ProcessEnv = process.env): ModelChoice | null {
  const key = env[PRODUCT.setting('LLM_API_KEY')];
  const named = env[PRODUCT.setting('LLM_PROVIDER')];
  if (!key && !(named && providerOf(named).isLocal)) return null;
  const provider = named ?? 'anthropic';
  const baseUrl = env[PRODUCT.setting('LLM_BASE_URL')];
  return { provider, model: env[PRODUCT.setting('LLM_MODEL')] || defaultLLMModel(provider), ...(key ? { key } : {}), ...(baseUrl ? { baseUrl } : {}) };
}
