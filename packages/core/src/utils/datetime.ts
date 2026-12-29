/**
 * ISO-8601 datetime utility functions.
 *
 * All functions produce strings compatible with Zod's
 * `z.iso.datetime()` validation.
 *
 * @module
 */

import { durationSaid } from '../words.js';

/**
 * Return the current time as an ISO-8601 string with millisecond
 * precision and UTC timezone.
 *
 * @returns ISO-8601 datetime string (e.g. `'2024-01-15T09:30:00.000Z'`).
 *
 * @example
 * ```ts
 * const now = nowISO();
 * // '2024-01-15T09:30:00.123Z'
 * ```
 */
export function nowISO(): string {
  return new Date().toISOString();
}

/**
 * How long a run took, and how much of it the model's explanations did, as
 * every surface says it. The two are not one speed: a run that asks the model
 * takes minutes longer than one that does not, with the engine as fast in both.
 *
 * @example
 * ```ts
 * formatRunTime({ durationMs: 287000, explanations: { duration_ms: 245000 } }); // '4 min 47 s, 4 min 5 s of it for the model\'s explanations'
 * ```
 */
export function formatRunTime(run: { durationMs: number; explanations?: { duration_ms?: number | undefined } | undefined }): string {
  const model = run.explanations?.duration_ms;
  return `${durationSaid(run.durationMs)}${model === undefined ? '' : `, ${durationSaid(model)} of it for the model's explanations`}`;
}
