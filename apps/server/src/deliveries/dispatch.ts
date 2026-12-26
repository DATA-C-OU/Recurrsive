/**
 * Turns what the server does into the events it tells others about
 * (`events.ts` says each in data and in words):
 *
 *   analysis:complete             → `analysis.complete`
 *                                   + `opportunity.created` (one event listing what is new)
 *   analysis:error                → `analysis.failed`
 *   outcome validated/regressed   → `outcome.validated|regressed`
 *   an open opportunity grew      → `outcome.grown`
 *   opportunity status changed    → `opportunity.updated`
 *   either, for a tracked project → its issue kept true (connections/issues.ts)
 *
 * Who is told is the webhooks' own: which events, of which projects, from
 * which severity up, and in which form.
 *
 * Delivery never blocks or fails the work that produced the event; every
 * delivery is logged.
 */

import { createLogger, type Opportunity } from '@recurrsive/core';
import { isOutcomeKind, isRecountCause, type Outcome } from '@recurrsive/opportunities';
import { onServerEvent, type WSEvent } from '../events/bus.js';
import { projects } from '../project-states.js';
import { findProject } from '../project-records.js';
import { completed, decided, failed, found, OUTCOME_EVENTS, toldOf, verified, type Happening, type ToldOutcome } from './events.js';
import { tellWebhooks } from './webhooks.js';
import { onOutcome, onStatusChange } from '../connections/issues.js';

const logger = createLogger({ context: { module: 'event-dispatch' } });

const pending = new Set<Promise<void>>();

function track(work: Promise<void>): void {
  const p = work.catch((err: unknown) => {
    logger.warn(`Event delivery failed: ${err instanceof Error ? err.message : String(err)}`);
  });
  pending.add(p);
  void p.finally(() => pending.delete(p));
}

/** Wait for every delivery started so far (tests, graceful shutdown). */
export async function flushEventDispatch(): Promise<void> {
  while (pending.size > 0) await Promise.all([...pending]);
}

/** Tell of something that happened, while the work that made it happen goes on. */
export function tell(happening: Happening): void {
  track(tellWebhooks(happening));
}

/** The project an event is about, its state's analysis (for the opportunity and the commit), or nothing. */
async function contextOf(e: WSEvent) {
  const record = e.project?.id ? await findProject(e.project.id) : null;
  if (!record) return null;
  const state = await projects.stateOf(record);
  return { record, state, cache: state.isInitialized() ? state.getAnalysisCache() : null };
}
type Context = NonNullable<Awaited<ReturnType<typeof contextOf>>>;

/** Opportunities first seen in the run that started at `startedAt`. */
export function newSince(opportunities: readonly Opportunity[], startedAt: string): Opportunity[] {
  return opportunities.filter((o) => o.status === 'proposed' && o.created_at >= startedAt);
}

const number = (value: unknown): number => (typeof value === 'number' ? value : 0);

/** A completed run, and what it found that was not there before. */
async function onComplete({ record, cache }: Context, e: WSEvent, startedAt: string | undefined): Promise<void> {
  const fresh = startedAt ? newSince(cache?.opportunities ?? [], startedAt) : [];
  await Promise.all([
    tellWebhooks(completed(record, e.data, { findingCount: number(e.data['findingCount']), opportunityCount: number(e.data['opportunityCount']) })),
    ...(fresh.length > 0 ? [tellWebhooks(found(record, e.data['runId'], fresh.map(toldOf)))] : []),
  ]);
}

/** An outcome as an analysis recorded it; undefined when the event holds none. */
function outcomeOf({ data }: WSEvent): Outcome | undefined {
  const { opportunityId, ruleId, kind, before, after, suppressed, cause, at } = data;
  if (typeof opportunityId !== 'string' || !isOutcomeKind(kind) || typeof before !== 'number' || typeof after !== 'number') return undefined;
  return {
    opportunityId, ruleId: String(ruleId), kind, before, after, at: String(at),
    ...(typeof suppressed === 'number' ? { suppressed } : {}), ...(isRecountCause(cause) ? { cause } : {}),
  };
}

const isTold = (outcome: Outcome): outcome is ToldOutcome => outcome.kind in OUTCOME_EVENTS;

/** What an analysis verified: told, and a tracked project's issue is kept true. */
async function onVerified(context: Context, e: WSEvent, outcome: Outcome): Promise<void> {
  const { record, state, cache } = context;
  const { commit } = e.data;
  const opportunity = state.isInitialized() ? state.getOpportunities().get(outcome.opportunityId) ?? cache?.opportunities.find((o) => o.id === outcome.opportunityId) : undefined;
  await Promise.all([
    onOutcome(record, outcome, typeof commit === 'string' ? commit : undefined, opportunity),
    ...(isTold(outcome) && opportunity ? [tellWebhooks(verified(record, e.data, outcome, opportunity))] : []),
  ]);
}

/** A decision: told, and a tracked project's issue is kept true, read as it is when the tracker's turn comes. */
async function onDecision({ record, state, cache }: Context, e: WSEvent): Promise<void> {
  const { id, title, from, to, reason, undone } = e.data;
  if (typeof id !== 'string') return;
  await Promise.all([
    tellWebhooks(decided(record, e.data, { id, title: String(title), to: String(to), ...(typeof from === 'string' ? { from } : {}), ...(typeof reason === 'string' ? { reason } : {}) })),
    ...(cache ? [onStatusChange(record, () => state.getOpportunities().get(id), cache.commit, typeof undone === 'string' ? undone : undefined)] : []),
  ]);
}

/** Subscribe to every project's events; returns the unsubscribe function. */
export function registerEventDispatch(): () => void {
  // Runs are sequential, but keep start times per project in case that changes
  const runStartedAt = new Map<string, string>();
  const about = (e: WSEvent, then: (context: Context) => Promise<void>): void => {
    track(contextOf(e).then((context) => (context ? then(context) : undefined)));
  };

  return onServerEvent((e: WSEvent) => {
    const key = e.project?.id ?? e.project?.name ?? '';
    switch (e.type) {
      case 'analysis:started':
        runStartedAt.set(key, e.timestamp);
        return;

      case 'analysis:complete': {
        const startedAt = runStartedAt.get(key);
        runStartedAt.delete(key);
        about(e, (context) => onComplete(context, e, startedAt));
        return;
      }

      case 'analysis:error':
        runStartedAt.delete(key);
        about(e, ({ record }) => tellWebhooks(failed(record, e.data, String(e.data['error'] ?? 'unknown error'))));
        return;

      case 'analysis:progress': {
        const outcome = e.data['stage'] === 'outcome' ? outcomeOf(e) : undefined;
        if (outcome) about(e, (context) => onVerified(context, e, outcome));
        return;
      }

      case 'opportunity:updated':
        about(e, (context) => onDecision(context, e));
        return;

      default:
        return;
    }
  });
}
