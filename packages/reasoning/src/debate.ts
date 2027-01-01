/**
 * Debate rounds on the verdicts explanations give (does the code at this
 * location do what the rule says?).
 *
 * A round is worth having only when it adds evidence the earlier reading did
 * not have: asking again about the same lines was measured to change nothing
 * (0 of 95 verdicts on two projects, 8 December 2026), and the July debate,
 * whose rounds re-argued the same context and averaged the models' own
 * confidence, moved numbers without changing a conclusion. So every round
 * here shows more of the repository: the first, chosen by rule, the
 * definitions of the names the code uses and the other places that name
 * what the finding is about; the next ones, what the debaters ask to see. A
 * challenger tries to prove the verdict wrong from it, and the holder of the
 * verdict answers.
 *
 * The judge is a rule, not a model:
 * - only grounded arguments count: a citation names a line that was shown
 *   (`path:line`) and quotes words from it, checked mechanically;
 * - a verdict changes when a grounded challenge is conceded, or is answered
 *   only by a defense that cites nothing shown;
 * - two grounded readings that still disagree when nothing new can be shown
 *   leave the verdict "unclear" (disputed), with both arguments kept;
 * - an exchange that fails (an error, an answer rejected twice) leaves the
 *   first reading as it was (unresolved), never counted as agreement.
 *
 * No number, rank or severity is touched: verdicts are readings.
 */

import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Citation, DebateOutcome, DebateRound, FindingDebate, FindingReading, FindingVerdict, Lookup, Opportunity } from '#core';
import { FindingVerdictSchema, appendAll, nowISO, readingsOf, renderExcerpt, turn } from '#core';
import type { LLMAdapter } from './llm/adapter.js';
import { ask, readAnswer, RejectedAnswer, said, upTo } from './ask.js';
import { excerptsOf, explanationStands, inputWithExcerpts, ungroundedFigures, VERDICT_MEANINGS, type ShownCode } from './explain.js';
import { debateMoved, MovedLines, withoutPlaces } from './moved.js';
import { groundOf, MAX_LOOKUP_CHARS, MIN_LOOKUP_CHARS, renderEvidence, ShownLines, type CodeContext, type Evidence, type LookupOrigin } from './context.js';

/** Changes when the prompts or the rules change, so debates held under the old ones are held again. */
const PROMPT_VERSION = 'debate-2';

/** Rounds per verdict, at most: the first (evidence chosen by rule) and two answering what the debaters asked for. */
export const DEFAULT_DEBATE_ROUNDS = 3;

/** Verdicts debated per analysis, at most, in rank order: a budget on what the model is asked. */
export const DEFAULT_MAX_DEBATED = 24;

/** Lookups one side may ask for per round. */
const MAX_LOOKUPS = 3;

const CONCURRENCY = 4;

const CHALLENGE_SYSTEM = [
  'You check readings of findings from a static analysis of a software project against more of its code than the first reader saw.',
  `A rule engine found each location and computed every number given; you change none of them. A first reader saw the code at each location and gave a verdict. ${VERDICT_MEANINGS}`,
  'For each location under review you are given its current verdict and why, and evidence from the repository the first reader did not see: definitions of names the code uses, other places that name what the finding is about, and what was looked up on request. Each piece says what it is; its lines are numbered.',
  'Try to prove each verdict wrong from that evidence. For "confirmed": look for what makes the rule not apply here (what the rule says is missing is done by a wrapper, a caller, a configuration or a framework default the evidence shows; the construct is not what the rule takes it for; what the rule says is at stake cannot happen here). For "likely_false_positive": look for whether the evidence shows the code does what the rule describes after all. For "unclear": say whether the evidence now settles it.',
  'When the evidence does not change a verdict, it stands: "stands": true, with the same verdict. Propose another verdict only for a reason in lines shown, and cite them: "at" is the path and line number exactly as the evidence numbers it (path:line), "quote" is words copied exactly from that line. A citation of a line that was not shown is rejected, and an objection without a valid citation does not count.',
  'A lookup that found nothing says so, and what it searched: what is not there is evidence too, and an argument from it cites the line under review.',
  'When what is shown cannot settle a verdict, ask in "look_for" for up to 3 lookups that would: "definition" of a name, or "mentions" of a text (every place it appears in the repository). They are answered in the next round, if there is one.',
  'Use only what is shown. Do not invent numbers, files or behavior. Return one entry for each location under review, and no other.',
].join('\n');

const DEFENCE_SYSTEM = [
  `You gave verdicts on findings from a static analysis of a software project. ${VERDICT_MEANINGS}`,
  'A reviewer disputes some of them with evidence from the repository, and cites the lines they rely on.',
  'For each disputed location, read the cited lines and the rest of the evidence. If they show your verdict is wrong, concede ("concedes": true). Hold your verdict only when lines shown answer the objection: say how, and cite them ("at" is path:line exactly as the evidence numbers it, "quote" is words copied exactly from that line). A defense that cites no line shown counts as conceding.',
  'A lookup that found nothing says so, and what it searched: what is not there is evidence too, and an argument from it cites the line under review.',
  'When what is shown cannot settle it, ask in "look_for" for up to 3 lookups that would: "definition" of a name, or "mentions" of a text (every place it appears in the repository). They are answered in the next round, if there is one.',
  'Use only what is shown. Do not invent numbers, files or behavior. Return one entry for each disputed location, and no other.',
].join('\n');

const CITE_JSON = {
  type: 'object',
  additionalProperties: false,
  required: ['at', 'quote'],
  properties: {
    at: { type: 'string', description: 'path:line exactly as the evidence numbers it' },
    quote: { type: 'string', description: 'Words copied exactly from that line (under 160 characters)' },
  },
};
const LOOK_JSON = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'term'],
  properties: {
    kind: { type: 'string', enum: ['definition', 'mentions'] },
    term: { type: 'string', description: 'A name, or a short text (under 120 characters)' },
  },
};
export const CHALLENGE_JSON = {
  type: 'object',
  additionalProperties: false,
  required: ['readings'],
  properties: {
    readings: {
      type: 'array',
      description: 'One entry for each location under review, and no other',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['location', 'stands', 'verdict', 'reason', 'cites', 'look_for'],
        properties: {
          location: { type: 'string', description: 'The location exactly as written after "Location"' },
          stands: { type: 'boolean', description: 'true when the current verdict stands against the evidence' },
          verdict: { type: 'string', enum: FindingVerdictSchema.options, description: 'The current verdict when it stands, else the one the evidence shows' },
          reason: { type: 'string', description: 'One or two sentences (under 500 characters): what in the lines shown makes it so' },
          cites: { type: 'array', items: CITE_JSON, description: 'The lines relied on (at most 8); at least one when proposing another verdict' },
          look_for: { type: 'array', items: LOOK_JSON, description: 'Up to 3 lookups that would settle what the lines shown cannot' },
        },
      },
    },
  },
};
export const DEFENCE_JSON = {
  type: 'object',
  additionalProperties: false,
  required: ['answers'],
  properties: {
    answers: {
      type: 'array',
      description: 'One entry for each disputed location, and no other',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['location', 'concedes', 'reason', 'cites', 'look_for'],
        properties: {
          location: { type: 'string', description: 'The location exactly as written after "Location"' },
          concedes: { type: 'boolean', description: 'true when the cited lines show your verdict is wrong' },
          reason: { type: 'string', description: 'One or two sentences (under 500 characters)' },
          cites: { type: 'array', items: CITE_JSON, description: 'The lines that answer the objection (at most 8); at least one when holding' },
          look_for: { type: 'array', items: LOOK_JSON, description: 'Up to 3 lookups that would settle what the lines shown cannot' },
        },
      },
    },
  },
};

const CiteSchema = z.object({ at: z.string().max(400), quote: z.string().max(400) });
const LookSchema = z.object({ kind: z.enum(['definition', 'mentions']), term: z.string().max(400) });
const ChallengeAnswerSchema = z.object({
  readings: z.array(z.object({
    location: z.string(),
    stands: z.boolean(),
    verdict: FindingVerdictSchema,
    reason: said(800),
    cites: upTo(z.array(CiteSchema), 8),
    look_for: upTo(z.array(LookSchema), 8),
  })),
});
const DefenceAnswerSchema = z.object({
  answers: z.array(z.object({
    location: z.string(),
    concedes: z.boolean(),
    reason: said(800),
    cites: upTo(z.array(CiteSchema), 8),
    look_for: upTo(z.array(LookSchema), 8),
  })),
});

const VERDICT_WORDS: Record<FindingVerdict, string> = {
  confirmed: 'confirmed',
  likely_false_positive: 'a likely false positive',
  unclear: 'unclear',
};

/**
 * Which verdicts are worth more evidence, by default: a dismissal (a wrong
 * one hides a real problem), an "unclear" (the first reading could not tell),
 * and a confirmation of a critical or high finding (a wrong one sends people
 * to the costliest work for nothing).
 */
export function debatable(o: Opportunity, reading: FindingReading): boolean {
  const verdict = reading.debate?.first.verdict ?? reading.verdict;
  return verdict !== 'confirmed' || o.severity === 'critical' || o.severity === 'high';
}

/** Collapse spaces and drop the quotation marks and ellipses a model wraps a quote in. */
function normalized(s: string): string {
  return s.replace(/\s+/g, ' ').trim().replace(/^(?:["'`“”‘’]|\.\.\.|…)+|(?:["'`“”‘’]|\.\.\.|…)+$/g, '').trim();
}

/** Why a citation does not hold, or null: it names a line that was shown and quotes words from it. */
export function citationProblem(c: Citation, shown: ShownLines): string | null {
  const m = /^(.+?):(\d+)(?:[-–](\d+))?$/.exec(c.at.trim());
  if (!m) return `"${c.at}" is not path:line`;
  const file = m[1]!;
  const from = Number(m[2]);
  const to = Math.min(m[3] ? Number(m[3]) : from, from + 20);
  const quote = normalized(c.quote);
  if (quote.replace(/\s/g, '').length < 3) return `the quote for ${c.at} is too short to check`;
  let anyShown = false;
  for (let n = from; n <= to; n++) {
    const text = shown.text(file, n);
    if (text === undefined) continue;
    anyShown = true;
    if (normalized(text).includes(quote)) return null;
  }
  return anyShown ? `the words quoted for ${c.at} are not on that line` : `${c.at} is not a line that was shown`;
}

/** Answer lookups in order, each leaving out what was shown before it (in this round too). */
function gather(context: CodeContext, from: LookupOrigin, lookups: readonly Lookup[], shown: ShownLines): Evidence[] {
  const out: Evidence[] = [];
  for (const lookup of lookups) {
    for (const e of context.answer(lookup, from, shown)) {
      shown.add(e.file, e.excerpt);
      out.push(e);
    }
  }
  return out;
}

const lookupKey = (l: Lookup): string => `${l.kind}:${l.term.trim()}`;

/** The lookups a debater asked for that can be answered: a name or text of a sensible length, each once. */
function usableLookups(asked: ReadonlyArray<{ kind: Lookup['kind']; term: string }>): Lookup[] {
  const seen = new Set<string>();
  const out: Lookup[] = [];
  for (const a of asked) {
    const term = a.term.trim().slice(0, MAX_LOOKUP_CHARS);
    const l: Lookup = { kind: a.kind, term };
    if (term.length < MIN_LOOKUP_CHARS || seen.has(lookupKey(l))) continue;
    seen.add(lookupKey(l));
    out.push(l);
    if (out.length === MAX_LOOKUPS) break;
  }
  return out;
}

/** The location a reading names, as file and lines, from the code that was shown for it. */
function parseLocation(location: string, code: readonly ShownCode[]): ShownCode | undefined {
  return code.find((c) => c.at === location);
}

/** The lines every reader of an opportunity was shown: the code at each of its excerpted locations. */
function initialShown(context: CodeContext, code: readonly ShownCode[]): ShownLines {
  const shown = new ShownLines();
  for (const c of code) {
    const e = context.construct(c.file, c.line, c.endLine);
    if (e) shown.add(e.file, e.excerpt);
  }
  return shown;
}

/** The fingerprint of a debate: the reading it debated, by what that rests on, and what the debate does, every piece of evidence in order ({@link groundOf}). */
function debateHash(readingRestsOn: string, reading: { location: string; verdict: FindingVerdict; reason: string }, parts: readonly string[]): string {
  return createHash('sha256')
    .update([PROMPT_VERSION, CHALLENGE_SYSTEM, DEFENCE_SYSTEM, readingRestsOn, reading.location, reading.verdict, reading.reason, ...parts].join('\n\u0000\n'))
    .digest('hex');
}

/** The code an opportunity's explanation was given, read through the context (the same lines as its excerpts). */
function shownCode(o: Opportunity, context: CodeContext): ShownCode[] {
  return excerptsOf(o, (file, line, endLine) => {
    const c = context.construct(file, line, endLine);
    return c ? renderExcerpt(c.excerpt) : null;
  });
}

/** What a debate is fingerprinted on of the reading it debated: where it is and why, not at which lines. */
const debated = (location: string, first: { verdict: FindingVerdict; reason: string }) => ({ location: withoutPlaces(location), verdict: first.verdict, reason: withoutPlaces(first.reason) });

/**
 * A reading whose debate still describes the repository, or null: the reading
 * it debated is the one its explanation gave, and asking the recorded lookups
 * again shows what the debate rests on. It names its lines where they are now.
 *
 * @param since - The lines its explanation was shown, and where they stand now.
 */
function standingReading(o: Opportunity, reading: FindingReading, context: CodeContext, code: readonly ShownCode[], since?: MovedLines): FindingReading | null {
  const debate = reading.debate;
  const written = o.explanation?.input_hash;
  const ground = reading.rests_on ?? written;
  if (!debate || ground === undefined) return null;
  const at = parseLocation(reading.location, code);
  if (!at) return null;
  const shown = initialShown(context, code);
  const parts: string[] = [];
  const whole: string[] = [];
  const labels: string[][] = [];
  const moved = new MovedLines(since);
  for (const [i, round] of debate.rounds.entries()) {
    const lookups = i === 0 ? context.firstLookups(at.file, at.line, at.endLine) : round.lookups;
    if (JSON.stringify(lookups) !== JSON.stringify(round.lookups)) return null;
    const found = gather(context, { file: at.file, line: at.line }, lookups, shown);
    const asked = JSON.stringify(lookups);
    appendAll(parts, [asked, ...found.map(groundOf)]);
    appendAll(whole, [asked, ...found.map(renderEvidence)]);
    labels.push(found.map((e) => e.label));
    for (const [k, e] of found.entries()) if (e.line !== undefined) moved.add(e.file, e.line - lineUnder(round.evidence[k] ?? '', e), e.line, e.excerpt.lines.map((l) => l.n));
  }
  const input_hash = debateHash(ground, debated(reading.location, debate.first), parts);
  // Held before 2027-01-02, a debate was fingerprinted on its whole explanation, and before that on every word it was shown, the count of files
  // searched too: it is given the one it has now
  const before = (): boolean => written !== undefined
    && [debateHash(written, debated(reading.location, debate.first), parts), debateHash(written, { location: reading.location, ...debate.first }, whole)].includes(debate.input_hash);
  if (input_hash !== debate.input_hash && !before()) return null;
  return debateMoved(reading, { ...debate, input_hash }, moved, labels);
}

/** The line a piece of evidence was at under the label it had: the same label, but for that line (NaN when it is another). */
function lineUnder(label: string, now: Evidence): number {
  const before = now.label.slice(0, now.label.indexOf(`${now.file}:${now.line}`) + now.file.length + 1);
  return label.startsWith(before) ? Number.parseInt(label.slice(before.length), 10) : Number.NaN;
}

/** A reading as its first reader gave it, without its debate. */
function firstReading(reading: FindingReading, since?: MovedLines): FindingReading {
  if (!reading.debate) return reading;
  const { debate, ...rest } = reading;
  return { ...rest, verdict: debate.first.verdict, reason: since?.in(debate.first.reason, withoutPlaces(reading.location)) ?? debate.first.reason };
}

/**
 * Drop debates that no longer describe the repository (the code they cited,
 * or what a lookup finds, changed), restoring the first reading; keep the
 * others. Explanations whose input changed are dropped before this, by
 * `withoutStaleExplanations`.
 */
export async function withoutStaleDebates(opportunities: Opportunity[], context: CodeContext, explainedOn: ReadonlyMap<string, MovedLines> = new Map()): Promise<{ opportunities: Opportunity[]; dropped: number }> {
  let dropped = 0;
  const out: Opportunity[] = [];
  for (const o of opportunities) {
    const { explanation } = o;
    if (!readingsOf(o).some((f) => f.debate)) {
      out.push(o);
      continue;
    }
    const code = shownCode(o, context);
    const findings: FindingReading[] = [];
    for (const f of readingsOf(o)) {
      if (f.debate) await turn(); // each looks through the repository: a server answers its requests between two
      const since = explainedOn.get(o.id);
      const kept = f.debate ? standingReading(o, f, context, code, since) : f;
      if (!kept) dropped++;
      findings.push(kept ?? firstReading(f, since));
    }
    out.push(explanation ? { ...o, explanation: { ...explanation, findings } } : { ...o, readings: findings });
  }
  return { opportunities: out, dropped };
}

export interface DebateOptions {
  /** The repository the debaters may look into. */
  context: CodeContext;
  /** Which opportunities' verdicts may be debated (default: every one with an explanation), in the order given. */
  select?: (o: Opportunity) => boolean;
  /** Which verdicts are worth it (default: {@link debatable}). */
  debatable?: (o: Opportunity, reading: FindingReading) => boolean;
  /** Verdicts debated by the model per call, at most (default {@link DEFAULT_MAX_DEBATED}); kept debates do not count. */
  maxDebated?: number;
  /** Rounds per verdict, at most (default {@link DEFAULT_DEBATE_ROUNDS}). */
  rounds?: number;
  maxTokens?: number;
  timeoutMs?: number;
  model?: string;
  /** Called when the debate starts (0 done) and after each opportunity's verdicts are debated or failed. */
  onProgress?: (done: number, total: number) => void;
}

export interface DebateResult {
  opportunities: Opportunity[];
  /** Verdicts debated by the model in this call. */
  debated: number;
  /** Debates kept from an earlier call: the same reading and the same evidence. */
  reused: number;
  /** How the verdicts debated in this call ended. */
  outcomes: Record<DebateOutcome, number>;
  /** Verdicts with nothing in the repository to add to what their first reader saw: not debated. */
  nothing_to_add: number;
  failed: Array<{ opportunityId: string; error: string }>;
  usage: { prompt_tokens: number; completion_tokens: number };
  model?: string;
}

/** One verdict under debate. */
interface Live {
  index: number;
  at: ShownCode;
  first: { verdict: FindingVerdict; reason: string };
  current: { verdict: FindingVerdict; reason: string };
  shown: ShownLines;
  evidence: Array<{ piece: Evidence; round: number }>;
  rounds: DebateRound[];
  asked: Set<string>;
  next: Lookup[];
  state: 'open' | 'contested' | 'upheld' | 'changed' | 'disputed' | 'failed' | 'idle';
  error?: string;
  parts: string[];
}

type Challenge = z.infer<typeof ChallengeAnswerSchema>['readings'][number] & { ungrounded?: boolean };
type Defense = z.infer<typeof DefenceAnswerSchema>['answers'][number] & { ungrounded?: boolean };

/** One entry for each location under review, and no other. */
function eachOnce<T extends { location: string }>(entries: readonly T[], expected: readonly string[]): Map<string, T> {
  const named = entries.map((e) => e.location);
  const unknown = named.filter((l) => !expected.includes(l));
  const missing = expected.filter((l) => !named.includes(l));
  if (unknown.length > 0 || missing.length > 0 || new Set(named).size !== named.length) {
    throw new RejectedAnswer(`it must answer each location under review exactly once (${expected.join(', ')})${unknown.length > 0 ? `; not under review: ${unknown.join(', ')}` : ''}${missing.length > 0 ? `; missing: ${missing.join(', ')}` : ''}`);
  }
  return new Map(entries.map((e) => [e.location, e]));
}

/** The cited lines that hold, and why the others do not. */
function citations(cites: readonly Citation[], seen: ShownLines): { valid: Citation[]; problems: string[] } {
  const checked = cites.map((c) => ({ c, problem: citationProblem(c, seen) }));
  return { valid: checked.filter((x) => x.problem === null).map((x) => x.c), problems: checked.flatMap((x) => (x.problem ? [x.problem] : [])) };
}

/** Rejects reasons with a figure the evidence does not hold; on the final answer, the exchange fails. */
function checkFigures(reasons: readonly string[], input: string, final: boolean, problems: string[], side: string): void {
  const invented = ungroundedFigures(reasons.join('\n'), input);
  if (invented.length === 0) return;
  if (final) throw new Error(`the ${side} introduced figures not present in the evidence: ${invented.join(', ')}`);
  problems.push(`figures not present in the evidence: ${invented.join(', ')}`);
}

/**
 * The challenge as the rule reads it: a proposal of another verdict counts
 * only with a citation of a line shown; on the final answer, one without
 * stands as the verdict it tried to change (ungrounded).
 */
function judgeChallenges(content: string, lives: readonly Live[], seen: ShownLines, input: string, final: boolean): Map<string, Challenge> {
  const answer = eachOnce(readAnswer(content, ChallengeAnswerSchema).readings, lives.map((l) => l.at.at));
  const problems: string[] = [];
  const settled = new Map<string, Challenge>();
  for (const l of lives) {
    const a = answer.get(l.at.at)!;
    const proposes = !a.stands && a.verdict !== l.current.verdict;
    const { valid, problems: bad } = citations(a.cites, seen);
    if (proposes && (valid.length === 0 || bad.length > 0) && !final) {
      problems.push(`${l.at.at}: ${bad.length > 0 ? bad.join('; ') : 'another verdict needs a citation of a line shown'}`);
    }
    settled.set(l.at.at, !proposes || valid.length > 0
      ? { ...a, stands: !proposes, verdict: proposes ? a.verdict : l.current.verdict, cites: valid }
      : { ...a, stands: true, verdict: l.current.verdict, cites: [], ungrounded: true });
  }
  checkFigures([...settled.values()].map((a) => a.reason), input, final, problems, 'challenge');
  if (problems.length > 0) throw new RejectedAnswer(problems.join('; '));
  return settled;
}

/**
 * The defense as the rule reads it: holding counts only with a citation of a
 * line shown; on the final answer, holding without one is conceding.
 */
function judgeDefences(content: string, lives: readonly Live[], seen: ShownLines, input: string, final: boolean): Map<string, Defense> {
  const answer = eachOnce(readAnswer(content, DefenceAnswerSchema).answers, lives.map((l) => l.at.at));
  const problems: string[] = [];
  const settled = new Map<string, Defense>();
  for (const l of lives) {
    const a = answer.get(l.at.at)!;
    const { valid, problems: bad } = citations(a.cites, seen);
    if (!a.concedes && (valid.length === 0 || bad.length > 0) && !final) {
      problems.push(`${l.at.at}: ${bad.length > 0 ? bad.join('; ') : 'holding needs a citation of a line shown'}`);
    }
    settled.set(l.at.at, a.concedes || valid.length > 0 ? { ...a, cites: valid } : { ...a, concedes: true, cites: [], ungrounded: true });
  }
  checkFigures([...settled.values()].map((a) => a.reason), input, final, problems, 'defense');
  if (problems.length > 0) throw new RejectedAnswer(problems.join('; '));
  return settled;
}

/** What each side said in earlier rounds, for the next one. */
function history(l: Live): string[] {
  const cited = (c: readonly Citation[]) => (c.length > 0 ? ` (cites ${c.map((x) => x.at).join(', ')})` : '');
  return l.rounds.flatMap((r, n) => [
    ...(r.challenge && !r.challenge.stands ? [`Round ${n + 1}: the challenger said it is ${r.challenge.verdict}: ${r.challenge.reason}${cited(r.challenge.cites)}`] : []),
    ...(r.defense ? [`Round ${n + 1}: the holder ${r.defense.concedes ? 'conceded' : 'held'}: ${r.defense.reason}${cited(r.defense.cites)}`] : []),
  ]);
}

/** The evidence shown for a verdict so far, this round's marked. */
function evidenceText(l: Live, round: number): string {
  return l.evidence.map((e) => `${e.round === round ? '[new this round] ' : ''}${renderEvidence(e.piece)}`).join('\n\n');
}

function challengeInput(base: string, lives: readonly Live[], round: number): string {
  return [
    base,
    'Under review:',
    ...lives.map((l) => [
      `Location ${l.at.at}: current verdict ${l.current.verdict}. ${l.current.reason}`,
      ...history(l),
      `Evidence the first reader did not see:\n${evidenceText(l, round)}`,
    ].join('\n')),
  ].join('\n\n');
}

function defenceInput(base: string, lives: readonly Live[], challenges: ReadonlyMap<string, Challenge>, round: number): string {
  return [
    base,
    'Disputed:',
    ...lives.map((l) => {
      const c = challenges.get(l.at.at)!;
      return [
        `Location ${l.at.at}: your verdict ${l.current.verdict}. ${l.current.reason}`,
        ...history(l).slice(0, -1), // this round's challenge is said next
        `The reviewer says it is ${c.verdict}: ${c.reason}`,
        `Cited: ${c.cites.map((x) => `${x.at} "${x.quote}"`).join('; ')}`,
        `Evidence from the repository:\n${evidenceText(l, round)}`,
      ].join('\n');
    }),
  ].join('\n\n');
}

/**
 * This round's evidence for a verdict: the first round's lookups by rule,
 * later ones what the debaters asked for. False when there is nothing new to
 * argue from (asking again about the same lines changes nothing), which ends
 * the debate: idle before any round, else upheld, or disputed when contested.
 */
function addEvidence(context: CodeContext, l: Live, round: number, seen: ShownLines): boolean {
  const lookups = round === 0 ? context.firstLookups(l.at.file, l.at.line, l.at.endLine) : l.next.filter((k) => !l.asked.has(lookupKey(k)));
  l.next = [];
  const found = gather(context, { file: l.at.file, line: l.at.line }, lookups, l.shown);
  for (const k of lookups) l.asked.add(lookupKey(k));
  if (found.length === 0) {
    l.state = round === 0 ? 'idle' : l.state === 'contested' ? 'disputed' : 'upheld';
    return false;
  }
  for (const e of found) seen.add(e.file, e.excerpt);
  appendAll(l.evidence, found.map((piece) => ({ piece, round })));
  l.rounds.push({ lookups, evidence: found.map((e) => e.label) });
  l.parts.push(JSON.stringify(lookups));
  appendAll(l.parts, found.map(groundOf));
  return true;
}

/** Record the challenges; the verdicts they dispute go to their holder. An "unclear" that stands stays open while the challenger asks for more. */
function applyChallenges(lives: readonly Live[], challenges: ReadonlyMap<string, Challenge>): Live[] {
  const disputed: Live[] = [];
  for (const l of lives) {
    const c = challenges.get(l.at.at)!;
    l.rounds[l.rounds.length - 1]!.challenge = { stands: c.stands, verdict: c.verdict, reason: c.reason, cites: c.cites, ...(c.ungrounded ? { ungrounded: true } : {}) };
    if (!c.stands) {
      disputed.push(l);
      continue;
    }
    const more = usableLookups(c.look_for);
    l.state = l.current.verdict === 'unclear' && more.length > 0 ? 'open' : 'upheld';
    l.next = l.state === 'open' ? more : [];
  }
  return disputed;
}

/** Record the answers: a concession changes the verdict; a grounded defense leaves it contested, with both sides' lookups for the next round. */
function applyDefences(lives: readonly Live[], challenges: ReadonlyMap<string, Challenge>, defences: ReadonlyMap<string, Defense>): void {
  for (const l of lives) {
    const c = challenges.get(l.at.at)!;
    const d = defences.get(l.at.at)!;
    l.rounds[l.rounds.length - 1]!.defense = { concedes: d.concedes, reason: d.reason, cites: d.cites, ...(d.ungrounded ? { ungrounded: true } : {}) };
    if (d.concedes) {
      l.current = { verdict: c.verdict, reason: c.reason };
      l.state = 'changed';
    } else {
      l.state = 'contested';
      l.next = usableLookups([...c.look_for, ...d.look_for]);
    }
  }
}

/** How a debate ended, by rule, as the reading it leaves. */
function ending(l: Live, readingRestsOn: string, model: string): FindingReading & { debate: FindingDebate } {
  const state = l.state === 'open' ? 'upheld' : l.state === 'contested' ? 'disputed' : l.state;
  const outcome: DebateOutcome = state === 'failed' ? 'unresolved' : state === 'idle' ? 'upheld' : state;
  const challenger = [...l.rounds].reverse().find((r) => r.challenge && !r.challenge.stands)?.challenge?.verdict ?? 'unclear';
  const rounds = l.rounds.length === 1 ? 'one round' : `${l.rounds.length} rounds`;
  const final = outcome === 'changed'
    ? l.current
    : outcome === 'disputed'
      ? { verdict: 'unclear' as const, reason: `Disputed after ${rounds}: one reading of the evidence finds it ${VERDICT_WORDS[l.current.verdict]}, the other ${VERDICT_WORDS[challenger]}.` }
      : l.first;
  return {
    location: l.at.at,
    ...final,
    debate: {
      outcome,
      first: l.first,
      rounds: l.rounds,
      ...(l.error ? { error: l.error } : {}),
      model,
      generated_at: nowISO(),
      input_hash: debateHash(readingRestsOn, debated(l.at.at, l.first), l.parts),
    },
  };
}

/**
 * Debate the selected verdicts of explained opportunities, a few
 * opportunities at a time; every round of one opportunity covers its
 * verdicts still under debate. Never alters anything but the readings.
 */
export async function debateVerdicts(opportunities: Opportunity[], adapter: LLMAdapter, options: DebateOptions): Promise<DebateResult> {
  const { context } = options;
  const rounds = Math.max(1, options.rounds ?? DEFAULT_DEBATE_ROUNDS);
  const isDebatable = options.debatable ?? debatable;
  const usage = { prompt_tokens: 0, completion_tokens: 0 };
  const outcomes: Record<DebateOutcome, number> = { upheld: 0, changed: 0, disputed: 0, unresolved: 0 };
  const failed: DebateResult['failed'] = [];
  const out = [...opportunities];
  let debated = 0;
  let reused = 0;
  let nothing = 0;
  let answeredBy: string | undefined;

  // What to debate, decided before any model call: the budget goes to the first verdicts in rank order
  let budget = options.maxDebated ?? DEFAULT_MAX_DEBATED;
  const queue: Array<{ i: number; o: Opportunity; code: ShownCode[]; picks: number[] }> = [];
  for (const [i, o] of opportunities.entries()) {
    if (!o.explanation || (options.select && !options.select(o))) continue;
    const code = shownCode(o, context);
    // An explanation written for other code is not debated: the explanation step drops it
    if (!explanationStands(o, code)) continue;
    const findings = o.explanation.findings.map((f) => {
      if (!f.debate) return f;
      // An unresolved debate is held again; a finished one is kept while what it rests on is unchanged
      const kept = f.debate.outcome === 'unresolved' ? null : standingReading(o, f, context, code);
      if (kept) reused++;
      return kept ?? firstReading(f);
    });
    const picks: number[] = [];
    for (const [k, f] of findings.entries()) {
      if (f.debate || budget === 0 || !parseLocation(f.location, code) || !isDebatable(o, f)) continue;
      picks.push(k);
      budget--;
    }
    out[i] = { ...o, explanation: { ...o.explanation, findings } };
    if (picks.length > 0) queue.push({ i, o: out[i]!, code, picks });
  }
  const total = queue.length;
  let done = 0;
  if (total > 0) options.onProgress?.(0, total);

  /** One exchange: the answer judged by `judge`; rejected once, it is asked again, told why, and the second is final. */
  const exchange = async <T>(system: string, user: string, schema: Record<string, unknown>, judge: (content: string, final: boolean) => T): Promise<T> => {
    const { answer } = await ask(adapter, {
      system, user, schema, judge, timeoutMs: options.timeoutMs ?? 180_000,
      again: 'one entry for each location, citing only lines shown (path:line as numbered, words copied exactly from that line).',
    }, {
      maxTokens: options.maxTokens,
      onAnswer: (res) => {
        usage.prompt_tokens += res.usage.prompt_tokens;
        usage.completion_tokens += res.usage.completion_tokens;
        answeredBy = res.model || options.model || answeredBy;
      },
    });
    return answer;
  };

  /** Mark verdicts whose exchange failed: they end unresolved, with the first reading. */
  const fail = (lives: readonly Live[], err: unknown) => {
    for (const l of lives) {
      l.state = 'failed';
      l.error = err instanceof Error ? err.message : String(err);
    }
  };

  const debateOne = async (item: (typeof queue)[number]): Promise<void> => {
    const { o, code } = item;
    const explanation = o.explanation!;
    const base = inputWithExcerpts(o, code);
    // Every line shown in this opportunity's exchanges: a citation may name any of them
    const seen = initialShown(context, code);
    const lives: Live[] = item.picks.map((k) => {
      const f = explanation.findings[k]!;
      return {
        index: k, at: parseLocation(f.location, code)!, first: { verdict: f.verdict, reason: f.reason }, current: { verdict: f.verdict, reason: f.reason },
        shown: initialShown(context, code), evidence: [], rounds: [], asked: new Set(), next: [], state: 'open', parts: [],
      };
    });

    for (let round = 0; round < rounds; round++) {
      const withNew = lives.filter((l) => (l.state === 'open' || l.state === 'contested') && addEvidence(context, l, round, seen));
      if (withNew.length === 0) break;
      const asked = challengeInput(base, withNew, round);
      let challenges: Map<string, Challenge>;
      try {
        challenges = await exchange(CHALLENGE_SYSTEM, asked, CHALLENGE_JSON, (content, final) => judgeChallenges(content, withNew, seen, asked, final));
      } catch (err) {
        fail(withNew, err);
        break;
      }
      const disputed = applyChallenges(withNew, challenges);
      if (disputed.length === 0) continue;
      const answered = defenceInput(base, disputed, challenges, round);
      try {
        applyDefences(disputed, challenges, await exchange(DEFENCE_SYSTEM, answered, DEFENCE_JSON, (content, final) => judgeDefences(content, disputed, seen, answered, final)));
      } catch (err) {
        fail(disputed, err);
      }
    }

    const findings = [...explanation.findings];
    for (const l of lives) {
      if (l.state === 'idle') {
        nothing++;
        continue;
      }
      const reading = ending(l, findings[l.index]!.rests_on ?? explanation.input_hash, answeredBy ?? options.model ?? 'unknown');
      findings[l.index] = { ...findings[l.index]!, verdict: reading.verdict, reason: reading.reason, debate: reading.debate };
      outcomes[reading.debate.outcome]++;
      debated++;
    }
    out[item.i] = { ...o, explanation: { ...explanation, findings } };
    const error = lives.find((l) => l.error)?.error;
    if (error) failed.push({ opportunityId: o.id, error });
  };

  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        await debateOne(next);
      } catch (err) {
        failed.push({ opportunityId: next.o.id, error: err instanceof Error ? err.message : String(err) });
      }
      done++;
      options.onProgress?.(done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  return { opportunities: out, debated, reused, outcomes, nothing_to_add: nothing, failed, usage, ...(answeredBy ? { model: answeredBy } : {}) };
}
