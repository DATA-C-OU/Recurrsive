import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { OpportunityStatusBadge } from '../../components/opportunity-status-badge';
import type { OpportunityStatus } from '../../lib/api';

const CASES: Array<[OpportunityStatus, string, string]> = [
  ['proposed', 'Proposed', 'text-muted'],
  ['accepted', 'Accepted', 'text-info'],
  ['in_progress', 'In progress', 'text-info'],
  ['implemented', 'Marked fixed', 'text-warning'],
  ['validated', 'Fix verified', 'text-success'],
  ['rejected', 'Rejected', 'text-muted'],
  ['archived', 'Archived', 'text-muted'],
];

describe('OpportunityStatusBadge', () => {
  it.each(CASES)('shows %s as %s with the correct semantic tone', (status, label, tone) => {
    render(<OpportunityStatusBadge status={status} />);
    const badge = screen.getByText(label);
    expect(badge).toHaveAttribute('data-status', status);
    expect(badge.className).toContain(tone);
  });

  it('does not present a marked fix as a verified outcome', () => {
    const { rerender } = render(<OpportunityStatusBadge status="implemented" />);
    expect(screen.getByText('Marked fixed')).toBeInTheDocument();
    expect(screen.queryByText('Fix verified')).not.toBeInTheDocument();

    rerender(<OpportunityStatusBadge status="validated" />);
    expect(screen.getByText('Fix verified')).toBeInTheDocument();
    expect(screen.queryByText('Marked fixed')).not.toBeInTheDocument();
  });
});
