/**
 * Fixes of a project's findings, written by the model and proven by the rules
 * (`writeFix` in @recurrsive/reasoning): asked for by a person, one case of an
 * opportunity at a time, and made after the answer. The project's files are
 * fetched as they were at the commit analyzed, in a directory of this fix's
 * own; the model is shown the case's files and writes; and the rules are
 * asked, on a copy, whether what it wrote settles the case. The rules take
 * what an analysis takes, so they are asked between two analyses; the model's
 * writing holds nothing up. What came of it is kept with the finding, until
 * another is asked for or the finding is gone, and nothing is changed in the
 * repository: the change is a person's to make.
 */

import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { exampleFor } from '@recurrsive/analyzers';
import { createLogger, generateId, nowISO, type Opportunity } from '@recurrsive/core';
import { Checkout, whereTheyMeet, type Proof } from '@recurrsive/engine';
import { isClosed, ruleOf, type OpportunityCase, type OpportunityCases } from '@recurrsive/opportunities';
import { llmFromEnvironment, TokenBudgetSpentError, whyNoFix, whyNoFixOf, withTokenBudget, writeFix, type FixStage, type LLMAdapter, type Looked, type WrittenFix } from '@recurrsive/reasoning';
import { inBackground } from './background.js';
import { filesAt, removeClone } from './checkout.js';
import { emit } from './events/bus.js';
import type { RulesAsked } from './fix-worker.js';
import { HttpError } from './http-error.js';
import { INSTANCE } from './instance.js';
import { askingBudget } from './model-budget.js';
import { analysedPathOfProject, type ProjectRecord } from './project-records.js';
import { getRuleConfig } from './rule-config.js';
import { cloneRoot } from './security/paths.js';
import { projectFactCachePath, type ServerState } from './state.js';
import { store } from './store.js';
import { betweenAnalyses } from './turns.js';
import { runOnWorker, workerEntry } from './worker-job.js';

const logger = createLogger({ context: { component: 'server:fixes' } });

/** Where they are kept, by project and finding. */
const FIXES = 'fixes';
const WORKER_ENTRY = workerEntry('fix-worker');
/** Fixes one person may have written at the same time. */
const AT_ONCE = 3;

/** A fix that was asked for, as it is kept. */
interface KeptFix {
  project: string;
  opportunity: string;
  finding: string;
  state: 'writing' | 'written' | 'failed';
  askedBy: { id: string; name: string | null };
  askedAt: string;
  /** Why it could not be written. */
  why: string | null;
  fix: WrittenFix | null;
  /** The server process that writes it (instance.ts). */
  instance: string;
}

/** A fix that was asked for, as its opportunity's page reads it. */
export interface FixAsked {
  finding_id: string;
  /** `written` whether or not the rules proved it: `fix.proven` says which. */
  state: KeptFix['state'];
  /** What is being done, and at which answer of the model; null when nothing is. */
  stage: FixStage | null;
  asked_by: string | null;
  asked_at: string;
  /** Why it could not be written; null when it was, or is being. */
  why: string | null;
  fix: WrittenFix | null;
  /** Whether the project was analyzed at another commit since: the change may no longer apply. */
  outdated: boolean;
  /** Other proven fixes kept for this project that are written against the same lines: once one is made, the others no longer go in. */
  meets: FixMet[];
}

/** Another fix written against lines this one is written against. */
export interface FixMet {
  opportunity: string;
  title: string;
  finding_id: string;
  files: string[];
}

/** What is said of fixes on an opportunity's page. */
export interface OpportunityFixes {
  /** Why none can be asked for here; null when one can. */
  refused: string | null;
  /** Why none is written of one of its cases, by its finding, where one of another can be. */
  refused_of: Record<string, string>;
  /** Those asked for: the last of each finding, the most severe case's first. */
  asked: FixAsked[];
}

/** One being written: at what it is, and what ends it. */
interface UnderWay {
  person: string;
  project: string;
  stage: FixStage;
  stop: (reason: string) => void;
}

const underWay = new Map<string, UnderWay>();
const keyOf = (project: string, finding: string): string => `${project}:${finding}`;

function asRead(kept: KeptFix, commit: string | null | undefined, meets: FixMet[] = []): FixAsked {
  return {
    finding_id: kept.finding, state: kept.state, stage: underWay.get(keyOf(kept.project, kept.finding))?.stage ?? null,
    asked_by: kept.askedBy.name, asked_at: kept.askedAt, why: kept.why, fix: kept.fix && { ...kept.fix, seen: kept.fix.seen ?? [] }, outdated: kept.fix !== null && kept.fix.commit !== commit, meets,
  };
}

/** The proven fixes, of those kept, that are written against the same lines as one: each of an opportunity the project still has. */
function metBy({ fix: its, finding }: KeptFix, kept: readonly KeptFix[], titleOf: (id: string) => string | undefined): FixMet[] {
  if (!its?.proven) return [];
  return kept.flatMap(({ fix, finding: other, opportunity }): FixMet[] => {
    if (other === finding || !fix?.proven || fix.commit !== its.commit) return [];
    const files = whereTheyMeet(its.diff, fix.diff);
    const title = titleOf(opportunity);
    return files.length > 0 && title !== undefined ? [{ opportunity, title, finding_id: other, files }] : [];
  });
}

/** Why no fix can be asked for of an opportunity on this server, whoever asks; null when one can. */
function refusalOf(project: ProjectRecord | null, commit: string | null | undefined, hasModel: boolean, o: Opportunity, { steps, cases }: Pick<OpportunityCases, 'steps' | 'cases'>): { why: string; code: 'NO_MODEL' | 'NOT_FOR_MODELS' | 'NOT_WRITTEN' } | null {
  if (isClosed(o)) return { why: 'It is closed: reopen it to have a fix of it written.', code: 'NOT_WRITTEN' };
  const its = whyNoFix(o, steps) ?? (cases.length === 0 ? 'The latest analysis finds nothing of it, so there is nothing to change.' : null);
  if (its) return { why: its, code: 'NOT_WRITTEN' };
  if (!project || !commit) return { why: 'The project was analyzed without a commit, and a fix is proven on the files of one.', code: 'NOT_WRITTEN' };
  if (project.modelReads === false) return { why: `No model may read ${project.name}: its settings say so.`, code: 'NOT_FOR_MODELS' };
  if (!hasModel) return { why: 'No model is configured on this server (RECURRSIVE_LLM_API_KEY).', code: 'NO_MODEL' };
  return null;
}

/** What is said of fixes on an opportunity's page. */
export async function fixesOf(project: ProjectRecord | null, commit: string | null | undefined, opportunity: Opportunity, its: Pick<OpportunityCases, 'steps' | 'cases'>, titleOf: (id: string) => string | undefined): Promise<OpportunityFixes> {
  const refused = refusalOf(project, commit, llmFromEnvironment() !== null, opportunity, its)?.why ?? null;
  const kept = project ? (await store.entries<KeptFix>(FIXES)).map(([, k]) => k).filter((k) => k.project === project.id) : [];
  const byFinding = new Map(kept.map((k) => [k.finding, k]));
  return {
    refused,
    refused_of: Object.fromEntries(refused === null ? its.cases.flatMap((c) => { const why = whyNoFixOf(c); return why ? [[c.finding_id, why]] : []; }) : []),
    asked: its.cases.flatMap((c) => { const k = byFinding.get(c.finding_id); return k ? [asRead(k, commit, metBy(k, kept, titleOf))] : []; }),
  };
}

/** What a fix is asked of: a project's opportunity as its latest analysis left it, and who asks. */
export interface FixRequest {
  project: ProjectRecord | null;
  state: ServerState;
  opportunity: Opportunity;
  its: OpportunityCases;
  /** The case to fix, by its finding; left out, the most severe one can be written of. */
  finding?: string | undefined;
  person: { id: string; username?: string };
}

/** The case a request is about: the one it names, or the first a fix can be written of. */
function caseOf(cases: readonly OpportunityCase[], finding: string | undefined): OpportunityCase {
  const its = finding === undefined ? (cases.find((c) => whyNoFixOf(c) === null) ?? cases[0]) : cases.find((c) => c.finding_id === finding);
  if (!its) throw new HttpError(404, `The latest analysis has no finding "${finding}" in this opportunity.`, 'UNKNOWN_FINDING');
  const why = whyNoFixOf(its);
  if (why) throw new HttpError(409, why, 'NOT_WRITTEN');
  return its;
}

/**
 * Ask for a fix of one case. It is answered at once, and the fix is written
 * after: asked again while it is, the one being written is the answer.
 *
 * @throws {HttpError} 404 UNKNOWN_FINDING; 409 NOT_WRITTEN, NO_MODEL or NOT_FOR_MODELS; 429 WRITING or BUDGET_SPENT; 503 while the server stops.
 */
export async function askForFix({ project, state, opportunity, its, finding, person }: FixRequest): Promise<FixAsked> {
  const { commit } = await state.codeSource();
  const llm = llmFromEnvironment();
  const refused = refusalOf(project, commit, llm !== null, opportunity, its);
  if (refused || !project || !commit || !llm) throw new HttpError(409, refused?.why ?? 'No fix can be written here.', refused?.code ?? 'NOT_WRITTEN');
  const theCase = caseOf(its.cases, finding);
  const key = keyOf(project.id, theCase.finding_id);
  const budget = await askingBudget();
  if (budget.tokens === 0) throw new HttpError(429, `No fix is written today: ${budget.reason}.`, 'BUDGET_SPENT');
  // Read and taken with nothing awaited between: two requests write one fix
  if (underWay.has(key)) return asRead((await store.get<KeptFix>(FIXES, key))!, commit);
  if ([...underWay.values()].filter((w) => w.person === person.id).length >= AT_ONCE) throw new HttpError(429, `${AT_ONCE} fixes you asked for are being written. Ask again when one is.`, 'WRITING');
  let stop!: (reason: string) => void;
  const stopped = new Promise<never>((_, reject) => { stop = (reason) => reject(new Error(reason)); });
  stopped.catch(() => undefined); // heard by whoever waits on it
  const doing: UnderWay = { person: person.id, project: project.id, stage: { is: 'reading', answer: 0 }, stop };
  underWay.set(key, doing);

  const asked: KeptFix = {
    project: project.id, opportunity: opportunity.id, finding: theCase.finding_id, state: 'writing',
    askedBy: { id: person.id, name: person.username ?? null }, askedAt: nowISO(), why: null, fix: null, instance: INSTANCE,
  };
  const tell = (): void => emit({ type: 'opportunity:fix', timestamp: nowISO(), data: { id: opportunity.id, finding_id: theCase.finding_id, stage: underWay.get(key)?.stage ?? null }, project: { id: project.id, name: project.name } });
  try {
    await forgetGone(project.id, new Set((state.getAnalysisCache()?.findings ?? []).map((f) => f.id)));
    await store.set<KeptFix>(FIXES, key, asked);
  } catch (err) {
    underWay.delete(key);
    throw err;
  }
  void inBackground(`A fix of ${opportunity.title} in ${project.name}`, async () => {
    const ended = await Promise.race([stopped, written({ project, commit, opportunity, case: theCase }, withTokenBudget(llm.adapter, budget), (stage) => { doing.stage = stage; tell(); })]).then(
      (fix): KeptFix => ({ ...asked, state: 'written', fix }),
      (err: unknown): KeptFix => ({ ...asked, state: 'failed', why: whyFailed(err) }),
    );
    underWay.delete(key);
    if (ended.why) logger.warn(`No fix of ${opportunity.title} in ${project.name}: ${ended.why}`);
    // Its project may have been deleted while it was written: then nothing is kept of it
    if (await store.has('projects', project.id)) await store.set<KeptFix>(FIXES, key, ended);
    tell();
  });
  tell();
  return asRead(asked, commit);
}

const whyFailed = (err: unknown): string => {
  const why = err instanceof Error ? err.message : String(err);
  const whole = err instanceof TokenBudgetSpentError ? `It was not finished: ${why}` : why;
  return /[.!?]$/.test(whole) ? whole : `${whole}.`;
};

/** The fix, written and proven in a directory of its own, which goes when it is. */
async function written({ project, commit, opportunity, case: its }: { project: ProjectRecord; commit: string; opportunity: Opportunity; case: OpportunityCase }, adapter: LLMAdapter, onStage: (stage: FixStage) => void): Promise<WrittenFix> {
  const dir = path.join(cloneRoot(), `fix-${generateId()}`);
  try {
    await mkdir(dir, { recursive: true });
    const root = await filesAt(project.repository, commit, path.join(dir, 'files'));
    const factCacheFile = path.join(dir, 'facts.json');
    // What the project's analysis read of each file is not read again; a copy, since a fix changes some
    const facts = projectFactCachePath(analysedPathOfProject(project));
    if (facts) await copyFile(facts, factCacheFile).catch(() => undefined); // none kept: every file is read
    const { disabled } = await getRuleConfig();
    const asks = <T>(asked: Pick<RulesAsked, 'edits' | 'looks'> = {}): Promise<T> => betweenAnalyses(() => runOnWorker<T>(WORKER_ENTRY, {
      root, commit, findingId: its.finding_id, disabledRules: disabled, factCacheFile, sides: path.join(dir, 'sides'), ...asked,
    } satisfies RulesAsked, 'Asking the rules'));
    // Its patch can hold a credential the change takes out: only what may be shown is kept
    const { fix } = await writeFix(
      { opportunity, case: its, example: exampleFor(ruleOf(opportunity), its.locations[0]?.file) ?? undefined, checkout: new Checkout(root), commit },
      adapter, { found: () => asks<boolean>(), look: (looks) => asks<Looked>({ looks }), prove: (edits) => asks<Proof>({ edits: [...edits] }) }, { onStage },
    );
    return fix;
  } finally {
    await removeClone(dir);
  }
}

/** Ends every fix being written, of one project or of all: each is kept as failed, with why. */
export function stopFixes(reason: string, project?: string): void {
  for (const doing of underWay.values()) if (project === undefined || doing.project === project) doing.stop(reason);
}

/** What was written for findings the project no longer has goes. */
async function forgetGone(project: string, findings: ReadonlySet<string>): Promise<void> {
  for (const [key, kept] of await store.entries<KeptFix>(FIXES)) if (kept.project === project && !findings.has(kept.finding)) await store.delete(FIXES, key);
}

/** A deleted project's fixes go with it, and one being written ends. */
export async function forgetFixesOf(project: string): Promise<void> {
  stopFixes('The project was deleted.', project);
  await forgetGone(project, new Set());
}

/** Fixes a stopped server process left being written are closed as failed, saying so. */
export async function closeInterruptedFixes(runs: (instance: string | undefined) => boolean, why: string): Promise<number> {
  let closed = 0;
  for (const [key, kept] of await store.entries<KeptFix>(FIXES)) {
    if (kept.state !== 'writing' || runs(kept.instance)) continue;
    await store.set<KeptFix>(FIXES, key, { ...kept, state: 'failed', why });
    closed++;
  }
  return closed;
}
