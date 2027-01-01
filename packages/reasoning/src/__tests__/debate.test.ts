/**
 * Debate rounds on verdicts, on a real repository analyzed by the real fact
 * extractor; only the model is scripted (the network boundary). Each rule of
 * the judge is exercised: a grounded challenge conceded changes the verdict,
 * an ungrounded one does not count, a grounded defense keeps it disputed, an
 * ungrounded defense counts as conceding, a failed exchange leaves the first
 * reading, a lookup asked for is answered in the next round, and a debate is
 * kept while its evidence is unchanged.
 */

import { createHash } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Opportunity, ProjectFacts } from '#core';
import { extractFacts } from '#engine';
import type { LLMAdapter, LLMMessage, LLMResponse } from '../llm/adapter.js';
import { codeContext, type CodeContext } from '../context.js';
import { citationProblem, debatable, debateVerdicts, withoutStaleDebates } from '../debate.js';
import { explainOpportunities, explanationInput, explanationInputHash, VERDICT_MEANINGS, withoutStaleExplanations } from '../explain.js';
import { Checkout, sourceExcerpt } from '#engine';
import { filesTheStepReads, reasonOverAnalysis } from '../step.js';
import { renderEvidence, ShownLines } from '../context.js';

let repo = '';
let facts: ProjectFacts;
let context: CodeContext;
let checkout: Checkout;

const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'shop', version: '1.0.0', dependencies: { 'csv-kit': '^1.0.0', 'left-pad': '^1.3.0' } }, null, 2),
  'package-lock.json': JSON.stringify({
    name: 'shop', lockfileVersion: 3,
    packages: { 'node_modules/loaders': { version: '2.0.0', peerDependencies: { 'csv-kit': '^1.0.0' } }, 'node_modules/csv-kit': { version: '1.0.0' } },
  }, null, 2),
  'src/csv.ts': "import { CsvLoader } from 'loaders/csv';\nexport const load = (text: string) => new CsvLoader(text).load();\n",
  'src/db.ts': 'export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {\n  return fn();\n}\n',
  'src/save.ts': [
    "import { withTransaction } from './db';",
    'export async function saveAll(items: string[]) {',
    '  for (const i of items) {',
    '    await withTransaction(async () => i);',
    '  }',
    '}',
  ].join('\n'),
};

/** The line of package.json that declares a dependency. */
const lineOf = (dep: string, file = 'package.json') => FILES[file]!.split('\n').findIndex((l) => l.includes(`"${dep}"`)) + 1;
/** Where the lockfile names csv-kit as the loader's peer. */
const PEER = () => `package-lock.json:${lineOf('csv-kit', 'package-lock.json')}`;

beforeAll(async () => {
  repo = await mkdtemp(join(tmpdir(), 'debate-'));
  for (const [path, text] of Object.entries(FILES)) {
    await mkdir(join(repo, path, '..'), { recursive: true });
    await writeFile(join(repo, path), text);
  }
  facts = await extractFacts(repo);
  checkout = await loaded();
  context = codeContext(checkout, facts);
});

afterAll(() => rm(repo, { recursive: true, force: true }));

/** The repository's files, read as the reasoning step reads them before it holds or checks a debate. */
async function loaded(): Promise<Checkout> {
  const c = new Checkout(repo);
  await c.load(filesTheStepReads({ opportunities: [], facts }, true));
  return c;
}

const excerpt = (file: string, line: number, endLine?: number) => sourceExcerpt(checkout, file, line, endLine);

/** An opportunity whose explanation read the given locations, as the explanation step would leave it. */
function explained(id: string, severity: Opportunity['severity'], readings: Array<{ file: string; line: number; verdict: 'confirmed' | 'likely_false_positive' | 'unclear'; reason: string }>): Opportunity {
  const o: Opportunity = {
    id, title: `Finding ${id}`, type: 'risk', category: 'maintainability', severity,
    problem: 'A rule found it.', evidence: [], recommendation: 'Fix it.',
    expected_impact: { summary: 'It matters.', metrics: [], affected_services: [] }, confidence: 0.8,
    effort: { t_shirt: 's', estimated_hours: 2, skills_required: [], dependencies: [] },
    risk: { level: 'low', description: '', mitigations: [] }, validation: { steps: [], success_criteria: [] },
    rollback: { strategy: 'manual', steps: [] }, reasoning: { proposer: 'rule:test.rule' },
    locations: readings.map((r) => ({ file: r.file, start_line: r.line })), related: [], status: 'proposed',
    created_at: '2026-12-08T00:00:00.000Z', updated_at: '2026-12-08T00:00:00.000Z',
  };
  return {
    ...o,
    explanation: {
      summary: 'What is wrong here, for this project.', priority: 'As ranked.', effort: 'As estimated.', steps: ['Fix it.'], caveats: [],
      findings: readings.map((r) => ({ location: `${r.file}:${r.line}`, verdict: r.verdict, reason: r.reason })),
      model: 'first-reader', generated_at: '2026-12-08T00:00:00.000Z', input_hash: explanationInputHash(explanationInput(o, excerpt)),
    },
  };
}

type Turn = { system: string; user: string };

/** A model that answers from a script: each answer is a function of the request (the network boundary). */
function scripted(answer: (t: Turn, n: number) => unknown): LLMAdapter & { turns: Turn[] } {
  const turns: Turn[] = [];
  return {
    turns,
    async chat(messages: LLMMessage[]): Promise<LLMResponse> {
      const turn = { system: messages[0]!.content, user: messages.slice(1).map((m) => m.content).join('\n\n') };
      turns.push(turn);
      const a = answer(turn, turns.length);
      if (a instanceof Error) throw a;
      return { content: JSON.stringify(a), model: 'debater', finish_reason: 'end_turn', usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } };
    },
    async chatJSON<T>(): Promise<T> {
      throw new Error('the debate uses chat with a JSON schema');
    },
    getModel: () => 'debater',
    getProvider: () => 'test',
  } as LLMAdapter & { turns: Turn[] };
}

const isChallenge = (t: Turn) => t.system.startsWith('You check readings');
const location = (dep: string) => `package.json:${lineOf(dep)}`;

describe('a debate on a verdict', () => {
  it('changes it when a grounded challenge is conceded, and keeps the first reading beside it', async () => {
    const o = explained('a', 'low', [{ file: 'package.json', line: lineOf('csv-kit'), verdict: 'unclear', reason: 'A loader may need it.' }]);
    const model = scripted((t) => (isChallenge(t)
      ? { readings: [{ location: location('csv-kit'), stands: false, verdict: 'likely_false_positive', reason: 'The loaders package declares it as a peer.', cites: [{ at: PEER(), quote: '"csv-kit": "^1.0.0"' }], look_for: [] }] }
      : { answers: [{ location: location('csv-kit'), concedes: true, reason: 'The import settles it.', cites: [], look_for: [] }] }));
    const r = await debateVerdicts([o], model, { context });
    const f = r.opportunities[0]!.explanation!.findings[0]!;
    expect(f.verdict).toBe('likely_false_positive');
    expect(f.reason).toBe('The loaders package declares it as a peer.');
    expect(f.debate).toMatchObject({ outcome: 'changed', first: { verdict: 'unclear', reason: 'A loader may need it.' }, model: 'debater' });
    expect(f.debate!.rounds).toHaveLength(1);
    expect(f.debate!.rounds[0]!.lookups).toEqual([{ kind: 'mentions', term: 'csv-kit' }]);
    // The first round showed what the first reader had not seen: where the package is named
    expect(model.turns[0]!.user).toContain(`"csv-kit" at ${PEER()} (under packages › node_modules/loaders › peerDependencies)`);
    expect(r).toMatchObject({ debated: 1, outcomes: { changed: 1, upheld: 0, disputed: 0, unresolved: 0 }, usage: { prompt_tokens: 200, completion_tokens: 40 } });
    // Nothing but the readings changes: no number, rank or other field
    const { explanation: before, ...rest } = o;
    const { explanation: after, ...restAfter } = r.opportunities[0]!;
    expect(restAfter).toEqual(rest);
    expect({ ...after!, findings: [] }).toEqual({ ...before!, findings: [] });
  });

  it('gives the first reader and both debaters one definition of a verdict: against what the rule says is at stake', async () => {
    const o = explained('a', 'low', [{ file: 'package.json', line: lineOf('csv-kit'), verdict: 'unclear', reason: 'A loader may need it.' }]);
    const debaters = scripted((t) => (isChallenge(t)
      ? { readings: [{ location: location('csv-kit'), stands: false, verdict: 'likely_false_positive', reason: 'The loaders package declares it as a peer.', cites: [{ at: PEER(), quote: '"csv-kit": "^1.0.0"' }], look_for: [] }] }
      : { answers: [{ location: location('csv-kit'), concedes: true, reason: 'The import settles it.', cites: [], look_for: [] }] }));
    await debateVerdicts([o], debaters, { context });
    const reader = scripted(() => ({ ...o.explanation, findings: o.explanation!.findings.map(({ location: at, verdict, reason }) => ({ location: at, verdict, reason })) }));
    await explainOpportunities([{ ...o, explanation: undefined }], reader, { excerpt });
    const systems = [reader.turns[0]!.system, ...debaters.turns.map((t) => t.system)];
    expect(systems).toHaveLength(3); // the first reader, the challenger, the holder
    for (const system of systems) expect(system).toContain(VERDICT_MEANINGS);
    // A finding whose pattern matches where nothing is at stake is a false alarm; a small real problem is not
    expect(VERDICT_MEANINGS).toContain('it does but what is at stake cannot happen at that location, so there is nothing there to fix');
    expect(VERDICT_MEANINGS).toContain('A real problem that is small, or costly to fix, is still "confirmed"');
  });

  it('does not count an objection that cites no line it was shown, even after being told why', async () => {
    const o = explained('b', 'low', [{ file: 'package.json', line: lineOf('left-pad'), verdict: 'likely_false_positive', reason: 'Probably loaded by a plugin.' }]);
    const model = scripted(() => ({ readings: [{ location: location('left-pad'), stands: false, verdict: 'confirmed', reason: 'Nothing imports it.', cites: [{ at: 'src/nowhere.ts:3', quote: 'left-pad' }], look_for: [] }] }));
    const r = await debateVerdicts([o], model, { context });
    const f = r.opportunities[0]!.explanation!.findings[0]!;
    expect(model.turns).toHaveLength(2); // one more try, told why
    expect(model.turns[1]!.user).toContain('src/nowhere.ts:3 is not a line that was shown');
    expect(f.verdict).toBe('likely_false_positive');
    expect(f.debate).toMatchObject({ outcome: 'upheld', rounds: [{ challenge: { stands: true, verdict: 'likely_false_positive', ungrounded: true } }] });
  });

  it('leaves two grounded readings that still disagree disputed: "unclear", with both arguments', async () => {
    const o = explained('c', 'high', [{ file: 'package.json', line: lineOf('csv-kit'), verdict: 'confirmed', reason: 'Nothing imports it.' }]);
    const model = scripted((t) => (isChallenge(t)
      ? { readings: [{ location: location('csv-kit'), stands: false, verdict: 'likely_false_positive', reason: 'The loader needs it.', cites: [{ at: PEER(), quote: 'csv-kit' }], look_for: [] }] }
      : { answers: [{ location: location('csv-kit'), concedes: false, reason: 'A peer is the installer\'s concern, and this project declares it anyway.', cites: [{ at: location('csv-kit'), quote: '"csv-kit": "^1.0.0"' }], look_for: [] }] }));
    const r = await debateVerdicts([o], model, { context });
    const f = r.opportunities[0]!.explanation!.findings[0]!;
    expect(f.verdict).toBe('unclear');
    expect(f.reason).toBe('Disputed after one round: one reading of the evidence finds it confirmed, the other a likely false positive.');
    expect(f.debate).toMatchObject({ outcome: 'disputed', first: { verdict: 'confirmed' } });
    expect(f.debate!.rounds[0]).toMatchObject({ challenge: { verdict: 'likely_false_positive' }, defense: { concedes: false, cites: [{ at: location('csv-kit') }] } });
  });

  it('counts a defense that cites no line shown, twice, as conceding', async () => {
    const o = explained('d', 'low', [{ file: 'package.json', line: lineOf('left-pad'), verdict: 'unclear', reason: 'Cannot tell.' }]);
    const model = scripted((t) => (isChallenge(t)
      ? { readings: [{ location: location('left-pad'), stands: false, verdict: 'confirmed', reason: 'Declared here and named nowhere else.', cites: [{ at: location('left-pad'), quote: '"left-pad"' }], look_for: [] }] }
      : { answers: [{ location: location('left-pad'), concedes: false, reason: 'A plugin may load it.', cites: [], look_for: [] }] }));
    const r = await debateVerdicts([o], model, { context });
    const f = r.opportunities[0]!.explanation!.findings[0]!;
    expect(f.verdict).toBe('confirmed');
    expect(f.debate!.rounds[0]!.defense).toMatchObject({ concedes: true, ungrounded: true });
  });

  it('answers in the next round what a debater asked to see, and says when a search finds nothing', async () => {
    const o = explained('e', 'low', [{ file: 'package.json', line: lineOf('left-pad'), verdict: 'unclear', reason: 'Cannot tell.' }]);
    const model = scripted((t, n) => {
      if (n === 1) return { readings: [{ location: location('left-pad'), stands: true, verdict: 'unclear', reason: 'Need to see whether a plugin names it.', cites: [], look_for: [{ kind: 'mentions', term: 'padLeft(' }] }] };
      if (isChallenge(t)) return { readings: [{ location: location('left-pad'), stands: false, verdict: 'confirmed', reason: 'Nothing calls it.', cites: [{ at: location('left-pad'), quote: 'left-pad' }], look_for: [] }] };
      return { answers: [{ location: location('left-pad'), concedes: true, reason: 'Nothing calls it.', cites: [], look_for: [] }] };
    });
    const r = await debateVerdicts([o], model, { context });
    const f = r.opportunities[0]!.explanation!.findings[0]!;
    expect(f.debate!.rounds.map((x) => x.lookups)).toEqual([[{ kind: 'mentions', term: 'left-pad' }], [{ kind: 'mentions', term: 'padLeft(' }]]);
    expect(f.debate!.rounds[1]!.evidence).toEqual(['No line contains "padLeft(", besides those already shown']);
    expect(model.turns[1]!.user).toContain(`Searched the ${facts.files.length} files the analysis read`);
    expect(f.debate!.rounds[0]!.evidence).toEqual(['No line contains "left-pad", besides those already shown']);
    expect(f).toMatchObject({ verdict: 'confirmed', debate: { outcome: 'changed' } });
  });

  it('leaves the first reading as it was when the exchange fails, and holds the debate again next time', async () => {
    const o = explained('f', 'low', [{ file: 'package.json', line: lineOf('left-pad'), verdict: 'unclear', reason: 'Cannot tell.' }]);
    const r = await debateVerdicts([o], scripted(() => new Error('overloaded')), { context });
    const f = r.opportunities[0]!.explanation!.findings[0]!;
    expect(f).toMatchObject({ verdict: 'unclear', reason: 'Cannot tell.', debate: { outcome: 'unresolved', error: 'overloaded' } });
    expect(r.failed).toEqual([{ opportunityId: 'f', error: 'overloaded' }]);
    const again = scripted(() => ({ readings: [{ location: location('left-pad'), stands: true, verdict: 'unclear', reason: 'Still cannot tell.', cites: [], look_for: [] }] }));
    const r2 = await debateVerdicts(r.opportunities, again, { context });
    expect(again.turns).toHaveLength(1);
    expect(r2.opportunities[0]!.explanation!.findings[0]!.debate!.outcome).toBe('upheld');
  });

  it('is checked by the reasoning step itself, which has read every file a lookup searches, the lockfile too', async () => {
    // Found in production (2026-12-18): the step loaded only code files, a debate's mention lookup searched every
    // file, and checking a stored debate failed the whole analysis on a file it had not loaded
    const o = explained('k', 'low', [{ file: 'package.json', line: lineOf('csv-kit'), verdict: 'unclear', reason: 'A loader may need it.' }]);
    const model = scripted((t) => (isChallenge(t)
      ? { readings: [{ location: location('csv-kit'), stands: false, verdict: 'likely_false_positive', reason: 'The loaders package declares it as a peer.', cites: [{ at: PEER(), quote: '"csv-kit": "^1.0.0"' }], look_for: [] }] }
      : { answers: [{ location: location('csv-kit'), concedes: true, reason: 'The lockfile settles it.', cites: [], look_for: [] }] }));
    const debated = await debateVerdicts([o], model, { context });
    expect(debated.opportunities[0]!.explanation!.findings[0]!.debate!.rounds[0]!.evidence.join(' ')).toContain('package-lock.json');
    const result = await reasonOverAnalysis(
      { root: repo, facts, opportunities: debated.opportunities, brief: { project: 'shop', findings: [], health: { overall: 90, size: 1, dimensions: [] }, severityWeight: { medium: 2 }, indexOfWeight: () => 90 } },
      { requested: false, llm: null },
    );
    expect(result.record.debate).toMatchObject({ stale_dropped: 0 });
    expect(result.opportunities[0]!.explanation!.findings[0]!.debate?.outcome).toBe('changed');
  });

  it('is kept while its evidence is unchanged, and dropped, with the first reading back, when the code it saw changes', async () => {
    const o = explained('g', 'high', [{ file: 'src/save.ts', line: 4, verdict: 'confirmed', reason: 'Each item waits for the one before.' }]);
    const model = scripted(() => ({ readings: [{ location: 'src/save.ts:4', stands: false, verdict: 'likely_false_positive', reason: 'Each item runs in its own transaction, in order.', cites: [{ at: 'src/db.ts:1', quote: 'withTransaction' }], look_for: [] }] }));
    const defending = scripted((t) => (isChallenge(t)
      ? { readings: [{ location: 'src/save.ts:4', stands: false, verdict: 'likely_false_positive', reason: 'Each item runs in its own transaction, in order.', cites: [{ at: 'src/db.ts:1', quote: 'withTransaction' }], look_for: [] }] }
      : { answers: [{ location: 'src/save.ts:4', concedes: true, reason: 'The definition shows it.', cites: [], look_for: [] }] }));
    const first = await debateVerdicts([o], defending, { context });
    expect(first.opportunities[0]!.explanation!.findings[0]!.debate!.rounds[0]!.evidence).toEqual(['Definition of withTransaction (function withTransaction) at src/db.ts:1-3']);
    const again = await debateVerdicts(first.opportunities, model, { context });
    expect(model.turns).toHaveLength(0);
    expect(again.reused).toBe(1);
    expect((await withoutStaleDebates(first.opportunities, context)).dropped).toBe(0);
    // The definition the debate read changes: the debate no longer describes the code
    await writeFile(join(repo, 'src/db.ts'), 'export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {\n  return await fn();\n}\n');
    try {
      const changed = codeContext(await loaded(), facts);
      const stale = await withoutStaleDebates(first.opportunities, changed);
      expect(stale.dropped).toBe(1);
      expect(stale.opportunities[0]!.explanation!.findings[0]).toEqual({ location: 'src/save.ts:4', verdict: 'confirmed', reason: 'Each item waits for the one before.' });
    } finally {
      await writeFile(join(repo, 'src/db.ts'), FILES['src/db.ts']!);
    }
  });
});

describe('a debate kept through commits that do not touch what it was shown', () => {
  const o = () => explained('m', 'low', [{ file: 'package.json', line: lineOf('csv-kit'), verdict: 'unclear', reason: 'A loader may need it.' }]);
  const held = async () => (await debateVerdicts([o()], scripted((t) => (isChallenge(t)
    ? { readings: [{ location: location('csv-kit'), stands: false, verdict: 'likely_false_positive', reason: `The loaders package declares it (${PEER()}).`, cites: [{ at: PEER(), quote: '"csv-kit": "^1.0.0"' }], look_for: [] }] }
    : { answers: [{ location: location('csv-kit'), concedes: true, reason: 'The lockfile settles it.', cites: [], look_for: [] }] })), { context })).opportunities;
  /** The repository with some files written differently, read again; put back after. */
  const after = async <T>(files: Record<string, string>, look: (now: CodeContext) => Promise<T>): Promise<T> => {
    for (const [path, text] of Object.entries(files)) await writeFile(join(repo, path), text);
    try {
      const now = await extractFacts(repo);
      const c = new Checkout(repo);
      await c.load(filesTheStepReads({ opportunities: [], facts: now }, true));
      return await look(codeContext(c, now));
    } finally {
      for (const path of Object.keys(files)) await (FILES[path] === undefined ? rm(join(repo, path)) : writeFile(join(repo, path), FILES[path]));
    }
  };

  it('stands when files are added that say nothing of it: how many were searched is no ground', async () => {
    const before = await held();
    const r = await after({ 'src/new.ts': 'export const unrelated = 1;\n' }, (now) => withoutStaleDebates(before, now));
    expect(r.dropped).toBe(0);
    expect(r.opportunities).toEqual(before);
  });

  it('names the lines it cites where they are now, when they moved', async () => {
    const before = await held();
    const lockfile = FILES['package-lock.json']!.replace('"lockfileVersion": 3,', '"lockfileVersion": 3,\n  "requires": true,');
    const r = await after({ 'package-lock.json': lockfile }, (now) => withoutStaleDebates(before, now));
    expect(r.dropped).toBe(0);
    const [file, line] = PEER().split(':');
    const peerNow = `${file}:${Number(line) + 1}`;
    const debate = r.opportunities[0]!.explanation!.findings[0]!.debate!;
    expect(debate.rounds[0]!.challenge!.cites[0]!.at).toBe(peerNow);
    expect(debate.rounds[0]!.evidence.join(' ')).toContain(peerNow);
    expect(r.opportunities[0]!.explanation!.findings[0]!.reason).toBe(`The loaders package declares it (${peerNow}).`);
    // Moved again, it is found again
    expect((await withoutStaleDebates(r.opportunities, context)).opportunities).toEqual(before);
  });

  it('stands when the explanation its reading was part of goes, and is not held again', async () => {
    const [now] = await held();
    // Once explained by the code of now, each reading says what it rests on; then another place is found
    const stood = (await withoutStaleDebates(withoutStaleExplanations([now!], excerpt).opportunities, context)).opportunities[0]!;
    const more = { ...stood, title: 'Finding m, twice', locations: [...stood.locations, { file: 'package.json', start_line: lineOf('left-pad') }] };
    const explained = withoutStaleExplanations([more], excerpt);
    expect(explained.opportunities[0]!.explanation).toBeUndefined();
    const r = await withoutStaleDebates(explained.opportunities, context, explained.shown);
    expect(r.dropped).toBe(0);
    expect(r.opportunities[0]!.readings).toEqual(stood.explanation!.findings);
    expect(r.opportunities[0]!.readings![0]!.debate!.outcome).toBe('changed');
  });

  it('falls when a file says something of it that it was not shown', async () => {
    const before = await held();
    const r = await after({ 'src/use.ts': "import { parse } from 'csv-kit';\nexport const rows = parse;\n" }, (now) => withoutStaleDebates(before, now));
    expect(r.dropped).toBe(1);
    expect(r.opportunities[0]!.explanation!.findings[0]).toEqual({ location: location('csv-kit'), verdict: 'unclear', reason: 'A loader may need it.' });
  });

  it('stands when it was held on every word it was shown, as before 2027, and carries the fingerprint of now from then on', async () => {
    const [now] = await held();
    const f = now!.explanation!.findings[0]!;
    // As it was made: the prompts, the reading it debated, and for each round its lookups and its evidence as the model read it
    const system = { challenge: '', defense: '' };
    await debateVerdicts([o()], scripted((t) => {
      system[isChallenge(t) ? 'challenge' : 'defense'] = t.system;
      return isChallenge(t) ? { readings: [{ location: location('csv-kit'), stands: false, verdict: 'likely_false_positive', reason: 'It is a peer.', cites: [{ at: PEER(), quote: '"csv-kit"' }], look_for: [] }] }
        : { answers: [{ location: location('csv-kit'), concedes: true, reason: 'Yes.', cites: [], look_for: [] }] };
    }), { context });
    const shown = new ShownLines();
    const first = context.construct('package.json', lineOf('csv-kit'))!;
    shown.add(first.file, first.excerpt);
    const evidence = f.debate!.rounds[0]!.lookups.flatMap((l) => context.answer(l, { file: 'package.json', line: lineOf('csv-kit') }, shown)).map(renderEvidence);
    const words = ['debate-2', system.challenge, system.defense, now!.explanation!.input_hash, f.location, f.debate!.first.verdict, f.debate!.first.reason, JSON.stringify(f.debate!.rounds[0]!.lookups), ...evidence];
    const then = { ...now!, explanation: { ...now!.explanation!, findings: [{ ...f, debate: { ...f.debate!, input_hash: createHash('sha256').update(words.join('\n\u0000\n')).digest('hex') } }] } };
    expect(then).not.toEqual(now);
    expect(await withoutStaleDebates([then], context)).toEqual({ dropped: 0, opportunities: [now] });
  });
});

describe('which verdicts are debated', () => {
  it('a dismissal or an "unclear" at any severity, a confirmation only of a critical or high finding, within the budget in rank order', async () => {
    const low = explained('h', 'low', [{ file: 'src/save.ts', line: 4, verdict: 'confirmed', reason: 'Sequential.' }]);
    const high = explained('i', 'high', [{ file: 'src/save.ts', line: 4, verdict: 'confirmed', reason: 'Sequential.' }]);
    const dismissed = explained('j', 'low', [{ file: 'package.json', line: lineOf('left-pad'), verdict: 'likely_false_positive', reason: 'A plugin.' }]);
    expect(debatable(low, low.explanation!.findings[0]!)).toBe(false);
    expect(debatable(high, high.explanation!.findings[0]!)).toBe(true);
    expect(debatable(dismissed, dismissed.explanation!.findings[0]!)).toBe(true);
    const model = scripted((t) => {
      const asked = [...t.user.matchAll(/^Location (\S+): current verdict (\w+)\./gm)];
      return { readings: asked.map((m) => ({ location: m[1], stands: true, verdict: m[2], reason: 'It stands.', cites: [], look_for: [] })) };
    });
    const r = await debateVerdicts([high, low, dismissed], model, { context, maxDebated: 1 });
    expect(r.debated).toBe(1);
    expect(r.opportunities.map((o) => o.explanation!.findings[0]!.debate?.outcome ?? null)).toEqual(['upheld', null, null]);
  });

  it('has nothing to debate where the repository adds nothing the first reader had not seen', async () => {
    const o = explained('k', 'high', [{ file: 'src/db.ts', line: 2, verdict: 'confirmed', reason: 'Returns the call.' }]);
    const model = scripted(() => new Error('not asked'));
    const r = await debateVerdicts([o], model, { context });
    expect(model.turns).toHaveLength(0);
    expect(r).toMatchObject({ debated: 0, nothing_to_add: 1 });
    expect(r.opportunities[0]!.explanation!.findings[0]!.debate).toBeUndefined();
  });
});

describe('citationProblem', () => {
  it('holds a citation to a line that was shown and words copied from it, whatever quotation marks wrap them', () => {
    const shown = new ShownLines();
    shown.add('src/a.ts', { lines: [{ n: 3, text: '  const total = items.reduce((s, i) => s + i, 0);' }] });
    expect(citationProblem({ at: 'src/a.ts:3', quote: '"items.reduce((s, i) => s + i, 0)"' }, shown)).toBeNull();
    expect(citationProblem({ at: 'src/a.ts:2-4', quote: 'const   total' }, shown)).toBeNull();
    expect(citationProblem({ at: 'src/a.ts:3', quote: 'items.map' }, shown)).toBe('the words quoted for src/a.ts:3 are not on that line');
    expect(citationProblem({ at: 'src/a.ts:9', quote: 'total' }, shown)).toBe('src/a.ts:9 is not a line that was shown');
    expect(citationProblem({ at: 'src/a.ts', quote: 'total' }, shown)).toBe('"src/a.ts" is not path:line');
    expect(citationProblem({ at: 'src/a.ts:3', quote: '..' }, shown)).toBe('the quote for src/a.ts:3 is too short to check');
  });
});
