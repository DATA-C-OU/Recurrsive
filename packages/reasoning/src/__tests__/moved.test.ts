/**
 * A line a text names is named where it is now, in each form a model writes
 * it in, or the text is said to be one that cannot be placed again.
 */

import { describe, expect, it } from 'vitest';
import { MovedLines, withoutPlaces } from '../moved.js';

/** `src/server/redis.ts` was shown at 10 to 14 and stands two lines lower; `src/auth.ts` at 30 to 32, where it was. */
function shown(): MovedLines {
  const lines = new MovedLines();
  lines.add('src/server/redis.ts', 2, 14, [12, 13, 14, 15, 16]);
  lines.add('src/auth.ts', 0, 31, [30, 31, 32]);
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
    ['lines that go on after the first', 'redis.ts:10/12 and :14, `redis.ts:11`/`:13`', 'redis.ts:12/14 and :16, `redis.ts:13`/`:15`'],
    ['a list, and a count of something else', 'redis.ts:10, :12 and :14, in redis.ts:12 and 3 files', 'redis.ts:12, :14 and :16, in redis.ts:14 and 3 files'],
    ['lines a slash or an ampersand parts', 'lines 10/12 & 14 of redis.ts', 'lines 12/14 & 16 of redis.ts'],
    ['the line alone, after its file', 'For :10 and :12, wait', 'For :12 and :14, wait'],
    ['a line that one file alone was shown with', 'Line 12 closes it', 'Line 14 closes it'],
    ['a file that stands where it did', 'src/auth.ts:31 checks it', 'src/auth.ts:31 checks it'],
    ['no line at all', 'At 12:30 it calls localhost:6379, 3 times', 'At 12:30 it calls localhost:6379, 3 times'],
  ])('by %s', (_form, was, now) => {
    expect(shown().in(was)).toBe(now);
  });

  it('are of the file the text is about, when it names none', () => {
    const lines = shown();
    lines.add('src/other.ts', 5, 15); // its line 10 is line 15 now
    expect(lines.in('line 10 waits')).toBeNull(); // of which of the two?
    expect(lines.in('line 10 waits', 'src/server/redis.ts')).toBe('line 12 waits');
  });

  it('cannot be told where the line was never shown, or two files answer to the name', () => {
    expect(shown().in('src/server/redis.ts:200 closes it')).toBeNull();
    const lines = shown();
    lines.add('packages/redis.ts', 7, 19); // its line 12 is line 19 now
    expect(lines.in('redis.ts:12')).toBeNull();
    expect(lines.in('server/redis.ts:12')).toBe('server/redis.ts:14');
  });

  it('cannot be told when a place is named by its number alone', () => {
    // The place at 12 stands at 14 now; the one at 31 stands where it did
    for (const text of ['the call at 12 waits', 'the calls at 12 and 40 wait', 'the 12 line is misread', 'redis:12 waits', 'the 12 and 13 sites']) {
      const lines = shown();
      lines.add('src/server/redis.ts', 2, 15);
      expect(lines.in(text), text).toBeNull();
    }
    for (const text of ['the calls at 31 and 40 wait', '12 low-severity places', '12 files call it', 'at 12 files', 'a 12-line function', '12% of it', 'next 14.12.1 at ^12', '#12 fixed it', 'redis:6379']) expect(shown().in(text)).toBe(text);
  });

  it('are all where they were when nothing moved, whatever line is named', () => {
    const lines = new MovedLines();
    lines.add('src/a.ts', 0, 1, [1, 2]);
    expect(lines.none).toBe(true);
    expect(lines.in('src/a.ts:900')).toBe('src/a.ts:900');
    expect(shown().none).toBe(false);
  });

  it('are no part of what a text is fingerprinted on', () => {
    expect(withoutPlaces('lines 10-12 of src/a.ts:4 wait, 3 times')).toBe(withoutPlaces('lines 14-16 of src/a.ts:8 wait, 3 times'));
    expect(withoutPlaces('src/a.ts:4 waits 3 times')).not.toBe(withoutPlaces('src/a.ts:4 waits 5 times'));
  });
});
