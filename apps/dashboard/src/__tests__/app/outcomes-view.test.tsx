/**
 * The outcomes of a project: each says what re-analysis found, with its
 * counts in the server's words, so a fix made next to a suppression reads
 * as what it was. Only fetch is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import OutcomesView from '@/components/views/outcomes';
import { answerProjects, renderProjectPage } from '../project-page';
import { jsonResponse } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));
const fetchMock = global.fetch as ReturnType<typeof vi.fn>;

const outcome = (ruleId: string, kind: string, before: number, after: number, counts: string, suppressed?: number) =>
  ({ opportunityId: `o-${ruleId}`, ruleId, kind, before, after, counts, at: '2026-12-08T16:06:17.000Z', ...(suppressed ? { suppressed } : {}) });

describe('a project\'s outcomes', () => {
  beforeEach(() => {
    localStorage.clear();
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      const listed = answerProjects(u);
      if (listed) return Promise.resolve(listed);
      if (u.startsWith('/api/v1/outcomes')) {
        return Promise.resolve(jsonResponse({
          data: [
            outcome('performance.sequential-await-in-loop', 'validated', 11, 0, '11 → 0 occurrences (10 fixed, 1 suppressed in the repository)', 1),
            outcome('security.unpinned-ci-actions', 'validated', 1, 0, '1 → 0 occurrences'),
            outcome('ai.llm-call-without-timeout', 'progress', 4, 1, '4 → 1 occurrence'),
          ],
          total: 3,
        }));
      }
      return Promise.resolve(jsonResponse({ data: [], total: 0 }));
    });
  });

  it('shows each outcome with its counts as the server says them', async () => {
    renderProjectPage(<OutcomesView />, '/history');
    const rows = within(await screen.findByRole('list')).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('performance.sequential-await-in-loop · Fixed and confirmed by re-analysis · 11 → 0 occurrences (10 fixed, 1 suppressed in the repository)');
    expect(rows[1]).toHaveTextContent('security.unpinned-ci-actions · Fixed and confirmed by re-analysis · 1 → 0 occurrences');
    expect(rows[2]).toHaveTextContent('ai.llm-call-without-timeout · Fewer occurrences, not yet fixed · 4 → 1 occurrence');
  });
});
