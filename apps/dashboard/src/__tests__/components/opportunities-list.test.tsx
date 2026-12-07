/**
 * Tests for the OpportunitiesList component (overview's top opportunities).
 */

import { beforeEach, describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import OpportunitiesList from '../../components/opportunities-list';
import { goTo } from '../navigation';
import { makeOpportunity } from '../fixtures';

const LIST = Array.from({ length: 7 }, (_, i) => makeOpportunity({ id: `opp-${i}`, title: `Opportunity ${i}` }));

describe('OpportunitiesList', () => {
  beforeEach(() => goTo('/projects/app'));
  it('renders the section title and a link to all opportunities', () => {
    render(<OpportunitiesList opportunities={LIST} />);
    expect(screen.getByRole('heading', { name: 'Top opportunities' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /All opportunities/ })).toHaveAttribute('href', '/projects/app/opportunities');
  });

  it('keeps the server order and shows five', () => {
    render(<OpportunitiesList opportunities={LIST} />);
    const items = within(screen.getByRole('list', { name: 'Top opportunities' })).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(items[0]).toHaveTextContent('Opportunity 0');
  });

  it('shows effort, confidence and impact as the server states them', () => {
    render(<OpportunitiesList opportunities={LIST.slice(0, 1)} />);
    const item = screen.getByRole('listitem');
    expect(item).toHaveTextContent('effort 0.6 h');
    expect(item).toHaveTextContent('confidence 95%');
    expect(item).toHaveTextContent('Impact not quantified');
    expect(item).not.toHaveTextContent(/score|ROI/i);
  });

  it('links each opportunity to its page', () => {
    render(<OpportunitiesList opportunities={LIST.slice(0, 1)} />);
    expect(screen.getByRole('link', { name: /Opportunity 0/ })).toHaveAttribute('href', '/projects/app/opportunities/opp-0');
  });

  it('shows an empty state', () => {
    render(<OpportunitiesList opportunities={[]} />);
    expect(screen.getByText('No opportunities found yet.')).toBeInTheDocument();
  });
});
