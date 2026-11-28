/**
 * LLM explanations for deterministic opportunities.
 *
 * The model's role is limited to explanation: it rewrites what the rule
 * engine found into a short, project-specific narrative and fix plan. It never
 * produces or changes scores, severities, effort or impact numbers.
 *
 * Every response is validated against a schema, and rejected if it contains
 * a figure (number with 2+ digits, percentage or currency amount) that does
 * not appear in the evidence it was given — models are not allowed to invent
 * quantities.
 */

import { z } from 'zod';
import type { Opportunity, OpportunityExplanation } from '@recurrsive/core';
import { nowISO } from '@recurrsive/core';
import type { LLMAdapter, LLMMessage } from './llm/adapter.js';

export const ExplanationSchema = z.object({
  summary: z.string().min(20).max(1500),
  steps: z.array(z.string().min(3).max(800)).min(1).max(8),
  caveats: z.array(z.string().max(500)).max(5).default([]),
});

/** What the model must return (structured outputs); lengths are checked by the zod schema after. */
const EXPLANATION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'steps', 'caveats'],
  properties: {
    summary: { type: 'string', description: '2-4 sentences (under 1200 characters): what is wrong here and why it matters for this project' },
    steps: { type: 'array', items: { type: 'string' }, description: 'An ordered fix plan referring to the given locations: 1-8 steps, each under 400 characters' },
    caveats: { type: 'array', items: { type: 'string' }, description: 'What is uncertain (at most 5)' },
  },
};

/** Explanations run a few at a time: faster than one by one, gentle on rate limits. */
const CONCURRENCY = 4;

/** Thinking counts toward the cap, so it leaves room for it; the answer itself is short. */
const DEFAULT_MAX_TOKENS = 16_000;

const SYSTEM_PROMPT = [
  'You explain findings from a static and runtime analysis of a software project to its engineering team.',
  'Use only the facts given. Do not invent numbers, costs, percentages, time savings, user counts or file names.',
  'If something is uncertain, say so in caveats. Be concrete and brief.',
  '"summary": 2-4 sentences on what is wrong here and why it matters for this project.',
  '"steps": an ordered fix plan referring to the given locations.',
].join('\n');

/** Figures that must be grounded in the input: 2+ digit numbers, percentages, currency. */
const FIGURE = /[$€£]\s?\d[\d,.]*|\d[\d,.]*\s?%|\b\d{2,}(?:[.,]\d+)?\b/g;

/**
 * HTTP status codes named as such ("HTTP 400", "status 429", "404 Not Found"):
 * protocol constants, not quantities, so they are not held to the evidence.
 */
const HTTP_STATUS = /\b(?:HTTP|status(?:\s+code)?|returns?|respond(?:s|ing)?\s+with|answers?)\s+[1-5]\d\d\b|\b[1-5]\d\d\s+(?:Bad Request|Unauthori[sz]ed|Forbidden|Not Found|Conflict|Gone|Payload Too Large|Unprocessable(?: Entity| Content)?|Too Many Requests|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout|response|status|error)\b/gi;

export function ungroundedFigures(output: string, input: string): string[] {
  output = output.replace(HTTP_STATUS, (m) => m.replace(/\d/g, 'x'));
  const norm = (s: string): string => s.replace(/[\s,$€£%]/g, '');
  const grounded = new Set((input.match(FIGURE) ?? []).map(norm));
  // also accept any digit run that appears verbatim in the input (line numbers, versions)
  const inputDigits = new Set(input.match(/\d+/g) ?? []);
  return (output.match(FIGURE) ?? []).filter((f) => {
    const n = norm(f);
    return !grounded.has(n) && !(n.match(/\d+/g) ?? []).every((d) => inputDigits.has(d));
  });
}

/** Code excerpts sent per opportunity, at most. */
const MAX_EXCERPTS = 4;

function promptFor(o: Opportunity, excerpt?: ExplainOptions['excerpt']): string {
  const locations = o.locations.slice(0, 12).map((l) => `${l.file}${l.start_line ? `:${l.start_line}` : ''}`);
  const code = excerpt
    ? o.locations.slice(0, MAX_EXCERPTS * 2).flatMap((l) => {
      const text = l.start_line ? excerpt(l.file, l.start_line) : null;
      return text ? [`Code at ${l.file}:${l.start_line}:\n\`\`\`\n${text}\n\`\`\``] : [];
    }).slice(0, MAX_EXCERPTS)
    : [];
  return [
    `Title: ${o.title}`,
    `Category: ${o.category}; severity: ${o.severity}; detection confidence: ${Math.round(o.confidence * 100)}%`,
    `What was found:\n${o.problem}`,
    `Why it matters (rule rationale): ${o.expected_impact.summary}`,
    `Recommended fix (rule guidance): ${o.recommendation}`,
    `Locations (${o.locations.length} total, first ${locations.length}):\n${locations.join('\n')}`,
    ...code,
  ].join('\n\n');
}

export interface ExplainOptions {
  /** Explain at most this many opportunities (highest ranked first). */
  limit?: number;
  /**
   * The source around a location (a few lines either side), when the analysed
   * code is at hand. Excerpts make the explanation specific; they are sent to
   * the model provider with the rest of the evidence.
   */
  excerpt?: (file: string, line: number) => string | null;
  maxTokens?: number;
  timeoutMs?: number;
  model?: string;
}

export interface ExplainResult {
  opportunities: Opportunity[];
  explained: number;
  failed: Array<{ opportunityId: string; error: string }>;
  usage: { prompt_tokens: number; completion_tokens: number };
}

/** Attach validated explanations to the top opportunities; never alters their other fields. */
export async function explainOpportunities(
  opportunities: Opportunity[],
  adapter: LLMAdapter,
  options: ExplainOptions = {},
): Promise<ExplainResult> {
  const limit = options.limit ?? 10;
  const failed: ExplainResult['failed'] = [];
  const usage = { prompt_tokens: 0, completion_tokens: 0 };
  const out: Opportunity[] = [...opportunities];
  const queue = opportunities.slice(0, limit).map((o, i) => ({ o, i }));
  let explained = 0;

  /** One answer, checked: valid against the schema and with every figure grounded in the input. */
  const check = (content: string, input: string): z.infer<typeof ExplanationSchema> => {
    const json = /\{[\s\S]*\}/.exec(content)?.[0];
    if (!json) throw new Error('response contained no JSON object');
    const parsed = ExplanationSchema.safeParse(JSON.parse(json));
    if (!parsed.success) throw new Error(`response failed validation: ${parsed.error.issues.map((x: z.ZodIssue) => `${x.path.join('.')}: ${x.message}`).join('; ')}`);
    const invented = ungroundedFigures([parsed.data.summary, ...parsed.data.steps, ...parsed.data.caveats].join('\n'), input);
    if (invented.length > 0) throw new Error(`response introduced figures not present in the evidence: ${invented.join(', ')}`);
    return parsed.data;
  };

  const explainOne = async (o: Opportunity): Promise<OpportunityExplanation> => {
    const input = promptFor(o, options.excerpt);
    const messages: LLMMessage[] = [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: input }];
    const ask = async () => {
      const res = await adapter.chat(messages, {
        max_tokens: options.maxTokens ?? DEFAULT_MAX_TOKENS, response_format: 'json', json_schema: EXPLANATION_JSON_SCHEMA, effort: 'medium', timeout_ms: options.timeoutMs ?? 120_000,
      });
      usage.prompt_tokens += res.usage.prompt_tokens;
      usage.completion_tokens += res.usage.completion_tokens;
      return res;
    };
    const first = await ask();
    let data: z.infer<typeof ExplanationSchema>;
    let model = first.model;
    try {
      data = check(first.content, input);
    } catch (err) {
      // One more try, told exactly why the first answer was rejected; a second rejection is final
      const reason = err instanceof Error ? err.message : String(err);
      messages.push({ role: 'assistant', content: first.content }, { role: 'user', content: `That answer was rejected: ${reason}. Answer again, keeping to the limits and using only figures that appear in the evidence or the code above.` });
      const second = await ask();
      data = check(second.content, input);
      model = second.model;
    }
    return { ...data, model: model || options.model || 'unknown', generated_at: nowISO() };
  };

  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        out[next.i] = { ...next.o, explanation: await explainOne(next.o) };
        explained++;
      } catch (err) {
        failed.push({ opportunityId: next.o.id, error: err instanceof Error ? err.message : String(err) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  return { opportunities: out, explained, failed, usage };
}

export const EntityExplanationSchema = z.object({
  summary: z.string().min(20).max(1500),
  responsibilities: z.array(z.string().max(300)).max(8).default([]),
  risks: z.array(z.string().max(300)).max(5).default([]),
});
export type EntityExplanation = z.infer<typeof EntityExplanationSchema> & { model: string };

const ENTITY_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'responsibilities', 'risks'],
  properties: {
    summary: { type: 'string' },
    responsibilities: { type: 'array', items: { type: 'string' } },
    risks: { type: 'array', items: { type: 'string' } },
  },
};

const ENTITY_PROMPT = [
  'You explain one element of a software system (a file, function, endpoint, dependency, model…) from its knowledge-graph context.',
  'Use only the context given. Do not invent numbers, names or behaviour that the context does not show; say what is unknown.',
].join('\n');

/** Explain a knowledge-graph entity from its context; validated and grounded like opportunity explanations. */
export async function explainEntity(context: string, adapter: LLMAdapter, options: ExplainOptions = {}): Promise<EntityExplanation> {
  const res = await adapter.chat(
    [{ role: 'system', content: ENTITY_PROMPT }, { role: 'user', content: context }],
    { max_tokens: options.maxTokens ?? DEFAULT_MAX_TOKENS, response_format: 'json', json_schema: ENTITY_JSON_SCHEMA, effort: 'medium', timeout_ms: options.timeoutMs ?? 120_000 },
  );
  const json = /\{[\s\S]*\}/.exec(res.content)?.[0];
  if (!json) throw new Error('response contained no JSON object');
  const parsed = EntityExplanationSchema.safeParse(JSON.parse(json));
  if (!parsed.success) throw new Error(`response failed validation: ${parsed.error.issues.map((x: z.ZodIssue) => `${x.path.join('.')}: ${x.message}`).join('; ')}`);
  const invented = ungroundedFigures([parsed.data.summary, ...parsed.data.responsibilities, ...parsed.data.risks].join('\n'), context);
  if (invented.length > 0) throw new Error(`response introduced figures not present in the context: ${invented.join(', ')}`);
  return { ...parsed.data, model: res.model || options.model || 'unknown' };
}
