import { describe, it, expect, vi, afterEach } from 'vitest';
import { nowISO } from '../../utils/datetime.js';
import { agoSaid, durationSaid } from '../../words.js';

// ---------------------------------------------------------------------------
// nowISO
// ---------------------------------------------------------------------------
describe('nowISO', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns a string', () => {
    expect(typeof nowISO()).toBe('string');
  });

  it('returns a valid ISO 8601 string', () => {
    const iso = nowISO();
    // ISO 8601 with milliseconds and trailing Z
    const isoRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    expect(iso).toMatch(isoRegex);
  });

  it('returns a string parseable by Date constructor', () => {
    const iso = nowISO();
    const date = new Date(iso);
    expect(date.getTime()).not.toBeNaN();
  });

  it('returns a value close to the current time', () => {
    const before = Date.now();
    const iso = nowISO();
    const after = Date.now();
    const parsed = new Date(iso).getTime();
    expect(parsed).toBeGreaterThanOrEqual(before);
    expect(parsed).toBeLessThanOrEqual(after);
  });

  it('returns a known timestamp when Date is faked', () => {
    const fakeDate = new Date('2024-06-15T12:00:00.000Z');
    vi.useFakeTimers();
    vi.setSystemTime(fakeDate);

    expect(nowISO()).toBe('2024-06-15T12:00:00.000Z');
  });

  it('returns different values when called with delay', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T00:00:00.000Z'));
    const first = nowISO();
    vi.advanceTimersByTime(1000);
    const second = nowISO();
    expect(first).not.toBe(second);
  });
});

// ---------------------------------------------------------------------------
// durationSaid, agoSaid
// ---------------------------------------------------------------------------
const [SECOND, MINUTE, HOUR, DAY] = [1000, 60_000, 3_600_000, 86_400_000];

describe('how long something took', () => {
  it.each([
    [0, '0 ms'], [0.3, '0 ms'], [765, '765 ms'], [999.6, '1 s'],
    [SECOND, '1 s'], [1234, '1.2 s'], [9 * SECOND + 400, '9.4 s'], [9 * SECOND + 600, '10 s'], [22 * SECOND, '22 s'], [59 * SECOND + 700, '1 min'],
    [MINUTE, '1 min'], [90 * SECOND, '1 min 30 s'], [287 * SECOND, '4 min 47 s'], [HOUR - 400, '1 h'],
    [HOUR, '1 h'], [75 * MINUTE, '1 h 15 min'], [DAY - 20 * SECOND, '1 day'],
    [DAY, '1 day'], [DAY + HOUR, '1 day 1 h'], [51 * HOUR, '2 days 3 h'],
  ])('%d ms is said %s', (ms, said) => expect(durationSaid(ms)).toBe(said));

  it('says none for less than none', () => expect(durationSaid(-5)).toBe('0 ms'));
});

describe('how long ago something was', () => {
  it.each([
    [0, 'just now'], [59 * SECOND, 'just now'], [MINUTE, '1 min ago'], [4 * MINUTE + 50 * SECOND, '4 min ago'], [HOUR, '1 h ago'], [23 * HOUR + 59 * MINUTE, '23 h ago'], [DAY, '1 day ago'], [51 * HOUR, '2 days ago'],
  ])('%d ms ago is said %s', (ms, said) => expect(agoSaid(ms)).toBe(said));
});
