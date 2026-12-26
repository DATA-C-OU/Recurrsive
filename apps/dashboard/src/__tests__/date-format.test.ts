/**
 * A date or a time is written one way on every page: by the helpers of
 * `lib/format`, in one locale and one clock. Found in production on
 * 2026-12-24: a chart's axis wrote "07:40 PM" beside events that wrote
 * "19:41", because the chart formatted its ticks itself.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DASH, formatCount, formatDate, formatDateTime, formatSpan, formatTime, plural } from '@/lib/format';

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

  /**
   * An analysis is of the moment it completed: that is what "analyzed" says
   * in the header, on Health and on History, so no page names one by when it
   * started. Found in production: the Overview said "Analyzed 11:36" beside
   * "11:49" on Health, of one analysis that took thirteen minutes. Where a
   * start is written, the list says of what and why.
   */
  it('name an analysis by when it completed, never by when it started', () => {
    const START_WRITTEN = /format(?:Date|DateTime|Time|Span|Relative)\w*\([^)]*\bstarted(?:At|_at)\b/;
    const STARTS: Array<{ file: string; text: string; why: string }> = [
      { file: 'components/failed-run.tsx', text: 'started ${formatDateTime(failed.startedAt)}, failed', why: 'an analysis that failed found nothing to date: it is told apart by when it was started, and says "started"' },
      { file: 'app/scheduling/page.tsx', text: 'formatDateTime(r.startedAt)', why: 'a schedule\'s run, which may still be running: its start is the moment it has' },
    ];
    expect(START_WRITTEN.test('<p>Analyzed {formatDateTime(lastRun.startedAt)}</p>')).toBe(true);
    const written = files(SRC).flatMap((file) => readFileSync(file, 'utf8').split('\n').flatMap((line, i) => {
      const rel = relative(SRC, file);
      return START_WRITTEN.test(line) && !STARTS.some((s) => s.file === rel && line.includes(s.text)) ? [`${rel}:${i + 1}`] : [];
    }));
    expect(written).toEqual([]);
    for (const s of STARTS) expect(readFileSync(join(SRC, s.file), 'utf8'), `${s.file}: ${s.text}`).toContain(s.text);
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

/**
 * A count is written one way too, with its separators, by `formatCount` (and
 * `plural`, which uses it). Found in production: cards and tables wrote
 * "1450" and "288271" where sentences wrote "1,450 findings".
 */
describe('counts', () => {
  it('are written with their separators, and a missing one as a dash', () => {
    expect([0, 999, 1450, 288_271].map((n) => formatCount(n))).toEqual(['0', '999', '1,450', '288,271']);
    expect(plural(1450, 'finding')).toBe('1,450 findings');
    expect(formatCount(0.123456789, 6)).toBe('0.123457');
    for (const missing of [null, undefined, Number.NaN]) expect(formatCount(missing)).toBe(DASH);
  });

  it('are formatted by the helpers alone: no page calls toLocaleString', () => {
    const own = files(SRC)
      .filter((file) => relative(SRC, file) !== HELPERS)
      .flatMap((file) => readFileSync(file, 'utf8').split('\n').flatMap((line, i) => (/\.toLocaleString\(/.test(line) ? [`${relative(SRC, file)}:${i + 1}`] : [])));
    expect(own).toEqual([]);
  });

  it('are never put into tabular figures as they come: a number shown as a figure goes through a helper', () => {
    // An element set in tabular figures whose whole content is a value as it comes ({n}, {s.finding_count}, {x ?? "—"})
    const BARE = /tabular-nums[^>]*>\{[\w.!?[\]]+(?: \?\? (?:"[^"]*"|'[^']*'|\d+))?\}</;
    /** What is put there as it comes because it is already words or a formatted figure, with why. */
    const AS_GIVEN: Array<{ file: string; text: string; why: string }> = [
      { file: 'components/coverage-notice.tsx', text: 'tabular-nums text-ink">{text}</span>', why: 'the score already written with its unit' },
      { file: 'components/opportunity-detail.tsx', text: 'data-testid="priority-formula">{r.formula}</p>', why: 'the priority\'s sentence, written by the server' },
      { file: 'components/how-current.tsx', text: '<span className="tabular-nums">{c.short}</span>', why: 'words, with how far an analysis is among them' },
    ];
    expect(BARE.test('<td className="px-4 py-3 tabular-nums text-ink">{s.finding_count}</td>')).toBe(true);
    expect(BARE.test('<td className="tabular-nums">{p.findings_count ?? "—"}</td>')).toBe(true);
    expect(BARE.test('<td className="tabular-nums">{formatCount(s.finding_count)}</td>')).toBe(false);
    const bare = files(SRC).flatMap((file) => readFileSync(file, 'utf8').split('\n').flatMap((line, i) => {
      const rel = relative(SRC, file);
      return BARE.test(line) && !AS_GIVEN.some((a) => a.file === rel && line.includes(a.text)) ? [`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`] : [];
    }));
    expect(bare).toEqual([]);
    for (const a of AS_GIVEN) expect(readFileSync(join(SRC, a.file), 'utf8'), `${a.file}: ${a.text}`).toContain(a.text);
  });
});
