/**
 * Turns what the server does into outbound events:
 *
 *   analysis:complete            → webhook `analysis.complete`
 *                                  + `opportunity.created` (one event listing what is new)
 *   analysis:error               → webhook `analysis.failed`            + Slack
 *   outcome validated/regressed  → webhook `outcome.validated|regressed` (+ Slack on regression)
 *   opportunity status changed   → webhook `opportunity.updated`
 *
 * Slack is used when SLACK_WEBHOOK_URL is set, for what needs a person:
 * failures, regressions and new critical/high opportunities.
 *
 * Delivery never blocks or fails the work that produced the event; every
 * send is logged (webhook deliveries, notification history).
 */

import { createLogger } from '@recurrsive/core';
import type { Opportunity } from '@recurrsive/core';
import { state, type WSEvent } from '../state.js';
import { dispatchWebhookEvent, type WebhookEvent } from '../routes/webhooks.js';
import { deliverNotification, recordNotification } from '../routes/notifications.js';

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

function projectName(): string {
  return state.isInitialized() ? state.getProjectInfo().name : 'unknown project';
}

/** Opportunities first seen in the run that started at `startedAt`. */
export function newSince(opportunities: readonly Opportunity[], startedAt: string): Opportunity[] {
  return opportunities.filter((o) => o.status === 'proposed' && o.created_at >= startedAt);
}

/** Subscribe to the server state; returns the unsubscribe function. */
export function registerEventDispatch(): () => void {
  let runStartedAt: string | undefined;

  return state.onEvent((e: WSEvent) => {
    switch (e.type) {
      case 'analysis:started':
        runStartedAt = e.timestamp;
        return;

      case 'analysis:complete': {
        const project = projectName();
        track(webhook('analysis.complete', { project, ...e.data }));
        const cache = state.isInitialized() ? state.getAnalysisCache() : null;
        if (!cache || !runStartedAt) return;
        const fresh = newSince(cache.opportunities, runStartedAt);
        if (fresh.length === 0) return;
        track(webhook('opportunity.created', {
          project,
          runId: e.data['runId'],
          count: fresh.length,
          opportunities: fresh.slice(0, MAX_LISTED).map((o) => ({
            id: o.id, title: o.title, severity: o.severity, category: o.category, rule: o.tags?.[0], locations: o.locations.length,
          })),
        }));
        const urgent = fresh.filter((o) => o.severity === 'critical' || o.severity === 'high');
        if (urgent.length > 0) {
          track(slack(`Recurrsive: ${urgent.length} new critical/high opportunit${urgent.length === 1 ? 'y' : 'ies'} in ${project}:\n`
            + urgent.slice(0, 10).map((o) => `• [${o.severity}] ${o.title}`).join('\n')));
        }
        return;
      }

      case 'analysis:error': {
        const project = projectName();
        track(webhook('analysis.failed', { project, ...e.data }));
        track(slack(`Recurrsive: analysis of ${project} failed: ${String(e.data['error'] ?? 'unknown error')}`));
        return;
      }

      case 'analysis:progress': {
        if (e.data['stage'] !== 'outcome') return;
        const kind = e.data['kind'];
        if (kind !== 'validated' && kind !== 'regressed') return;
        const project = projectName();
        track(webhook(kind === 'validated' ? 'outcome.validated' : 'outcome.regressed', { project, ...e.data }));
        if (kind === 'regressed') {
          track(slack(`Recurrsive: ${String(e.data['ruleId'] ?? 'an issue')} regressed in ${project} (${String(e.data['before'])} → ${String(e.data['after'])} occurrences).`));
        }
        return;
      }

      case 'opportunity:updated':
        track(webhook('opportunity.updated', { project: projectName(), ...e.data }));
        return;

      default:
        return;
    }
  });
}
