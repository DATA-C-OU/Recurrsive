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
import { fetchMock, jsonResponse, makeOpportunity } from '../fixtures';
import { nav } from '../navigation';
import { STACKED } from '../../lib/media';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ada', role: 'analyst' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));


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

  it('reads the one that is open with its cases, which the list does not give, and keeps them when it is decided on', async () => {
    const first = opp('11111111-1111-5111-8111-111111111111', 'Open one', 'proposed');
    serve([first]);
    const lists = fetchMock.getMockImplementation()!;
    const cases = { cases: [{ finding_id: 'f1', statement: 'No lockfile beside it.', severity: 'medium', evidence: [], locations: [{ file: 'package.json', start_line: 1, code: { lines: [{ n: 1, text: '{' }] } }] }], case_count: 1, code_note: null };
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (!String(url).startsWith(`/api/v1/opportunities/${first.id}`)) return lists(url, init);
      return Promise.resolve(jsonResponse({ data: { ...first, ...cases, ...(init?.method === 'PATCH' ? { status: 'accepted' } : {}) } }));
    });
    renderProjectPage(<OpportunitiesPage />, '/opportunities');
    expect(await screen.findByRole('region', { name: 'Code at package.json:1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(await screen.findByText('Accepted', { selector: '[data-testid="status"]' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Code at package.json:1' })).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole('button', { name: 'Reject…' }));
    fireEvent.click(screen.getByLabelText(/It is real, but not worth doing/));
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText(/Now rejected: no longer in this list/)).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Open one' })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Opportunities' })).queryByText('Open one')).not.toBeInTheDocument();
  });

  it('keeps what is shown in the address: each entry is a link, and the address opens the one it names with its filters', async () => {
    const a = opp('11111111-1111-5111-8111-111111111111', 'First one', 'proposed');
    const b = opp('55555555-5555-5555-8555-555555555555', 'Second one', 'proposed');
    serve([a, b, opp('22222222-2222-5222-8222-222222222222', 'Fixed one', 'validated')]);
    renderProjectPage(<OpportunitiesPage />, `/opportunities?selected=${b.id}&status=closed`);
    // the address chose the closed ones, and the one it names is open beside them even though it is not among them
    const list = await screen.findByRole('list', { name: 'Opportunities' });
    expect(within(list).getByText('Fixed one')).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Second one' })).toBeInTheDocument();
    // every entry is a link to this page with it open, keeping the filters: it opens in a new tab, and Back returns
    const link = within(list).getByText('Fixed one').closest('a')!;
    expect(link.getAttribute('href')).toBe('/projects/werhythm-production/opportunities?selected=22222222-2222-5222-8222-222222222222&status=closed');
    // a filter changed on the page is written to the address in place; "all" is a value, the default is left out
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: '' } });
    expect(nav.replace).toHaveBeenLastCalledWith(`/projects/werhythm-production/opportunities?selected=${b.id}&status=`, { scroll: false });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'open' } });
    expect(nav.replace).toHaveBeenLastCalledWith(`/projects/werhythm-production/opportunities?selected=${b.id}`, { scroll: false });
  });

  it('on a narrow screen opens an opportunity on its own page, not below the whole list', async () => {
    const wide = window.matchMedia;
    window.matchMedia = (query: string) => ({ ...wide(query), matches: query === STACKED });
    try {
      const a = opp('11111111-1111-5111-8111-111111111111', 'First one', 'proposed');
      serve([a]);
      renderProjectPage(<OpportunitiesPage />, '/opportunities');
      const list = await screen.findByRole('list', { name: 'Opportunities' });
      expect(within(list).getByText('First one').closest('a')!.getAttribute('href')).toBe(`/projects/werhythm-production/opportunities/${a.id}`);
      expect(screen.getByRole('article', { name: 'First one' }).closest('.card')).toHaveClass('hidden');
    } finally {
      window.matchMedia = wide;
    }
  });

  it('says when nothing is open rather than "no match"', async () => {
    serve([opp('22222222-2222-5222-8222-222222222222', 'Fixed one', 'validated')]);
    renderProjectPage(<OpportunitiesPage />, '/opportunities');
    expect(await screen.findByText('Nothing open')).toBeInTheDocument();
  });
});
