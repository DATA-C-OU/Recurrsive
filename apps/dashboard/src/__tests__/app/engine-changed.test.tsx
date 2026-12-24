/**
 * A project whose latest analysis was made by another version of the engine says so on every
 * one of its pages, in the place every page shares. Only fetch is replaced.
 */

import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { Page } from '@/components/page';
import { answerProjects, PROJECT, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

function withProject(engineChanged: boolean) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => Promise.resolve(answerProjects(String(url), [{ ...PROJECT, engineChanged }]) ?? jsonResponse({ data: [], total: 0 })));
}

describe('results made by another version of the engine', () => {
  it('are said to be, on a page of the project, with what to do about it', async () => {
    withProject(true);
    renderProjectPage(<Page title="Opportunities"><p>the list</p></Page>, '/opportunities');
    expect(await screen.findByTestId('engine-changed')).toHaveTextContent(
      /^This project was analyzed by a different version of Recurrsive\.\s*What is shown is what that version found: analyze it again to see what this one finds\.$/,
    );
    expect(screen.getByTestId('engine-changed')).toHaveAttribute('role', 'status');
  });

  it('say nothing when the rules in force made them', async () => {
    withProject(false);
    renderProjectPage(<Page title="Opportunities"><p>the list</p></Page>, '/opportunities');
    await screen.findByText('the list');
    expect(screen.queryByTestId('engine-changed')).not.toBeInTheDocument();
  });
});
