import { describe, it, expect } from 'vitest';
import { CronError, nextRun, parseCron } from '../cron.js';

const at = (iso: string) => new Date(iso);
const next = (expr: string, from: string) => nextRun(expr, at(from))?.toISOString();

describe('cron', () => {
  it('finds the next minute, hour and day in UTC', () => {
    expect(next('* * * * *', '2026-11-28T10:15:30Z')).toBe('2026-11-28T10:16:00.000Z');
    expect(next('0 9 * * *', '2026-11-28T10:15:00Z')).toBe('2026-11-29T09:00:00.000Z');
    expect(next('*/15 * * * *', '2026-11-28T10:15:00Z')).toBe('2026-11-28T10:30:00.000Z');
    expect(next('30 8-10/2 * * *', '2026-11-28T08:31:00Z')).toBe('2026-11-28T10:30:00.000Z');
  });

  it('applies day-of-month alone when day-of-week is * (the 1st, not every day)', () => {
    expect(next('0 9 1 * *', '2026-11-28T10:00:00Z')).toBe('2026-12-01T09:00:00.000Z');
  });

  it('applies day-of-week alone when day-of-month is *, with 7 as Sunday', () => {
    expect(next('0 9 * * 1', '2026-11-28T10:00:00Z')).toBe('2026-11-30T09:00:00.000Z'); // Monday
    expect(next('0 9 * * 7', '2026-11-28T10:00:00Z')).toBe('2026-11-29T09:00:00.000Z'); // Sunday
  });

  it('matches either when both day fields are restricted', () => {
    // the 15th or any Friday: from Sat 28 Nov, Fri 4 Dec comes before the 15th
    expect(next('0 0 15 * 5', '2026-11-28T00:00:00Z')).toBe('2026-12-04T00:00:00.000Z');
  });

  it('rolls over months and years and handles leap days', () => {
    expect(next('0 0 1 1 *', '2026-11-28T00:00:00Z')).toBe('2027-01-01T00:00:00.000Z');
    expect(next('0 12 29 2 *', '2026-11-28T00:00:00Z')).toBe('2028-02-29T12:00:00.000Z');
  });

  it('returns null for expressions that never match', () => {
    expect(nextRun('0 0 31 2 *', at('2026-01-01T00:00:00Z'))).toBeNull();
  });

  it('rejects malformed expressions with the reason', () => {
    for (const bad of ['', '* * * *', '60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '* * * * 8', '5-1 * * * *', '*/0 * * * *', 'a * * * *', '1/2/3 * * * *']) {
      expect(() => parseCron(bad), bad).toThrow(CronError);
    }
  });
});
