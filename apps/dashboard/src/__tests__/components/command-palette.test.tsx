/**
 * The palette: one place to find anything and do anything. What the page says
 * can be done is done from it, every page and project is a word away, and what
 * is typed is searched for in the project that is open.
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { closeness } from '../../components/command-palette';
import { SaidBar } from '../../components/said';
import { WithActions } from '../../components/with-actions';
import { useActions } from '../../hooks/useActions';
import type { Role } from '../../lib/auth-context';
import { projectRefOf, setProjectScope } from '../../lib/project-selection';
import { ProjectsProvider } from '../../lib/projects-context';
import { goTo, nav } from '../navigation';
import { fetchMock, jsonResponse } from '../fixtures';
import { answerProjects, PROJECT } from '../project-page';

const auth: { user: { userId: string; username: string; role: Role } } = { user: { userId: 'u1', username: 'ada', role: 'admin' } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));

const accept = vi.fn();
function APage() {
  useActions('open', 'This opportunity', [{ key: 'a', says: 'Accept', run: accept }, { says: 'Fix with an agent', run: vi.fn() }, { key: 'j', says: 'Next', repeats: true, run: vi.fn() }]);
  return <button type="button">On the page</button>;
}

const FOUND = [
  { type: 'opportunity', id: 'o1', name: 'SQL built from request input', match: 'SQL built from request input', place: 'src/db.ts:4', severity: 'high', status: 'accepted' },
  { type: 'finding', id: 'f1', name: 'A query written with request data', match: 'the sql is concatenated', place: 'src/db.ts:4', severity: 'high' },
  { type: 'entity', id: 'e1', name: 'runSql', match: 'runSql', place: 'src/db.ts:2–9', entity_type: 'function' },
];

const searches = () => fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/v1/search'));

async function open(path = `/projects/${PROJECT.slug}`) {
  goTo(path);
  // As the project's layout does, for every request its pages make
  setProjectScope(projectRefOf(path));
  render(<ProjectsProvider><WithActions><APage /><SaidBar /></WithActions></ProjectsProvider>);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await act(async () => undefined);
  screen.getByText('On the page').focus();
  fireEvent.keyDown(document.body, { key: '/' });
  return screen.getByRole('combobox');
}
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const names = () => screen.getAllByRole('option').map((o) => o.textContent);
const chosen = () => screen.getByRole('option', { selected: true });

describe('Command palette', () => {
  beforeEach(() => {
    auth.user = { userId: 'u1', username: 'ada', role: 'admin' };
    localStorage.clear();
    accept.mockReset();
    setProjectScope(null);
    fetchMock.mockReset();
    fetchMock.mockImplementation((address: string) => {
      const url = String(address);
      if (url.startsWith('/api/v1/search')) return Promise.resolve(jsonResponse({ data: url.includes('q=sql') ? FOUND : [], total: 0, query: '' }));
      return Promise.resolve(answerProjects(url, [PROJECT, { ...PROJECT, id: 'p2', name: 'Website', slug: 'website', repository: 'https://github.com/org/site' }]) ?? jsonResponse({ data: [] }));
    });
  });

  it('says first what can be done here, then the pages near and far, and the other projects', async () => {
    await open();
    const groups = screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'));
    expect(groups).toEqual(['This opportunity', PROJECT.name, 'Understand', 'Share and set up', 'Other projects', 'Workspace', 'Integrations', 'Access', 'Anywhere']);
    expect(names().slice(0, 3)).toEqual(['Accepta', 'Fix with an agent', 'Overview']);
    // Nothing is asked of the server until something is typed
    expect(searches()).toEqual([]);
  });

  it('does what the page can do, and the page has the focus again', async () => {
    const input = await open();
    type(input, 'acc');
    expect(chosen()).toHaveTextContent('Accept');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(accept).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByText('On the page'));
  });

  it('goes to a page or a project by its name, or by a word it is known for', async () => {
    let input = await open();
    type(input, 'opport');
    expect(chosen()).toHaveTextContent('Opportunities');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(nav.push).toHaveBeenLastCalledWith(`/projects/${PROJECT.slug}/opportunities`);

    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    input = screen.getByRole('combobox');
    type(input, 'org/site');
    expect(chosen()).toHaveTextContent('Website');
    fireEvent.click(chosen());
    expect(nav.push).toHaveBeenLastCalledWith('/projects/website');

    fireEvent.keyDown(document.body, { key: 'k', metaKey: true });
    type(screen.getByRole('combobox'), 'saml');
    expect(chosen()).toHaveTextContent('Single sign-on');
  });

  it('finds the project\'s opportunities, findings and code, and leads to all of them', async () => {
    const input = await open();
    type(input, 's');
    type(input, 'sql');
    expect(await screen.findByRole('group', { name: 'Code' })).toHaveTextContent('runSqlFunctionsrc/db.ts:2–9');
    // Asked once what was typed was settled on, and only a few of each kind
    expect(searches()).toEqual([`/api/v1/search?q=sql&limit=5&project=${PROJECT.slug}`]);
    const opportunity = within(screen.getByRole('group', { name: 'Opportunities' })).getByRole('option');
    expect(opportunity).toHaveTextContent('SQL built from request inputHighAcceptedsrc/db.ts:4');
    // What was found reads whole: its name is not cut, and its place keeps its line in one piece
    expect(opportunity.innerHTML).not.toMatch(/\btruncate\b/);
    expect(within(opportunity).getByTestId('place-lines')).toHaveTextContent(':4');
    // The kind of the closest comes first, as the server ranks them; found by its text, what was found is shown
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Opportunities', 'Findings', 'Code', 'Search']);
    expect(screen.getByRole('group', { name: 'Findings' })).toHaveTextContent('the sql is concatenated');
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(chosen()).toHaveTextContent(`Everything in ${PROJECT.name} with “sql”`);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(nav.push).toHaveBeenLastCalledWith(`/projects/${PROJECT.slug}/system-map?tab=search&q=sql`);
  });

  it('opens what was found', async () => {
    const input = await open();
    type(input, 'sql');
    fireEvent.click(await screen.findByText('runSql'));
    expect(nav.push).toHaveBeenLastCalledWith(`/projects/${PROJECT.slug}/system-map/e1`);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says so when the project could not be searched, and still goes to pages', async () => {
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string) => (String(url).startsWith('/api/v1/search') ? Promise.resolve(jsonResponse({ error: 'Internal', message: 'The graph could not be read' }, 500)) : answer(url)));
    const input = await open();
    type(input, 'health');
    expect(await screen.findByRole('alert')).toHaveTextContent('The project could not be searched: The graph could not be read');
    expect(chosen()).toHaveTextContent('Health');
  });

  it('says when nothing has it', async () => {
    const input = await open();
    type(input, 'zzqx');
    expect(await screen.findByText(`Nothing in ${PROJECT.name} has “zzqx”, and no page is called that.`)).toBeInTheDocument();
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('on the workspace\'s pages knows projects and pages, and says where a search is', async () => {
    const input = await open('/rules');
    expect(screen.getByRole('group', { name: 'Projects' })).toHaveTextContent('Website');
    type(input, 'sql injection');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(screen.getByText('Nothing here is called “sql injection”. Open a project to search in it.')).toBeInTheDocument();
    expect(searches()).toEqual([]);
  });

  it('changes the theme from anywhere', async () => {
    const input = await open();
    type(input, 'dark');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    fireEvent.keyDown(document.body, { key: '/' });
    type(screen.getByRole('combobox'), 'theme');
    expect(names().slice(0, 2)).toEqual(['Use the light theme', 'Use the same theme as the device']);
    fireEvent.click(screen.getByText('Use the light theme'));
    expect(document.documentElement).not.toHaveAttribute('data-theme');
  });

  it('knows how close a name is to what was typed', () => {
    expect(['Settings', 'Settings and more', 'Project settings', 'Webhooks'].map((n) => closeness('settings', n, ['events']))).toEqual([4, 3, 2, 0]);
    expect(closeness('events web', 'Webhooks', ['events'])).toBe(1);
  });
});
