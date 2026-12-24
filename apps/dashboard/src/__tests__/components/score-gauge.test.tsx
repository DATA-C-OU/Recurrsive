/**
 * Tests for the ScoreGauge component.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ScoreGauge from '../../components/score-gauge';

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

  it('takes one color at any score: a score is a number, not a state the product decides', () => {
    const arcs = [0, 39, 74, 89, 100].map((value) => {
      const { container, unmount } = render(<ScoreGauge value={value} />);
      const color = container.querySelectorAll('circle')[1]!.getAttribute('stroke');
      unmount();
      return color;
    });
    expect(new Set(arcs)).toEqual(new Set(['var(--rc-brand)']));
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
