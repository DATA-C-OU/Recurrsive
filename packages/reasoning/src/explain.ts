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
import type { FindingReading, Opportunity, OpportunityExplanation } from '#core';
import { PRODUCT, commitLine, FindingVerdictSchema, historyEvidenceOf, nowISO, plural, readingsOf, wayShown, withoutLineNumbers } from '#core';
import { explanationMoved, MovedLines, withoutPlaces } from './moved.js';
import { priorityBreakdown, priorityFormula, SEVERITY_WEIGHTS_TEXT } from '#opportunities';
import type { LLMAdapter } from './llm/adapter.js';
import { ask, readAnswer, RejectedAnswer, said, upTo } from './ask.js';

/** Code excerpts sent per opportunity, at most: the locations whose findings the model checks. */
const MAX_EXCERPTS = 6;

export const ExplanationSchema = z.object({
  summary: said(1500),
  findings: z.array(z.object({ location: z.string().min(3).max(400), verdict: FindingVerdictSchema, reason: said(600) })).max(MAX_EXCERPTS),
  priority: said(1200),
  effort: said(1200),
  steps: z.array(said(800)).min(1).max(8),
  caveats: upTo(z.array(z.string().max(500)), 5).default([]),
});

/** What the model must return (structured outputs); lengths are checked by the zod schema after. */
export const EXPLANATION_JSON_SCHEMA = {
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
    caveats: { type: 'array', items: { type: 'string' }, description: 'What is uncertain (at most 5, the most important first), each under 300 characters' },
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
  `A location that is a false positive or accepted on purpose can be suppressed with a comment \`${PRODUCT.ignoreMarker} <rule-id> -- <reason>\` on its line or the line above (or a \`${PRODUCT.ignoreFile}\` line \`<rule-id> <path pattern> -- <reason>\`), written with the rule id given; a whole opportunity can be rejected with a reason, which lowers the rule's confidence.`,
].join('\n');

/** Figures that must be grounded in the input: 2+ digit numbers, percentages, currency. */
const FIGURE = /[$€£]\s?\d[\d,.]*|\d[\d,.]*\s?%|\b\d{2,}(?:[.,]\d+)?\b/g;

/**
 * HTTP status codes named as such ("HTTP 400", "status 429", "404 Not Found"):
 * protocol constants, not quantities, so they are not held to the evidence.
 */
const HTTP_STATUS = /\b(?:HTTP|status(?:\s+code)?|returns?|respond(?:s|ing)?\s+with|answers?)\s+[1-5]\d\d\b|\b[1-5]\d\d\s+(?:Bad Request|Unauthori[sz]ed|Forbidden|Not Found|Conflict|Gone|Payload Too Large|Unprocessable(?: Entity| Content)?|Too Many Requests|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout|response|status|error)\b/gi;
/** The codes HTTP gives a meaning to (the registry of RFC 9110), but the first of each hundred, which are as often a quantity. */
const REGISTERED = new Set([
  101, 102, 103, 201, 202, 203, 204, 205, 206, 207, 208, 226, 301, 302, 303, 304, 305, 307, 308, 401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 421, 422,
  423, 424, 425, 426, 428, 429, 431, 451, 501, 502, 503, 504, 505, 506, 507, 508, 511,
]);
/** What stands before a code where an answer is meant: `a 403`, `(403)`, `401/403`, `with 403`. */
const ANSWERED = /(?:[(/`'"]|\b(?:an?|the|with|as|or|and|gets?|got|gives?|sends?|sent|sees?|raises?|throws?|receives?)\s+)$/i;
const AN_ANSWER = /\ban?\s+$/i;
/** What goes on after it: a sentence, or a word of HTTP's. What it would count is neither (`403 users`, `a 500 ms delay`). */
const GOES_ON = /^(?:[),.;:/`'"]|\s*$|\s+(?:and|or|to|for|from|when|where|if|unless|on|in|at|by|with|without|instead|rather|because|before|after|is|was|are|means|here|there|not|responses?|errors?|status(?:es)?|codes?|answers?|repl(?:y|ies)|pages?|bod(?:y|ies))\b)/i;

/** Two codes side by side say of each other what they are: `401/403`. */
const PAIRED = /^\/([1-5]\d\d)\b/;

/** A text with the codes that name an HTTP answer made none, so that what is left are figures. */
function withoutStatuses(text: string): string {
  return text.replace(HTTP_STATUS, (m) => m.replace(/\d/g, 'x')).replace(/(?<![\w.,$€£-])[1-5]\d\d(?![\w%-]|[.,]\d)/g, (code, at: number) => {
    const [before, after] = [text.slice(0, at), text.slice(at + code.length)];
    const registered = REGISTERED.has(Number(code));
    if (registered && REGISTERED.has(Number(PAIRED.exec(after)?.[1]))) return 'xxx';
    const lead = code.endsWith('00') ? AN_ANSWER : registered ? ANSWERED : null;
    return lead?.test(before) && GOES_ON.test(after) ? 'xxx' : code;
  });
}

export function ungroundedFigures(output: string, input: string): string[] {
  const norm = (s: string): string => s.replace(/[\s,$€£%]/g, '');
  const grounded = new Set((input.match(FIGURE) ?? []).map(norm));
  // also accept any digit run that appears verbatim in the input (line numbers, versions)
  const inputDigits = new Set(input.match(/\d+/g) ?? []);
  return (withoutStatuses(output).match(FIGURE) ?? []).filter((f) => {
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
  return `Priority (rule engine; open opportunities are ranked by it, the risk a fix removes per hour of work): ${priorityFormula(p)}. Severity weights: ${SEVERITY_WEIGHTS_TEXT}.`;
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
  /** The place to read beside it, with the code there. */
  beside?: { says: string; at: string; file: string; text: string };
}

/** The files whose code an opportunity's explanation may show: those of the locations {@link excerptsOf} looks at. */
export function excerptedFiles(o: Opportunity): string[] {
  return o.locations.slice(0, MAX_EXCERPTS * 2).filter((l) => l.start_line).flatMap((l) => [l.file, ...(l.beside ? [l.beside.file] : [])]);
}

/** The code around the first locations that have it (at most {@link MAX_EXCERPTS}), each with the location as the model must name it. */
export function excerptsOf(o: Opportunity, excerpt?: ExplainOptions['excerpt']): ShownCode[] {
  if (!excerpt) return [];
  return o.locations.slice(0, MAX_EXCERPTS * 2).flatMap((l) => {
    const text = l.start_line ? excerpt(l.file, l.start_line, l.end_line) : null;
    if (!text || !l.start_line) return [];
    const other = l.beside ? excerpt(l.beside.file, l.beside.start_line, l.beside.end_line) : null;
    const beside = l.beside && other ? { beside: { says: l.beside.says, at: `${l.beside.file}:${l.beside.start_line}`, file: l.beside.file, text: other } } : {};
    return [{ at: `${l.file}:${l.start_line}`, file: l.file, line: l.start_line, ...(l.end_line !== undefined ? { endLine: l.end_line } : {}), text, ...beside }];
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
function historyOf(o: Opportunity, code: ReadonlyArray<Pick<ShownCode, 'file' | 'beside'>>): string[] {
  const shown = new Set(code.flatMap((c) => [c.file, ...(c.beside ? [c.beside.file] : [])]));
  return o.evidence.flatMap((e) => {
    const history = historyEvidenceOf(e);
    return history && shown.has(history.file) && history.commits.length > 0
      ? [`History (from git, as the rule counted it). ${e.description}:\n\`\`\`\n${history.commits.map(commitLine).join('\n')}\n\`\`\``]
      : [];
  });
}

type Given = Pick<ShownCode, 'at' | 'file' | 'text' | 'beside'>;

type Place = Opportunity['locations'][number];

const at = (l: Pick<Place, 'file' | 'start_line'>): string => `${l.file}${l.start_line ? `:${l.start_line}` : ''}`;
/** A location as the model is given it: where it is, and how it is reached. */
const placed = (l: Place): string => `${at(l)}${l.way ? `, reached by ${wayShown(l.way)}` : ''}`;

export function inputWithExcerpts(o: Opportunity, code: readonly Given[]): string {
  return inputOf(o, code, placed);
}

/** What an explanation rests on: everything the model is given but the numbers of the lines. While it is the same, what was written still describes the repository. */
function groundOf(o: Opportunity, code: readonly Given[]): string {
  const unnumbered = code.map((c) => ({
    at: c.file, file: c.file, text: withoutLineNumbers(c.text), ...(c.beside ? { beside: { ...c.beside, at: c.beside.file, text: withoutLineNumbers(c.beside.text) } } : {}),
  }));
  return inputOf(o, unnumbered, (l) => `${l.file}${l.way ? `, reached by ${withoutPlaces(wayShown(l.way))}` : ''}`);
}

function inputOf(o: Opportunity, code: readonly Given[], placed: (l: Place) => string): string {
  const locations = o.locations.slice(0, MAX_LOCATIONS).map(placed);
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
      ? code.map((c) => `Code at ${c.at}:\n\`\`\`\n${c.text}\n\`\`\`${c.beside ? `\n\nBeside it, ${c.beside.says} (${c.beside.at}):\n\`\`\`\n${c.beside.text}\n\`\`\`` : ''}`)
      : ['No code is shown, so "findings" is an empty list.']),
    ...historyOf(o, code),
  ].join('\n\n');
}

/** The fingerprint of what the model is given, its prompt included. */
export const explanationInputHash = (input: string): string => createHash('sha256').update(`${PROMPT_VERSION}\n${SYSTEM_PROMPT}\n${input}`).digest('hex');

/** The fingerprint an explanation written from this carries. */
export const explanationHash = (o: Opportunity, code: readonly Given[]): string => explanationInputHash(groundOf(o, code));

/** Whether an explanation still describes the repository. One written before 2027-01-02 is fingerprinted on the numbers of the lines too. */
export function explanationStands(o: Opportunity, code: readonly Given[]): boolean {
  const written = o.explanation?.input_hash;
  return written !== undefined && (written === explanationHash(o, code) || written === explanationInputHash(inputWithExcerpts(o, code)));
}

/**
 * What the reading of one place rests on: the rule and what it says is at
 * stake, the way there, and the words of the code there and beside it. It is
 * the same while they are, whatever becomes of the opportunity's other places.
 */
function readingGround(o: Opportunity, c: Given): string {
  const way = o.locations.find((l) => at(l) === c.at)?.way;
  return createHash('sha256').update([
    PROMPT_VERSION, SYSTEM_PROMPT, ruleIdOf(o), o.expected_impact.summary, c.file, withoutLineNumbers(c.text),
    c.beside ? `${c.beside.says}\n${c.beside.file}\n${withoutLineNumbers(c.beside.text)}` : '', way ? withoutPlaces(wayShown(way)) : '', ...historyOf(o, [c]),
  ].join('\n\u0000\n')).digest('hex');
}

/** The readings with what each rests on said, where the code they were made from is the code there is. */
const withGrounds = (o: Opportunity, findings: readonly FindingReading[], code: readonly Given[]): FindingReading[] => {
  const grounds = new Map(code.map((c) => [c.at, c]));
  return findings.map((f) => (f.rests_on || !grounds.has(f.location) ? f : { ...f, rests_on: readingGround(o, grounds.get(f.location)!) }));
};

/**
 * The readings that still describe a place whose code is shown, each at the
 * place it is now, in the order of the code; and where their lines stand.
 */
function readingsThatStand(o: Opportunity, code: readonly Given[]): { readings: FindingReading[]; shown: MovedLines } {
  const shown = new MovedLines();
  const left = [...readingsOf(o)];
  const readings = code.flatMap((c) => {
    const ground = readingGround(o, c);
    const i = left.findIndex((f) => f.rests_on === ground);
    const [found] = i < 0 ? [] : left.splice(i, 1);
    if (!found) return [];
    const line = lineOf(c.at);
    shown.add(c.file, line - lineOf(found.location), line, covered(c.text));
    return [{ ...found, location: c.at }];
  });
  // A debated reading is moved with its debate, whose evidence has lines of its own
  return { readings: readings.flatMap((f) => {
    const reason = f.debate ? f.reason : shown.in(f.reason, withoutPlaces(f.location));
    return reason === null ? [] : [{ ...f, reason }];
  }), shown };
}

/** The line of a place: 12 of `src/a.ts:12`. */
const lineOf = (place: string): number => Number(/:(\d+)$/.exec(place)?.[1]);

/** Every place the model is given, in the order it is given them: the locations with the steps of the way to each, then each that code is shown of and the one beside it. */
function placesOf(o: Opportunity, code: readonly Given[]): string[] {
  return [...o.locations.slice(0, MAX_LOCATIONS).flatMap((l) => [l, ...(l.way ?? [])]).map(at), ...code.flatMap((c) => [c.at, ...(c.beside ? [c.beside.at] : [])])];
}

/** What the model is told of the locations read before: how they were read, and that they are not asked about. */
const readBefore = (readings: readonly FindingReading[]): string => [
  'Read before, and the code there says the same since. These readings stand: take them into account in the summary, the steps and the caveats, and give no entry in "findings" for these locations.',
  ...readings.map((f) => `- ${f.location}: ${f.verdict}. ${f.reason}`),
].join('\n');

/** The lines an excerpt covers, from its first to its last: those left out between them too, whose numbers it says. */
function covered(text: string): number[] {
  const numbers = [...text.matchAll(/^ *(\d+) \| /gm)].map((m) => Number(m[1]));
  const first = numbers[0];
  return first === undefined ? [] : Array.from({ length: numbers.at(-1)! - first + 1 }, (_, i) => first + i);
}

/** Where the lines an explanation was given stand now: each place moved by as much as its first line, with the code shown around it. */
function movedSince(places: readonly string[], o: Opportunity, code: readonly Given[]): MovedLines {
  const moved = new MovedLines();
  const now = placesOf(o, code);
  if (places.length !== now.length) return moved;
  const around = new Map(code.flatMap((c) => [[c.at, covered(c.text)] as const, ...(c.beside ? [[c.beside.at, covered(c.beside.text)] as const] : [])]));
  for (const [i, place] of now.entries()) {
    const [, file, line] = /^(.*):(\d+)$/.exec(place) ?? [];
    if (file) moved.add(file, Number(line) - lineOf(places[i]!), Number(line), around.get(place));
  }
  return moved;
}

/**
 * Drop explanations whose input changed since they were written (the code,
 * the locations, the evidence or the measured impact): they may describe what
 * is no longer there. One whose code only moved is kept and names its lines
 * where they are now; the lines each was shown, and where they stand, are
 * given by opportunity, for the debates. Of one that falls, the readings of
 * the places whose own code says the same are kept (`readings`).
 */
export function withoutStaleExplanations(opportunities: Opportunity[], excerpt?: ExplainOptions['excerpt']): { opportunities: Opportunity[]; dropped: number; shown: ReadonlyMap<string, MovedLines> } {
  let dropped = 0;
  const shownOf = new Map<string, MovedLines>();
  const keepReadings = (rest: Opportunity, code: readonly Given[], from: Opportunity): Opportunity => {
    const { readings, shown } = readingsThatStand(from, code);
    if (readings.length === 0) return rest;
    shownOf.set(rest.id, shown);
    return { ...rest, readings };
  };
  const out = opportunities.map((o) => {
    if (!o.explanation && !o.readings) return o;
    const { explanation: written, readings: _kept, ...rest } = o;
    const code = excerptsOf(o, excerpt);
    if (!written) return keepReadings(rest, code, o);
    const moved = movedSince(written.places ?? placesOf(o, code), o, code);
    const explanation = explanationStands(o, code) ? explanationMoved(written, moved, placesOf(o, code)) : null;
    if (explanation) {
      shownOf.set(o.id, moved);
      // One written before its places were kept is given them, and the fingerprint of now, so that it can move. Not while a debate still
      // rests on the one it has: that debate is checked after this, rests on its own reading from then on, and the next analysis does it
      const ready = explanation.findings.every((f) => !f.debate || f.rests_on);
      const now = ready ? { places: placesOf(o, code), input_hash: explanationHash(o, code) } : {};
      return { ...rest, explanation: { ...explanation, ...now, findings: withGrounds(o, explanation.findings, code) } };
    }
    dropped++;
    return keepReadings(rest, code, o);
  });
  return { opportunities: out, dropped, shown: shownOf };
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
  const check = (content: string, input: string, asked: readonly string[], read: readonly string[]): z.infer<typeof ExplanationSchema> => {
    const answered = readAnswer(content, ExplanationSchema);
    // A location read before keeps the reading it has: one more of it is no mistake, and is not taken. Nor is the same reading given twice
    const d = { ...answered, findings: answered.findings.filter((f, i, all) => !read.includes(f.location) && !all.slice(0, i).some((g) => g.location === f.location && g.verdict === f.verdict)) };
    const named = d.findings.map((f) => f.location);
    const unknown = named.filter((l) => !asked.includes(l));
    const missing = asked.filter((l) => !named.includes(l));
    if (unknown.length > 0 || missing.length > 0 || new Set(named).size !== named.length) {
      throw new RejectedAnswer(`"findings" must read each location whose code is shown exactly once (${asked.join(', ') || 'none'})${unknown.length > 0 ? `; not shown: ${unknown.join(', ')}` : ''}${missing.length > 0 ? `; missing: ${missing.join(', ')}` : ''}`);
    }
    const invented = ungroundedFigures([d.summary, d.priority, d.effort, ...d.findings.map((f) => f.reason), ...d.steps, ...d.caveats].join('\n'), input);
    if (invented.length > 0) throw new RejectedAnswer(`it introduced figures not present in the evidence: ${invented.join(', ')}`);
    return d;
  };

  const explainOne = async (o: Opportunity, code: readonly ShownCode[], given: string): Promise<OpportunityExplanation> => {
    const kept = new Map((o.readings ?? []).filter((f) => code.some((c) => c.at === f.location)).map((f) => [f.location, f]));
    // One place may be shown twice, beside two others: it is one place to read
    const places = [...new Set(code.map((c) => c.at))];
    const asked = places.filter((place) => !kept.has(place));
    const input = kept.size > 0 ? `${given}\n\n${readBefore([...kept.values()])}` : given;
    const { answer, model } = await ask(adapter, {
      system: SYSTEM_PROMPT, user: input, schema: EXPLANATION_JSON_SCHEMA, timeoutMs: options.timeoutMs ?? 120_000,
      judge: (content) => check(content, input, asked, [...kept.keys()]),
      again: 'keeping to the limits, reading each location whose code is shown and was not read before exactly once, and using only figures that appear in the evidence or the code above.',
    }, {
      maxTokens: options.maxTokens,
      onAnswer: (res) => {
        usage.prompt_tokens += res.usage.prompt_tokens;
        usage.completion_tokens += res.usage.completion_tokens;
      },
    });
    answeredBy = model || options.model;
    const read = new Map(withGrounds(o, answer.findings, code).map((f) => [f.location, f]));
    const findings = places.flatMap((place) => kept.get(place) ?? read.get(place) ?? []);
    return { ...answer, findings, model: model || options.model || 'unknown', generated_at: nowISO(), places: placesOf(o, code), input_hash: explanationHash(o, code) };
  };

  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const code = excerptsOf(next.o, options.excerpt);
      const input = inputWithExcerpts(next.o, code);
      try {
        if (explanationStands(next.o, code)) {
          reused++; // the same question was answered already
        } else {
          const explanation = await explainOne(next.o, code, input);
          const { readings: _taken, ...o } = next.o;
          out[next.i] = { ...o, explanation };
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
  summary: said(1500),
  responsibilities: upTo(z.array(z.string().max(500)), 8).default([]),
  risks: upTo(z.array(z.string().max(500)), 5).default([]),
});
export type EntityExplanation = z.infer<typeof EntityExplanationSchema> & { model: string };

export const ENTITY_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'responsibilities', 'risks'],
  properties: {
    summary: { type: 'string', description: '2-4 sentences (under 1200 characters): what it is and what it is for in this system, as far as the context shows' },
    responsibilities: { type: 'array', items: { type: 'string' }, description: 'What it does (at most 8, the most important first), each under 300 characters' },
    risks: { type: 'array', items: { type: 'string' }, description: 'What a change to it should mind, from the context alone (at most 5, the most important first), each under 300 characters; none when the context shows none' },
  },
};

const ENTITY_PROMPT = [
  'You explain one element of a software system (a file, function, endpoint, dependency, model…) from its knowledge-graph context.',
  'Use only the context given. Do not invent numbers, names or behavior that the context does not show; say what is unknown.',
].join('\n');

/** Explain a knowledge-graph entity from its context; validated and grounded like opportunity explanations. */
export async function explainEntity(context: string, adapter: LLMAdapter, options: ExplainOptions = {}): Promise<EntityExplanation> {
  const { answer, model } = await ask(adapter, {
    system: ENTITY_PROMPT, user: context, schema: ENTITY_JSON_SCHEMA, timeoutMs: options.timeoutMs ?? 120_000,
    judge: (content) => {
      const read = readAnswer(content, EntityExplanationSchema);
      const invented = ungroundedFigures([read.summary, ...read.responsibilities, ...read.risks].join('\n'), context);
      if (invented.length > 0) throw new RejectedAnswer(`it introduced figures not present in the context: ${invented.join(', ')}`);
      return read;
    },
    again: 'keeping to the limits, and using only figures that appear in the context.',
  }, { maxTokens: options.maxTokens });
  return { ...answer, model: model || options.model || 'unknown' };
}
