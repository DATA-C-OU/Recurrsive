/**
 * A project's timeline: its months one by one, each saying where it ended and
 * what was verified in it, with what makes one not like for like said in
 * words; and its events, a page at a time. Only fetch is replaced.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import type { TimelineMonth } from '@/lib/api';
import TimelineView from '@/components/views/timeline';
import { answerProjects, renderProjectPage } from '../project-page';
import { fetchMock, jsonResponse } from '../fixtures';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const month = (name: string, fields: Partial<TimelineMonth> = {}): TimelineMonth => ({
  month: name, overall_health: 70, opportunity_count: 9, complete: true, same_scale: true,
  changes: { validated: 0, progress: 0, regressed: 0, no_longer_detected: 0 }, days_to_fix: null, engine_changed: false, ...fields,
});
const event = (i: number) => ({ id: `e${i}`, type: 'analysis', timestamp: '2026-12-01T00:00:00.000Z', title: `Analysis ${i}`, description: 'Done.' });

let months: TimelineMonth[] = [];
let events = 0;

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation((address: string) => {
    const url = new URL(String(address), 'http://dashboard');
    const listed = answerProjects(String(address));
    if (listed) return Promise.resolve(listed);
    if (url.pathname === '/api/v1/timeline/months') return Promise.resolve(jsonResponse({ data: months, total: months.length }));
    if (url.pathname === '/api/v1/timeline/events') {
      const [limit, offset] = [Number(url.searchParams.get('limit')), Number(url.searchParams.get('offset'))];
      return Promise.resolve(jsonResponse({ data: Array.from({ length: events }, (_, i) => event(i + 1)).slice(offset, offset + limit), total: events, limit, offset }));
    }
    return Promise.resolve(jsonResponse({ data: [], total: 0 }));
  });
});

const rows = async () => within(await screen.findByRole('table')).getAllByRole('row').slice(1).map((row) => row.textContent);

describe('the timeline, month by month', () => {
  it('says where each month ended, what was verified in it, and what makes one not like for like', async () => {
    months = [
      month('2026-12', { changes: { validated: 3, progress: 0, grown: 2, regressed: 1, no_longer_detected: 4, recounted: 1 }, days_to_fix: 2.8, engine_changed: true }),
      month('2026-11', { overall_health: null, opportunity_count: null, complete: null }),
      month('2026-10', { overall_health: 55, complete: false, same_scale: false, days_to_fix: 0.4 }),
      month('2026-09', { days_to_fix: 1 }),
    ];
    events = 0;
    renderProjectPage(<TimelineView />, '/history');
    expect(await rows()).toEqual([
      'December 2026Recurrsive itself changed this month: part of the difference may be its rules, not the code70' + '9' + '3' + '1' + '2' + '3 days',
      // A month a server recorded before it counted what grew says none did
      'November 2026No analysisNo analysis000None measured',
      "October 2026Not every rule ran in its last analysisHealth on the earlier scale, before the code's size was counted559000Under a day",
      'September 2026709000' + '1 day',
    ]);
  });

  it('has the older months and the older events a page away', async () => {
    months = Array.from({ length: 14 }, (_, i) => month(`${i < 12 ? 2027 : 2026}-${String(i < 12 ? 12 - i : 24 - i).padStart(2, '0')}`));
    events = 60;
    renderProjectPage(<TimelineView />, '/history');
    expect(await rows()).toHaveLength(12);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Months' })).getByRole('button', { name: 'Older' }));
    expect((await rows()).map((row) => row?.slice(0, 13))).toEqual(['December 2026', 'November 2026']);

    expect(await screen.findByText('Analysis 50')).toBeInTheDocument();
    expect(screen.queryByText('Analysis 51')).toBeNull();
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Events' })).getByRole('button', { name: 'Older' }));
    expect(await screen.findByText('Analysis 60')).toBeInTheDocument();
    expect(screen.queryByText('Analysis 50')).toBeNull();
  });
});
