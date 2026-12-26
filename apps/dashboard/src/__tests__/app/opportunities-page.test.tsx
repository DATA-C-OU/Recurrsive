/**
 * Opportunities page: open ones by default (validated, rejected and archived
 * need no work), the closed ones one choice away, and a page with nothing
 * open says so instead of "no match". Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, screen, fireEvent, waitFor, within } from '@testing-library/react';
import OpportunitiesPage from '../../app/projects/[project]/opportunities/page';
import { SaidBar } from '../../components/said';
import { WithActions } from '../../components/with-actions';
import { say } from '../../lib/said';
import { answerProjects, renderProjectPage } from '../project-page';
import type { Role } from '../../lib/auth-context';
import type { OpportunityStatus } from '../../lib/api';
import { fetchMock, jsonResponse, makeOpportunity } from '../fixtures';
import { nav } from '../navigation';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ada', role: 'analyst' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));


const opp = (id: string, title: string, status: OpportunityStatus) => makeOpportunity({ id, title, status });

function serve(items: ReturnType<typeof makeOpportunity>[]) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    // One of them, asked for by its id, is answered alone
    const one = items.find((o) => String(url).startsWith(`/api/v1/opportunities/${o.id}`));
    return Promise.resolve(answerProjects(String(url)) ?? jsonResponse(one ? { data: one } : { data: items, total: items.length, limit: 200, offset: 0, has_more: false }));
  });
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
    // The pages' own box, with less room than a list and its detail need: a small window, or the assistant beside it
    const box = Object.assign(document.createElement('main'), { id: 'main-content' });
    Object.defineProperty(box, 'clientWidth', { value: 800 });
    document.body.append(box);
    try {
      const a = opp('11111111-1111-5111-8111-111111111111', 'First one', 'proposed');
      serve([a]);
      renderProjectPage(<WithActions><OpportunitiesPage /></WithActions>, '/opportunities');
      const list = await screen.findByRole('list', { name: 'Opportunities' });
      expect(within(list).getByText('First one').closest('a')!.getAttribute('href')).toBe(`/projects/werhythm-production/opportunities/${a.id}`);
      // None is open beside the list, so no key decides on one: it would be one nobody sees
      expect(screen.queryByRole('article')).not.toBeInTheDocument();
      fireEvent.keyDown(document.body, { key: 'a' });
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
    } finally {
      box.remove();
    }
  });

  it('says when nothing is open rather than "no match"', async () => {
    serve([opp('22222222-2222-5222-8222-222222222222', 'Fixed one', 'validated')]);
    renderProjectPage(<OpportunitiesPage />, '/opportunities');
    expect(await screen.findByText('Nothing open')).toBeInTheDocument();
  });

  describe('by keyboard, several at once, and undone', () => {
    const [ONE, TWO, THREE] = ['11111111-1111-5111-8111-111111111111', '22222222-2222-5222-8222-222222222222', '33333333-3333-5333-8333-333333333333'] as const;
    const asked: Array<{ url: string; body: Record<string, unknown> }> = [];

    /** A server that holds three, and refuses to decide on the third. */
    function open() {
      asked.length = 0;
      act(() => say(null));
      localStorage.clear();
      const held = new Map([ONE, TWO, THREE].map((id, i) => [id as string, opp(id, `Number ${i + 1}`, 'proposed')]));
      fetchMock.mockReset();
      fetchMock.mockImplementation((address: string, init?: RequestInit) => {
        const url = String(address);
        const id = /opportunities\/([0-9a-f-]{36})/.exec(url)?.[1];
        if (init?.method === 'POST') {
          const body = JSON.parse(String(init.body)) as { ids: string[]; status?: OpportunityStatus };
          asked.push({ url: url.split('?')[0]!, body });
          const changed = body.ids.filter((i) => i !== THREE).map((i) => {
            const next = { ...held.get(i)!, status: body.status ?? 'proposed', updated_at: new Date().toISOString() };
            held.set(i, next);
            return next;
          });
          return Promise.resolve(jsonResponse({ data: { changed, refused: body.ids.includes(THREE) ? [{ id: THREE, message: 'It was decided on by somebody else.' }] : [] } }));
        }
        if (id) return Promise.resolve(jsonResponse({ data: { ...held.get(id)!, cases: [], case_count: 0, code_note: null, fix: null, issue: null } }));
        return Promise.resolve(answerProjects(url) ?? jsonResponse({ data: [...held.values()], total: held.size, limit: 200, offset: 0, has_more: false }));
      });
      renderProjectPage(<WithActions><OpportunitiesPage /><SaidBar /></WithActions>, '/opportunities');
      return screen.findByRole('list', { name: 'Opportunities' });
    }
    const press = (key: string) => fireEvent.keyDown(document.body, { key });
    const at = (id: string) => `/projects/werhythm-production/opportunities?selected=${id}`;

    it('goes through the list with j and k, and opens one with o', async () => {
      await open();
      press('j');
      expect(nav.replace).toHaveBeenLastCalledWith(at(TWO), { scroll: false });
      press('k');
      expect(nav.replace).toHaveBeenLastCalledWith(at(ONE), { scroll: false });
      press('o');
      expect(nav.push).toHaveBeenLastCalledWith(`/projects/werhythm-production/opportunities/${ONE}`);
    });

    it('decides on those ticked, says which could not be, and takes it back with u', async () => {
      const list = await open();
      press('x');
      expect(screen.getByLabelText('Select Number 1')).toBeChecked();
      // With Shift, all from the last one ticked
      fireEvent.click(screen.getByLabelText('Select Number 3'), { shiftKey: true });
      expect(screen.getByText('3 selected')).toBeInTheDocument();
      expect(screen.getByLabelText('Select all')).toBeChecked();
      // The key is the selection's now, not the one that is open
      press('a');
      expect(await screen.findByText('Accepted: 2 opportunities. 1 other could not be.')).toBeInTheDocument();
      expect(asked).toEqual([{ url: '/api/v1/opportunities/decisions', body: { ids: [ONE, TWO, THREE], status: 'accepted' } }]);
      expect(within(list).getAllByText('Accepted')).toHaveLength(2);
      expect(screen.queryByRole('group', { name: 'Decide on the selected opportunities' })).not.toBeInTheDocument();
      expect(screen.getByText('3 of 3 opportunities')).toBeInTheDocument();
      press('u');
      expect(await screen.findByText('Undone.')).toBeInTheDocument();
      expect(asked[1]).toEqual({ url: '/api/v1/opportunities/decisions/undo', body: { ids: [ONE, TWO] } });
      await waitFor(() => expect(within(list).queryByText('Accepted')).not.toBeInTheDocument());
    });

    it('a rejection of several says once why', async () => {
      await open();
      // All, but one
      const all = screen.getByLabelText<HTMLInputElement>('Select all');
      fireEvent.click(all);
      fireEvent.click(screen.getByLabelText('Select Number 3'));
      expect(all).not.toBeChecked();
      expect(all.indeterminate).toBe(true);
      // Its question has the focus, so it is in sight and a key is an answer to it; Escape leaves it
      press('r');
      expect(document.activeElement).toBe(screen.getByLabelText(/The finding is wrong here/));
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.queryByLabelText(/The finding is wrong here/)).not.toBeInTheDocument();
      press('r');
      fireEvent.click(screen.getByLabelText(/The finding is wrong here/));
      fireEvent.change(screen.getByLabelText('Reason (optional)'), { target: { value: 'generated code' } });
      fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
      expect(await screen.findByText('Rejected: 2 opportunities.')).toBeInTheDocument();
      expect(asked[0]!.body).toEqual({ ids: [ONE, TWO], status: 'rejected', reason: 'generated code', false_positive: true });
    });

    it('a viewer reads by keyboard, and has nothing to tick', async () => {
      auth.user = { userId: 'u1', username: 'ada', role: 'viewer' };
      await open();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      press('x');
      press('a');
      expect(asked).toEqual([]);
      press('?');
      expect(within(screen.getByRole('dialog')).getAllByRole('term').map((t) => t.textContent)).toEqual(['Next opportunity', 'Previous opportunity', 'Open it on its own page', 'Search, go to a page, or do something (or Ctrl K)', 'List the keyboard shortcuts']);
    });
  });
});
