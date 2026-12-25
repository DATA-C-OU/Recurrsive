/**
 * A finding's page names the opportunity it is decided on through, by its
 * rule, and links to it. Only fetch (the network) is replaced.
 */

import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import FindingDetail from '../../components/finding-detail';
import { answerProjects, renderProjectPage } from '../project-page';
import type { FindingWithCode } from '../../lib/api';
import { fetchMock, jsonResponse, makeOpportunity } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ada', role: 'viewer' }, loading: false }) }));

const finding = (rule: string): FindingWithCode => ({
  id: 'f1',
  analyzer_id: 'dependency',
  title: 'No lockfile',
  description: 'The package has no lockfile.',
  severity: 'medium',
  category: 'security',
  evidence: [],
  locations: [{ file: 'package.json', start_line: 1 }],
  confidence: 0.9,
  tags: [rule],
  metadata: { rule_id: rule, occurrences: 1, effort: { baseHours: 1, perOccurrenceHours: 0.5 } },
  created_at: '2026-12-01T07:00:00.000Z',
  code_note: null,
});

function serve() {
  const opportunity = makeOpportunity({ title: 'Dependencies without a lockfile' });
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) =>
    Promise.resolve(answerProjects(String(url)) ?? jsonResponse({ data: [opportunity], total: 1, limit: 200, offset: 0, has_more: false })));
  return opportunity;
}

describe('Finding detail', () => {
  it('links to the opportunity of its rule', async () => {
    const opportunity = serve();
    renderProjectPage(<FindingDetail finding={finding('dependency.missing-lockfile')} />, '/findings/f1');
    const link = await screen.findByRole('link', { name: 'Dependencies without a lockfile' });
    expect(link.getAttribute('href')).toBe(`/projects/werhythm-production/opportunities/${opportunity.id}`);
  });

  it('states the effort its opportunity states, with how that one was made: it computes none of its own', async () => {
    const opportunity = serve();
    // The finding's rule would give 1.5 h by its own terms; what is shown is the opportunity's estimate and sentence
    renderProjectPage(<FindingDetail finding={finding('dependency.missing-lockfile')} />, '/findings/f1');
    await screen.findByRole('link', { name: 'Dependencies without a lockfile' });
    expect(screen.getByTestId('finding-effort')).toHaveTextContent(`${opportunity.effort.estimated_hours} h`);
    expect(screen.getByText(/^For its whole opportunity\. Effort = 0\.5h \+ 0\.1h × 1 occurrence = 0\.6h/)).toBeInTheDocument();
    expect(screen.queryByText(/1\.5 h/)).not.toBeInTheDocument();
  });

  it('says where a finding is decided on when no opportunity of its rule is listed', async () => {
    serve();
    renderProjectPage(<FindingDetail finding={finding('security.other')} />, '/findings/f1');
    expect(await screen.findByText(/decided on through the opportunity of its rule/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Dependencies without a lockfile' })).not.toBeInTheDocument();
    // No opportunity to take the estimate from: the rule's terms are said, and no figure is made up from them
    expect(screen.getByText('The rule estimates 1 h to start and 0.5 h for each occurrence; not measured.')).toBeInTheDocument();
    expect(screen.queryByTestId('finding-effort')).not.toBeInTheDocument();
  });
});
