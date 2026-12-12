/**
 * Waiting in the server's tests: by the clock, never by a count of tries. A
 * counted wait lasts as long as the machine is fast; under the load of the
 * whole build it ran out while an analysis (on its own worker thread, which
 * costs time to start) was still running, and the test went on as if it had
 * finished. The deadline sits inside the tests' time limit (30 s), so a wait
 * that ends without what it waited for fails, saying what it waited for.
 */

const DEADLINE_MS = 25_000;
const EVERY_MS = 20;

/** Asks `check` until it gives a value (anything but undefined), and returns it. */
export async function eventually<T>(check: () => T | undefined | Promise<T | undefined>, what: string, deadlineMs = DEADLINE_MS): Promise<T> {
  const until = Date.now() + deadlineMs;
  for (;;) {
    const value = await check();
    if (value !== undefined) return value;
    if (Date.now() >= until) throw new Error(`Waited ${deadlineMs / 1000} s for ${what}`);
    await new Promise((r) => setTimeout(r, EVERY_MS));
  }
}

/** Waits while `condition` holds. */
export async function waitWhile(condition: () => boolean | Promise<boolean>, what: string, deadlineMs = DEADLINE_MS): Promise<void> {
  await eventually(async () => ((await condition()) ? undefined : true), `this to stop holding: ${what}`, deadlineMs);
}
