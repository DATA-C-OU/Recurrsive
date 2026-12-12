/**
 * How an option is read from the call that sets it. One written as nothing
 * (`max_tokens: undefined`, `timeout=None`) is not set; a limit a condition
 * sets on one branch and leaves out on the other is set only partly; what a
 * spread adds is read when it is written where it stands. Found from the
 * precision corpus's known misses: three model calls with `max_tokens` written
 * as `null` or `undefined` read as "cannot be read here", and a fetch whose
 * options spread a literal read as "may carry a timeout".
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';
import { extractPython } from '../extract/python.js';

const tsCall = (options: string) => extractTypeScript('src/ask.ts', [
  "import OpenAI from 'openai';",
  'const openai = new OpenAI({ timeout: 30_000 });',
  'export async function ask(model: string, max: number | undefined, extra: object) {',
  `  return openai.chat.completions.create(${options});`,
  '}',
].join('\n')).llmCalls[0];

const tsFetch = (options: string) => extractTypeScript('src/send.ts', [
  'export async function send(url: string, body: string | undefined, signal: AbortSignal | undefined, init: RequestInit) {',
  `  return fetch(url, ${options});`,
  '}',
].join('\n')).outbound[0];

const pyCall = (args: string) => extractPython('app/ask.py', [
  'from openai import OpenAI',
  'client = OpenAI(timeout=30)',
  'def ask(model, big, limit, **extra):',
  `    return client.chat.completions.create(model=model, messages=[]${args})`,
].join('\n')).llmCalls[0];

const pyRequest = (call: string) => extractPython('app/send.py', [
  'import requests',
  'import httpx',
  'def send(url):',
  `    return ${call}`,
].join('\n')).outbound[0];

describe('an option written as nothing is not set', () => {
  it('reads a model call\'s limit written as undefined, null or void 0 as absent', () => {
    for (const nothing of ['undefined', 'null', 'void 0', '(undefined as number | undefined)', 'model ? null : undefined']) {
      expect(tsCall(`{ model, messages: [], max_tokens: ${nothing} }`), nothing).toMatchObject({ maxTokens: 'absent' });
    }
  });

  it('still reads a number, and what cannot be read in the call', () => {
    expect(tsCall('{ model, messages: [], max_tokens: 512 }')).toMatchObject({ maxTokens: 512 });
    expect(tsCall('{ model, messages: [], max_tokens: max }')).toMatchObject({ maxTokens: 'dynamic' });
    expect(tsCall('{ model, messages: [], ...extra }')).toMatchObject({ maxTokens: 'dynamic' });
    expect(tsCall('{ model, messages: [] }')).toMatchObject({ maxTokens: 'absent' });
  });

  it('reads a fetch whose signal is written as nothing as having no timeout', () => {
    expect(tsFetch('{ method: \'POST\', signal: undefined }')).toMatchObject({ timeout: 'absent' });
    expect(tsFetch('{ method: \'POST\', signal }')).toMatchObject({ timeout: 'present' });
  });

  it('reads the same in Python: None is nothing', () => {
    expect(pyCall(', max_tokens=None')).toMatchObject({ maxTokens: 'absent' });
    expect(pyCall(', max_tokens=256')).toMatchObject({ maxTokens: 256 });
    expect(pyCall(', max_tokens=limit')).toMatchObject({ maxTokens: 'dynamic' });
    expect(pyCall(', **extra')).toMatchObject({ maxTokens: 'dynamic' });
    expect(pyRequest('requests.get(url, timeout=None)')).toMatchObject({ timeout: 'absent' });
    expect(pyRequest('requests.get(url, timeout=5)')).toMatchObject({ timeout: 'present' });
  });

  it('knows that None turns off the timeout httpx has by default', () => {
    expect(pyRequest('httpx.get(url)')).toMatchObject({ timeout: 'present' });
    expect(pyRequest('httpx.get(url, timeout=None)')).toMatchObject({ timeout: 'absent' });
  });
});

describe('a limit on one branch of a condition only', () => {
  it('is partial when the other branch is nothing', () => {
    expect(tsCall('{ model, messages: [], max_tokens: model === \'gpt-4o\' ? 4096 : null }')).toMatchObject({ maxTokens: 'partial' });
    expect(tsCall('{ model, messages: [], max_tokens: (model === \'gpt-4o\' ? undefined : 1024) }')).toMatchObject({ maxTokens: 'partial' });
    expect(pyCall(', max_tokens=4096 if big else None')).toMatchObject({ maxTokens: 'partial' });
  });

  it('is not partial when the condition only asks whether the value was given', () => {
    expect(tsCall('{ model, messages: [], max_tokens: max ? max : undefined }')).toMatchObject({ maxTokens: 'dynamic' });
    expect(pyCall(', max_tokens=limit if limit else None')).toMatchObject({ maxTokens: 'dynamic' });
  });

  it('is not partial when both branches set something', () => {
    expect(tsCall('{ model, messages: [], max_tokens: model === \'gpt-4o\' ? 4096 : 1024 }')).toMatchObject({ maxTokens: 'dynamic' });
  });
});

describe('what a spread adds is read when it is written there', () => {
  it('reads a fetch that spreads a literal on a condition, with no signal in it, as having no timeout', () => {
    expect(tsFetch('{ method: \'POST\', ...(body !== undefined ? { body } : {}) }')).toMatchObject({ timeout: 'absent' });
    expect(tsFetch('{ method: \'POST\', ...(body && { body }) }')).toMatchObject({ timeout: 'absent' });
    expect(tsFetch('{ ...{ method: \'POST\' } }')).toMatchObject({ timeout: 'absent' });
  });

  it('cannot say there is a timeout when only one branch of such a spread sets the signal', () => {
    expect(tsFetch('{ method: \'POST\', ...(signal ? { signal } : {}) }')).toMatchObject({ timeout: 'unknown' });
    expect(tsFetch('{ method: \'POST\', ...(body && { signal }) }')).toMatchObject({ timeout: 'unknown' });
  });

  it('says there is one when every branch sets it, or it was set before the spread', () => {
    expect(tsFetch('{ ...(body ? { body, signal } : { signal }) }')).toMatchObject({ timeout: 'present' });
    expect(tsFetch('{ signal, ...(body ? { signal } : {}) }')).toMatchObject({ timeout: 'present' });
  });

  it('still cannot say when the spread is of something read elsewhere', () => {
    expect(tsFetch('{ method: \'POST\', ...init }')).toMatchObject({ timeout: 'unknown' });
    expect(tsFetch('{ method: \'POST\', ...(body ? { body } : init) }')).toMatchObject({ timeout: 'unknown' });
    expect(tsFetch('{ method: \'POST\', ...(body ? { ...init } : {}) }')).toMatchObject({ timeout: 'unknown' });
  });

  it('lets a later option written as nothing take back what a spread set', () => {
    expect(tsFetch('{ ...{ signal }, signal: undefined }')).toMatchObject({ timeout: 'absent' });
  });

  it('reads a limit a written spread sets: partly when only one branch sets it', () => {
    expect(tsCall('{ model, messages: [], ...{ max_tokens: 256 } }')).toMatchObject({ maxTokens: 256 });
    expect(tsCall('{ model, messages: [], ...(model ? { max_tokens: 256 } : { max_tokens: 256 }) }')).toMatchObject({ maxTokens: 256 });
    expect(tsCall('{ model, messages: [], ...(model ? { max_tokens: 256 } : {}) }')).toMatchObject({ maxTokens: 'partial' });
    expect(tsCall('{ model, messages: [], ...(max ? { max_tokens: max } : {}) }')).toMatchObject({ maxTokens: 'dynamic' });
  });

  it('reads the limit of a generation config the same way', () => {
    expect(tsCall('{ model, contents: [], generationConfig: { maxOutputTokens: 512 } }')).toMatchObject({ maxTokens: 512 });
    expect(tsCall('{ model, contents: [], generationConfig: { maxOutputTokens: undefined } }')).toMatchObject({ maxTokens: 'absent' });
  });
});
