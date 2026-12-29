/**
 * A project's timeline: its months one by one, each saying where it ended and
 * what was verified in it, with what makes one not like for like said in
 * words; and its events, a page at a time. Only fetch is replaced.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { fireEvent, screen, within, waitFor } from '@testing-library/react';
import type { TimelineMonth } from '@/lib/api';
import TimelineView from '@/components/views/timeline';
import { answerProjects, renderProjectPage } from '../project-page';
import { countedBy } from '@/components/filter-bar';
import { fetchMock, jsonResponse } from '../fixtures';
import { PRODUCT } from '@/lib/product';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const month = (name: string, fields: Partial<TimelineMonth> = {}): TimelineMonth => ({
  month: name, overall_health: 70, opportunity_count: 9, complete: true, same_scale: true,
  changes: { validated: 0, progress: 0, regressed: 0, no_longer_detected: 0 }, days_to_fix: null, engine_changed: false, ...fields,
});
const event = (i: number) => ({ id: `e${i}`, type: 'analysis', timestamp: '2026-12-01T00:00:00.000Z', title: `Analysis ${i}`, description: 'Done.' });

let months: TimelineMonth[] = [];
let events = 0;
/** Events the server answers with instead of the numbered ones, when a test gives some. */
let given: Array<ReturnType<typeof event> & { metadata?: Record<string, unknown> }> = [];
let trends: Array<{ dimension: string; data_points: Array<{ timestamp: string; value: number; complete: boolean | null; same_scale: boolean }> }> = [];
const series = (dimension: string, ...values: number[]) => ({
  dimension, data_points: values.map((value, i) => ({ timestamp: `2026-12-0${i + 1}T10:00:00.000Z`, value, complete: true, same_scale: true })),
});

/** A browser's ResizeObserver, for charts whose container does not change size (jsdom lays nothing out). */
class LaidOut implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
const observer = global.ResizeObserver;
beforeAll(() => {
  global.ResizeObserver = LaidOut;
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 600 });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 240 });
});
afterAll(() => {
  global.ResizeObserver = observer;
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
});

beforeEach(() => {
  trends = [];
  given = [];
  localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation((address: string) => {
    const url = new URL(String(address), 'http://dashboard');
    const listed = answerProjects(String(address));
    if (listed) return Promise.resolve(listed);
    if (url.pathname === '/api/v1/timeline/trends') return Promise.resolve(jsonResponse({ data: trends, total: trends.length }));
    if (url.pathname === '/api/v1/timeline/months') return Promise.resolve(jsonResponse({ data: months, total: months.length }));
    if (url.pathname === '/api/v1/timeline/events') {
      const [limit, offset] = [Number(url.searchParams.get('limit')), Number(url.searchParams.get('offset'))];
      const every = given.length > 0 ? given : Array.from({ length: events }, (_, i) => event(i + 1));
      const type = url.searchParams.get('type');
      const all = type ? every.filter((e) => e.type === type) : every;
      return Promise.resolve(jsonResponse({ data: all.slice(offset, offset + limit), total: all.length, limit, offset, by_type: countedBy(every, (e) => e.type) }));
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
      `December 2026${PRODUCT.name} itself changed this month: part of the difference may be its rules, not the code70` + '9' + '3' + '1' + '2' + '3 days',
      // A month a server recorded before it counted what grew says none did
      'November 2026No analysisNo analysis000None measured',
      "October 2026Not every rule ran in its last analysisHealth on the earlier scale, before the code's size was counted559000Under a day",
      'September 2026709000' + '1 day',
    ]);
  });

  it('draws the health index and each dimension that moved, and says the ones that did not in a sentence', async () => {
    months = [month('2026-12')];
    events = 0;
    trends = [series('overall_health', 97, 93), series('security', 82, 74), series('reliability', 100, 100), series('developer_experience', 100, 90), series('architecture', 100, 100), series('ai')];
    renderProjectPage(<TimelineView />, '/history');
    const moved = await screen.findByTestId('moved-dimensions');
    expect([...moved.querySelectorAll('figcaption')].map((c) => c.textContent)).toEqual(['Securityfrom 82 to 82 → 74', 'Developer experiencefrom 100 to 100 → 90']);
    expect(screen.getByRole('heading', { name: 'Health' })).toBeInTheDocument();
    expect(screen.getByTestId('steady-dimensions').textContent).toBe('Unchanged across these analyses: Reliability 100, Architecture 100.');
    expect(screen.getByText('Not measured in these analyses (none of its rules ran): AI.')).toBeInTheDocument();
    // Every chart is on the page once: one for the index, one for each dimension that moved
    expect(document.querySelectorAll('figure')).toHaveLength(3);
  });

  it('says it once when no dimension moved', async () => {
    months = [month('2026-12')];
    trends = [series('overall_health', 93, 93), series('security', 74, 74), series('reliability', 100, 100)];
    renderProjectPage(<TimelineView />, '/history');
    expect((await screen.findByTestId('steady-dimensions')).textContent).toBe("No dimension's score changed across these analyses: Security 74, Reliability 100.");
    expect(screen.queryByTestId('moved-dimensions')).toBeNull();
    expect(document.querySelectorAll('figure')).toHaveLength(1);
  });

  it('writes a run of analyses that found the same from its first to its last, and one alone at its moment', async () => {
    months = [month('2026-12')];
    given = [
      { id: 'r9', type: 'analysis', timestamp: '2026-12-24T20:29:00', title: '17 analyses, the same each time', description: '9 findings, 2 open opportunities, health 98.', metadata: { analyses: 17, since: '2026-12-24T11:28:00' } },
      { id: 'r1', type: 'analysis', timestamp: '2026-12-23T16:05:00', title: 'Analysis completed', description: '12 findings, 3 open opportunities, health 96; took 41s.' },
    ];
    renderProjectPage(<TimelineView />, '/history');
    const run = (await screen.findByText('17 analyses, the same each time')).closest('li')!;
    expect(run.textContent).toContain('Analysis · 24 Dec 2026, 11:28 to 20:29');
    expect(screen.getByText('Analysis completed').closest('li')!.textContent).toContain('Analysis · 23 Dec 2026, 16:05');
  });

  it('is asked by what happened, and leads to what it happened to', async () => {
    const at = '2026-12-24T10:00:00.000Z';
    given = [
      { id: 'a1', type: 'analysis', timestamp: at, title: '39 analyses, the same each time', description: '6 findings.' },
      { id: 'f1', type: 'fix_verified', timestamp: at, title: 'Fix verified: Oversized source files', description: '1 → 0 occurrences.', metadata: { opportunity_id: 'opp-1', rule_id: 'architecture.oversized-module' } },
      { id: 'f2', type: 'fix_verified', timestamp: at, title: 'Fix verified: api.gone', description: '1 → 0 occurrences.', metadata: { opportunity_id: 'opp-2', rule_id: 'api.gone' } },
    ];
    renderProjectPage(<TimelineView />, '/history');
    expect(await screen.findByRole('link', { name: 'Fix verified: Oversized source files' })).toHaveAttribute('href', '/projects/werhythm-production/opportunities/opp-1');
    // one no longer known goes by its rule's id, and leads nowhere
    expect(screen.queryByRole('link', { name: 'Fix verified: api.gone' })).toBeNull();
    const kinds = within(screen.getByRole('group', { name: 'Kind of event' }));
    // what a person looks for first, and nothing that never happened
    expect(kinds.getAllByRole('button').map((b) => b.textContent)).toEqual(['All 3', 'Fixes verified 2', 'Analyses 1']);
    fireEvent.click(kinds.getByRole('button', { name: 'Fixes verified 2' }));
    await waitFor(() => expect(screen.queryByText('39 analyses, the same each time')).toBeNull());
    expect(screen.getByText('Fix verified: api.gone')).toBeInTheDocument();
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
