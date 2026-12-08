/**
 * ISO-8601 datetime utility functions.
 *
 * All functions produce strings compatible with Zod's
 * `z.string().datetime()` validation.
 *
 * @module
 */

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
 * Format a duration in milliseconds as a human-readable string.
 *
 * @param ms - Duration in milliseconds.
 * @returns Human-readable string (e.g. `'2m 30s'`, `'1h 15m'`).
 *
 * @example
 * ```ts
 * formatDuration(150000); // '2m 30s'
 * formatDuration(500);    // '500ms'
 * ```
 */
export function formatDuration(ms: number): string {
  const abs = Math.max(0, Math.round(ms));
  if (abs < 1000) {
    return `${abs}ms`;
  }

  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) {
    const remainingHours = hours % 24;
    return remainingHours > 0 ? `${days}d ${remainingHours}h` : `${days}d`;
  }
  if (hours > 0) {
    const remainingMinutes = minutes % 60;
    return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    const remainingSeconds = seconds % 60;
    return remainingSeconds > 0 ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`;
  }
  return `${seconds}s`;
}

