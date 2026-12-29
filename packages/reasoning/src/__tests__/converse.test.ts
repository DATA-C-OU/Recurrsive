import { describe, expect, it } from 'vitest';
import { ReasoningError } from '@recurrsive/core';
import { answer, type AnswerEvent, type AnsweringTool, type AnswerOptions } from '../converse.js';
import type { Converser, Exchange, ExchangeOptions, ModelTurn } from '../llm/conversation.js';

type Says = Partial<ModelTurn> | ((exchange: Exchange, options: ExchangeOptions) => Partial<ModelTurn>);

/** A model that says what it is given, one turn after the other, and remembers what it was told. */
function model(...says: Says[]): Converser & { told: Exchange[] } {
  const told: Exchange[] = [];
  return {
    told,
    converse(exchange, options = {}) {
      told.push({ ...exchange, turns: [...exchange.turns] });
      const next = says[Math.min(told.length, says.length) - 1]!;
      const turn = typeof next === 'function' ? next(exchange, options) : next;
      if (turn.text) options.onText?.(turn.text);
      return Promise.resolve({ text: '', calls: [], usage: { prompt_tokens: 90, completion_tokens: 10, total_tokens: 100 }, model: 'm', cut: false, ...turn });
    },
  };
}

const gate: AnsweringTool = { name: 'check_gate', description: '', input: {}, run: (input) => Promise.resolve({ text: `gate of ${JSON.stringify(input)}` }) };
const calls = (...names: string[]) => names.map((name, at) => ({ id: `c${at}`, name, input: { at } }));

async function ask(converser: Converser, options: Partial<AnswerOptions> = {}) {
  const events: AnswerEvent[] = [];
  const recorded: number[] = [];
  const said = await answer(converser, {
    system: 's', turns: [{ by: 'person', text: 'Does it pass?' }], tools: [gate],
    budget: { tokens: 10_000, reason: 'spent', record: (n) => { recorded.push(n); return Promise.resolve(); } },
    onEvent: (e) => events.push(e), ...options,
  });
  return { ...said, events, recorded };
}

describe('an answer', () => {
  it('is what the model says after looking things up, each step told as it happens and each call paid for', async () => {
    const converser = model({ text: 'Let me see.', calls: calls('check_gate', 'check_gate') }, { text: 'It passes.' });
    const { text, unfinished, tokens, recorded, events, model: by } = await ask(converser);
    expect({ text, unfinished, tokens, recorded, by }).toEqual({ text: 'It passes.', unfinished: null, tokens: 200, recorded: [100, 100], by: 'm' });
    expect(events.map((e) => (e.is === 'text' ? e.piece : e.is))).toEqual(['Let me see.', 'aside', 'step', 'step', 'step_done', 'step_done', 'It passes.']);
    expect(converser.told[1]!.turns.at(-1)).toEqual({ by: 'tools', answers: [{ id: 'c0', text: 'gate of {"at":0}' }, { id: 'c1', text: 'gate of {"at":1}' }] });
  });

  it('is what the model says with something it puts beside it, and ends there: nothing more is looked up', async () => {
    const card: AnsweringTool = { ...gate, name: 'propose', beside: true };
    const said = { text: 'Two came back. Take on the first.', calls: calls('propose') };
    const whole = await ask(model(said, { text: 'Press the card.' }), { tools: [gate, card] });
    expect([whole.text, whole.unfinished, whole.recorded.length]).toEqual([said.text, null, 1]);
    expect(whole.events.map((e) => e.is)).toEqual(['text', 'step', 'step_done']);

    // Said with a look-up as well, or beside something that could not be put there, it is not the answer yet
    const looking = await ask(model({ ...said, calls: calls('propose', 'check_gate') }, { text: 'It passes.' }), { tools: [gate, card] });
    expect(looking.text).toBe('It passes.');
    const refused = await ask(model(said, { text: 'It is not there.' }), { tools: [{ ...card, run: () => Promise.reject(new Error('No such opportunity')) }] });
    expect(refused.text).toBe('It is not there.');
    expect(refused.events.map((e) => e.is)).toEqual(['text', 'step', 'step_done', 'aside', 'text']);
    // Nor is a card with no word to it an answer
    expect((await ask(model({ calls: calls('propose') }, { text: 'Press it to take it on.' }), { tools: [card] })).text).toBe('Press it to take it on.');
  });

  it('goes on when a tool fails, does not exist, or refuses its arguments: the model is told why', async () => {
    const failing: AnsweringTool = { ...gate, name: 'fails', run: () => Promise.resolve({ text: 'No analysis yet.', failed: true }) };
    const strict: AnsweringTool = { ...gate, name: 'strict', run: () => Promise.reject(new Error('Unrecognized key: "x"')) };
    const converser = model({ calls: [...calls('fails', 'strict', 'nothing'), { id: 'c3', name: 'fails', input: null }] }, { text: 'I could not read it.' });
    const { events } = await ask(converser, { tools: [failing, strict] });
    expect(converser.told[1]!.turns.at(-1)).toEqual({ by: 'tools', answers: [
      { id: 'c0', text: 'No analysis yet.', failed: true },
      { id: 'c1', text: 'The tool refused its arguments: Unrecognized key: "x"', failed: true },
      { id: 'c2', text: 'There is no tool "nothing".', failed: true },
      { id: 'c3', text: 'The arguments were not JSON.', failed: true },
    ] });
    expect(events.filter((e) => e.is === 'step_done').every((e) => e.failed)).toBe(true);
  });

  it('never hands the model a credential, nor more of an answer than it can use', async () => {
    const key = ['ghp', 'A'.repeat(36)].join('_');
    const tool: AnsweringTool = { ...gate, run: () => Promise.resolve({ text: `token ${key}\n${'x'.repeat(50_000)}` }) };
    const converser = model({ calls: calls('check_gate') }, { text: 'Done.' });
    await ask(converser, { tools: [tool] });
    const [read] = (converser.told[1]!.turns.at(-1) as { answers: Array<{ text: string }> }).answers;
    expect(read!.text).not.toContain(key);
    expect(read!.text.length).toBeLessThan(41_000);
    expect(read!.text).toMatch(/\[cut here: 10,\d{3} more characters\. Ask for less/);
  });

  it('says why it is not whole: too long, too many steps, the budget, stopped', async () => {
    expect(await ask(model({ text: 'Half', cut: true }))).toMatchObject({ text: 'Half', unfinished: 'too_long' });

    const restless = model({ calls: calls('check_gate') });
    expect(await ask(restless, { steps: 2 })).toMatchObject({ unfinished: 'too_many_steps', tokens: 300 });
    // It was told, with the last look-up it may make, to answer
    expect(JSON.stringify(restless.told[2]!.turns.at(-1))).toContain('Answer now from what you have read');
    expect(JSON.stringify(restless.told[1]!.turns.at(-1))).not.toContain('Answer now');

    expect(await ask(model({ calls: calls('check_gate') }), { budget: { tokens: 150, reason: 'spent' } })).toMatchObject({ unfinished: 'budget_spent', tokens: 200, text: '' });
    const none = model({ text: 'x' });
    expect(await ask(none, { budget: { tokens: 0, reason: 'spent' } })).toMatchObject({ unfinished: 'budget_spent', model: null });
    expect(none.told).toHaveLength(0);

    const stop = new AbortController();
    const stopped = model(() => { stop.abort(); throw new ReasoningError('stopped', 'LLM_STOPPED'); });
    expect(await ask(stopped, { signal: stop.signal })).toMatchObject({ unfinished: 'stopped', text: '' });
    expect(await ask(model({ text: 'x' }), { signal: stop.signal })).toMatchObject({ unfinished: 'stopped', tokens: 0 });
  });

  it('is an error when the model cannot be asked, and counts what a provider does not', async () => {
    await expect(ask(model(() => { throw new ReasoningError('refused', 'LLM_AUTH_ERROR'); }))).rejects.toMatchObject({ code: 'LLM_AUTH_ERROR' });
    expect((await ask(model({ text: 'x'.repeat(387), usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } }))).tokens).toBe(100);
  });
});
