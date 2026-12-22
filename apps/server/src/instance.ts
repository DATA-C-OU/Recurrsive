/**
 * This server process among those that share its store. A rollout starts the
 * new server before it stops the old one (EasyPanel restarts and deploys
 * start-first), so for some seconds two processes share one store: what one
 * of them runs must not be closed as interrupted by the other as it boots.
 * Each process holds a lease it renews; work it starts names the process
 * (`instance`); what another process left open is closed only once that
 * process's lease has lapsed (boot-recovery.ts).
 */

import { createLogger, generateId, nowISO } from '@recurrsive/core';
import { store } from './store.js';

const logger = createLogger({ context: { component: 'server:instance' } });

/** This process: a new one each time a server starts. */
export const INSTANCE = generateId();

const INSTANCES = 'server_instances';
/** A process whose lease was not renewed for this long has stopped. */
export const LEASE_MS = 60_000;
const RENEW_MS = 15_000;

interface Lease { renewedAt: string }

const warn = (what: string) => (err: unknown): void => logger.warn(`Could not ${what} this server's lease: ${err instanceof Error ? err.message : String(err)}`);

/** The renewal of this process's lease, while it is held. */
let renewal: ReturnType<typeof setInterval> | undefined;

/**
 * Hold this process's lease from now, renewed until the returned function
 * gives it up (a closing server). The lease is the process's, as its store
 * is: held once however many servers it starts, and given up by the first
 * that closes (with the store they share).
 */
export function holdLease(): () => Promise<void> {
  if (renewal === undefined) {
    const renew = (): Promise<void> => store.set<Lease>(INSTANCES, INSTANCE, { renewedAt: nowISO() });
    void renew().catch(warn('take'));
    renewal = setInterval(() => void renew().catch(warn('renew')), RENEW_MS);
    renewal.unref();
  }
  return async () => {
    if (renewal === undefined) return;
    clearInterval(renewal);
    renewal = undefined;
    await store.delete(INSTANCES, INSTANCE).catch(warn('give up'));
  };
}

/**
 * The processes whose lease has not lapsed at `now` (this one always among
 * them), and when the soonest lease of another one lapses, if one is held.
 * Leases that have lapsed are removed.
 */
export async function liveInstances(now = Date.now()): Promise<{ live: Set<string>; nextLapse: number | undefined }> {
  const live = new Set([INSTANCE]);
  let nextLapse: number | undefined;
  for (const [id, lease] of await store.entries<Lease>(INSTANCES)) {
    if (id === INSTANCE) continue;
    const lapses = Date.parse(lease.renewedAt) + LEASE_MS;
    if (lapses <= now) {
      await store.delete(INSTANCES, id);
      continue;
    }
    live.add(id);
    nextLapse = nextLapse === undefined ? lapses : Math.min(nextLapse, lapses);
  }
  return { live, nextLapse };
}
