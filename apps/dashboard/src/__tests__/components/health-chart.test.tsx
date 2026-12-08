/**
 * HealthChart plots the health score recorded at each analysis, and says so
 * plainly when there is not enough history for a trend.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import HealthChart, { type HealthPoint } from '../../components/health-chart';

vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div data-testid="responsive-container">{children}</div>,
  AreaChart: ({ children, data }: { children: React.ReactNode; data: unknown[] }) => (
    <div data-testid="area-chart" data-points={data.length}>
      {children}
    </div>
  ),
  Area: ({ dataKey }: { dataKey: string }) => <div data-testid={`area-${dataKey}`} />,
  XAxis: () => <div data-testid="x-axis" />,
  YAxis: () => <div data-testid="y-axis" />,
  CartesianGrid: () => <div />,
  Tooltip: () => <div />,
}));

const POINTS: HealthPoint[] = [
  { timestamp: '2026-11-20T10:00:00.000Z', score: 85 },
  { timestamp: '2026-11-24T10:00:00.000Z', score: 88 },
  { timestamp: '2026-11-27T10:00:00.000Z', score: 92 },
];

describe('HealthChart', () => {
  it('plots one series of the recorded scores', () => {
    render(<HealthChart data={POINTS} />);
    expect(screen.getByTestId('area-chart')).toHaveAttribute('data-points', '3');
    expect(screen.getByTestId('area-score')).toBeInTheDocument();
  });

  it('summarises the data in text for screen readers', () => {
    render(<HealthChart data={POINTS} />);
    expect(screen.getByText(/3 analyses from .* latest score 92\./)).toBeInTheDocument();
  });

  it('says how many points come from an analysis in which not every rule ran', () => {
    const { rerender } = render(<HealthChart data={[{ ...POINTS[0]!, complete: true }, { ...POINTS[1]!, complete: false }, { ...POINTS[2]!, complete: null }]} />);
    expect(screen.getByText(/latest score 92\. 1 of them from an analysis in which not every rule ran\./)).toBeInTheDocument();
    rerender(<HealthChart data={POINTS.map((p) => ({ ...p, complete: false }))} />);
    expect(screen.getByText(/Not every rule ran in these analyses\./)).toBeInTheDocument();
  });

  it('does not draw a trend from a single analysis', () => {
    render(<HealthChart data={POINTS.slice(0, 1)} />);
    expect(screen.queryByTestId('area-chart')).not.toBeInTheDocument();
    expect(screen.getByText('A trend appears after the second analysis.')).toBeInTheDocument();
    // One analysis is said in the singular, without a range
    expect(screen.getByText(/^1 analysis, on .*; score 85\.$/)).toBeInTheDocument();
  });

  it('says it of one partial analysis in the singular', () => {
    render(<HealthChart data={[{ ...POINTS[0]!, complete: false }]} />);
    expect(screen.getByText(/^1 analysis, on .*; score 85\. Not every rule ran in it\.$/)).toBeInTheDocument();
  });

  it('says when there is no history', () => {
    render(<HealthChart data={[]} />);
    expect(screen.getAllByText('No analyses recorded yet.').length).toBeGreaterThan(0);
  });

  it('uses the given title', () => {
    render(<HealthChart data={POINTS} title="Security" />);
    expect(screen.getByRole('heading', { name: 'Security' })).toBeInTheDocument();
  });
});
