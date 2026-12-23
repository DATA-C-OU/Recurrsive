/**
 * How the model is asked, whatever is asked of it: one question with the
 * shape its answer must have, an answer read against that shape and judged,
 * and one more try, told exactly why, when it does not hold. A second
 * rejection is final.
 *
 * What an answer is held to, the model is told: a limit it does not know is a
 * paid answer thrown away for nothing it did wrong (a test holds every schema
 * to that). And a list one item too long is not a wrong answer: what is over
 * the limit is left out ({@link upTo}), so the model is asked for what
 * matters most first.
 */

import type { z } from 'zod';
import type { LLMAdapter, LLMMessage, LLMResponse } from './llm/adapter.js';

/** Tokens an answer may take: thinking counts toward them, so they leave room for it; the answers are short. */
const DEFAULT_MAX_TOKENS = 16_000;

/** An answer that is not what was asked for, with why, in words the model is told. */
export class RejectedAnswer extends Error {}

/** A list of which the first `most` are kept, however many the model gave. */
export const upTo = <T extends z.ZodType>(list: z.ZodArray<T>, most: number) => list.transform((items) => items.slice(0, most));

/** The JSON object of an answer read against its schema; anything else is rejected, with why. */
export function readAnswer<S extends z.ZodType>(content: string, schema: S): z.infer<S> {
  const json = /\{[\s\S]*\}/.exec(content)?.[0];
  if (!json) throw new RejectedAnswer('it contained no JSON object');
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw new RejectedAnswer('its JSON could not be read');
  }
  const result = schema.safeParse(value);
  if (!result.success) throw new RejectedAnswer(result.error.issues.map((x: z.ZodIssue) => `${x.path.join('.')}: ${x.message}`).join('; '));
  return result.data;
}

/** One question to the model. */
export interface Question<T> {
  system: string;
  user: string;
  /** The shape of the answer (JSON Schema), with every limit it is held to in its descriptions. */
  schema: Record<string, unknown>;
  /** The answer, once it holds; a {@link RejectedAnswer} when it does not. `final` when it will not be asked again. */
  judge: (content: string, final: boolean) => T;
  /** What to keep to, said after why the first answer was rejected. */
  again: string;
  /** How long one answer may take. */
  timeoutMs: number;
}

/** Ask the model, and once more when `judge` rejects the answer. `onAnswer` hears of every answer, rejected or not: each was paid for. */
export async function ask<T>(
  adapter: LLMAdapter, question: Question<T>, options: { maxTokens?: number | undefined; onAnswer?: (answer: LLMResponse) => void } = {},
): Promise<{ answer: T; model: string }> {
  const messages: LLMMessage[] = [{ role: 'system', content: question.system }, { role: 'user', content: question.user }];
  const once = async (): Promise<LLMResponse> => {
    const answer = await adapter.chat(messages, {
      max_tokens: options.maxTokens ?? DEFAULT_MAX_TOKENS, response_format: 'json', json_schema: question.schema, effort: 'medium', timeout_ms: question.timeoutMs,
    });
    options.onAnswer?.(answer);
    return answer;
  };
  const first = await once();
  try {
    return { answer: question.judge(first.content, false), model: first.model };
  } catch (err) {
    if (!(err instanceof RejectedAnswer)) throw err;
    messages.push({ role: 'assistant', content: first.content }, { role: 'user', content: `That answer was rejected: ${err.message}. Answer again, ${question.again}` });
    const second = await once();
    return { answer: question.judge(second.content, true), model: second.model };
  }
}
