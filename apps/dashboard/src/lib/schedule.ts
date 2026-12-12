/**
 * @module Schedule times
 *
 * The times a schedule is usually wanted at, each with its cron expression
 * (UTC, as the server reads it), and how any expression is said: by its
 * preset's words when it is one, as the expression otherwise.
 */

export const SCHEDULE_PRESETS: ReadonlyArray<{ cron: string; label: string }> = [
  { cron: '0 6 * * 1-5', label: 'Every weekday at 06:00 UTC' },
  { cron: '0 6 * * *', label: 'Every day at 06:00 UTC' },
  { cron: '0 6 * * 1', label: 'Every Monday at 06:00 UTC' },
  { cron: '0 6 1 * *', label: 'The first of every month at 06:00 UTC' },
  { cron: '0 * * * *', label: 'Every hour, on the hour' },
];

/** A schedule's time in words: its preset's, or the cron expression with its zone. */
export function describeSchedule(cron: string, timezone = 'UTC'): string {
  const preset = SCHEDULE_PRESETS.find((p) => p.cron === cron.trim().replace(/\s+/g, ' '));
  return preset && timezone === 'UTC' ? preset.label : `cron ${cron} (${timezone})`;
}
