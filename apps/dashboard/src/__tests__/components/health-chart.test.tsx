/**
 * HealthChart plots the health score recorded at each analysis, and says so
 * plainly when there is not enough history for a trend. The chart library is
 * the real one: jsdom lays nothing out, so the test gives the chart's
 * container the size a page gives it, as a browser would report it.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import HealthChart, { dayTicks, type HealthPoint } from '../../components/health-chart';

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
    // under two days, the chart's own ticks (by the hour)
    expect(dayTicks([at('2026-12-12T01:00:00'), at('2026-12-12T09:00:00')])).toBeUndefined();
  });
});
