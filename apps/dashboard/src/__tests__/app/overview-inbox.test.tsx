/**
 * The Overview as an inbox: what `GET /api/v1/inbox` answers, each
 * opportunity in its section, the one to do next open with its code, and
 * above it whether the project passes and which code this speaks for. Only
 * fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import OverviewPage from '../../app/projects/[project]/page';
import { answerProjects, PROJECT, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse, makeOpportunity } from '../fixtures';
import type { Gate, Inbox, InboxItem, InboxSection, OpportunityStep } from '../../lib/api';
import { PRODUCT } from '@/lib/product';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const SQL = '11111111-1111-5111-8111-111111111111';

const item = (id: string, title: string, overrides: Partial<InboxItem> = {}): InboxItem => ({
  id, title, severity: 'high', category: 'security', status: 'proposed', ranking: makeOpportunity().ranking!, confidence: 0.9, effort_hours: 2,
  places: 3, first_place: 'src/db.ts:12', why: `Why ${title}.`, action: 'decide', next: 'Decide: accept it, or reject it with the reason.', ...overrides,
});

const section = (key: InboxSection['key'], title: string, items: InboxItem[]): InboxSection => ({ key, title, says: `About ${title}.`, items });

const RULES = 'Fails on what the code added to an open opportunity at "high" or above, and on any open opportunity at "critical" or above; warns at "medium" or above (the default rules).';
const GATE: Gate = {
  verdict: 'fail', failing: [], held: [], warnings: [], reasons: [], notes: [], open: 3, in_force: { source: 'default' },
  summary: 'The gate fails: 1 open opportunity fails the gate.', rules_summary: RULES, analyzed_at: '2026-12-08T07:00:30.000Z',
};

function makeInbox(sections: InboxSection[], gate: Partial<Inbox['gate']> = {}): Inbox {
  const asking = sections.flatMap((s) => s.items).filter((i) => i.action !== null);
  return { sections, next: asking[0] ?? null, open: asking.length, gate: { verdict: 'fail', summary: GATE.summary, not_judged: [], ...gate }, analyzed_at: GATE.analyzed_at };
}

const run = (id: string, startedAt: string, commit?: string) => ({
  id, startedAt, completedAt: startedAt, durationMs: 1000, findingCount: 9, opportunityCount: 3, includeReasoning: false, status: 'success', error: null, ...(commit ? { commit } : {}),
});

function serve(inbox: Inbox, { steps = [], gate = GATE, runs = [run('r1', '2026-12-08T07:00:00.000Z', 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0')] }: { steps?: OpportunityStep[]; gate?: Gate; runs?: unknown[] } = {}) {
  const sql = makeOpportunity({
    id: SQL, title: 'SQL built from request input', steps, case_count: 40,
    cases: [{
      statement: 'A query is built from `req.query.name`.', severity: 'high',
      locations: [{ file: 'src/db.ts', start_line: 12, start_column: 1, code: { lines: [{ n: 11, text: 'const name = req.query.name;' }, { n: 12, text: 'db.query(`select * from t where n = ${name}`);' }] } }],
    }],
  } as Parameters<typeof makeOpportunity>[0]);
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    const listed = answerProjects(u);
    if (listed) return Promise.resolve(listed);
    if (u.startsWith('/api/v1/inbox')) return Promise.resolve(jsonResponse({ data: inbox }));
    if (u.startsWith('/api/v1/gate')) return Promise.resolve(jsonResponse({ data: gate }));
    if (u.startsWith(`/api/v1/opportunities/${SQL}`)) return Promise.resolve(jsonResponse({ data: sql }));
    if (u.startsWith('/api/v1/analysis/brief')) return Promise.resolve(jsonResponse({ data: null }));
    if (u.startsWith('/api/v1/analysis/history')) return Promise.resolve(jsonResponse({ data: runs, total: runs.length }));
    if (u.startsWith('/api/v1/health-score')) return Promise.resolve(jsonResponse({ data: { overall_health: 81, dimensions: {}, timestamp: GATE.analyzed_at } }));
    if (u.startsWith('/api/v1/analysis/status')) return Promise.resolve(jsonResponse({ data: { phase: 'complete', progress: 100, message: '', startedAt: null, completedAt: null, error: null, project_id: PROJECT.id, running: null, queued: 0 } }));
    return Promise.resolve(jsonResponse({ data: [], total: 0 }));
  });
}

const at = (id: string) => `/projects/${PROJECT.slug}/opportunities/${id}`;

describe('Overview: what to do now', () => {
  beforeEach(() => { localStorage.clear(); });

  it('says the change to start with where one settles many findings, with its command, in place of the code of one', async () => {
    const steps = [{ says: 'Take each to its fixed version.', run: { command: 'npm update next sharp', dir: 'web' }, about: ['next', 'sharp'], finding_count: 30, severity: 'critical' }, { says: 'Upgrade `vite`.', about: ['vite'], finding_count: 2, severity: 'high' }] as OpportunityStep[];
    serve(makeInbox([section('fails_gate', 'Fails the gate', [item(SQL, 'Installed packages')])]), { steps });
    renderProjectPage(<OverviewPage />);
    const start = await screen.findByTestId('start-with');
    expect(start).toHaveTextContent('Start withTake each to its fixed version. Run it in web. For 30 of the 40 findings.');
    expect(start).toHaveTextContent('npm update next sharp');
    expect(start).not.toHaveTextContent('Upgrade vite');
    expect(screen.getByTestId('next-up')).not.toHaveTextContent('src/db.ts');
  });

  it('opens the one thing to do next with its statement, its code, why it comes first and the way in', async () => {
    serve(makeInbox([section('fails_gate', 'Fails the gate', [item(SQL, 'SQL built from request input')]), section('to_decide', 'Needs a decision', [item('o2', 'No security policy')])]));
    renderProjectPage(<OverviewPage />);
    const next = await screen.findByTestId('next-up');
    expect(next).toHaveTextContent('Do this next');
    expect(within(next).getByRole('heading', { name: 'SQL built from request input' })).toBeInTheDocument();
    expect(await within(next).findByText('req.query.name', { selector: 'code' })).toBeInTheDocument();
    expect(next).toHaveTextContent('const name = req.query.name;');
    expect(next).toHaveTextContent('Why first. Why SQL built from request input.');
    expect(within(next).getByRole('link', { name: 'Read it and decide' })).toHaveAttribute('href', at(SQL));
    // It is in its section once: the open one is not listed again
    expect(screen.getAllByRole('link', { name: 'SQL built from request input' })).toHaveLength(1);
  });

  it('says when the project was analyzed by the moment the analysis completed, as Health, History and the header do', async () => {
    // Thirteen minutes of analysis: its start is another moment than every other page names
    serve(makeInbox([section('to_decide', 'Needs a decision', [item('o2', 'No security policy')])]), { runs: [{ ...run('r1', '2026-12-23T11:36:00'), completedAt: '2026-12-23T11:49:00' }] });
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByText(/Analyzed 23 Dec 2026, 11:49/)).toBeInTheDocument();
    expect(screen.queryByText(/11:36/)).toBeNull();
  });

  it('each other opportunity is one line under its section: how grave, where, how long, and the way to it', async () => {
    serve(makeInbox([
      section('fails_gate', 'Fails the gate', [item(SQL, 'SQL built from request input')]),
      section('to_fix', 'Accepted', [item('o3', 'Outbound calls without a timeout', { severity: 'medium', status: 'accepted', action: 'fix', places: 1 })]),
      section('verified', 'Fixed', [item('o4', 'Dependencies without a lockfile', { status: 'validated', action: null, why: 'Verified by re-analysis: 3 → 0.', next: '' })]),
    ]));
    renderProjectPage(<OverviewPage />);
    const accepted = await screen.findByRole('list', { name: 'Accepted' });
    const link = within(accepted).getByRole('link');
    expect(link).toHaveAttribute('href', at('o3'));
    expect(link).toHaveTextContent(/Medium.*Outbound calls without a timeout.*src\/db\.ts:12.*Accepted.*2 h/);
    expect(link).not.toHaveTextContent('more place');
    // Where it is stands whole, its line kept in one piece: cut short on a phone it named neither the file nor the line
    const place = within(accepted).getByTestId('row-place');
    expect(place.className).not.toContain('truncate');
    expect(within(place).getByTestId('place-lines')).toHaveTextContent(':12');
    // What the analysis closed says what became of it, not where it was
    const fixed = screen.getByRole('list', { name: 'Fixed' });
    expect(fixed).toHaveTextContent('Verified by re-analysis: 3 → 0.');
    expect(fixed).not.toHaveTextContent('src/db.ts');
    expect(screen.getByRole('region', { name: 'Fixed 1' })).toHaveTextContent('About Fixed.');
  });

  it('shows five of a section and the rest on asking', async () => {
    serve(makeInbox([section('to_decide', 'Needs a decision', Array.from({ length: 8 }, (_, i) => item(i === 0 ? SQL : `o${i}`, `Opportunity ${i}`)))]));
    renderProjectPage(<OverviewPage />);
    const list = await screen.findByRole('list', { name: 'Needs a decision' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(7);
    expect(screen.queryByRole('button', { name: /^Show/ })).toBeNull();
  });

  it('says so when nothing asks anything', async () => {
    serve(makeInbox([section('to_know', 'For information', [item('o5', 'Same dependency at different versions', { severity: 'info', action: null, next: '' })])], { verdict: 'pass', summary: 'The gate passes.' }));
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByText('Nothing to do: no opportunity asks for a decision, a fix or an analysis.')).toBeInTheDocument();
    expect(screen.queryByTestId('next-up')).toBeNull();
    // It still says where: nothing became of it
    expect(screen.getByRole('list', { name: 'For information' })).toHaveTextContent('src/db.ts:12 and 2 more places');
  });

  it('says when it can be known of a fix that only time can judge, and does not call it the next thing to do', async () => {
    serve(makeInbox([section('to_wait', 'Waiting for time', [item('o6', 'Files that keep needing fixes', { status: 'implemented', action: null, why: 'Marked fixed on 2026-12-12.', next: 'It leaves once 90 days pass without a fix.' })])], { verdict: 'pass', summary: 'The gate passes.' }));
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByRole('list', { name: 'Waiting for time' })).toHaveTextContent('Marked fixed on 2026-12-12. It leaves once 90 days pass without a fix.');
    expect(screen.getByText(/^Nothing to do:/)).toBeInTheDocument();
    expect(screen.queryByText('Do this next')).toBeNull();
  });

  it('says of the analysis before that nothing came of it, and of a first one what the next brings', async () => {
    const quiet = makeInbox([section('to_decide', 'Needs a decision', [item(SQL, 'SQL built from request input')])]);
    serve(quiet);
    const { unmount } = renderProjectPage(<OverviewPage />);
    expect(await screen.findByTestId('since-before')).toHaveTextContent("This is the project's first analysis: the one after a fix says whether it worked.");
    unmount();
    serve(quiet, { runs: [run('r2', '2026-12-09T07:00:00.000Z'), run('r1', '2026-12-08T07:00:00.000Z')] });
    const second = renderProjectPage(<OverviewPage />);
    expect(await screen.findByTestId('since-before')).toHaveTextContent('Since the analysis before: no fix verified, and none came back.');
    second.unmount();
    serve(makeInbox([section('came_back', 'Came back', [item(SQL, 'SQL built from request input')])]), { runs: [run('r2', '2026-12-09T07:00:00.000Z'), run('r1', '2026-12-08T07:00:00.000Z')] });
    renderProjectPage(<OverviewPage />);
    await screen.findByTestId('next-up');
    expect(screen.queryByTestId('since-before')).toBeNull();
  });
});

describe('Overview: the gate', () => {
  beforeEach(() => { localStorage.clear(); window.location.hash = ''; });

  it('says whether the project passes beside which code was analyzed, its findings and its health', async () => {
    serve(makeInbox([section('fails_gate', 'Fails the gate', [item(SQL, 'SQL built from request input')])]));
    renderProjectPage(<OverviewPage />);
    const strip = await screen.findByTestId('analysis-strip');
    const verdict = await within(strip).findByRole('link', { name: 'Gate fails' });
    expect(verdict).toHaveAttribute('href', '#gate');
    expect(verdict).toHaveAttribute('title', 'The gate fails: 1 open opportunity fails the gate.');
    expect(within(strip).getByRole('link', { name: /^a1b2c3d/ })).toHaveAttribute('href', 'https://github.com/org/werhythm/commit/a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0');
    expect(within(strip).getByRole('link', { name: '9 findings' })).toHaveAttribute('href', `/projects/${PROJECT.slug}/findings`);
    expect(await within(strip).findByRole('link', { name: 'Health 81' })).toHaveAttribute('href', `/projects/${PROJECT.slug}/health`);
    // Every failing one is listed below: there is nothing else to say about it
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says first what no decision clears: an analysis that could not judge the project', async () => {
    const reason = 'None of the project\'s 5 source files was read (Java 5), so it cannot be said to pass.';
    serve(makeInbox([section('to_decide', 'Needs a decision', [item(SQL, 'No security policy')])], { not_judged: [reason] }));
    renderProjectPage(<OverviewPage />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The gate fails whatever is decided below.');
    expect(alert).toHaveTextContent(reason);
  });

  it('the rules it is judged by are a row the verdict opens: what they say, what they warn about and where they come from', async () => {
    const note = 'The gate\'s rules name "security.no-such-rule", which is no rule of this analysis: it gates nothing.';
    const warnings = [1, 2].map((n) => ({ id: `w${n}`, title: `W${n}`, severity: 'medium' as const, category: 'security', rule: `r${n}`, threshold: 'medium' as const, stated_by: 'project' as const, because: 'open' as const }));
    const held = [1, 2, 3].map((n) => ({ ...warnings[0]!, id: `h${n}`, title: `H${n}`, severity: 'high' as const, threshold: 'high' as const }));
    serve(makeInbox([section('fails_gate', 'Fails the gate', [item(SQL, 'SQL built from request input')])]), {
      gate: { ...GATE, notes: [note], warnings, held, failing: warnings.slice(0, 1) },
    });
    renderProjectPage(<OverviewPage />);
    const rules = await screen.findByTestId('gate-rules') as HTMLDetailsElement;
    expect(rules.open).toBe(false);
    window.location.hash = '#gate';
    await waitFor(() => expect(rules.open).toBe(true));
    expect(rules).toHaveTextContent(`${GATE.summary} ${RULES}`);
    // What is as severe and was there is said, with what that means: a failing gate is not all there is, and a pass is not nothing to do
    expect(rules).toHaveTextContent('3 more opportunities at "high" or above were there when first found. What was there does not fail the gate: the project is held to adding no more of it, and each fails once the code adds to it.');
    expect(rules).toHaveTextContent('2 opportunities warn without failing it.');
    expect(rules).toHaveTextContent(note);
    expect(rules).toHaveTextContent(/A verified fix or a recorded decision clears it\. These are the default rules/);
    expect(rules).toHaveTextContent(`${PRODUCT.command} analyze --gate exits with the same verdict.`);
  });

  it('a gate that passes says once what warns, and what it holds where it is', async () => {
    const warnings = [1, 2].map((n) => ({ id: `w${n}`, title: `W${n}`, severity: 'medium' as const, category: 'security', rule: `r${n}`, threshold: 'medium' as const, stated_by: 'project' as const, because: 'open' as const }));
    const summary = 'The gate passes: 1 open opportunity (at or above "high") was there when first found, and the code has not added to it. 2 warnings.';
    serve(makeInbox([section('to_decide', 'Needs a decision', [item(SQL, 'SQL built from request input')])], { verdict: 'pass', summary }), {
      gate: { ...GATE, verdict: 'pass', summary, warnings, held: [{ ...warnings[0]!, id: 'h1', title: 'H1', severity: 'high', threshold: 'high' }] },
    });
    renderProjectPage(<OverviewPage />);
    const rules = await screen.findByTestId('gate-rules');
    expect(rules).toHaveTextContent(`${summary} ${RULES}`);
    expect(rules).toHaveTextContent('What was there does not fail the gate: the project is held to adding no more of it, and each fails once the code adds to it.');
    // Its own sentence counts the warnings: not said twice
    expect(rules).not.toHaveTextContent('warn without failing it');
    expect(rules).not.toHaveTextContent('there when first found. What was there');
  });

  it('stands on what a server a version behind answers, which says nothing of what is held', async () => {
    serve(makeInbox([section('to_decide', 'Needs a decision', [item(SQL, 'SQL built from request input')])], { verdict: 'pass', summary: 'The gate passes.' }), {
      gate: { verdict: 'pass', failing: [], warnings: [], reasons: [], notes: [], open: 1, in_force: { source: 'default' }, summary: 'The gate passes.', rules_summary: RULES, analyzed_at: GATE.analyzed_at },
    });
    renderProjectPage(<OverviewPage />);
    const rules = await screen.findByTestId('gate-rules');
    expect(rules).toHaveTextContent(`The gate passes. ${RULES}`);
    expect(rules).not.toHaveTextContent('What was there does not fail the gate');
  });

  it('names the file the project\'s own rules are read from', async () => {
    serve(makeInbox([], { verdict: 'pass', summary: 'The gate passes.' }), {
      gate: { ...GATE, verdict: 'pass', summary: 'The gate passes.', in_force: { source: 'repository', file: `${PRODUCT.folder}/config.json` } },
    });
    renderProjectPage(<OverviewPage />);
    const rules = await screen.findByTestId('gate-rules');
    expect(rules).toHaveTextContent(`The rules are the project's own, read from ${PRODUCT.folder}/config.json at its latest analysis.`);
    expect(rules).not.toHaveTextContent('clears it');
    expect(await screen.findByRole('link', { name: 'Gate passes' })).toBeInTheDocument();
  });
});
