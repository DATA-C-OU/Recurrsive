/**
 * @module @recurrsive/server/middleware/login-throttle
 *
 * Limits password guessing at `POST /api/v1/auth/login`. Failed attempts are
 * counted in a 15-minute window on three keys, and a login is refused with
 * 429 and `Retry-After` while any of them is over its limit:
 *
 * - **account + address** (5): one client guessing one account's password;
 * - **account** (20): guesses at one account spread over several addresses;
 * - **address** (20): one client trying a password against many accounts.
 *
 * The pair limit comes first so that one address cannot lock a person out of
 * their own account from elsewhere: it takes failures from several addresses
 * to reach the account limit. A successful login clears the account's
 * counters for that address only; the address counter only ever counts
 * failures.
 *
 * Counters are kept in memory: a restart clears them, and the general
 * per-address rate limit still applies. The client address is Fastify's
 * `request.ip`, which follows `TRUST_PROXY`.
 */

/** Failed attempts allowed for one account from one address. */
export const MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS = 5;
/** Failed attempts allowed for one account from all addresses. */
export const MAX_FAILURES_PER_ACCOUNT = 20;
/** Failed attempts allowed from one address across all accounts. */
export const MAX_FAILURES_PER_ADDRESS = 20;
/** The window failures are counted in. */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

interface Failures {
  count: number;
  windowStartedAt: number;
}

const failures = new Map<string, Failures>();

function keysOf(username: string, address: string): Array<{ key: string; max: number }> {
  const account = username.trim().toLowerCase();
  return [
    { key: `pair:${account}|${address}`, max: MAX_FAILURES_PER_ACCOUNT_AND_ADDRESS },
    { key: `account:${account}`, max: MAX_FAILURES_PER_ACCOUNT },
    { key: `address:${address}`, max: MAX_FAILURES_PER_ADDRESS },
  ];
}

function live(key: string, now: number): Failures | undefined {
  const rec = failures.get(key);
  if (!rec) return undefined;
  if (now - rec.windowStartedAt >= LOGIN_WINDOW_MS) {
    failures.delete(key);
    return undefined;
  }
  return rec;
}

/** Seconds until this login may be tried again; 0 when it may be tried now. */
export function loginRetryAfter(username: string, address: string, now = Date.now()): number {
  let wait = 0;
  for (const { key, max } of keysOf(username, address)) {
    const rec = live(key, now);
    if (rec && rec.count >= max) wait = Math.max(wait, Math.ceil((rec.windowStartedAt + LOGIN_WINDOW_MS - now) / 1000));
  }
  return wait;
}

/** Count one failed login. */
export function recordLoginFailure(username: string, address: string, now = Date.now()): void {
  // Under attack the map grows with every new account name tried: drop what has expired
  if (failures.size >= 10_000) {
    for (const [key, rec] of failures) if (now - rec.windowStartedAt >= LOGIN_WINDOW_MS) failures.delete(key);
  }
  for (const { key } of keysOf(username, address)) {
    const rec = live(key, now);
    if (rec) rec.count += 1;
    else failures.set(key, { count: 1, windowStartedAt: now });
  }
}

/** A successful login: this account's failures from this address no longer count. */
export function recordLoginSuccess(username: string, address: string): void {
  failures.delete(keysOf(username, address)[0]!.key);
}

/** Forget every counter (tests, which share one client address). */
export function clearLoginThrottle(): void {
  failures.clear();
}
