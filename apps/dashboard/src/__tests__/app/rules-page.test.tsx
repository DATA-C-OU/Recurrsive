/**
 * Rules: what runs is said and switched in one place, and a switch takes
 * effect when it is changed (an analyzer through the analysis settings, a
 * rule through its own route); a refusal is said beside the switch, and the
 * last analyzer cannot be turned off. Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import RulesPage from '../../app/rules/page';
import type { FoundInProject, Rule } from '../../lib/api';
import type { Role } from '../../lib/auth-context';
import { fetchMock, jsonResponse } from '../fixtures';
import { ProjectsProvider } from '@/lib/projects-context';
import { goTo } from '../navigation';
import { answerProjects } from '../project-page';

const auth: { role: Role } = { role: 'admin' };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: auth.role }, loading: false }) }));

const rule = (id: string, analyzer: string, analyzer_name: string, severity: string, enabled = true): Rule => ({
  id, analyzer, analyzer_name, title: `Rule ${id}`, category: 'security', severity, precision: 0.9, stated_precision: 0.9, judged: null,
  basis: 'basis', rationale: 'why', fix: 'fix', effort: { baseHours: 1, perOccurrenceHours: 0.5 }, quantifiable_with: [], when_asked: false, enabled,
  languages: id.startsWith('docs') ? null : ['TypeScript', 'JavaScript'], found: [],
});
const found = (name: string, state: FoundInProject['state'], places = 0): FoundInProject => ({ project: { id: name, slug: name, name }, opportunity: `o-${name}`, state, places });

const RULES = [rule('security.sql', 'security', 'Security', 'critical'), rule('security.ssrf', 'security', 'Security', 'high', false), rule('docs.env', 'docs', 'Documentation', 'low')];
const EXAMPLES = [{ language: 'TypeScript', files: [{ file: 'src/a.ts', change: '-run(input)\n+run(known)' }] }, { language: 'Go', files: [{ file: 'a.go', change: ' package main' }] }];
const sent: { url: string; method: string; body: unknown }[] = [];

function serve({ refuseRule = false, rules = RULES } = {}) {
  sent.length = 0;
  let analyzersOn = ['docs', 'security'];
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (method !== 'GET') sent.push({ url, method, body });
    if (url === '/api/v1/config' && method === 'PATCH') {
      analyzersOn = body.enabled_analyzers;
      return Promise.resolve(jsonResponse({ data: { enabled_analyzers: [...analyzersOn].sort() } }));
    }
    if (url === '/api/v1/config') {
      return Promise.resolve(jsonResponse({ data: { analyzers: [{ id: 'security', name: 'Security', enabled: analyzersOn.includes('security'), rules: 2, rules_disabled: 1 }, { id: 'docs', name: 'Documentation', enabled: analyzersOn.includes('docs'), rules: 1, rules_disabled: 0 }] } }));
    }
    if (url.startsWith('/api/v1/rules/') && method === 'PUT') {
      return Promise.resolve(refuseRule ? jsonResponse({ error: 'Forbidden', message: 'Only an admin can switch rules' }, 403) : jsonResponse({ data: { id: url.split('/').pop(), enabled: body.enabled, disabled: [] } }));
    }
    if (url.startsWith('/api/v1/rules/') && url.endsWith('security.sql')) return Promise.resolve(jsonResponse({ data: { ...rules[0], examples: EXAMPLES } }));
    if (url.startsWith('/api/v1/rules/')) return Promise.resolve(jsonResponse({ error: 'Not Found', message: 'No rule has that id' }, 404));
    const projects = answerProjects(url);
    if (projects) return Promise.resolve(projects);
    if (url.startsWith('/api/v1/rules')) return Promise.resolve(jsonResponse({ data: rules, total: rules.length }));
    return Promise.resolve(jsonResponse({ error: 'not served' }, 404));
  });
}

describe('Rules page', () => {
  beforeEach(() => {
    auth.role = 'admin';
    goTo('/rules');
  });

  it('groups rules by analyzer and switches a rule at once', async () => {
    serve();
    render(<RulesPage />, { wrapper: ProjectsProvider });
    const ssrf = await screen.findByRole('switch', { name: 'Run the rule Rule security.ssrf' });
    expect(ssrf).not.toBeChecked();
    expect(screen.getByText(/3 of 3 rules; 1 not run\./)).toBeInTheDocument();
    fireEvent.click(ssrf);
    expect(await screen.findByText(/3 of 3 rules\./)).toBeInTheDocument();
    expect(sent).toEqual([{ url: '/api/v1/rules/security.ssrf', method: 'PUT', body: { enabled: true } }]);
    expect(screen.getByRole('switch', { name: 'Run the rule Rule security.ssrf' })).toBeChecked();
  });

  it('says what each rule found in the projects here and what was decided of it, and finds those rejected as wrong', async () => {
    const [sql, ssrf, env] = RULES as [Rule, Rule, Rule];
    serve({ rules: [{ ...sql, found: [found('shop', 'open', 3), found('site', 'open', 1), found('api', 'false_positive', 2), found('old', 'fixed')] }, ssrf, { ...env, found: [found('shop', 'set_aside', 1)] }] });
    render(<RulesPage />, { wrapper: ProjectsProvider });
    expect(await screen.findByText('Here: open in 2 projects (4 places), fixed in 1, rejected as a false positive in 1')).toBeInTheDocument();
    expect(screen.getByText('Here: not worth doing in 1 project')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'api' })).toHaveAttribute('href', '/projects/api/opportunities/o-api');
    expect(screen.getByRole('link', { name: 'api' }).closest('li')).toHaveTextContent('apirejected as a false positive, in 2 places');
    expect(screen.getByText('It has found nothing in the projects here.')).toBeInTheDocument();

    const here = screen.getByLabelText('In the projects here');
    fireEvent.change(here, { target: { value: 'false_positive' } });
    expect(screen.getByText(/^1 of 3 rules/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Run the rule Rule security.sql' })).toBeInTheDocument();
    fireEvent.change(here, { target: { value: 'nothing' } });
    expect(screen.getAllByRole('switch', { name: /^Run the rule / }).map((s) => s.getAttribute('aria-label'))).toEqual(['Run the rule Rule security.ssrf']);
  });

  it('shows what a rule finds and advises once it is opened, a language at a time, and says when that cannot be read', async () => {
    serve();
    render(<RulesPage />, { wrapper: ProjectsProvider });
    const [sql, ssrf] = (await screen.findAllByRole('group')).filter((d) => d.tagName === 'DETAILS') as HTMLDetailsElement[];
    const asked = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/v1/rules/')).length;
    expect(asked()).toBe(0);
    const open = (row: HTMLDetailsElement) => { row.open = true; fireEvent(row, new Event('toggle')); };
    open(sql!);
    expect(await within(sql!).findByRole('region', { name: 'What changes in src/a.ts' })).toHaveTextContent('As found: run(input)');
    fireEvent.click(within(sql!).getByRole('button', { name: 'Go' }));
    expect(within(sql!).getByRole('region', { name: 'What changes in a.go' })).toBeInTheDocument();
    expect(within(sql!).queryByRole('region', { name: 'What changes in src/a.ts' })).toBeNull();
    expect(asked()).toBe(1);
    open(ssrf!);
    expect(await within(ssrf!).findByText('Its example could not be read: No rule has that id')).toBeInTheDocument();
  });

  it('opens the rule a link leads to', async () => {
    window.location.hash = '#security.ssrf';
    serve();
    render(<RulesPage />, { wrapper: ProjectsProvider });
    await screen.findByText('Rule security.ssrf');
    // It is opened once it is drawn, which is after it is found
    await waitFor(() => expect((document.getElementById('security.ssrf') as HTMLDetailsElement).open).toBe(true));
    expect((document.getElementById('security.sql') as HTMLDetailsElement).open).toBe(false);
    window.location.hash = '';
  });

  it('switches an analyzer through the analysis settings, and keeps one running', async () => {
    serve();
    render(<RulesPage />, { wrapper: ProjectsProvider });
    const docs = await screen.findByRole('switch', { name: 'Run the Documentation analyzer' });
    fireEvent.click(docs);
    expect(await screen.findByText(/not run while its analyzer is off/)).toBeInTheDocument();
    expect(sent).toEqual([{ url: '/api/v1/config', method: 'PATCH', body: { enabled_analyzers: ['security'] } }]);
    // the last one running is not turned off: the page says why, and sends nothing
    fireEvent.click(screen.getByRole('switch', { name: 'Run the Security analyzer' }));
    expect(await screen.findByText('At least one analyzer runs: turn another on first.')).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(screen.getByRole('switch', { name: 'Run the Security analyzer' })).toBeChecked();
  });

  it('says a refusal beside the switch, which keeps its state', async () => {
    serve({ refuseRule: true });
    render(<RulesPage />, { wrapper: ProjectsProvider });
    const sql = await screen.findByRole('switch', { name: 'Run the rule Rule security.sql' });
    fireEvent.click(sql);
    expect(await screen.findByRole('alert')).toHaveTextContent('Only an admin can switch rules');
    expect(screen.getByRole('switch', { name: 'Run the rule Rule security.sql' })).toBeChecked();
  });

  it('says which languages a rule reads, and of one that reads the repository, that it does', async () => {
    serve();
    render(<RulesPage />, { wrapper: ProjectsProvider });
    const [sql, , env] = (await screen.findAllByRole('listitem')).filter((item) => within(item).queryByText(/^Rule /));
    expect(within(sql!).getByText('TypeScript, JavaScript')).toBeInTheDocument();
    expect(within(sql!).getByText(/TypeScript, JavaScript code\. A project with none is not told this rule ran\./)).toBeInTheDocument();
    expect(within(env!).getByText(/the repository itself, whatever its code is written in\./)).toBeInTheDocument();
  });

  it('filters by what runs, and shows a viewer the state without switches', async () => {
    auth.role = 'viewer';
    serve();
    render(<RulesPage />, { wrapper: ProjectsProvider });
    await screen.findByText('Rule security.sql');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.getByText(/Only an admin switches analyzers and rules/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Runs'), { target: { value: 'off' } });
    const shown = screen.getAllByRole('listitem');
    expect(shown).toHaveLength(1);
    expect(within(shown[0]!).getByText('off')).toBeInTheDocument();
  });
});
