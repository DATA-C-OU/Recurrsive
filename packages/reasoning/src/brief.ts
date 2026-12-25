/**
 * The analysis brief: one model call per analysis that reads the ranked open
 * opportunities, their explanations and the health index together, and says
 * where to start, what looks like noise in this project and what drives the
 * health index.
 *
 * Like explanations, it changes no number or rank: the rule engine's ranking,
 * scores and effort are its input. Every answer is validated (each opportunity
 * it names is one of the open ones it was given; every figure appears in its
 * input), and a brief is reused while its input is unchanged.
 */

import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Finding, Opportunity, ProjectBrief } from '@recurrsive/core';
import { nowISO, plural } from '@recurrsive/core';
import { CLOSED_STATUSES, rankingOf } from '@recurrsive/opportunities';
import type { LLMAdapter } from './llm/adapter.js';
import { ask, readAnswer, RejectedAnswer, upTo } from './ask.js';
import { ungroundedFigures } from './explain.js';

/** What the brief is written from: one analysis. */
export interface BriefSource {
  /** The project's name. */
  project: string;
  /** Every opportunity of the analysis, decided ones included (they are counted, not described). */
  opportunities: readonly Opportunity[];
  /** The analysis's findings: what the health index counts. */
  findings: ReadonlyArray<Pick<Finding, 'severity' | 'metadata'>>;
  /** The health index of this analysis, its dimensions, and the previous analysis's index when there is one. */
  health: {
    overall: number;
    /** A score of null: none of the dimension's rules ran, so it was not measured. */
    dimensions: ReadonlyArray<{ dimension: string; score: number | null }>;
    previous?: number;
    /** What the analysis checked, in one sentence, when not every rule ran (`describeCoverage`). */
    coverage?: string;
    /** The project's size in the index's units (product lines ÷ 20,000, at least 1): its weight is divided over it. */
    size: number;
  };
  /** Health weight per finding severity (the index's weights). */
  severityWeight: Readonly<Record<string, number>>;
  /**
   * The index a sum of weights gives (the index's formula, from the engine).
   * With it the input says what the index would be without each
   * opportunity's findings: the figure the brief is asked about, computed
   * by the rule engine and not by the model.
   */
  indexOfWeight: (weight: number) => number;
}

export interface BriefOptions {
  /** The previous brief: reused when the input is the same. */
  previous?: ProjectBrief;
  model?: string;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface BriefResult {
  /** The brief, or null when there was nothing to brief (no open opportunity) or the model failed. */
  brief: ProjectBrief | null;
  /** True when the previous brief was kept because its input had not changed. */
  reused: boolean;
  /** Why no brief was written, when none was. */
  error?: string;
  usage: { prompt_tokens: number; completion_tokens: number };
}

const AnswerSchema = z.object({
  summary: z.string().min(40).max(1500),
  start_with: upTo(z.array(z.object({ opportunity: z.string().min(1).max(40), why: z.string().min(10).max(600) })).min(1), 5),
  likely_noise: upTo(z.array(z.object({ opportunity: z.string().min(1).max(40), why: z.string().min(10).max(600) })), 5),
  health: z.string().min(20).max(1200),
});

export const ANSWER_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'start_with', 'likely_noise', 'health'],
  properties: {
    summary: { type: 'string', description: '2-4 sentences (under 1200 characters): the state of the project as this analysis shows it, and what changed since the previous analysis when given' },
    start_with: {
      type: 'array',
      description: '1-5 open opportunities to work on first, in order',
      items: {
        type: 'object', additionalProperties: false, required: ['opportunity', 'why'],
        properties: {
          opportunity: { type: 'string', description: 'The id in brackets, exactly as given' },
          why: { type: 'string', description: 'One or two sentences (under 400 characters); when this order differs from the rank, say why' },
        },
      },
    },
    likely_noise: {
      type: 'array',
      description: '0-5 open opportunities whose findings look mostly like false positives here',
      items: {
        type: 'object', additionalProperties: false, required: ['opportunity', 'why'],
        properties: {
          opportunity: { type: 'string', description: 'The id in brackets, exactly as given' },
          why: { type: 'string', description: 'One or two sentences (under 400 characters)' },
        },
      },
    },
    health: { type: 'string', description: '1-3 sentences (under 900 characters): which opportunities\' findings carry most of the health weight, and what would move the index most' },
  },
};

const SYSTEM_PROMPT = [
  'You brief an engineering team on one analysis of their software project.',
  'A rule engine found every finding and computed every number given (severity, confidence, priority and rank, effort, health weight and the health index); a language model has already explained some opportunities one by one. You read them together; you change no number and no rank.',
  'Use only the facts given. Do not invent numbers, costs, percentages, time savings, user counts or file names; any figure you write must appear in the input. A figure you work out from the ones given is not in the input either: do not add health weight together, take shares of the total, or estimate what the index would become. What the index would be without an opportunity\'s findings is given with it.',
  'In "start_with" and "likely_noise", name each opportunity by its id in brackets, exactly as given; in all prose, name opportunities by their title, never by id.',
  '"summary": the state of the project as this analysis shows it, and what changed since the previous analysis when it is given.',
  '"start_with": where to start, in order. Weigh rank, effort, measured impact and the readings; a small fix with real risk can come before a large one, and an opportunity that looks mostly like noise should not come first. When your order differs from the rank, say why.',
  '"likely_noise": open opportunities whose checked findings look mostly like false positives here (none when nothing suggests it).',
  '"health": which opportunities\' findings carry most of the health weight (name each with what the index would be without them, which is given), and what would move the index most. A weight goes into the formula: it is not points off the index, so never write it as a cost of the index.',
].join('\n');

/** Changes when the prompt or the answer's shape changes, so briefs written for the old one are not reused. */
const PROMPT_VERSION = 'brief-3';

/** The short id an opportunity is named by in the brief's input (unique within it). */
function shortIds(open: readonly Opportunity[]): Map<string, string> {
  for (let n = 8; n <= 36; n += 4) {
    const ids = open.map((o) => o.id.slice(0, n));
    if (new Set(ids).size === ids.length) return new Map(open.map((o, i) => [ids[i]!, o.id]));
  }
  return new Map(open.map((o) => [o.id, o.id]));
}

function ruleOf(f: Pick<Finding, 'metadata'>): string | undefined {
  const id = f.metadata?.['rule_id'];
  return typeof id === 'string' ? id : undefined;
}

function ruleIdOf(o: Opportunity): string {
  return o.reasoning.proposer.startsWith('rule:') ? o.reasoning.proposer.slice('rule:'.length) : (o.tags?.[0] ?? o.reasoning.proposer);
}

function round1(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

/** The open opportunities in rank order, and the text the model is given (also what the brief's fingerprint covers). */
export function briefInput(source: BriefSource): { open: Opportunity[]; ids: Map<string, string>; text: string } {
  const ranking = rankingOf(source.opportunities);
  const open = source.opportunities
    .filter((o) => !CLOSED_STATUSES.has(o.status))
    .sort((a, b) => (ranking.get(a.id)?.rank ?? 0) - (ranking.get(b.id)?.rank ?? 0));
  const ids = shortIds(open);
  const shortOf = new Map([...ids].map(([s, full]) => [full, s]));

  const weightByRule = new Map<string, number>();
  let total = 0;
  for (const f of source.findings) {
    const each = source.severityWeight[f.severity] ?? 0;
    total += each;
    const rule = ruleOf(f);
    if (rule) weightByRule.set(rule, (weightByRule.get(rule) ?? 0) + each);
  }

  /** "40 (index 37 without them)": an opportunity's weight, and the index the analysis would have without its findings. */
  const healthWeight = (o: Opportunity): string => {
    const weight = weightByRule.get(ruleIdOf(o)) ?? 0;
    return weight > 0 ? `${round1(weight)} (index ${source.indexOfWeight(total - weight)} without them)` : '0';
  };

  const decided = new Map<string, number>();
  for (const o of source.opportunities) if (o.status !== 'proposed') decided.set(o.status, (decided.get(o.status) ?? 0) + 1);

  const lines = open.map((o) => {
    const r = ranking.get(o.id)!;
    const q = o.expected_impact.quantification;
    const impact = q?.status === 'quantified' ? `measured: ${q.metric} ${q.low}–${q.high} ${q.unit}${q.period ? ` per ${q.period}` : ''}` : 'not quantified';
    const e = o.explanation;
    const checked = e && e.findings.length > 0
      ? `findings checked by the model: ${(['confirmed', 'likely_false_positive', 'unclear'] as const).map((v) => `${e.findings.filter((f) => f.verdict === v).length} ${v.replace(/_/g, ' ')}`).join(', ')} (of ${e.findings.length} shown)`
      : 'findings not checked by the model';
    return [
      `#${r.rank} [${shortOf.get(o.id)}] ${o.title}: ${o.status}; severity ${o.severity}; confidence ${Math.round(o.confidence * 100)}%; priority ${r.priority.toFixed(2)}; effort ${o.effort.estimated_hours !== undefined ? plural(o.effort.estimated_hours, 'hour') : '? hours'} (${o.effort.t_shirt.toUpperCase()}); ${plural(r.occurrences, 'occurrence')}; health weight ${healthWeight(o)}; impact ${impact}`,
      e ? `   Explanation: ${e.summary}` : '   Not explained.',
      `   ${checked}`,
    ].join('\n');
  });

  const text = [
    `Project: ${source.project}`,
    `Health index (rule engine): ${source.health.overall} of 100${source.health.previous !== undefined ? `; previous analysis ${source.health.previous}` : ''}. Formula: 100 × e^(−weight / (200 × size)), size ${round1(source.health.size)} (the product code in units of 20,000 lines, at least 1); each finding adds a weight by severity (${Object.entries(source.severityWeight).filter(([, p]) => p > 0).map(([s, p]) => `${s} ${p}`).join(', ')}). Total weight: ${round1(total)}, from ${plural(source.findings.length, 'finding')}.`,
    `Health by dimension (100 × e^(−findings / (10 × size))): ${source.health.dimensions.map((d) => `${d.dimension.replace(/_/g, ' ')} ${d.score ?? 'not measured'}`).join(', ')}`,
    ...(source.health.coverage ? [`Not every rule ran in this analysis (${source.health.coverage}) A dimension "not measured" had none of its rules run: say nothing about it, and do not read the index as covering it.`] : []),
    `Decided opportunities: ${decided.size > 0 ? [...decided].map(([s, n]) => `${n} ${s.replace(/_/g, ' ')}`).join(', ') : 'none'}.`,
    `Open opportunities (${open.length}), in rank order:`,
    ...lines,
  ].join('\n');
  return { open, ids, text };
}

/** The fingerprint of what the model would be given; equal fingerprints mean the brief still stands. */
export function briefInputHash(text: string): string {
  return createHash('sha256').update(`${PROMPT_VERSION}\n${SYSTEM_PROMPT}\n${text}`).digest('hex');
}

/** Whether a brief still describes this analysis (written from the same input). */
export function briefStillStands(brief: ProjectBrief, source: BriefSource): boolean {
  return brief.input_hash === briefInputHash(briefInput(source).text);
}

/** Write (or reuse) the brief of one analysis. Never throws: a failure is returned with its reason. */
export async function briefProject(source: BriefSource, adapter: LLMAdapter, options: BriefOptions = {}): Promise<BriefResult> {
  const usage = { prompt_tokens: 0, completion_tokens: 0 };
  const { open, ids, text } = briefInput(source);
  if (open.length === 0) return { brief: null, reused: false, error: 'no open opportunity to brief', usage };
  const hash = briefInputHash(text);
  if (options.previous?.input_hash === hash) return { brief: options.previous, reused: true, usage };

  const check = (content: string): z.infer<typeof AnswerSchema> => {
    const d = readAnswer(content, AnswerSchema);
    for (const list of [d.start_with, d.likely_noise]) {
      const named = list.map((i) => i.opportunity.replace(/^\[|\]$/g, ''));
      const unknown = named.filter((n) => !ids.has(n));
      if (unknown.length > 0) throw new RejectedAnswer(`it named opportunities that are not among the open ones given: ${unknown.join(', ')}`);
      if (new Set(named).size !== named.length) throw new RejectedAnswer('it named the same opportunity twice in one list');
    }
    const invented = ungroundedFigures([d.summary, d.health, ...d.start_with.map((i) => i.why), ...d.likely_noise.map((i) => i.why)].join('\n'), text);
    if (invented.length > 0) throw new RejectedAnswer(`it introduced figures not present in the input: ${invented.join(', ')}`);
    return d;
  };

  try {
    const { answer, model } = await ask(adapter, {
      system: SYSTEM_PROMPT, user: text, schema: ANSWER_JSON_SCHEMA, timeoutMs: options.timeoutMs ?? 180_000,
      judge: check,
      again: 'keeping to the limits, naming opportunities only by the ids given, and using only figures that appear in the input: one you worked out from them (a sum, a difference, a share) does not.',
    }, {
      maxTokens: options.maxTokens,
      onAnswer: (res) => {
        usage.prompt_tokens += res.usage.prompt_tokens;
        usage.completion_tokens += res.usage.completion_tokens;
      },
    });
    const full = (short: string) => ids.get(short.replace(/^\[|\]$/g, ''))!;
    // Prose is for people: an id the model still wrote in it becomes the opportunity's title
    const titles = new Map(open.map((o) => [o.id, o.title]));
    const readable = (text: string) => text.replace(/\[([0-9a-f-]{8,36})\]/g, (m, short: string) => {
      const id = ids.get(short);
      return id ? `"${titles.get(id)}"` : m;
    });
    return {
      brief: {
        summary: readable(answer.summary),
        start_with: answer.start_with.map((i) => ({ opportunity_id: full(i.opportunity), why: readable(i.why) })),
        likely_noise: answer.likely_noise.map((i) => ({ opportunity_id: full(i.opportunity), why: readable(i.why) })),
        health: readable(answer.health),
        model: model || options.model || 'unknown',
        generated_at: nowISO(),
        input_hash: hash,
      },
      reused: false,
      usage,
    };
  } catch (err) {
    return { brief: null, reused: false, error: err instanceof Error ? err.message : String(err), usage };
  }
}
