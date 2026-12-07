/**
 * Opportunities page: open ones by default (validated, rejected and archived
 * need no work), the closed ones one choice away, and a page with nothing
 * open says so instead of "no match". Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import OpportunitiesPage from '../../app/projects/[project]/opportunities/page';
import { answerProjects, renderProjectPage } from '../project-page';
import type { Role } from '../../lib/auth-context';
import type { OpportunityStatus } from '../../lib/api';
import { jsonResponse, makeOpportunity } from '../fixtures';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ada', role: 'analyst' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));

const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

const opp = (id: string, title: string, status: OpportunityStatus) => makeOpportunity({ id, title, status });

function serve(items: ReturnType<typeof makeOpportunity>[]) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => Promise.resolve(answerProjects(String(url)) ?? jsonResponse({ data: items, total: items.length, limit: 200, offset: 0, has_more: false })));
}

describe('Opportunities page', () => {
  beforeEach(() => {
    auth.user = { userId: 'u1', username: 'ada', role: 'analyst' };
  });

  it('shows the open ones by default and the closed ones on request', async () => {
    serve([opp('11111111-1111-5111-8111-111111111111', 'Open one', 'proposed'), opp('22222222-2222-5222-8222-222222222222', 'Fixed one', 'validated'), opp('33333333-3333-5333-8333-333333333333', 'Turned down', 'rejected')]);
    renderProjectPage(<OpportunitiesPage />, '/opportunities');
    const list = await screen.findByRole('list', { name: 'Opportunities' });
    expect(within(list).getByText('Open one')).toBeInTheDocument();
    expect(within(list).queryByText('Fixed one')).not.toBeInTheDocument();
    expect(screen.getByText('1 of 3 opportunities')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'closed' } });
    expect(within(screen.getByRole('list', { name: 'Opportunities' })).getByText('Fixed one')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Opportunities' })).queryByText('Open one')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: '' } });
    expect(screen.getByText('3 of 3 opportunities')).toBeInTheDocument();
  });

  it('after a decision the opportunity stays on screen, saying it left the list', async () => {
    const first = opp('11111111-1111-5111-8111-111111111111', 'Open one', 'proposed');
    serve([first, opp('44444444-4444-5444-8444-444444444444', 'Another open one', 'proposed')]);
    renderProjectPage(<OpportunitiesPage />, '/opportunities');
    await screen.findByRole('list', { name: 'Opportunities' });
    // the decision's answer goes to the PATCH, whatever else the page reads meanwhile (the latest analysis, for one)
    const reads = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'PATCH' ? Promise.resolve(jsonResponse({ data: { ...first, status: 'rejected', false_positive: false } })) : reads(url, init));
    fireEvent.change(screen.getByLabelText('Move to'), { target: { value: 'rejected' } });
    fireEvent.click(screen.getByLabelText(/It is real, but not worth doing/));
    fireEvent.click(screen.getByRole('button', { name: 'Save decision' }));
    expect(await screen.findByText(/Now rejected: no longer in this list/)).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Open one' })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Opportunities' })).queryByText('Open one')).not.toBeInTheDocument();
  });

  it('says when nothing is open rather than "no match"', async () => {
    serve([opp('22222222-2222-5222-8222-222222222222', 'Fixed one', 'validated')]);
    renderProjectPage(<OpportunitiesPage />, '/opportunities');
    expect(await screen.findByText('Nothing open')).toBeInTheDocument();
  });
});
