/**
 * An answer to a question asked in words: the model looks up what it needs
 * with the tools it is given, step by step, and then says it. The steps are
 * bounded, each is told as it happens, and what ends an answer early (it was
 * stopped, the budget, a limit) is said rather than passed off as an answer.
 *
 * @module
 */

import { counted, ReasoningError, redactSecretLines } from '@recurrsive/core';
import type { Converser, ModelTool, ModelTurn, ToolAnswer, ToolCall, Turn } from './llm/conversation.js';
import type { TokenBudget } from './llm/budget.js';

/** A tool with what it does when it is called. */
export interface AnsweringTool extends ModelTool {
  /** It puts something beside the answer and looks nothing up: what the model says with it is the answer itself. */
  readonly beside?: boolean;
  /** Its answer to arguments it reads for itself; it rejects those it does not take. */
  run(input: unknown): Promise<{ text: string; failed?: boolean }>;
}

/** What happens while an answer is made. */
export type AnswerEvent =
  /** The model writes. */
  | { is: 'text'; piece: string }
  /** What it wrote so far was said on the way to a look-up, and is not the answer. */
  | { is: 'aside' }
  | { is: 'step'; id: string; tool: string; input: unknown }
  | { is: 'step_done'; id: string; failed: boolean };

/** Why an answer is not whole. */
export type Unfinished = 'stopped' | 'too_long' | 'too_many_steps' | 'budget_spent';

export interface Answer {
  text: string;
  /** The turns this answer took, from the first look-up to the last word. */
  turns: Turn[];
  tokens: number;
  /** The model that said the last of it; null when none answered. */
  model: string | null;
  unfinished: Unfinished | null;
}

export interface AnswerOptions {
  system: string;
  /** What was said before, the question last. */
  turns: readonly Turn[];
  tools: readonly AnsweringTool[];
  budget: TokenBudget;
  onEvent?: (event: AnswerEvent) => void;
  signal?: AbortSignal;
  /** Times the model may look things up before it has to answer. */
  steps?: number;
}

/** Times the model may look things up for one answer: several tools at once count as one. */
export const MOST_STEPS = 12;
/** Characters of one tool's answer the model reads: what is over is left out, and it is told so. */
const MOST_READ = 40_000;
/** Tokens a turn may take, thinking included. */
const TURN_TOKENS = 16_000;
const TURN_TIMEOUT_MS = 180_000;

const NO_MORE = 'You have looked up as much as one answer may. Answer now from what you have read, and say what you could not look up.';

/** A tool's answer as the model reads it: with no credential in it, and no longer than it may be. */
function readable(text: string): string {
  const clean = redactSecretLines(text.split('\n')).join('\n');
  return clean.length <= MOST_READ ? clean : `${clean.slice(0, MOST_READ)}\n[cut here: ${counted(clean.length - MOST_READ)} more characters. Ask for less: a smaller limit, or a filter.]`;
}

/** What a call answers; a call that cannot be made says why, so that the model can make another. */
async function answerOf(call: ToolCall, tools: ReadonlyMap<string, AnsweringTool>): Promise<ToolAnswer> {
  const tool = tools.get(call.name);
  if (!tool) return { id: call.id, text: `There is no tool "${call.name}".`, failed: true };
  if (call.input === null) return { id: call.id, text: 'The arguments were not JSON.', failed: true };
  try {
    const { text, failed } = await tool.run(call.input);
    return { id: call.id, text: readable(text), ...(failed ? { failed } : {}) };
  } catch (err) {
    return { id: call.id, text: `The tool refused its arguments: ${err instanceof Error ? err.message : String(err)}`, failed: true };
  }
}

/** Makes one answer, turn by turn. */
class Answering {
  private readonly said: Turn[] = [];
  private readonly tools: ReadonlyMap<string, AnsweringTool>;
  private tokens = 0;
  private model: string | null = null;

  constructor(private readonly converser: Converser, private readonly options: AnswerOptions) {
    this.tools = new Map(options.tools.map((t) => [t.name, t]));
  }

  private ended(text: string, unfinished: Unfinished | null): Answer {
    return { text, turns: this.said, tokens: this.tokens, model: this.model, unfinished };
  }

  private async turn(): Promise<ModelTurn> {
    const { system, turns, tools, budget, onEvent, signal } = this.options;
    const turn = await this.converser.converse(
      { system, turns: [...turns, ...this.said], tools: tools.map(({ name, description, input }) => ({ name, description, input })) },
      { onText: (piece) => onEvent?.({ is: 'text', piece }), max_tokens: TURN_TOKENS, effort: 'medium', timeout_ms: TURN_TIMEOUT_MS, ...(signal ? { signal } : {}) },
    );
    const used = turn.usage.total_tokens || estimate(turns, this.said, turn);
    this.tokens += used;
    this.model = turn.model;
    await budget.record?.(used);
    this.said.push({ by: 'model', text: turn.text, calls: turn.calls, ...(turn.own === undefined ? {} : { own: turn.own }) });
    return turn;
  }

  /** Makes the calls of a turn, together, and tells of each; whether all of them could be made. */
  private async make(calls: readonly ToolCall[], last: boolean): Promise<boolean> {
    const { onEvent } = this.options;
    const answers = await Promise.all(calls.map(async (call) => {
      onEvent?.({ is: 'step', id: call.id, tool: call.name, input: call.input });
      const answer = await answerOf(call, this.tools);
      onEvent?.({ is: 'step_done', id: call.id, failed: answer.failed === true });
      return answer;
    }));
    const [final] = answers.slice(-1);
    this.said.push({ by: 'tools', answers: last && final ? [...answers.slice(0, -1), { ...final, text: `${final.text}\n\n${NO_MORE}` }] : answers });
    return answers.every((a) => !a.failed);
  }

  async run(): Promise<Answer> {
    try {
      return await this.answered();
    } catch (err) {
      if (err instanceof ReasoningError && err.code === 'LLM_STOPPED') return this.ended('', 'stopped');
      throw err;
    }
  }

  private async answered(): Promise<Answer> {
    const { budget, signal, onEvent, steps = MOST_STEPS } = this.options;
    for (let step = 1; ; step++) {
      if (signal?.aborted) return this.ended('', 'stopped');
      if (this.tokens >= budget.tokens) return this.ended('', 'budget_spent');
      const { text, calls, cut } = await this.turn();
      if (cut) return this.ended(text, 'too_long');
      if (calls.length === 0) return this.ended(text, null);
      if (step > steps) return this.ended(text, 'too_many_steps');
      const answersWith = text.trim() !== '' && calls.every((c) => this.tools.get(c.name)?.beside);
      if (!answersWith) onEvent?.({ is: 'aside' });
      const made = await this.make(calls, step === steps);
      if (!answersWith) continue;
      if (made) return this.ended(text, null);
      onEvent?.({ is: 'aside' }); // what it said rests on something that could not be put there: it says it anew
    }
  }
}

/** What a turn used when the provider does not say: four characters a token, read and written. */
function estimate(before: readonly Turn[], said: readonly Turn[], turn: ModelTurn): number {
  const lengthOf = (t: Turn): number => (t.by === 'tools' ? t.answers.reduce((n, a) => n + a.text.length, 0) : t.text.length);
  return Math.ceil(([...before, ...said].reduce((n, t) => n + lengthOf(t), 0) + turn.text.length) / 4);
}

/** Answers a question, looking up what it needs. Rejects when the model cannot be asked. */
export function answer(converser: Converser, options: AnswerOptions): Promise<Answer> {
  return new Answering(converser, options).run();
}
