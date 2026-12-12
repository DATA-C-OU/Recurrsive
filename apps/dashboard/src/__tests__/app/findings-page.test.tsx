/**
 * Findings page: each finding says where it is (its first file and line, and
 * how many more places), counts with words, and links to the opportunity of its
 * rule, where it is decided on. Only fetch (the network) is replaced.
 */

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import FindingsPage from '../../app/projects/[project]/findings/page';
import { answerProjects, renderProjectPage } from '../project-page';
import type { Finding } from '../../lib/api';
import { fetchMock, jsonResponse, makeOpportunity } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'analyst' }, loading: false }) }));

const finding = (id: string, rule: string, locations: Finding['locations'], occurrences?: number): Finding => ({
  id,
  analyzer_id: rule.split('.')[0]!,
  title: `Found by ${rule}`,
  description: '',
  severity: 'high',
  category: 'security',
  evidence: [],
  locations,
  confidence: 0.9,
  tags: [rule],
  metadata: { rule_id: rule, ...(occurrences !== undefined ? { occurrences } : {}) },
  created_at: '2026-12-01T07:00:00.000Z',
});

const lockfile = makeOpportunity({ id: '24c341ce-63fc-58b5-927c-8705a7de5b9f', title: 'Dependencies without a lockfile' });

function serve(findings: Finding[]) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: string) => {
    const url = String(input);
    const projects = answerProjects(url);
    if (projects) return Promise.resolve(projects);
    if (url.startsWith('/api/v1/findings/suppressed')) return Promise.resolve(jsonResponse({ applied: [], unused: [], invalid: [] }));
    if (url.startsWith('/api/v1/findings/summary')) {
      return Promise.resolve(jsonResponse({ total: findings.length, by_severity: { high: findings.length }, by_category: { security: findings.length }, by_analyzer: {} }));
    }
    if (url.startsWith('/api/v1/findings')) return Promise.resolve(jsonResponse({ data: findings, total: findings.length, limit: 50, offset: 0, has_more: false }));
    if (url.startsWith('/api/v1/opportunities')) return Promise.resolve(jsonResponse({ data: [lockfile], total: 1, limit: 200, offset: 0, has_more: false }));
    return Promise.resolve(jsonResponse({ error: 'not served' }, 404));
  });
}

describe('Findings page', () => {
  it('says where each finding is, counts in words and links to its opportunity', async () => {
    serve([
      finding('f1', 'dependency.missing-lockfile', [{ file: 'apps/server/package.json', start_line: 3 }, { file: 'apps/web/package.json', start_line: 3 }], 3),
      finding('f2', 'security.no-match', [{ file: 'src/index.ts', start_line: 12 }]),
    ]);
    renderProjectPage(<FindingsPage />, '/findings');
    const list = await screen.findByRole('list', { name: 'Findings' });
    const [first, second] = within(list).getAllByRole('listitem');

    expect(within(first!).getByText('apps/server/package.json:3 and 2 more places')).toBeInTheDocument();
    expect(within(first!).getByText('3 occurrences')).toBeInTheDocument();
    const link = await within(first!).findByRole('link', { name: 'Opportunity: Dependencies without a lockfile' });
    expect(link.getAttribute('href')).toBe(`/projects/werhythm-production/opportunities/${lockfile.id}`);
    expect(within(first!).getByRole('link', { name: 'Found by dependency.missing-lockfile' }).getAttribute('href')).toBe('/projects/werhythm-production/findings/f1');

    // one place, one occurrence; a rule with no opportunity in the list gets no link
    expect(within(second!).getByText('src/index.ts:12')).toBeInTheDocument();
    expect(within(second!).getByText('1 occurrence')).toBeInTheDocument();
    expect(within(second!).queryByRole('link', { name: /^Opportunity:/ })).not.toBeInTheDocument();
  });

  it('reads its filters from the address, so a count elsewhere can link to them', async () => {
    serve([finding('f1', 'dependency.missing-lockfile', [{ file: 'package.json', start_line: 1 }])]);
    renderProjectPage(<FindingsPage />, '/findings?severity=high');
    await screen.findByRole('list', { name: 'Findings' });
    expect(screen.getByLabelText('Severity')).toHaveValue('high');
    expect(fetchMock.mock.calls.map(([u]) => String(u)).some((u) => u.startsWith('/api/v1/findings?') && u.includes('severity=high'))).toBe(true);
  });

  it('shows the findings a health dimension counts when a score links here, and lets the dimension go', async () => {
    serve([finding('f1', 'security.no-match', [{ file: 'src/index.ts', start_line: 12 }])]);
    renderProjectPage(<FindingsPage />, '/findings?dimension=security');
    await screen.findByRole('list', { name: 'Findings' });
    const asked = () => fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith('/api/v1/findings?'));
    expect(asked().some((u) => u.includes('dimension=security'))).toBe(true);
    expect(screen.getByText(/Scored in the/)).toHaveTextContent('Scored in the Security health dimension');

    fireEvent.click(screen.getByRole('button', { name: 'Show every dimension' }));
    expect(screen.queryByText(/Scored in the/)).not.toBeInTheDocument();
    await waitFor(() => expect(asked().at(-1)).not.toContain('dimension='));
  });
});

