/**
 * What kind of work something is, and how severe: each said by its word. A
 * category takes no color, so it is never read as urgency; a severity's
 * color goes with its word and stands for nothing else.
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import CategoryBadge, { SeverityBadge } from '../../components/category-badge';

describe('CategoryBadge', () => {
  it('says the category as a person writes it, in no color of its own', () => {
    const { container } = render(<><CategoryBadge category="ai_quality" /><CategoryBadge category="security" /></>);
    expect([...container.querySelectorAll('span')].map((s) => s.textContent)).toEqual(['AI quality', 'Security']);
    expect(new Set([...container.querySelectorAll('span')].map((s) => s.className)).size).toBe(1);
  });
});

describe('SeverityBadge', () => {
  it.each(['critical', 'high', 'medium', 'low', 'info'])('says %s in words, in the color of that severity', (severity) => {
    render(<SeverityBadge severity={severity} />);
    const badge = screen.getByText(new RegExp(`^${severity}$`, 'i'));
    expect(badge).toHaveClass(`text-severity-${severity}`);
  });

  it('says a severity it does not know as it is written, in the quietest color', () => {
    render(<SeverityBadge severity="unheard_of" />);
    expect(screen.getByText('Unheard of')).toHaveClass('text-severity-info');
  });
});
