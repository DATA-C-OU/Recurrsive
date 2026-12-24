/**
 * HealthChart plots the health score recorded at each analysis, and says so
 * plainly when there is not enough history for a trend. The chart library is
 * the real one: jsdom lays nothing out, so the test gives the chart's
 * container the size a page gives it, as a browser would report it.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import HealthChart, { dayTicks, timeTicks, type HealthPoint } from '../../components/health-chart';
import { formatTime } from '@/lib/format';

const WIDTH = 600;
const HEIGHT = 240;

/** A browser's ResizeObserver, for an element whose size does not change. */
class LaidOut implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const POINTS: HealthPoint[] = [
  { timestamp: '2026-11-20T10:00:00.000Z', score: 85 },
  { timestamp: '2026-11-24T10:00:00.000Z', score: 88 },
  { timestamp: '2026-11-27T10:00:00.000Z', score: 92 },
];

const observer = global.ResizeObserver;

beforeAll(() => {
  global.ResizeObserver = LaidOut;
  // The layout size the chart reads from its container
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => WIDTH });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => HEIGHT });
});

afterAll(() => {
  global.ResizeObserver = observer;
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
});

describe('HealthChart', () => {
  it('draws one line through the recorded scores', () => {
    const { container } = render(<HealthChart data={POINTS} />);
    const line = container.querySelector('.recharts-area-curve');
    expect(line).not.toBeNull();
    // One point of the path per analysis (a move, then a curve to each next point)
    expect(line!.getAttribute('d')!.match(/[MC]/g)).toHaveLength(POINTS.length);
  });

  it('summarizes the data in text for screen readers', () => {
    render(<HealthChart data={POINTS} />);
    expect(screen.getByText(/3 analyses from .* latest score 92\./)).toBeInTheDocument();
  });

  it('says how many points are on an earlier scale than the latest', () => {
    const rescaled: HealthPoint[] = [{ ...POINTS[0]!, score: 0, same_scale: false }, { ...POINTS[1]!, same_scale: true }, { ...POINTS[2]!, same_scale: true }];
    render(<HealthChart data={rescaled} />);
    expect(screen.getByText(/latest score 92\. 1 of them scored before the size of the code was counted, so not on the latest analysis's scale\./)).toBeInTheDocument();
  });

  it('hides the drawing from assistive technology, and nothing in it takes focus', () => {
    // The caption carries what the chart shows; a focusable element inside a hidden one is a trap for keyboard users
    const { container } = render(<HealthChart data={POINTS} />);
    const hidden = container.querySelector('[aria-hidden="true"]');
    expect(hidden?.querySelector('.recharts-surface')).not.toBeNull();
    expect([...hidden!.querySelectorAll('[tabindex]')].filter((el) => el.getAttribute('tabindex') !== '-1')).toEqual([]);
    expect(hidden!.querySelector('[role="application"]')).toBeNull();
  });

  it('says how many points come from an analysis in which not every rule ran', () => {
    const { rerender } = render(<HealthChart data={[{ ...POINTS[0]!, complete: true }, { ...POINTS[1]!, complete: false }, { ...POINTS[2]!, complete: null }]} />);
    expect(screen.getByText(/latest score 92\. 1 of them from an analysis in which not every rule ran\./)).toBeInTheDocument();
    rerender(<HealthChart data={POINTS.map((p) => ({ ...p, complete: false }))} />);
    expect(screen.getByText(/Not every rule ran in these analyses\./)).toBeInTheDocument();
  });

  it('side by side with others it is lower and says where it began and where it is, in place of the sentence the page says once', () => {
    const { container } = render(<HealthChart compact title="Security" data={POINTS} />);
    expect(container.querySelector('.recharts-surface')).not.toBeNull();
    const caption = container.querySelector('figcaption')!;
    // Read aloud as a sentence, shown as the two numbers the line joins
    expect(caption.textContent).toBe('Securityfrom 85 to 85 → 92');
    expect(caption.querySelector('.sr-only')!.textContent).toBe('from 85 to ');
    expect(caption.querySelector('[aria-hidden="true"]')!.textContent).toBe('85 → ');
    expect(screen.queryByText(/3 analyses from/)).toBeNull();
    // The same scale as every chart beside it: 0 to 100, with three lines to read it by
    const written = [...container.querySelectorAll('text')].map((t) => t.textContent);
    expect(written).toEqual(expect.arrayContaining(['0', '50', '100']));
    expect(written).not.toContain('25');
  });

  it('does not draw a trend from a single analysis', () => {
    const { container } = render(<HealthChart data={POINTS.slice(0, 1)} />);
    expect(container.querySelector('.recharts-surface')).toBeNull();
    expect(screen.getByText('A trend appears after the second analysis.')).toBeInTheDocument();
    // One analysis is said in the singular, without a range
    expect(screen.getByText(/^1 analysis, on .*; score 85\.$/)).toBeInTheDocument();
  });

  it('says it of one partial analysis in the singular', () => {
    render(<HealthChart data={[{ ...POINTS[0]!, complete: false }]} />);
    expect(screen.getByText(/^1 analysis, on .*; score 85\. Not every rule ran in it\.$/)).toBeInTheDocument();
  });

  it('says so when there is no history at all', () => {
    const { container } = render(<HealthChart data={[]} />);
    expect(container.querySelector('.recharts-surface')).toBeNull();
    expect(screen.getAllByText('No analyses recorded yet.').length).toBeGreaterThan(0);
  });
});

describe('the time axis', () => {
  it('ticks once per day at most, never writing a date twice', () => {
    const at = (s: string) => new Date(s).getTime();
    const ticks = dayTicks([at('2026-12-08T10:00:00'), at('2026-12-09T09:00:00'), at('2026-12-09T15:00:00'), at('2026-12-12T05:29:00')])!;
    const days = ticks.map((t) => new Date(t).toDateString());
    expect(new Set(days).size).toBe(days.length);
    expect(ticks.every((t) => new Date(t).getHours() === 0 && new Date(t).getMinutes() === 0)).toBe(true);
    expect(days).toEqual(['Wed Dec 09 2026', 'Thu Dec 10 2026', 'Fri Dec 11 2026', 'Sat Dec 12 2026']);
    // a long range is thinned to at most six
    expect(dayTicks([at('2026-01-01T00:00:00'), at('2026-12-01T00:00:00')])!.length).toBeLessThanOrEqual(6);
    // within one day the ticks are times of day
    expect(dayTicks([at('2026-12-12T01:00:00'), at('2026-12-12T09:00:00')])).toBeUndefined();
  });

  it('writes days, not times of day, as soon as the analyses are of more than one day', () => {
    const at = (s: string) => new Date(s).getTime();
    // Seen in production: two analyses 46 hours apart read "13:48" then "11:49", as if time ran backwards
    const apart = [at('2026-12-21T13:48:00'), at('2026-12-23T11:49:00')];
    expect(timeTicks(apart)).toBeUndefined();
    expect(dayTicks(apart)!.map((t) => new Date(t).toDateString())).toEqual(['Tue Dec 22 2026', 'Wed Dec 23 2026']);
    // twenty minutes across midnight: the tick is where the day begins
    const midnight = [at('2026-12-23T23:50:00'), at('2026-12-24T00:10:00')];
    expect(timeTicks(midnight)).toBeUndefined();
    expect(dayTicks(midnight)).toEqual([at('2026-12-24T00:00:00')]);
  });

  it('within one day it ticks at the analyses, never writing a time twice', () => {
    const at = (s: string) => new Date(s).getTime();
    // three analyses in one minute are one time on the axis
    expect(timeTicks([at('2026-12-24T20:02:05'), at('2026-12-24T20:02:31'), at('2026-12-24T20:02:58')])).toEqual([at('2026-12-24T20:02:05')]);
    // each time written once, at its first analysis, in order
    const day = timeTicks([at('2026-12-24T14:30:00'), at('2026-12-24T09:15:00'), at('2026-12-24T09:15:40'), at('2026-12-24T20:02:00')])!;
    expect(day.map((t) => formatTime(t))).toEqual(['09:15', '14:30', '20:02']);
    // many analyses in a day are thinned to six, the first and the last among them
    const many = Array.from({ length: 40 }, (_, i) => at('2026-12-24T00:00:00') + i * 30 * 60 * 1000);
    const thinned = timeTicks(many)!;
    expect(thinned).toHaveLength(6);
    expect([thinned[0], thinned.at(-1)]).toEqual([many[0], many.at(-1)]);
    expect(new Set(thinned.map((t) => formatTime(t))).size).toBe(6);
    // across days the days are the ticks, and with no analysis there are none
    expect(timeTicks([at('2026-12-08T10:00:00'), at('2026-12-12T05:29:00')])).toBeUndefined();
    expect(timeTicks([])).toBeUndefined();
  });

  it('a line that ends where it began says how far it went: its two ends alone would say nothing happened', () => {
    const day = (n: number, score: number): HealthPoint => ({ timestamp: `2026-12-${String(n).padStart(2, '0')}T09:00:00`, score });
    const { unmount } = render(<HealthChart compact title="Security" data={[day(17, 100), day(20, 96), day(21, 98), day(23, 100)]} />);
    expect(screen.getByText('from 100 by way of 96 to')).toBeInTheDocument();
    expect(screen.getByText('100 → 96 →')).toBeInTheDocument();
    unmount();
    // one that ends elsewhere joins its two ends
    render(<HealthChart compact title="Reliability" data={[day(17, 83), day(20, 70), day(23, 92)]} />);
    expect(screen.getByText('from 83 to')).toBeInTheDocument();
    expect(screen.getByText('83 →')).toBeInTheDocument();
  });

  it('says one day once, not as a range from itself to itself', () => {
    render(<HealthChart data={[{ timestamp: '2026-12-24T09:00:00', score: 66 }, { timestamp: '2026-12-24T20:02:00', score: 62 }]} />);
    expect(screen.getByText(/^2 analyses on 24 Dec 2026; latest score 62\.$/)).toBeInTheDocument();
  });
});
