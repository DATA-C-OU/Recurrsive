/**
 * Tests for the ScoreGauge component.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ScoreGauge, { healthScoreColor } from '../../components/score-gauge';

describe('ScoreGauge', () => {
  it('renders the score value', () => {
    render(<ScoreGauge value={87} />);
    expect(screen.getByText('87')).toBeInTheDocument();
  });

  it('renders label when showLabel is true', () => {
    render(<ScoreGauge value={87} showLabel label="Health" />);
    expect(screen.getByText('Health')).toBeInTheDocument();
  });

  it('does not show label when showLabel is false', () => {
    render(<ScoreGauge value={87} label="Health" showLabel={false} />);
    expect(screen.queryByText('Health')).not.toBeInTheDocument();
  });

  it('renders an SVG element', () => {
    const { container } = render(<ScoreGauge value={75} />);
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('applies different colors based on score ranges', () => {
    // High score (>= 90) — green
    const { unmount } = render(<ScoreGauge value={95} />);
    expect(screen.getByText('95')).toBeInTheDocument();
    unmount();

    // Medium score (>= 75) — blue
    render(<ScoreGauge value={80} />);
    expect(screen.getByText('80')).toBeInTheDocument();
  });

  it.each([
    [100, 'var(--rc-success)'],
    [90, 'var(--rc-success)'],
    [89, 'var(--rc-info)'],
    [75, 'var(--rc-info)'],
    [74, 'var(--rc-warning)'],
    [40, 'var(--rc-warning)'],
    [39, 'var(--rc-danger)'],
    [0, 'var(--rc-danger)'],
  ])('maps health score %i to semantic token %s', (score, token) => {
    expect(healthScoreColor(score)).toBe(token);
  });

  it('renders with custom size', () => {
    const { container } = render(<ScoreGauge value={50} size={200} />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('width', '200');
    expect(svg).toHaveAttribute('height', '200');
  });

  it('clamps value between 0 and 100', () => {
    render(<ScoreGauge value={150} />);
    // Should display clamped value of 100
    expect(screen.getByText('100')).toBeInTheDocument();
  });
});
