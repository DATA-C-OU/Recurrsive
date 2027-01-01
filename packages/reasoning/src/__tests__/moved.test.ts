/**
 * A line a text names is named where it is now, in each form a model writes
 * it in, or the text is said to be one that cannot be placed again.
 */

import { describe, expect, it } from 'vitest';
import { MovedLines, withoutPlaces } from '../moved.js';

/** `src/server/redis.ts` was shown at 10 to 14 and stands two lines lower; `src/auth.ts` at 30 to 32, where it was. */
function shown(): MovedLines {
  const lines = new MovedLines();
  lines.add('src/server/redis.ts', 2, [12, 13, 14, 15, 16]);
  lines.add('src/auth.ts', 0, [30, 31, 32]);
  return lines;
}

describe('the lines a text names', () => {
  it.each([
    ['its whole path', 'See src/server/redis.ts:12.', 'See src/server/redis.ts:14.'],
    ['the end of its path, and a stretch', 'The pool (server/redis.ts:10-12) is shared', 'The pool (server/redis.ts:12-14) is shared'],
    ['its name alone, in brackets or quotes', 'awaits `redis.ts:11` (redis.ts:13)', 'awaits `redis.ts:13` (redis.ts:15)'],
    ['the line after the file', 'In src/server/redis.ts line 10 it waits', 'In src/server/redis.ts line 12 it waits'],
    ['the file after the line', 'line 10 of redis.ts and line 30 of auth.ts', 'line 12 of redis.ts and line 30 of auth.ts'],
    ['several lines at once', 'lines 10, 11 and 13 of redis.ts', 'lines 12, 13 and 15 of redis.ts'],
    ['a line that one file alone was shown with', 'Line 12 closes it', 'Line 14 closes it'],
    ['a file that stands where it did', 'src/auth.ts:31 checks it', 'src/auth.ts:31 checks it'],
    ['no line at all', 'At 12:30 it calls localhost:6379, 3 times', 'At 12:30 it calls localhost:6379, 3 times'],
  ])('by %s', (_form, was, now) => {
    expect(shown().in(was)).toBe(now);
  });

  it('are of the file the text is about, when it names none', () => {
    const lines = shown();
    lines.add('src/other.ts', 5, [15]); // its line 10 is line 15 now
    expect(lines.in('line 10 waits')).toBeNull(); // of which of the two?
    expect(lines.in('line 10 waits', 'src/server/redis.ts')).toBe('line 12 waits');
  });

  it('cannot be told where the line was never shown, or two files answer to the name', () => {
    expect(shown().in('src/server/redis.ts:200 closes it')).toBeNull();
    const lines = shown();
    lines.add('packages/redis.ts', 7, [19]); // its line 12 is line 19 now
    expect(lines.in('redis.ts:12')).toBeNull();
    expect(lines.in('server/redis.ts:12')).toBe('server/redis.ts:14');
  });

  it('are all where they were when nothing moved, whatever line is named', () => {
    const lines = new MovedLines();
    lines.add('src/a.ts', 0, [1, 2]);
    expect(lines.none).toBe(true);
    expect(lines.in('src/a.ts:900')).toBe('src/a.ts:900');
    expect(shown().none).toBe(false);
  });

  it('are no part of what a text is fingerprinted on', () => {
    expect(withoutPlaces('lines 10-12 of src/a.ts:4 wait, 3 times')).toBe(withoutPlaces('lines 14-16 of src/a.ts:8 wait, 3 times'));
    expect(withoutPlaces('src/a.ts:4 waits 3 times')).not.toBe(withoutPlaces('src/a.ts:4 waits 5 times'));
  });
});
