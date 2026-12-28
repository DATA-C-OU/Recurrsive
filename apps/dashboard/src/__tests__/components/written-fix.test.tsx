/**
 * The fix of a case, at each point of its life: asked for by a press, being
 * written, proven, not proven, failed. What is said is what the rules said.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WithActions } from '../../components/with-actions';
import { filesOfDiff } from '../../components/changed-file';
import { WrittenFix } from '../../components/written-fix';
import type { FixAsked, OpportunityFixes } from '../../lib/api';
import type { Role } from '../../lib/auth-context';
import { fetchMock, jsonResponse } from '../fixtures';

const auth: { role: Role } = { role: 'analyst' };
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: auth.role }, loading: false }) }));

const DIFF = [
  'diff --git a/src/db.ts b/src/db.ts', 'index 1111111..2222222 100644', '--- a/src/db.ts', '+++ b/src/db.ts',
  '@@ -1,2 +1,3 @@', " import pg from 'pg';", '+import { z } from "zod";', ' const db = new pg.Pool();',
  '@@ -40,2 +41,2 @@ async function find(name) {', '-  return db.query(`SELECT ${name}`);', "+  return db.query('SELECT $1', [name]);", ' }', '',
].join('\n');
const written = (over: Partial<NonNullable<FixAsked['fix']>> = {}): FixAsked => ({
  finding_id: 'finding-1', state: 'written', stage: null, asked_by: 'ana', asked_at: '2026-12-26T04:00:00.000Z', why: null, outdated: false, meets: [],
  fix: { proven: true, because: [], says: 'Binds `name`.', leaves: ['Try it with a quote.'], diff: DIFF, applies: true, commit: 'abcdef0123456789', model: 'claude-test', seen: [], written_at: '2026-12-26T04:01:00.000Z', ...over },
});
const show = (asked: FixAsked[] = [], over: Partial<OpportunityFixes> = {}, onAsked = vi.fn(async () => undefined)) => {
  const drawn = render(<WithActions><WrittenFix opportunity="o1" finding="finding-1" fixes={{ refused: null, refused_of: {}, asked, ...over }} onAsked={onAsked} first /></WithActions>);
  return { ...drawn, onAsked };
};

beforeEach(() => {
  auth.role = 'analyst';
  fetchMock.mockReset();
});

describe('a fix of a case', () => {
  it('is asked for by a press, which says what happens, and the page reads what came of it', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { ...written(), state: 'writing', fix: null } }, 202));
    const { onAsked } = show();
    expect(screen.getByText(/the rules check it on a copy. Nothing changes in your repository/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Write a fix' }));
    await waitFor(() => expect(onAsked).toHaveBeenCalledOnce());
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain('/api/v1/opportunities/o1/fix');
    expect(JSON.parse(init.body)).toEqual({ finding_id: 'finding-1' });
  });

  it('that is refused says why, where it was asked', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'Too Many Requests', message: 'No fix is written today: the budget is spent.' }, 429));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Write a fix' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No fix is written today: the budget is spent.');
  });

  it('says what is being done while it is written', () => {
    const at = (stage: FixAsked['stage']): FixAsked => ({ ...written(), state: 'writing', fix: null, stage });
    const { unmount } = show([at({ is: 'writing', answer: 1 })]);
    expect(screen.getByRole('status')).toHaveTextContent('The model writes a change…');
    unmount();
    const looking = show([at({ is: 'looking', answer: 0 })]);
    expect(screen.getByRole('status')).toHaveTextContent('Looking at how the rest of the project does it…');
    looking.unmount();
    show([at({ is: 'writing', answer: 2 })]);
    expect(screen.getByRole('status')).toHaveTextContent('The rules refused that change. The model writes another…');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says which other fixes change the same lines, and what of the project it was written after', () => {
    show([{ ...written({ seen: ['src/orders.ts:12', 'src/limits.ts:3'] }), meets: [{ opportunity: 'o2', title: 'Outbound HTTP calls without a timeout', finding_id: 'finding-2', files: ['src/db.ts'] }] }]);
    const fix = screen.getByTestId('fix-proven');
    expect(fix).toHaveTextContent('Another fix changes the same lines.');
    expect(within(fix).getByRole('link', { name: 'Outbound HTTP calls without a timeout' })).toHaveAttribute('href', expect.stringMatching(/\/opportunities\/o2$/));
    expect(within(fix).getByText('Written after 2 places elsewhere in the project')).toBeInTheDocument();
    expect(within(fix).getByText('src/limits.ts:3')).toBeInTheDocument();
  });

  it('that is proven shows its change, what is left to a person, and how to take it', () => {
    show([written()]);
    const fix = screen.getByTestId('fix-proven');
    expect(fix).toHaveTextContent('Proven by the rules');
    expect(within(fix).getByText('Try it with a quote.')).toBeInTheDocument();
    expect(fix).toHaveTextContent('Written by claude-test for ana');
    expect(fix).toHaveTextContent('Nothing of the project was run');
    const lines = [...fix.querySelectorAll('[data-line]')].map((l) => l.getAttribute('data-line'));
    expect(lines).toEqual(['kept', 'added', 'kept', 'skipped', 'removed', 'added', 'kept']);
    const file = within(fix).getByRole('link', { name: 'Download it' });
    expect(file).toHaveAttribute('download', 'fix-finding-.patch');
    expect(decodeURIComponent(file.getAttribute('href')!.split(',').slice(1).join(','))).toBe(DIFF);
    expect(within(fix).getByRole('button', { name: 'Write another' })).toBeInTheDocument();
  });

  it('whose lines hold a credential is shown, and is no patch to copy', () => {
    show([written({ applies: false })]);
    const fix = screen.getByTestId('fix-proven');
    expect(fix).toHaveTextContent('A credential in these lines is redacted, so this is no patch to apply.');
    expect(within(fix).queryByRole('button', { name: /patch/ })).toBeNull();
    expect(within(fix).queryByRole('link', { name: 'Download it' })).toBeNull();
    expect(within(fix).getByRole('button', { name: 'Write another' })).toBeInTheDocument();
  });

  it('of an older commit says so', () => {
    show([{ ...written(), outdated: true }]);
    expect(screen.getByText('The project was analyzed at another commit since.')).toBeInTheDocument();
  });

  it('that was not proven is never called a fix, and says why', () => {
    show([written({ proven: false, because: ['The rule still finds it.'] })]);
    const its = screen.getByTestId('fix-unproven');
    expect(its).toHaveTextContent('Not a fix');
    expect(within(its).getByText('The rule still finds it.')).toBeInTheDocument();
    expect(within(its).queryByRole('link', { name: 'Download it' })).toBeNull();
    expect(within(its).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('that failed says why and can be asked for again', () => {
    show([{ ...written(), state: 'failed', fix: null, why: 'The model could not be reached.' }]);
    expect(screen.getByTestId('fix-failed')).toHaveTextContent('No fix was written.The model could not be reached.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('is offered to whoever may ask, and where one can be written', () => {
    auth.role = 'viewer';
    const { container, unmount } = show();
    expect(container.querySelector('button')).toBeNull();
    unmount();
    // A viewer reads what others asked for
    const read = show([written()]);
    expect(screen.getByTestId('fix-proven')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Write another' })).toBeNull();
    read.unmount();
    auth.role = 'admin';
    const nowhere = show([], { refused: 'No model is configured on this server.' });
    expect(screen.queryByTestId('write-fix')).toBeNull();
    nowhere.unmount();
    show([], { refused_of: { 'finding-1': 'It is in 9 files.' } });
    expect(screen.getByTestId('no-fix')).toHaveTextContent('It is in 9 files.');
  });
});

describe('a diff git wrote', () => {
  it('is read as its files and their lines, a line that looks like git\'s own among them', () => {
    const odd = ['diff --git a/a.sql b/a.sql', '--- a/a.sql', '+++ b/a.sql', '@@ -3,2 +3,1 @@', '--- a comment of the file', '-+++ another', '++++ b/kept', '\\ No newline at end of file', 'diff --git a/b.md b/b.md', '--- a/b.md', '+++ b/b.md', '@@ -1 +1 @@', '-x', '+y'].join('\n');
    expect(filesOfDiff(odd)).toEqual([
      { file: 'a.sql', lines: [{ is: 'skipped', text: 'From line 3' }, { is: 'removed', text: '-- a comment of the file' }, { is: 'removed', text: '+++ another' }, { is: 'added', text: '+++ b/kept' }], isGone: false },
      { file: 'b.md', lines: [{ is: 'removed', text: 'x' }, { is: 'added', text: 'y' }], isGone: false },
    ]);
  });

  it('says that a file goes, and only that file', () => {
    const goes = [
      'diff --git a/src/old.ts b/src/old.ts', 'deleted file mode 100644', 'index 1111111..0000000', '--- a/src/old.ts', '+++ /dev/null',
      '@@ -1 +0,0 @@', '-export const old = 1;',
      'diff --git a/src/db.ts b/src/db.ts', '--- a/src/db.ts', '+++ b/src/db.ts', '@@ -1 +1 @@', '-x', '+y', '',
    ].join('\n');
    expect(filesOfDiff(goes).map(({ file, isGone }) => ({ file, isGone }))).toEqual([{ file: 'src/old.ts', isGone: true }, { file: 'src/db.ts', isGone: false }]);
    show([written({ diff: goes })]);
    expect(screen.getAllByText('Deleted')).toHaveLength(1);
  });
});
