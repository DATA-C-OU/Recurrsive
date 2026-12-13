/**
 * Tests for CategoryBadge and SeverityBadge components.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import CategoryBadge, { SeverityBadge } from '../../components/category-badge';

describe('CategoryBadge', () => {
  it('renders category text', () => {
    render(<CategoryBadge category="Security" />);
    expect(screen.getByText('Security')).toBeInTheDocument();
  });

  it('renders all known categories', () => {
    const categories = ['Security', 'Performance', 'Cost', 'DevOps', 'Architecture', 'Database', 'Reliability', 'Frontend'];
    const { container } = render(
      <div>
        {categories.map(c => <CategoryBadge key={c} category={c} />)}
      </div>
    );
    categories.forEach(c => {
      expect(screen.getByText(c)).toBeInTheDocument();
    });
    // Each should render as a span
    expect(container.querySelectorAll('span').length).toBe(categories.length);
  });

  it('keeps category styling neutral so category never implies severity or priority', () => {
    const { unmount } = render(
      <div>
        <CategoryBadge category="Security" />
        <CategoryBadge category="Performance" />
      </div>,
    );
    const security = screen.getByText('Security');
    const performance = screen.getByText('Performance');
    expect(security.className).toContain('bg-card');
    expect(security.className).toContain('text-text-secondary');
    expect(security.className).toContain('border-border');
    expect(security.className).toBe(performance.className);
    unmount();
  });

  it('renders an unknown category with the same neutral treatment', () => {
    render(<CategoryBadge category="Unknown" />);
    expect(screen.getByText('Unknown').className).toContain('bg-card');
  });

  it('supports md size', () => {
    render(<CategoryBadge category="Security" size="md" />);
    const badge = screen.getByText('Security');
    expect(badge.className).toContain('text-xs');
  });

  it('defaults to sm size', () => {
    render(<CategoryBadge category="Security" />);
    const badge = screen.getByText('Security');
    expect(badge.className).toContain('text-[11px]');
  });
});

describe('SeverityBadge', () => {
  it('renders severity text', () => {
    render(<SeverityBadge severity="critical" />);
    expect(screen.getByText('critical')).toBeInTheDocument();
  });

  it('maps every engine severity to its semantic token, including informational', () => {
    const severities = ['critical', 'high', 'medium', 'low', 'info'];
    severities.forEach((severity) => {
      const { unmount } = render(<SeverityBadge severity={severity} />);
      const badge = screen.getByText(severity);
      expect(badge).toBeInTheDocument();
      expect(badge.className).toContain(`text-severity-${severity}`);
      expect(badge.className).toContain(`bg-severity-${severity}/10`);
      expect(badge.querySelector('span')?.className).toContain(`bg-severity-${severity}`);
      unmount();
    });
  });

  it('renders an unknown severity with the informational fallback style', () => {
    render(<SeverityBadge severity="unrecognized" />);
    const badge = screen.getByText('unrecognized');
    expect(badge.className).toContain('text-severity-info');
    expect(badge.className).toContain('bg-severity-info/10');
  });

  it('includes a dot indicator', () => {
    const { container } = render(<SeverityBadge severity="critical" />);
    const dot = container.querySelector('span > span');
    expect(dot).toBeInTheDocument();
    expect(dot?.className).toContain('rounded-full');
  });
});
