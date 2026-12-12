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

import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Opportunity, OpportunityExplanation } from '@recurrsive/core';
import { commitLine, FindingVerdictSchema, historyEvidenceOf, nowISO, plural } from '@recurrsive/core';
import { priorityBreakdown, priorityFormula, SEVERITY_WEIGHTS_TEXT } from '@recurrsive/opportunities';
import type { LLMAdapter, LLMMessage } from './llm/adapter.js';

/** Code excerpts sent per opportunity, at most: the locations whose findings the model checks. */
const MAX_EXCERPTS = 6;

export const ExplanationSchema = z.object({
  summary: z.string().min(20).max(1500),
  findings: z.array(z.object({ location: z.string().min(3).max(400), verdict: FindingVerdictSchema, reason: z.string().min(3).max(600) })).max(MAX_EXCERPTS),
  priority: z.string().min(20).max(1200),
  effort: z.string().min(20).max(1200),
  steps: z.array(z.string().min(3).max(800)).min(1).max(8),
  caveats: z.array(z.string().max(500)).max(5).default([]),
});

/** What the model must return (structured outputs); lengths are checked by the zod schema after. */
const EXPLANATION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'findings', 'priority', 'effort', 'steps', 'caveats'],
  properties: {
    summary: { type: 'string', description: '2-4 sentences (under 1200 characters): what is wrong here and why it matters for this project' },
    findings: {
      type: 'array',
      description: 'One entry for each location whose code is shown, and no other',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['location', 'verdict', 'reason'],
        properties: {
          location: { type: 'string', description: 'The location exactly as written after "Code at", e.g. src/a.ts:42' },
          verdict: { type: 'string', enum: FindingVerdictSchema.options },
          reason: { type: 'string', description: 'One sentence (under 400 characters): what in the shown code makes it so' },
        },
      },
    },
    priority: { type: 'string', description: '1-3 sentences (under 900 characters): what its priority is made of and whether this project makes it more or less urgent than its rank suggests, and why; no new number or rank' },
    effort: { type: 'string', description: '1-3 sentences (under 900 characters): what the work consists of here and whether the estimate looks low or high for this code, and why; no new number of hours' },
    steps: { type: 'array', items: { type: 'string' }, description: 'An ordered fix plan referring to the given locations: 1-8 steps, each under 400 characters' },
    caveats: { type: 'array', items: { type: 'string' }, description: 'What is uncertain (at most 5)' },
  },
};

/**
 * What each verdict means: one definition, given to the first reader and to
 * both sides of a debate. A finding is judged against what its rule says is
 * at stake, not against its pattern alone: code that matches the pattern
 * where the harm cannot happen is a false alarm to whoever has to act on it.
 * (Measured on the labeled corpus, evaluation/reasoning: read by the
 * pattern alone, the model confirmed 14 of 26 false alarms.)
 */
export const VERDICT_MEANINGS = [
  '"confirmed": the code at the location does what the rule describes, and what the rule says is at stake (its rationale) can happen there.',
  '"likely_false_positive": the code most likely does not do it, or it does but what is at stake cannot happen at that location, so there is nothing there to fix.',
  '"unclear": what is shown cannot tell.',
  'A real problem that is small, or costly to fix, is still "confirmed": how much it is worth fixing now is a matter of priority, not of the verdict.',
].join(' ');

/** Explanations run a few at a time: faster than one by one, gentle on rate limits. */
const CONCURRENCY = 4;

/** Thinking counts toward the cap, so it leaves room for it; the answer itself is short. */
const DEFAULT_MAX_TOKENS = 16_000;

const SYSTEM_PROMPT = [
  'You explain findings from a static and runtime analysis of a software project to its engineering team.',
  'A rule engine found them and computed every number given (severity, confidence, priority and rank, effort, impact). You read them in the context of this project; you change none of them.',
  'Use only the facts given. Do not invent numbers, costs, percentages, time savings, user counts or file names.',
  'If something is uncertain, say so in caveats. Be concrete and brief.',
  '"summary": 2-4 sentences on what is wrong here and why it matters for this project.',
  `"findings": for each location whose code is shown (and only those), a verdict with one sentence on why (for a false positive, which of its two reasons, from the code shown). ${VERDICT_MEANINGS}`,
  'The code shown for a location is the whole construct the rule found (the call, the function, the declaration, or the file), with its line numbers. A line "… lines A–B not shown …" marks where a long one was cut: what is not shown may hold anything, what is shown is complete. A fact the rule measured (a line count, a complexity, a count of files) is given above and needs no confirming from the code: for such a finding the verdict says whether what was measured is what the rationale is about ("confirmed") or something else, such as generated, vendored or data files, or a count that is high without the difficulty the rationale describes ("likely_false_positive").',
  'A finding made from the repository\'s history lists, under "History", the commits the rule counted for a file shown: the day, the id, "[fix]" where the rule read the subject as a repair, and the subject. For such a finding the verdict says whether those commits are what the rule took them for: "confirmed" when they are (for fixes: most of them repair faults in what the file does), "likely_false_positive" when most are something else (version bumps, renames and moves, formatting, generated output, a revert of unrelated work), "unclear" when the subjects cannot tell. When the subjects show what the commits have in common, say so in the summary: it is the thing to change.',
  '"priority": what its priority is made of, from the numbers given, and whether this project\'s context (where the locations are, what the code does) makes it more or less urgent than its rank suggests, and why. Never give another number or rank.',
  '"effort": what the work consists of here, and whether the rule\'s estimate looks low or high for this code, and why. Never give another number of hours.',
  '"steps": an ordered fix plan referring to the given locations.',
  'A location that is a false positive or accepted on purpose can be suppressed with a comment `recurrsive-ignore <rule-id> -- <reason>` on its line or the line above (or a `.recurrsiveignore` line `<rule-id> <path pattern> -- <reason>`), written with the rule id given; a whole opportunity can be rejected with a reason, which lowers the rule\'s confidence.',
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

/** Locations listed per opportunity, at most: enough for a fix plan that covers them (they are short). */
const MAX_LOCATIONS = 40;

/** Changes when the prompt or the answer's shape changes, so explanations written for the old one are not reused. */
const PROMPT_VERSION = 'explain-5';

/** The impact measured from runtime evidence, when there is one: the model may use these figures. */
function measuredImpact(o: Opportunity): string[] {
  const q = o.expected_impact.quantification;
  if (q?.status !== 'quantified') return [];
  return [[
    `Measured impact (from runtime evidence): ${q.metric}: ${q.low}–${q.high} ${q.unit}${q.period ? ` per ${q.period}` : ''}`,
    `Formula: ${q.formula}`,
    ...(q.assumptions.length > 0 ? ['Assumptions:', ...q.assumptions.map((a) => `- ${a}`)] : []),
  ].join('\n')];
}

/** The rule that found it (what a suppression names): opportunities are proposed as `rule:<id>`. */
function ruleIdOf(o: Opportunity): string {
  return o.reasoning.proposer.startsWith('rule:') ? o.reasoning.proposer.slice('rule:'.length) : (o.tags?.[0] ?? o.reasoning.proposer);
}

/** How the rule engine computed the priority that ranks it, with its own numbers (never its rank: that moves with other opportunities). */
function priorityText(o: Opportunity): string {
  // As computed while it is open: deciding it (priority 0) must not make its explanation stale
  const p = priorityBreakdown({ ...o, status: 'proposed' });
  return `Priority (rule engine; open opportunities are ranked by it, the risk a fix removes per hour of work): ${priorityFormula(p)}; score ${p.score} (1 − e^(−priority/10)). Severity weights: ${SEVERITY_WEIGHTS_TEXT}.`;
}

/** The rule engine's effort estimate and how it was made. */
function effortText(o: Opportunity): string {
  const formula = (o.assumptions ?? []).find((a) => a.startsWith('Effort'));
  const skills = o.effort.skills_required.length > 0 ? ` Skills: ${o.effort.skills_required.join(', ')}.` : '';
  return `Effort (rule engine): ${o.effort.estimated_hours !== undefined ? plural(o.effort.estimated_hours, 'hour') : 'not estimated in hours'}, size ${o.effort.t_shirt.toUpperCase()}.${formula ? ` ${formula}` : ''}${skills}`;
}

/** Code shown for one location: where it is (as the model must name it) and its numbered lines. */
export interface ShownCode {
  at: string;
  file: string;
  line: number;
  endLine?: number;
  text: string;
}

/** The files whose code an opportunity's explanation may show: those of the locations {@link excerptsOf} looks at. */
export function excerptedFiles(o: Opportunity): string[] {
  return o.locations.slice(0, MAX_EXCERPTS * 2).filter((l) => l.start_line).map((l) => l.file);
}

/** The code around the first locations that have it (at most {@link MAX_EXCERPTS}), each with the location as the model must name it. */
export function excerptsOf(o: Opportunity, excerpt?: ExplainOptions['excerpt']): ShownCode[] {
  if (!excerpt) return [];
  return o.locations.slice(0, MAX_EXCERPTS * 2).flatMap((l) => {
    const text = l.start_line ? excerpt(l.file, l.start_line, l.end_line) : null;
    return text && l.start_line ? [{ at: `${l.file}:${l.start_line}`, file: l.file, line: l.start_line, ...(l.end_line !== undefined ? { endLine: l.end_line } : {}), text }] : [];
  }).slice(0, MAX_EXCERPTS);
}

/** Everything the model is given about one opportunity (the user message). */
export function explanationInput(o: Opportunity, excerpt?: ExplainOptions['excerpt']): string {
  return inputWithExcerpts(o, excerptsOf(o, excerpt));
}

/**
 * The commits the rule counted for the files whose code is shown (its
 * `historical` evidence), as the model is given them: what they are, then one
 * line each. A finding made from the history is checked against these, not
 * against the code alone.
 */
function historyOf(o: Opportunity, code: ReadonlyArray<{ file: string }>): string[] {
  const shown = new Set(code.map((c) => c.file));
  return o.evidence.flatMap((e) => {
    const history = historyEvidenceOf(e);
    return history && shown.has(history.file) && history.commits.length > 0
      ? [`History (from git, as the rule counted it). ${e.description}:\n\`\`\`\n${history.commits.map(commitLine).join('\n')}\n\`\`\``]
      : [];
  });
}

export function inputWithExcerpts(o: Opportunity, code: ReadonlyArray<Pick<ShownCode, 'at' | 'file' | 'text'>>): string {
  const locations = o.locations.slice(0, MAX_LOCATIONS).map((l) => `${l.file}${l.start_line ? `:${l.start_line}` : ''}`);
  return [
    `Title: ${o.title}`,
    `Rule id: ${ruleIdOf(o)}`,
    `Category: ${o.category}; severity: ${o.severity}; detection confidence: ${Math.round(o.confidence * 100)}%${o.reasoning.reasoning_trace ? ` (basis: ${o.reasoning.reasoning_trace})` : ''}`,
    `What was found:\n${o.problem}`,
    `Why it matters (rule rationale): ${o.expected_impact.summary}`,
    ...measuredImpact(o),
    `Recommended fix (rule guidance): ${o.recommendation}`,
    priorityText(o),
    effortText(o),
    `Risk of the change: ${o.risk.level}${o.risk.description ? `. ${o.risk.description}` : ''}`,
    `Locations (${o.locations.length} total${locations.length < o.locations.length ? `, first ${locations.length}` : ''}):\n${locations.join('\n')}`,
    ...(code.length > 0
      ? code.map((c) => `Code at ${c.at}:\n\`\`\`\n${c.text}\n\`\`\``)
      : ['No code is shown, so "findings" is an empty list.']),
    ...historyOf(o, code),
  ].join('\n\n');
}

/** The fingerprint of what the model would be given; equal fingerprints mean the explanation still stands. */
export function explanationInputHash(input: string): string {
  return createHash('sha256').update(`${PROMPT_VERSION}\n${SYSTEM_PROMPT}\n${input}`).digest('hex');
}

/**
 * Drop explanations whose input changed since they were written (the code,
 * the locations, the evidence or the measured impact): they may describe what
 * is no longer there.
 */
export function withoutStaleExplanations(opportunities: Opportunity[], excerpt?: ExplainOptions['excerpt']): { opportunities: Opportunity[]; dropped: number } {
  let dropped = 0;
  const out = opportunities.map((o) => {
    if (!o.explanation) return o;
    if (o.explanation.input_hash === explanationInputHash(explanationInput(o, excerpt))) return o;
    dropped++;
    const { explanation: _stale, ...rest } = o;
    return rest;
  });
  return { opportunities: out, dropped };
}

export interface ExplainOptions {
  /**
   * Which opportunities to explain (default: every one), in the order given.
   * An analysis explains the open ones: a decided opportunity keeps the
   * explanation it has while its input is unchanged, and is not asked about again.
   */
  select?: (o: Opportunity) => boolean;
  /**
   * The source a location points at (from `line` to `endLine` when the rule
   * gave a range, with a few lines either side), when the analyzed code is at
   * hand. Excerpts make the explanation specific; they are sent to the model
   * provider with the rest of the evidence.
   */
  excerpt?: (file: string, line: number, endLine?: number) => string | null;
  maxTokens?: number;
  timeoutMs?: number;
  model?: string;
  /** Called after each opportunity is explained, reused or failed. */
  onProgress?: (done: number, total: number) => void;
}

export interface ExplainResult {
  opportunities: Opportunity[];
  /** Written by the model in this call. */
  explained: number;
  /** Kept from an earlier call: the same input, so the model was not asked again. */
  reused: number;
  failed: Array<{ opportunityId: string; error: string }>;
  usage: { prompt_tokens: number; completion_tokens: number };
  /** The model that answered (the last answer), when one did. */
  model?: string;
}

/** Attach validated explanations to the selected opportunities; never alters their other fields. */
export async function explainOpportunities(
  opportunities: Opportunity[],
  adapter: LLMAdapter,
  options: ExplainOptions = {},
): Promise<ExplainResult> {
  const failed: ExplainResult['failed'] = [];
  const usage = { prompt_tokens: 0, completion_tokens: 0 };
  const out: Opportunity[] = [...opportunities];
  const queue = opportunities.flatMap((o, i) => (!options.select || options.select(o) ? [{ o, i }] : []));
  const total = queue.length;
  let explained = 0;
  let reused = 0;
  let done = 0;
  let answeredBy: string | undefined;

  /**
   * One answer, checked: valid against the schema, one reading for each
   * location whose code was shown (and no other), and every figure grounded
   * in the input.
   */
  const check = (content: string, input: string, shown: readonly string[]): z.infer<typeof ExplanationSchema> => {
    const json = /\{[\s\S]*\}/.exec(content)?.[0];
    if (!json) throw new Error('response contained no JSON object');
    const parsed = ExplanationSchema.safeParse(JSON.parse(json));
    if (!parsed.success) throw new Error(`response failed validation: ${parsed.error.issues.map((x: z.ZodIssue) => `${x.path.join('.')}: ${x.message}`).join('; ')}`);
    const named = parsed.data.findings.map((f) => f.location);
    const unknown = named.filter((l) => !shown.includes(l));
    const missing = shown.filter((l) => !named.includes(l));
    if (unknown.length > 0 || missing.length > 0 || new Set(named).size !== named.length) {
      throw new Error(`"findings" must read each location whose code is shown exactly once (${shown.join(', ') || 'none'})${unknown.length > 0 ? `; not shown: ${unknown.join(', ')}` : ''}${missing.length > 0 ? `; missing: ${missing.join(', ')}` : ''}`);
    }
    const d = parsed.data;
    const invented = ungroundedFigures([d.summary, d.priority, d.effort, ...d.findings.map((f) => f.reason), ...d.steps, ...d.caveats].join('\n'), input);
    if (invented.length > 0) throw new Error(`response introduced figures not present in the evidence: ${invented.join(', ')}`);
    return parsed.data;
  };

  const explainOne = async (input: string, shown: readonly string[]): Promise<OpportunityExplanation> => {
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
      data = check(first.content, input, shown);
    } catch (err) {
      // One more try, told exactly why the first answer was rejected; a second rejection is final
      const reason = err instanceof Error ? err.message : String(err);
      messages.push({ role: 'assistant', content: first.content }, { role: 'user', content: `That answer was rejected: ${reason}. Answer again, keeping to the limits, reading each location whose code is shown exactly once, and using only figures that appear in the evidence or the code above.` });
      const second = await ask();
      data = check(second.content, input, shown);
      model = second.model;
    }
    answeredBy = model || options.model;
    return { ...data, model: model || options.model || 'unknown', generated_at: nowISO(), input_hash: explanationInputHash(input) };
  };

  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const code = excerptsOf(next.o, options.excerpt);
      const input = inputWithExcerpts(next.o, code);
      try {
        if (next.o.explanation?.input_hash === explanationInputHash(input)) {
          reused++; // the same question was answered already
        } else {
          out[next.i] = { ...next.o, explanation: await explainOne(input, code.map((c) => c.at)) };
          explained++;
        }
      } catch (err) {
        // A failed attempt leaves no explanation rather than one written for different input
        const { explanation: _old, ...rest } = next.o;
        out[next.i] = rest;
        failed.push({ opportunityId: next.o.id, error: err instanceof Error ? err.message : String(err) });
      }
      done++;
      options.onProgress?.(done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  return { opportunities: out, explained, reused, failed, usage, ...(answeredBy ? { model: answeredBy } : {}) };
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
  'Use only the context given. Do not invent numbers, names or behavior that the context does not show; say what is unknown.',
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
