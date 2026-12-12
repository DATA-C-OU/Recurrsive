/**
 * Sessions that ended more than a day ago are pruned by the server every
 * hour, whoever lists their sessions or not: one timer, started with the
 * server and cleared when it closes. The real server and store; only the
 * timer's schedule is read (its callback is the server's own).
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createServer, SESSION_PRUNE_INTERVAL_MS } from '../index.js';
import { store } from '../store.js';
import { waitWhile } from './helpers/eventually.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('pruning ended sessions', () => {
  it('runs every hour on one timer, which closing the server clears', async () => {
    const set = vi.spyOn(globalThis, 'setInterval');
    const clear = vi.spyOn(globalThis, 'clearInterval');
    const app = await createServer({ logger: false, rateLimitMax: 0 });
    await app.ready();
    const hourly = set.mock.calls.flatMap((call, i) => (call[1] === SESSION_PRUNE_INTERVAL_MS ? [{ tick: call[0], timer: set.mock.results[i]!.value as ReturnType<typeof setInterval> }] : []));
    expect(hourly).toHaveLength(1);
    expect(SESSION_PRUNE_INTERVAL_MS).toBe(3_600_000);

    const day = 86_400_000;
    const session = (id: string, fields: Record<string, string>) => store.set('auth_sessions', id, {
      id, userId: 'u', role: 'viewer', createdAt: new Date(Date.now() - 3 * day).toISOString(), lastSeenAt: new Date(Date.now() - 3 * day).toISOString(),
      expiresAt: new Date(Date.now() + day).toISOString(), ip: 'x', userAgent: 'x', method: 'password', ...fields,
    });
    await session('live', {});
    await session('ended-long-ago', { revokedAt: new Date(Date.now() - 2 * day).toISOString() });
    await session('expired-long-ago', { expiresAt: new Date(Date.now() - 2 * day).toISOString() });

    // An hour passes: the server's own tick prunes what ended more than a day ago
    (hourly[0]!.tick as () => void)();
    await waitWhile(async () => (await store.count('auth_sessions')) > 1, '(await store.count(\'auth_sessions\')) > 1');
    expect((await store.all<{ id: string }>('auth_sessions')).map((s) => s.id)).toEqual(['live']);

    await app.close();
    expect(clear).toHaveBeenCalledWith(hourly[0]!.timer);
  });
});
