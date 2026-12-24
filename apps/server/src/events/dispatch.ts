/**
 * Turns what the server does into outbound events:
 *
 *   analysis:complete            → webhook `analysis.complete`
 *                                  + `opportunity.created` (one event listing what is new)
 *   analysis:error               → webhook `analysis.failed`            + Slack
 *   outcome validated/regressed  → webhook `outcome.validated|regressed` (+ Slack on regression)
 *   an open opportunity grew     → webhook `outcome.grown` (+ Slack when it is critical or high)
 *   opportunity status changed   → webhook `opportunity.updated`
 *   either, for a tracked project → its issue kept true (connections/issues.ts)
 *
 * Slack is used when SLACK_WEBHOOK_URL is set, for what needs a person:
 * failures, regressions, and critical/high opportunities that are new or
 * have more occurrences than before.
 *
 * Delivery never blocks or fails the work that produced the event; every
 * send is logged (webhook deliveries, notification history).
 */

import { createLogger } from '@recurrsive/core';
import type { Opportunity } from '@recurrsive/core';
import { isOutcomeKind, isRecountCause } from '@recurrsive/opportunities';
import { onServerEvent, type WSEvent } from './bus.js';
import { projects } from '../project-states.js';
import { findProject } from '../project-records.js';
import { dispatchWebhookEvent, type WebhookEvent } from '../routes/webhooks.js';
import { deliverNotification, recordNotification } from '../routes/notifications.js';
import { onOutcome, onStatusChange } from '../connections/issues.js';

const logger = createLogger({ context: { module: 'event-dispatch' } });

/** Most new opportunities listed in one `opportunity.created` event. */
const MAX_LISTED = 100;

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

async function webhook(event: WebhookEvent, data: Record<string, unknown>): Promise<void> {
  await dispatchWebhookEvent(event, data);
}

async function slack(message: string): Promise<void> {
  const url = process.env['SLACK_WEBHOOK_URL'];
  if (!url) return;
  const result = await deliverNotification('slack', message, url);
  await recordNotification('slack', message, result);
}

function projectName(e: WSEvent): string {
  return e.project?.name ?? 'unknown project';
}

/** The open opportunities of the project an event is about. */
async function opportunitiesOf(e: WSEvent): Promise<readonly Opportunity[]> {
  const record = e.project?.id ? await findProject(e.project.id) : null;
  const state = record ? await projects.stateOf(record) : null;
  return state?.isInitialized() ? state.getAnalysisCache()?.opportunities ?? [] : [];
}

/** Opportunities first seen in the run that started at `startedAt`. */
export function newSince(opportunities: readonly Opportunity[], startedAt: string): Opportunity[] {
  return opportunities.filter((o) => o.status === 'proposed' && o.created_at >= startedAt);
}

/** Webhook and Slack for the opportunities first seen in a run. */
async function announceNew(e: WSEvent, project: string, startedAt: string): Promise<void> {
  const fresh = newSince(await opportunitiesOf(e), startedAt);
  if (fresh.length === 0) return;
  await webhook('opportunity.created', {
    project,
    projectId: e.project?.id ?? null,
    runId: e.data['runId'],
    count: fresh.length,
    opportunities: fresh.slice(0, MAX_LISTED).map((o) => ({
      id: o.id, title: o.title, severity: o.severity, category: o.category, rule: o.tags?.[0], locations: o.locations.length,
    })),
  });
  const urgent = fresh.filter((o) => o.severity === 'critical' || o.severity === 'high');
  if (urgent.length > 0) {
    await slack(`Recurrsive: ${urgent.length} new critical/high opportunit${urgent.length === 1 ? 'y' : 'ies'} in ${project}:\n`
      + urgent.slice(0, 10).map((o) => `• [${o.severity}] ${o.title}`).join('\n'));
  }
}

/** Webhook for an open opportunity that has more occurrences than before, and Slack when it is one that needs a person now. */
async function announceGrown(e: WSEvent, project: string): Promise<void> {
  await webhook('outcome.grown', { project, projectId: e.project?.id ?? null, ...e.data });
  const grown = (await opportunitiesOf(e)).find((o) => o.id === e.data['opportunityId']);
  if (grown && (grown.severity === 'critical' || grown.severity === 'high')) {
    await slack(`Recurrsive: "${grown.title}" (${grown.severity}) has more occurrences in ${project}: ${String(e.data['before'])} → ${String(e.data['after'])}.`);
  }
}

/** The project an event is about, its state's analysis (for the opportunity and the commit), or nothing. */
async function contextOf(e: WSEvent) {
  const record = e.project?.id ? await findProject(e.project.id) : null;
  const state = record ? await projects.stateOf(record) : null;
  const cache = state?.isInitialized() ? state.getAnalysisCache() : null;
  return record && state ? { record, state, cache } : null;
}

/** A tracked project's issue, kept true when an opportunity's status changes: read as it is when the tracker's turn comes. */
async function issueOnStatus(e: WSEvent): Promise<void> {
  const context = await contextOf(e);
  const id = e.data['id'];
  if (!context?.cache || typeof id !== 'string') return;
  const undone = e.data['undone'];
  await onStatusChange(context.record, () => context.state.getOpportunities().get(id), context.cache.commit, typeof undone === 'string' ? undone : undefined);
}

/** A tracked project's issue, kept true when an analysis records an outcome. */
async function issueOnOutcome(e: WSEvent): Promise<void> {
  const { opportunityId, kind, before, after, suppressed, cause, commit } = e.data;
  if (typeof opportunityId !== 'string' || !isOutcomeKind(kind) || typeof before !== 'number' || typeof after !== 'number') return;
  const context = await contextOf(e);
  if (!context) return;
  const outcome = { opportunityId, kind, before, after, ...(typeof suppressed === 'number' ? { suppressed } : {}), ...(isRecountCause(cause) ? { cause } : {}) };
  await onOutcome(context.record, outcome, typeof commit === 'string' ? commit : undefined);
}

/** Subscribe to every project's events; returns the unsubscribe function. */
export function registerEventDispatch(): () => void {
  // Runs are sequential, but keep start times per project in case that changes
  const runStartedAt = new Map<string, string>();

  return onServerEvent((e: WSEvent) => {
    const key = e.project?.id ?? e.project?.name ?? '';
    const project = projectName(e);
    const projectId = e.project?.id ?? null;
    switch (e.type) {
      case 'analysis:started':
        runStartedAt.set(key, e.timestamp);
        return;

      case 'analysis:complete': {
        track(webhook('analysis.complete', { project, projectId, ...e.data }));
        const startedAt = runStartedAt.get(key);
        runStartedAt.delete(key);
        if (startedAt) track(announceNew(e, project, startedAt));
        return;
      }

      case 'analysis:error':
        runStartedAt.delete(key);
        track(webhook('analysis.failed', { project, projectId, ...e.data }));
        track(slack(`Recurrsive: analysis of ${project} failed: ${String(e.data['error'] ?? 'unknown error')}`));
        return;

      case 'analysis:progress': {
        if (e.data['stage'] !== 'outcome') return;
        track(issueOnOutcome(e));
        const kind = e.data['kind'];
        if (kind === 'grown') track(announceGrown(e, project));
        if (kind !== 'validated' && kind !== 'regressed') return;
        track(webhook(kind === 'validated' ? 'outcome.validated' : 'outcome.regressed', { project, projectId, ...e.data }));
        if (kind === 'regressed') {
          track(slack(`Recurrsive: ${String(e.data['ruleId'] ?? 'an issue')} regressed in ${project} (${String(e.data['before'])} → ${String(e.data['after'])} occurrences).`));
        }
        return;
      }

      case 'opportunity:updated':
        track(webhook('opportunity.updated', { project, projectId, ...e.data }));
        track(issueOnStatus(e));
        return;

      default:
        return;
    }
  });
}
