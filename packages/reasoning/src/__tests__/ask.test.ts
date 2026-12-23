/**
 * How the model is asked: an answer that does not hold is asked for once
 * more, told why; a list too long is cut, not refused; and every limit an
 * answer is held to is one the model was told.
 */

import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { ask, readAnswer, RejectedAnswer, upTo } from '../ask.js';
import { ANSWER_JSON_SCHEMA } from '../brief.js';
import { CHALLENGE_JSON, DEFENCE_JSON } from '../debate.js';
import { ENTITY_JSON_SCHEMA, explainEntity, EXPLANATION_JSON_SCHEMA } from '../explain.js';
import type { LLMAdapter, LLMMessage, LLMResponse } from '../llm/adapter.js';

/** Gives these answers in turn, and keeps what it was asked. */
class Answers implements LLMAdapter {
  readonly asked: LLMMessage[][] = [];
  constructor(private readonly answers: readonly string[]) {}
  async chat(messages: LLMMessage[]): Promise<LLMResponse> {
    this.asked.push([...messages]);
    return { content: this.answers[this.asked.length - 1]!, model: `model-${this.asked.length}`, finish_reason: 'end_turn', usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
  }
  async chatJSON<T>(): Promise<T> {
    throw new Error('not used');
  }
}

const Reply = z.object({ word: z.string().max(5) });
const question = { system: 'S', user: 'U', schema: { type: 'object' }, timeoutMs: 1000, again: 'in five letters.', judge: (content: string) => readAnswer(content, Reply) };

describe('ask', () => {
  it('gives an answer that holds, asked for once', async () => {
    const model = new Answers(['{"word":"yes"}']);
    expect(await ask(model, question)).toEqual({ answer: { word: 'yes' }, model: 'model-1' });
    expect(model.asked).toHaveLength(1);
  });

  it('asks once more for one that does not, saying why, and counts both', async () => {
    const model = new Answers(['{"word":"far too long"}', 'Here: {"word":"short"}']);
    const heard: number[] = [];
    expect(await ask(model, question, { onAnswer: (a) => heard.push(a.usage.total_tokens) })).toEqual({ answer: { word: 'short' }, model: 'model-2' });
    expect(model.asked[1]!.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(model.asked[1]![3]!.content).toMatch(/^That answer was rejected: word: Too big.*\. Answer again, in five letters\.$/);
    expect(heard).toEqual([15, 15]);
  });

  it('gives up after the second, saying why it did not hold', async () => {
    for (const [bad, why] of [['no object at all', 'it contained no JSON object'], ['{"word": ', 'it contained no JSON object'], ['{"word": yes}', 'its JSON could not be read']] as const) {
      const model = new Answers([bad, bad, '{"word":"late"}']);
      await expect(ask(model, question)).rejects.toThrow(new RejectedAnswer(why));
      expect(model.asked).toHaveLength(2);
    }
  });

  it('does not ask again for a fault that is not the answer\'s', async () => {
    const model = new Answers(['{"word":"yes"}', '{"word":"yes"}']);
    await expect(ask(model, { ...question, judge: () => { throw new TypeError('a bug'); } })).rejects.toThrow(TypeError);
    expect(model.asked).toHaveLength(1);
  });
});

describe('what an answer is held to', () => {
  it('a list too long is cut to its first ones, not refused', async () => {
    expect(readAnswer('{"list":[1,2,3,4]}', z.object({ list: upTo(z.array(z.number()), 3) }))).toEqual({ list: [1, 2, 3] });
    // As the real model answered for a much-used file: more than was kept, and the whole answer was thrown away
    const long = JSON.stringify({ summary: 'It opens the database and hands out its collections.', responsibilities: Array.from({ length: 11 }, (_, i) => `Duty ${'abcdefghijk'[i]}`), risks: Array.from({ length: 7 }, (_, i) => `Risk ${'abcdefg'[i]}`) });
    const model = new Answers([long]);
    const explained = await explainEntity('file src/db.ts', model);
    expect([explained.responsibilities.length, explained.risks.length, explained.responsibilities[0]]).toEqual([8, 5, 'Duty a']);
    expect(model.asked).toHaveLength(1);
  });

  /** Every list and every text of a schema, with what is said of it and of the list it is in. */
  interface Node { type?: string; enum?: readonly string[]; description?: string; properties?: Record<string, Node>; items?: Node }
  const parts = (node: Node, path: string, listed = ''): Array<{ path: string; type: string; said: string }> => [
    ...(node.type === 'array' || (node.type === 'string' && !node.enum) ? [{ path, type: node.type, said: `${listed} ${node.description ?? ''}`.trim() }] : []),
    ...Object.entries(node.properties ?? {}).flatMap(([name, child]) => parts(child, `${path}.${name}`)),
    ...(node.items ? parts(node.items, `${path}[]`, node.description ?? '') : []),
  ];

  it('is told to the model: how many of every list, and how long every text', () => {
    const all = Object.entries({ EXPLANATION_JSON_SCHEMA, ENTITY_JSON_SCHEMA, ANSWER_JSON_SCHEMA, CHALLENGE_JSON, DEFENCE_JSON })
      .flatMap(([name, schema]) => parts(schema as Node, name));
    expect(all.length).toBeGreaterThan(25);
    const untold = all.filter(({ type, said }) => (type === 'array' ? !/\d|^One entry for each /.test(said) : !/\d+ characters|exactly|under \d+|One sentence/.test(said)));
    expect(untold.map((p) => `${p.path}: ${p.said || 'nothing said'}`)).toEqual([]);
  });
});
