import { describe, it, expect, vi, afterEach } from 'vitest';
import { nowISO, formatDuration } from '../../utils/datetime.js';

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
// formatDuration
// ---------------------------------------------------------------------------
describe('formatDuration', () => {
  it('formats sub-second durations as milliseconds', () => {
    expect(formatDuration(500)).toBe('500ms');
    expect(formatDuration(0)).toBe('0ms');
    expect(formatDuration(999)).toBe('999ms');
  });

  it('formats exact seconds', () => {
    expect(formatDuration(1000)).toBe('1s');
    expect(formatDuration(5000)).toBe('5s');
  });

  it('formats minutes and seconds', () => {
    expect(formatDuration(90_000)).toBe('1m 30s');
    expect(formatDuration(150_000)).toBe('2m 30s');
  });

  it('formats exact minutes', () => {
    expect(formatDuration(60_000)).toBe('1m');
    expect(formatDuration(120_000)).toBe('2m');
  });

  it('formats hours and minutes', () => {
    expect(formatDuration(3_600_000 + 900_000)).toBe('1h 15m');
  });

  it('formats exact hours', () => {
    expect(formatDuration(3_600_000)).toBe('1h');
  });

  it('formats days and hours', () => {
    expect(formatDuration(86_400_000 + 3_600_000)).toBe('1d 1h');
  });

  it('formats exact days', () => {
    expect(formatDuration(86_400_000)).toBe('1d');
    expect(formatDuration(2 * 86_400_000)).toBe('2d');
  });

  it('rounds millisecond values', () => {
    expect(formatDuration(1.7)).toBe('2ms');
    expect(formatDuration(0.3)).toBe('0ms');
  });
});

