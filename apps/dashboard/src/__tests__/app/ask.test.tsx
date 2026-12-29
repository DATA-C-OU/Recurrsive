/**
 * Asking, as a person meets it: the box on the first page, the panel beside
 * the others, an answer as it is made, and a change that waits to be
 * pressed. Only the network is replaced; it tells an answer in pieces, as
 * the server does.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import AskPage from '../../app/ask/page';
import ProjectsPage from '../../app/page';
import { AskPanel, askedFrom } from '../../components/ask/panel';
import Header from '../../components/header';
import Sidebar from '../../components/sidebar';
import { WithActions } from '../../components/with-actions';
import { readAssistant } from '../../hooks/useAssistant';
import type { AskAnswer, AskConversation, AskEvent } from '../../lib/api';
import { startAnew } from '../../lib/ask';
import { ProjectsProvider } from '../../lib/projects-context';
import { fetchMock, jsonResponse } from '../fixtures';
import { goTo, nav } from '../navigation';
import { answerProjects, PROJECT } from '../project-page';

const auth = { user: { userId: 'u1', username: 'ada', role: 'analyst' as const } };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: auth.user, loading: false, logout: vi.fn() }) }));

const answer = (over: Partial<AskAnswer> = {}): AskAnswer => ({ id: 'a1', by: 'assistant', text: 'It passes.', at: '2026-12-25T10:00:00.000Z', steps: [], cards: [], model: 'a-model', unfinished: null, why: null, ...over });
const card = { id: 'card-1', says: 'Accept 1 opportunity', effect: 'writes' as const, about: [{ title: 'The first', page: '/projects/app/opportunities/o1' }], reason: 'It is the top one.', state: 'open' as const, why: null };

let answers = true;
let kept: Record<string, AskConversation> = {};
/** What is asked of the server but for reads that every page makes. */
let sent: Array<{ url: string; method: string; body: unknown }> = [];
/** Tells the answer being made, piece by piece. */
let tell: ((event: AskEvent) => Promise<void>) & { end: () => Promise<void>; break: () => Promise<void> };

function streamed(): Response {
  let to: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => { to = c; } });
  const write = (event: AskEvent) => act(async () => { to.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`)); });
  tell = Object.assign(write, { end: () => act(async () => { to.close(); }), break: () => act(async () => { to.error(new TypeError('network error')); }) });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

beforeEach(async () => {
  answers = true;
  kept = {};
  sent = [];
  localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const path = String(url).split('?')[0]!;
    const method = init?.method ?? 'GET';
    if (method !== 'GET') sent.push({ url: path, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path === '/api/v1/ask' && method === 'POST') return Promise.resolve(streamed());
    if (path === '/api/v1/ask') return Promise.resolve(jsonResponse({ data: { answers, why: answers ? null : 'No model is configured on this server.', model: answers ? { provider: 'anthropic', name: 'a-model' } : null } }));
    if (path === '/api/v1/ask/conversations') return Promise.resolve(jsonResponse({ data: Object.values(kept).map((c) => ({ ...c, messages: c.messages.length })), total: Object.keys(kept).length }));
    const [, id, what] = /^\/api\/v1\/ask\/conversations\/([^/]+)(\/.*)?$/.exec(path) ?? [];
    if (id && what === '/cards/card-1') return Promise.resolve(jsonResponse({ data: { ...card, state: 'done' } }));
    if (id && method === 'DELETE') { delete kept[id]; return Promise.resolve(new Response(null, { status: 204 })); }
    if (id && what === '/stop') return Promise.resolve(jsonResponse({ data: { stopped: true } }));
    if (id && kept[id]) return Promise.resolve(jsonResponse({ data: kept[id] }));
    const projects = answerProjects(String(url), [PROJECT]);
    if (projects) return Promise.resolve(projects);
    if (path === '/api/v1/analysis/queue') return Promise.resolve(jsonResponse({ data: { running: null, queued: 0, waiting: [] } }));
    return Promise.resolve(jsonResponse({ data: [], total: 0 }));
  });
  act(startAnew);
  await act(readAssistant);
});
afterEach(cleanup);

const box = (name: string | RegExp) => screen.findByRole('textbox', { name });
async function write(name: string | RegExp, question: string) {
  const field = await box(name);
  fireEvent.change(field, { target: { value: question } });
  await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
}
const around = (page: React.ReactNode) => <ProjectsProvider><WithActions>{page}<AskPanel /></WithActions></ProjectsProvider>;
const everywhere = (page: React.ReactNode) => render(around(page));

describe('asking on a page of its own', () => {
  it('tells the answer as it is made: what it looks at, then its words, whole once it is kept', async () => {
    goTo('/ask');
    everywhere(<AskPage />);
    await write('Ask about your projects', 'Does it pass?');
    expect(sent).toEqual([{ url: '/api/v1/ask', method: 'POST', body: { question: 'Does it pass?' } }]);
    expect(await screen.findByText('Does it pass?')).toBeInTheDocument();
    await tell({ is: 'conversation', id: 'c1', title: 'Does it pass?' });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/ask?conversation=c1', { scroll: false }));

    await tell({ is: 'text', piece: 'Let me look.' });
    await tell({ is: 'aside' });
    await tell({ is: 'step', step: { id: 's1', says: 'The gate', ok: null } });
    const live = screen.getByTestId('answer');
    expect(within(live).getByText('The gate')).toBeInTheDocument();
    expect(within(live).queryByText('Let me look.')).toBeNull();
    await tell({ is: 'step_done', id: 's1', ok: true });
    await tell({ is: 'text', piece: 'It pas' });
    expect(await within(live).findByText('It pas')).toBeInTheDocument();
    // While it is made it is stopped where it is asked
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ url: '/api/v1/ask/conversations/c1/stop' }));

    await tell({ is: 'done', message: answer({ text: 'It passes: see [the gate](/projects/app#gate) and `src/a.ts`.\n\n- one\n- two', steps: [{ id: 's1', says: 'The gate', ok: true }] }) });
    await tell.end();
    expect(await screen.findByRole('link', { name: 'the gate' })).toHaveAttribute('href', '/projects/app#gate');
    expect(screen.getByText('one').closest('ul')).not.toBeNull();
    expect(screen.getByText('Looked at 1 thing')).toBeInTheDocument();
    expect(screen.getByText('Written by a-model')).toBeInTheDocument();
    // The next goes on with the same conversation
    await write('Ask a follow-up', 'And now?');
    expect(sent.at(-1)!.body).toEqual({ question: 'And now?', conversation: 'c1' });
  });

  it('shows no HTML and loads no picture an answer holds', async () => {
    kept['c1'] = { id: 'c1', title: 'x', project: null, createdAt: '', updatedAt: '2026-12-25T10:00:00.000Z', answering: false, messages: [answer({ text: 'A <b>bold</b> word ![pic](https://elsewhere.example/x.png) and [a link](javascript:alert(1)).' })] };
    goTo('/ask?conversation=c1');
    everywhere(<AskPage />);
    expect(await screen.findByText(/word/)).toBeInTheDocument();
    expect(document.querySelector('article img, article b')).toBeNull();
    expect(screen.queryByRole('link', { name: 'a link' })?.getAttribute('href') ?? '').not.toContain('javascript');
  });

  it('a change is a card: it says what it does and about what, and is done when it is pressed', async () => {
    kept['c1'] = { id: 'c1', title: 'Accept it', project: { id: 'p', slug: 'app', name: 'App' }, createdAt: '', updatedAt: '2026-12-25T10:00:00.000Z', answering: false, messages: [answer({ text: 'Press it.', cards: [card] })] };
    goTo('/ask?conversation=c1');
    everywhere(<AskPage />);
    const shown = await screen.findByRole('region', { name: 'Accept 1 opportunity' });
    expect(within(shown).getByText('Nothing changes until you press')).toBeInTheDocument();
    expect(within(shown).getByRole('link', { name: 'The first' })).toHaveAttribute('href', '/projects/app/opportunities/o1');
    expect(within(shown).getByText('With the reason: It is the top one.')).toBeInTheDocument();
    await act(async () => { fireEvent.click(within(shown).getByRole('button', { name: 'Accept 1 opportunity' })); });
    expect(sent).toEqual([{ url: '/api/v1/ask/conversations/c1/cards/card-1', method: 'POST', body: { do: 'press' } }]);
    expect(await within(shown).findByText('Done: Accept 1 opportunity')).toBeInTheDocument();
    expect(within(shown).queryByRole('button')).toBeNull();
  });

  it('lists a person\'s conversations, and deletes one once it is asked twice', async () => {
    kept['c1'] = { id: 'c1', title: 'The first one', project: null, createdAt: '', updatedAt: '2026-12-25T10:00:00.000Z', answering: false, messages: [answer()] };
    goTo('/ask?conversation=c1');
    everywhere(<AskPage />);
    expect((await screen.findAllByRole('link', { name: /^The first one/ }))[0]).toHaveAttribute('href', '/ask?conversation=c1');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete this conversation' }));
    expect(sent).toEqual([]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete it' })); });
    expect(sent).toEqual([{ url: '/api/v1/ask/conversations/c1', method: 'DELETE', body: undefined }]);
    expect(nav.replace).toHaveBeenLastCalledWith('/ask', { scroll: false });
  });

  it('a connection that breaks is taken up again: the answer was made to its end', async () => {
    goTo('/ask');
    everywhere(<AskPage />);
    await write('Ask about your projects', 'Does it pass?');
    await tell({ is: 'conversation', id: 'c1', title: 'Does it pass?' });
    kept['c1'] = { id: 'c1', title: 'Does it pass?', project: null, createdAt: '', updatedAt: '2026-12-25T10:00:00.000Z', answering: false, messages: [{ id: 'q', by: 'person', text: 'Does it pass?', at: '', page: null }, answer({ text: 'It does, in the end.' })] };
    await tell.break();
    expect(await screen.findByText('It does, in the end.')).toBeInTheDocument();
  });

  it('gives a question back that could not be asked, with why', async () => {
    goTo('/ask');
    everywhere(<AskPage />);
    const field = await box('Ask about your projects');
    fetchMock.mockImplementationOnce(() => Promise.resolve(jsonResponse({ message: '3 answers of yours are being made.' }, 429)));
    fireEvent.change(field, { target: { value: 'Does it pass?' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    expect(await screen.findByRole('alert')).toHaveTextContent('3 answers of yours are being made.');
    await waitFor(() => expect(field).toHaveValue('Does it pass?'));
  });

  it('says why where nothing is answered', async () => {
    answers = false;
    await act(readAssistant);
    goTo('/ask');
    everywhere(<AskPage />);
    expect(await screen.findByText('No model is configured on this server.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /^Ask/ })).toBeNull();
  });
});

describe('asking from another page', () => {
  it('opens beside it with the button or the key, knows what the page is about, and closes with Escape', async () => {
    goTo(`/projects/${PROJECT.slug}/opportunities/o1`);
    everywhere(<Header title="One" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }));
    const panel = await screen.findByRole('complementary', { name: 'Assistant' });
    const field = within(panel).getByRole('textbox', { name: 'Ask about this opportunity' });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: 'Is it real?' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    expect(sent).toEqual([{ url: '/api/v1/ask', method: 'POST', body: { question: 'Is it real?', project: PROJECT.slug, page: `/projects/${PROJECT.slug}/opportunities/o1` } }]);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('complementary', { name: 'Assistant' })).toBeNull();
    fireEvent.keyDown(document.body, { key: 'q' });
    // What was asked is still there
    expect(within(await screen.findByRole('complementary', { name: 'Assistant' })).getByText('Is it real?')).toBeInTheDocument();
  });

  /** A window this wide, for the queries the panel asks. */
  const windowOf = (px: number) => vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: px <= Number(/max-width: ([\d.]+)px/.exec(query)?.[1] ?? 0), media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  }));

  it.each([
    ['stays on a window that makes room for it', 1440, true],
    ['goes from a tablet, where it would lie over the page they went to', 820, false],
  ])('when a person goes to another page: %s', async (_what, px, stays) => {
    const width = windowOf(px);
    goTo(`/projects/${PROJECT.slug}/opportunities/o1`);
    const { rerender } = everywhere(<Header title="One" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ask' }));
    expect(await screen.findByRole('complementary', { name: 'Assistant' })).toBeInTheDocument();
    goTo(`/projects/${PROJECT.slug}/findings`);
    rerender(around(<Header title="One" />));
    expect(screen.queryByRole('complementary', { name: 'Assistant' }) !== null).toBe(stays);
    // And when they come to a page by its address, having left it open
    cleanup();
    localStorage.setItem('recurrsive-ask', 'open');
    everywhere(<Header title="One" />);
    await screen.findAllByRole('button', { name: 'Ask' });
    expect(screen.queryByRole('complementary', { name: 'Assistant' }) !== null).toBe(stays);
    width.mockRestore();
  });

  it('is asked from the palette: what is typed is offered as it stands, first when it reads as a question', async () => {
    goTo(`/projects/${PROJECT.slug}/findings`);
    everywhere(<Header title="Findings" />);
    await screen.findByRole('button', { name: 'Ask' });
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    const search = await screen.findByRole('combobox', { name: /go to a page/ });
    fireEvent.change(search, { target: { value: 'rules' } });
    const offered = () => within(screen.getByRole('listbox', { name: 'Results' })).getAllByRole('option');
    expect(offered().at(-1)).toHaveTextContent('Ask “rules”');
    fireEvent.change(search, { target: { value: 'why does the gate fail' } });
    const [first] = offered();
    expect(first).toHaveTextContent('Ask “why does the gate fail”');
    await act(async () => { fireEvent.click(first!); });
    expect(sent).toEqual([{ url: '/api/v1/ask', method: 'POST', body: { question: 'why does the gate fail', project: PROJECT.slug, page: `/projects/${PROJECT.slug}/findings` } }]);
    expect(await screen.findByRole('complementary', { name: 'Assistant' })).toBeInTheDocument();
  });

  it('is not offered where nothing is answered: no button, no key, no page in the navigation', async () => {
    answers = false;
    await act(readAssistant);
    goTo('/rules');
    everywhere(<><Sidebar /><Header title="Rules" /></>);
    expect(await screen.findByRole('link', { name: 'Rules' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Ask' })).toBeNull();
    fireEvent.keyDown(document.body, { key: 'q' });
    expect(screen.queryByRole('complementary', { name: 'Assistant' })).toBeNull();
    answers = true;
    await act(readAssistant);
    expect(await screen.findByRole('link', { name: 'Ask' })).toHaveAttribute('href', '/ask');
  });

  it.each([
    ['/projects/a/opportunities', 'o1', '/projects/a/opportunities/o1', 'this opportunity'],
    ['/projects/a/opportunities', null, '/projects/a/opportunities', 'this project'],
    ['/projects/a/findings/f1', null, '/projects/a/findings/f1', 'this finding'],
    ['/projects/a/system-map/e1', null, '/projects/a/system-map/e1', 'this part of the code'],
    ['/projects/a', null, '/projects/a', 'this project'],
    ['/rules', null, '/rules', 'your projects'],
  ])('%s with %s open is asked about as %s, "%s"', (pathname, selected, page, about) => {
    expect(askedFrom(pathname, selected)).toEqual({ page, about });
  });
});

describe('the first page', () => {
  it('opens on the box where questions are answered, with the projects under it', async () => {
    goTo('/');
    everywhere(<ProjectsPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'What do you want to know?' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Projects' })).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'What should I fix first, and why?' })); });
    expect(sent).toEqual([{ url: '/api/v1/ask', method: 'POST', body: { question: 'What should I fix first, and why?', project: PROJECT.slug } }]);
    expect(nav.push).toHaveBeenCalledWith('/ask');
  });

  it('is the list of projects where nothing answers', async () => {
    answers = false;
    await act(readAssistant);
    goTo('/');
    everywhere(<ProjectsPage />);
    expect(await screen.findByRole('list', { name: 'Projects' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Projects' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /^Ask/ })).toBeNull();
  });
});
