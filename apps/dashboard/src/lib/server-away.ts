/**
 * @module Server away
 *
 * Whether the server answers. It does not while it is restarted for an
 * upgrade, or while this browser has no network: nothing a person did, and
 * over by itself. So one thing is done about it everywhere: the first request
 * that gets no answer says so here, one question is asked again and again
 * until somebody answers, and then whatever could not be read is read. The
 * person keeps their page and their session, and presses nothing.
 *
 * No answer is not a refusal, which says why in the server's own words, and
 * not an answer that took too long: that server is there.
 */

'use client';

import { useSyncExternalStore } from 'react';
import { AWAY_HEADER } from '@/lib/away-header';
import { PRODUCT } from '@/lib/product';

/** What a person is told of it, wherever a request of theirs got no answer. */
export const NOT_ANSWERING = `The ${PRODUCT.name} server is not answering. It may be restarting.`;

const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 10_000;
/** How long one question waits: a proxy that holds it while nothing is there behind it says nothing sooner. */
const PATIENCE_MS = 15_000;

/** What says that nothing answered behind it: a proxy for a server that is not there, by its number, and a CDN for its origin. */
const NOBODY_THERE: ReadonlySet<number> = new Set([502, 503, 521, 522, 523]);

/** Whether this is no answer of the server's: the dashboard says so of it, or something before both did, in no JSON of theirs. */
export function gotNoAnswer(res: Response): boolean {
  if (!NOBODY_THERE.has(res.status)) return false;
  return res.headers.has(AWAY_HEADER) || res.headers.get('content-type')?.includes('json') !== true;
}

let away = false;
const watching = new Set<() => void>();
const waiting = new Set<() => void>();

function set(now: boolean): void {
  away = now;
  for (const listener of [...watching]) listener();
}

function askAgainIn(ms: number): void {
  setTimeout(() => {
    void fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(PATIENCE_MS) })
      .then((res) => !gotNoAnswer(res), () => false)
      .then((there) => {
        if (!there) return askAgainIn(Math.min(ms * 1.5, LONGEST_WAIT_MS));
        set(false);
        for (const listener of [...waiting]) listener();
      });
  }, ms);
}

/** A request got no answer: from now until one does, the server is away. */
export function noAnswer(): void {
  if (away) return;
  set(true);
  askAgainIn(FIRST_WAIT_MS);
}

/** Run `listener` each time the server answers again; returns the unsubscribe function. */
export function onServerBack(listener: () => void): () => void {
  waiting.add(listener);
  return () => {
    waiting.delete(listener);
  };
}

function watch(listener: () => void): () => void {
  watching.add(listener);
  return () => {
    watching.delete(listener);
  };
}

/** Whether the server is away, as it is now. */
export function useServerAway(): boolean {
  return useSyncExternalStore(watch, () => away, () => false);
}
