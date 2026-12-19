/**
 * Work the server does after it has answered: an analysis, a batch, the
 * analyses a push queued, a schedule's run. Each is tracked from its start
 * to its end, so a server that is closing can let them record how they ended
 * before its stores close, instead of having them write to a closed store
 * after it. What has not ended in that time is left as the stored records
 * say it was: the next boot closes it as interrupted (boot-recovery.ts).
 */

import { createLogger } from '@recurrsive/core';

const logger = createLogger({ context: { component: 'server:background' } });

const running = new Set<Promise<void>>();

/**
 * Run `work` after the current request's own work, tracked until it ends. It
 * never rejects: a failure is logged as `<what> failed: <why>`, since nobody
 * is left waiting on it to say so.
 */
export function inBackground(what: string, work: () => Promise<unknown>): Promise<void> {
  const done: Promise<void> = Promise.resolve()
    .then(work)
    .then(
      () => undefined,
      (err: unknown) => logger.error(`${what} failed: ${err instanceof Error ? err.message : String(err)}`),
    )
    .finally(() => running.delete(done));
  running.add(done);
  return done;
}

/**
 * Wait until no background work is running, or `ms` has passed. Work that
 * one piece starts as it ends is waited for too. Returns how many pieces were
 * still running when the time was up.
 */
export async function settleBackground(ms: number): Promise<number> {
  const deadline = Date.now() + ms;
  while (running.size > 0) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeUp = new Promise<void>((resolve) => { timer = setTimeout(resolve, left); });
    await Promise.race([Promise.allSettled([...running]), timeUp]);
    clearTimeout(timer);
  }
  return running.size;
}
