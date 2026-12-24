/**
 * A date or a time is written one way on every page: by the helpers of
 * `lib/format`, in one locale and one clock. Found in production on
 * 2026-12-24: a chart's axis wrote "07:40 PM" beside events that wrote
 * "19:41", because the chart formatted its ticks itself.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DASH, formatDate, formatDateTime, formatSpan, formatTime } from '@/lib/format';

const SRC = join(__dirname, '..');
const HELPERS = 'lib/format.ts';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') return [];
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Where code formats a date itself: the methods that take a date to words, and a number's own when it is given date options. */
const OWN_FORMAT = /\.toLocale(?:Time|Date)String\(|Intl\.DateTimeFormat|\.to(?:Date|UTC|GMT|Time)String\(\)|\.toLocaleString\([^)]*\b(?:hour|minute|day|month|year|dateStyle|timeStyle)\b/;

describe('dates and times', () => {
  it('are formatted by the helpers alone', () => {
    expect(OWN_FORMAT.test('new Date(v).toLocaleTimeString("en-US", { hour: "2-digit" })')).toBe(true);
    expect(OWN_FORMAT.test("d.toLocaleString('en-GB', { day: 'numeric' })")).toBe(true);
    // a count written with its separators is not a date
    expect(OWN_FORMAT.test('total.toLocaleString("en")')).toBe(false);
    const own = files(SRC)
      .filter((file) => relative(SRC, file) !== HELPERS)
      .flatMap((file) => readFileSync(file, 'utf8').split('\n').flatMap((line, i) => (OWN_FORMAT.test(line) ? [`${relative(SRC, file)}:${i + 1}`] : [])));
    expect(own).toEqual([]);
  });

  it('say the time of day as the date and time does, on a 24-hour clock', () => {
    const at = '2026-12-24T19:41:00';
    expect(formatTime(at)).toBe('19:41');
    expect(formatDateTime(at)).toBe(`${formatDate(at)}, ${formatTime(at)}`);
    expect(formatTime(new Date(at).getTime())).toBe('19:41');
    for (const missing of [null, undefined, '', 'not a date']) expect(formatTime(missing)).toBe(DASH);
  });

  it('say a span with its day once when both ends are of it', () => {
    expect(formatSpan('2026-12-24T11:28:00', '2026-12-24T20:29:00')).toBe('24 Dec 2026, 11:28 to 20:29');
    expect(formatSpan('2026-12-21T09:00:00', '2026-12-23T11:49:00')).toBe('21 Dec 2026, 09:00 to 23 Dec 2026, 11:49');
    // Within one minute it is a moment
    expect(formatSpan('2026-12-24T21:45:03', '2026-12-24T21:45:40')).toBe('24 Dec 2026, 21:45');
    // One end alone is said as a moment; neither, as nothing
    expect(formatSpan(null, '2026-12-23T11:49:00')).toBe('23 Dec 2026, 11:49');
    expect(formatSpan('not a date', undefined)).toBe(DASH);
  });
});
