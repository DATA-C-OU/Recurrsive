/**
 * An opportunity is handed to a coding agent by the links the agents
 * document, whole whatever is in it, or copied for any other.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import OpportunityDetail from '../../components/opportunity-detail';
import { makeOpportunity } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const PROMPT = 'Fix this & check it.\n- src/a.ts:12: `q("a+b" ? 1 : 2)` #1, 100%';
const cases = { cases: [], case_count: 0, code_note: null };

describe('Fix with', () => {
  it('opens each agent with the whole prompt, Claude Code in the clone of its repository', () => {
    render(<OpportunityDetail opportunity={{ ...makeOpportunity(), ...cases, fix: { prompt: PROMPT, github: 'org/app' } }} />);
    const fix = screen.getByRole('heading', { name: 'How to fix it' }).closest('section')!;
    const claude = new URL(within(fix).getByRole('link', { name: 'Fix with Claude Code' }).getAttribute('href')!);
    expect([claude.protocol, claude.host]).toEqual(['claude-cli:', 'open']);
    expect(Object.fromEntries(claude.searchParams)).toEqual({ repo: 'org/app', q: PROMPT });
    const cursor = new URL(within(fix).getByRole('link', { name: 'Fix with Cursor (Grok Build)' }).getAttribute('href')!);
    expect(cursor.href).toMatch(/^cursor:\/\/anysphere\.cursor-deeplink\/prompt\?text=/);
    expect(Object.fromEntries(cursor.searchParams)).toEqual({ text: PROMPT });
    // For any other: copied, and read here first by whoever wants to
    expect(within(fix).getByRole('button', { name: 'Copy the prompt for a coding agent' })).toBeInTheDocument();
    expect(within(fix).getByRole('region', { name: 'The prompt for a coding agent', hidden: true }).textContent).toBe(PROMPT);
  });

  it('names no repository that is not on GitHub, and offers nothing for one that needs no fix', () => {
    const { unmount } = render(<OpportunityDetail opportunity={{ ...makeOpportunity(), ...cases, fix: { prompt: PROMPT, github: null } }} />);
    expect(new URL(screen.getByRole('link', { name: 'Fix with Claude Code' }).getAttribute('href')!).searchParams.has('repo')).toBe(false);
    unmount();
    render(<OpportunityDetail opportunity={{ ...makeOpportunity({ status: 'validated' }), ...cases, fix: null }} />);
    expect(screen.queryByTestId('fix-with')).toBeNull();
  });
});
