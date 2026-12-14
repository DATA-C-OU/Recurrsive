/**
 * The Overview says whether the project passes its gate, as `GET /api/v1/gate`
 * answers it: the verdict in the server's sentence, what fails it (each
 * linked to where it is decided), the rules in force and where they come
 * from. Only fetch (the network) is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import OverviewPage from '../../app/projects/[project]/page';
import { answerProjects, PROJECT, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';
import type { Gate, GateHit } from '../../lib/api';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const hit = (n: number, overrides: Partial<GateHit> = {}): GateHit => ({
  id: `0000000${n}-0000-5000-8000-000000000000`, title: `Opportunity ${n}`, severity: 'high', category: 'security',
  rule: `security.rule-${n}`, threshold: 'high', stated_by: 'project', ...overrides,
});

const RULES = 'Fails on an open opportunity at "high" or above, warns at "medium" or above (the default rules).';

function failing(overrides: Partial<Gate> = {}): Gate {
  return {
    verdict: 'fail',
    failing: [hit(1, { severity: 'critical' }), hit(2, { severity: 'medium', category: 'accessibility', threshold: 'medium', stated_by: 'category' })],
    warnings: [3, 4, 5, 6, 7, 8, 9].map((n) => hit(n, { severity: 'medium', threshold: 'medium' })),
    reasons: ['2 open opportunities fail the gate.'], notes: [], open: 12,
    in_force: { source: 'default' },
    summary: 'The gate fails: 2 open opportunities fail the gate.', rules_summary: RULES, analyzed_at: '2026-12-08T07:00:30.000Z',
    ...overrides,
  };
}

/** The server answering the Overview's reads, with this gate (null: no analysis to judge). */
function serve(gate: Gate | null) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    const listed = answerProjects(u);
    if (listed) return Promise.resolve(listed);
    if (u.startsWith('/api/v1/gate')) {
      return Promise.resolve(gate ? jsonResponse({ data: gate }) : jsonResponse({ error: 'Not Found', code: 'NO_ANALYSIS', message: 'No analysis yet.' }, 404));
    }
    if (u.startsWith('/api/v1/analysis/brief')) return Promise.resolve(jsonResponse({ data: null }));
    if (u.startsWith('/api/v1/analysis/history')) {
      return Promise.resolve(jsonResponse({ data: [{ id: 'r1', startedAt: '2026-12-08T07:00:00.000Z', completedAt: '2026-12-08T07:00:30.000Z', durationMs: 30000, findingCount: 20, opportunityCount: 12, status: 'success', error: null }], total: 1 }));
    }
    if (u.startsWith('/api/v1/findings/summary')) return Promise.resolve(jsonResponse({ data: { total: 20, by_severity: { critical: 1, high: 4, medium: 10, low: 5 }, by_category: {}, by_analyzer: {} } }));
    if (u.startsWith('/api/v1/analysis/status')) return Promise.resolve(jsonResponse({ data: { phase: 'complete', progress: 100, message: '', startedAt: null, completedAt: null, error: null, project_id: PROJECT.id, running: null, queued: 0 } }));
    return Promise.resolve(jsonResponse({ data: [], total: 0 }));
  });
}

describe('Overview: the gate', () => {
  beforeEach(() => localStorage.clear());

  it('a failing gate says so in the server\'s sentence, lists what fails it and links each to where it is decided', async () => {
    serve(failing());
    renderProjectPage(<OverviewPage />);
    const verdict = await screen.findByTestId('gate-verdict');
    expect(verdict).toHaveAttribute('role', 'status');
    expect(verdict).toHaveTextContent('Fails');
    expect(verdict).toHaveTextContent('The gate fails: 2 open opportunities fail the gate.');
    expect(screen.getByText(RULES)).toBeInTheDocument();

    const list = screen.getByRole('list', { name: 'Opportunities that fail the gate' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByRole('link', { name: 'Opportunity 1' })).toHaveAttribute('href', `/projects/${PROJECT.slug}/opportunities/00000001-0000-5000-8000-000000000000`);
    // What judged a hit is said only when it was not the project's threshold
    expect(items[0]).not.toHaveTextContent('judged at');
    expect(items[1]).toHaveTextContent('judged at "medium", the threshold of accessibility');
    expect(screen.getByText(/Rule-level validation .* or a recorded decision clears it; this is not proof of functional correctness\./)).toBeInTheDocument();
    expect(screen.getByText(/These are the default rules/)).toHaveTextContent('recurrsive analyze --gate exits with the same verdict.');
  });

  it('counts the warnings, shows the first five and says how many more there are', async () => {
    serve(failing());
    renderProjectPage(<OverviewPage />);
    await screen.findByTestId('gate-verdict');
    expect(screen.getByText('7 more opportunities warn without failing the gate')).toBeInTheDocument();
    const warned = screen.getByRole('list', { name: 'Opportunities the gate warns about' });
    expect(within(warned).getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByText(/and 2 more, among the/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'open opportunities' })).toHaveAttribute('href', `/projects/${PROJECT.slug}/opportunities`);
  });

  it('a passing gate says so, with nothing to clear; the project\'s own rules are named by their file', async () => {
    serve(failing({
      verdict: 'pass', failing: [], warnings: [], reasons: [], summary: 'The gate passes.',
      in_force: { source: 'repository', file: '.recurrsive/config.json' },
      rules_summary: 'Fails on an open opportunity at "critical" or above, warns at nothing (the rules in .recurrsive/config.json).',
    }));
    renderProjectPage(<OverviewPage />);
    const verdict = await screen.findByTestId('gate-verdict');
    expect(verdict).toHaveTextContent('Passes');
    expect(verdict).toHaveTextContent('The gate passes.');
    expect(screen.queryByRole('list', { name: 'Opportunities that fail the gate' })).toBeNull();
    expect(screen.queryByText(/A verified fix or a recorded decision clears it/)).toBeNull();
    expect(screen.getByText(/The rules are the project's own, read from/)).toHaveTextContent('.recurrsive/config.json');
  });

  it('says what the rules name that the analysis does not have, and why rules that could not be read fail it', async () => {
    const problem = 'The project\'s gate rules could not be read (.recurrsive/config.json is not valid: gate: Unrecognized key: "failOn"), so it cannot be said to pass.';
    serve(failing({
      failing: [], warnings: [], reasons: [problem], summary: `The gate fails: ${problem}`,
      notes: ['The gate\'s rules name "security.no-such-rule", which is no rule of this analysis: it gates nothing.'],
    }));
    renderProjectPage(<OverviewPage />);
    expect(await screen.findByTestId('gate-verdict')).toHaveTextContent(problem);
    expect(screen.getByText(/which is no rule of this analysis: it gates nothing\./)).toBeInTheDocument();
  });

  it('shows no gate where there is no analysis to judge', async () => {
    serve(null);
    renderProjectPage(<OverviewPage />);
    await screen.findByTestId('analysis-strip');
    expect(screen.queryByTestId('gate-verdict')).toBeNull();
  });
});
