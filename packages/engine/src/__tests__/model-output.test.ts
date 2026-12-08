/**
 * A model's answer followed to where it is parsed as JSON: the call whose
 * output reaches `JSON.parse` (through the names that hold it, a loop over
 * its tool calls, a stream's chunks added up) is the one that parses
 * unvalidated output, not every model call that shares a function with some
 * `JSON.parse`. Found by the model's own reading of a public chat
 * application in production: a streamed completion handed straight to the
 * client was flagged because the function parsed another call's tool
 * arguments and two stored settings.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

const calls = (source: string) => extractTypeScript('app/api/chat/route.ts', source).llmCalls
  .map((c) => ({ line: c.loc.line, parsed: c.unvalidatedJsonParse, validated: c.schemaValidated }));
const lineOf = (source: string, marker: string): number => source.split('\n').findIndex((l) => l.includes(marker)) + 1;

describe('model output parsed as JSON', () => {
  it('is the output of the call whose answer reaches JSON.parse, not of a call that shares its function', () => {
    const source = [
      "import OpenAI from 'openai'",
      'const openai = new OpenAI()',
      'export async function POST(request: Request) {',
      '  const { tool, headers } = await loadSettings()',
      '  const schema = JSON.parse(tool.schema) // a stored setting, not a model\'s answer',
      '  const first = await openai.chat.completions.create({ model, messages, tools }) // first',
      '  const message = first.choices[0].message',
      '  const toolCalls = message.tool_calls || []',
      '  for (const toolCall of toolCalls) {',
      '    const argumentsString = toolCall.function.arguments.trim()',
      '    const parsedArgs = JSON.parse(argumentsString)',
      '    await run(parsedArgs, JSON.parse(headers))',
      '  }',
      '  const second = await openai.chat.completions.create({ model, messages, stream: true }) // second',
      '  return new StreamingTextResponse(OpenAIStream(second))',
      '}',
    ].join('\n');
    expect(calls(source)).toEqual([
      { line: lineOf(source, '// first'), parsed: true, validated: false },
      { line: lineOf(source, '// second'), parsed: false, validated: false }, // streamed to the client: nothing parses it
    ]);
  });

  it('follows the answer through a callback, a stream added up chunk by chunk, and a parse where the call stands', () => {
    const source = [
      "import Anthropic from '@anthropic-ai/sdk'",
      'const client = new Anthropic()',
      'export async function viaCallback() {',
      '  const res = await client.messages.create({ model, max_tokens: 100, messages }) // callback',
      '  return res.content.map((block) => JSON.parse(block.text))',
      '}',
      'export async function viaStream() {',
      '  const stream = await client.messages.create({ model, max_tokens: 100, messages, stream: true }) // stream',
      "  let text = ''",
      '  for await (const event of stream) text += event.delta.text',
      '  return JSON.parse(text)',
      '}',
      'export async function atOnce() {',
      '  return JSON.parse((await client.messages.create({ model, max_tokens: 100, messages })).content[0].text) // at once',
      '}',
      'export async function reassigned() {',
      '  let raw',
      '  raw = await client.messages.create({ model, max_tokens: 100, messages }) // reassigned',
      '  const body = raw.content[0].text',
      '  return JSON.parse(body)',
      '}',
    ].join('\n');
    expect(calls(source).map((c) => [c.line, c.parsed])).toEqual([
      [lineOf(source, '// callback'), true],
      [lineOf(source, '// stream'), true],
      [lineOf(source, '// at once'), true],
      [lineOf(source, '// reassigned'), true],
    ]);
  });

  it('is not unvalidated when the function validates what it parsed, nor parsed when only something else is', () => {
    const source = [
      "import OpenAI from 'openai'",
      'const openai = new OpenAI()',
      'export async function validated() {',
      '  const res = await openai.chat.completions.create({ model, messages }) // validated',
      '  return Answer.safeParse(JSON.parse(res.choices[0].message.content))',
      '}',
      'export async function unrelated(request: Request) {',
      '  const body = JSON.parse(await request.text()) // the request, not the answer',
      '  const res = await openai.chat.completions.create({ model, messages: body.messages }) // unrelated',
      '  return res.choices[0].message.content',
      '}',
      'export async function before() {',
      '  const cached = JSON.parse(cache.get(key))',
      '  const res = await openai.chat.completions.create({ model, messages }) // before',
      '  return res',
      '}',
    ].join('\n');
    expect(calls(source)).toEqual([
      { line: lineOf(source, '// validated'), parsed: false, validated: true },
      { line: lineOf(source, '// unrelated'), parsed: false, validated: false },
      { line: lineOf(source, '// before'), parsed: false, validated: false },
    ]);
  });
});
