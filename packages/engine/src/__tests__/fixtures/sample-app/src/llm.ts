import OpenAI from 'openai';
import { z } from 'zod';

const openai = new OpenAI(); // client without timeout

export async function summarize(text: string) {
  // no max_tokens, no timeout, unhandled; retired model; unvalidated JSON
  const res = await openai.chat.completions.create({
    model: 'gpt-3.5-turbo-0301',
    messages: [{ role: 'user', content: text }],
  });
  return JSON.parse(res.choices[0]!.message.content ?? '{}');
}

const Out = z.object({ title: z.string() });
export async function titled(text: string) {
  try {
    const res = await openai.chat.completions.create(
      { model: 'gpt-4.1-mini', max_tokens: 200, messages: [{ role: 'user', content: text }] },
      { timeout: 30_000 },
    );
    return Out.parse(JSON.parse(res.choices[0]!.message.content ?? '{}')); // validated → not flagged
  } catch (err) {
    throw new Error(`title failed: ${String(err)}`);
  }
}
