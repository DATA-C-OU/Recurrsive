/**
 * Every analysis of a project, once: what each left, what it saw of the one
 * before and how long it took, one that failed among them with why; and the
 * latest beside any earlier one, held to what can be compared. Only fetch is
 * replaced.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import AnalysesView from '@/components/views/analyses';
import { fetchMock, jsonResponse } from '../fixtures';
import { answerProjects, renderProjectPage } from '../project-page';

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { userId: 'u1', username: 'ana', role: 'analyst' }, loading: false }) }));

const coverage = { recorded: true, complete: true, conclusive: true, rules: { run: 56, total: 56 }, failed: [], not_run: [], disabled_rules: [], evidence_skipped: [], evidence_partial: [], asked: [], not_assessed: [], product_lines: 9000, summary: 'All 56 rules ran.' };
const none = { validated: 0, progress: 0, grown: 0, regressed: 0, no_longer_detected: 0, recounted: 0 };
const run = (id: string, day: number, more: object = {}) => ({ id, projectId: 'p1', status: 'success', startedAt: `2026-12-${day}T12:00:00.000Z`, completedAt: `2026-12-${day}T12:01:00.000Z`, durationMs: 4000, findingCount: 0, opportunityCount: 0, ...more });
const recorded = (id: string, day: number, health: number, findings: number, open: number, more: object = {}) => ({
  id, timestamp: `2026-12-${day}T12:01:00.000Z`, duration_ms: 4000, overall_health: health, finding_count: findings, opportunity_count: open,
  maturity_scores: [{ dimension: 'security', score: health - 10, findings: 3 }, { dimension: 'data', score: 100, findings: 0 }], coverage, same_scale: true, changes: none, ...more,
});

const RUNS = [run('r4', 14, { durationMs: 62_000, explanations: { requested: true, duration_ms: 22_000 } }), run('r3', 13, { status: 'error', error: 'The repository could not be cloned.' }), run('r2', 12), run('r1', 11)];
const RECORDED = [
  recorded('r4', 14, 72, 30, 26, { duration_ms: 62_000, model_ms: 22_000, changes: { ...none, validated: 3, regressed: 1 } }),
  recorded('r2', 12, 66, 34, 29, { coverage: { ...coverage, complete: false, rules: { run: 40, total: 56 } } }),
  recorded('r1', 11, 20, 90, 60, { same_scale: false }),
];

function serve(runs: readonly object[], snapshots: readonly object[]): void {
  localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    const u = String(url);
    const data = u.startsWith('/api/v1/analysis/history') ? runs : u.startsWith('/api/v1/timeline/snapshots') ? snapshots : [];
    return Promise.resolve(answerProjects(u) ?? jsonResponse({ data, total: data.length }));
  });
}
const rows = async () => within(await screen.findByRole('table')).getAllByRole('row').slice(1);
const figure = (label: string) => screen.getAllByText(label).map((e) => e.closest('div')!.textContent).join(' ');

describe('the analyses of a project', () => {
  beforeEach(() => serve(RUNS, RECORDED));

  it('are one list: what each left and saw, and the one that failed with why', async () => {
    renderProjectPage(<AnalysesView />, '/history?tab=analyses');
    const [latest, failed, partial, first] = await rows();
    expect(latest).toHaveTextContent("7230263 fixes verified, 1 came back1 min 2 s22 s of it the model's explanations");
    expect(failed).toHaveTextContent('Failed: The repository could not be cloned.');
    expect(partial).toHaveTextContent('40 of 56 rules');
    expect(partial).toHaveTextContent('Nothing4 s');
    expect(first).toHaveTextContent("20earlier scale, before the code's size was counted");
    expect(first).toHaveTextContent('The first on record');
    expect(screen.getByText(/^4 analyses on record, 1 of them failed, newest first\. One takes 16 s on average, the model's explanations aside\./)).toBeInTheDocument();
  });

  it('hold the latest against the one before it, or against another that is chosen', async () => {
    renderProjectPage(<AnalysesView />, '/history?tab=analyses');
    const choice = await screen.findByLabelText('Earlier one');
    // The two others that completed: neither the latest itself nor the one that failed
    expect(within(choice).getAllByRole('option')).toHaveLength(2);
    expect(figure('Health')).toContain('66 → 72 (+6)');
    expect(figure('Open opportunities')).toContain('29 → 26 (-3)');
    expect(screen.getByText('Security 56 → 62')).toBeInTheDocument();
    fireEvent.change(choice, { target: { value: 'r1' } });
    // Its health was counted on another scale, its findings were not
    expect(figure('Health')).toContain('72, on another scale then');
    expect(figure('Findings')).toContain('90 → 30 (-60)');
    expect(screen.queryByText(/^Security/)).toBeNull();
  });

  it('compare nothing and draw nothing when only one completed', async () => {
    serve(RUNS.slice(0, 2), RECORDED.slice(0, 1));
    renderProjectPage(<AnalysesView />, '/history?tab=analyses');
    expect(await rows()).toHaveLength(2);
    expect(screen.queryByLabelText('Earlier one')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('shows resolved, new, and changed opportunities between two runs, and says when an earlier run has no snapshot', async () => {
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (u.startsWith('/api/v1/analysis/compare')) {
        if (u.includes('baseline=r1')) {
          return Promise.resolve(jsonResponse({
            data: {
              comparison: { finding_delta: -60, opportunity_delta: -34, summary: 'Findings 90 → 30 (-60), opportunities 60 → 26 (-34).' },
              is_first_run: false,
              current: { run_id: 'r4', finding_count: 30, opportunity_count: 26, analyzed_at: '2026-12-14T12:00:00.000Z' },
              baseline: { run_id: 'r1', finding_count: 90, opportunity_count: 60, analyzed_at: '2026-12-11T12:00:00.000Z' },
              diff: null,
            },
          }));
        }
        return Promise.resolve(jsonResponse({
          data: {
            comparison: { finding_delta: -4, opportunity_delta: -3, summary: 'Findings 34 → 30 (-4), opportunities 29 → 26 (-3).' },
            is_first_run: false,
            current: { run_id: 'r4', finding_count: 30, opportunity_count: 26, analyzed_at: '2026-12-14T12:00:00.000Z', commit: 'bbbbbbb1', engine_version: 'v1' },
            baseline: { run_id: 'r2', finding_count: 34, opportunity_count: 29, analyzed_at: '2026-12-12T12:00:00.000Z', commit: 'aaaaaaa1', engine_version: 'v1' },
            diff: {
              code_changed: true,
              engine_changed: false,
              resolved: [{ id: 'opp-1', title: 'Shell commands built from dynamic input', category: 'security', severity: 'high', occurrences: 4, files: 2 }],
              introduced: [{ id: 'opp-2', title: 'Outbound HTTP calls without a timeout', category: 'reliability', severity: 'medium', occurrences: 2, files: 1 }],
              changed: [{ id: 'opp-3', title: 'Installed packages with known vulnerabilities', category: 'security', before: { severity: 'critical', occurrences: 10, files: 3 }, after: { severity: 'high', occurrences: 4, files: 2 } }],
            },
          },
        }));
      }
      const data = u.startsWith('/api/v1/analysis/history') ? RUNS : u.startsWith('/api/v1/timeline/snapshots') ? RECORDED : [];
      return Promise.resolve(answerProjects(u) ?? jsonResponse({ data, total: data.length }));
    });

    renderProjectPage(<AnalysesView />, '/history?tab=analyses');
    expect(await screen.findByText('Shell commands built from dynamic input')).toBeInTheDocument();
    expect(screen.getByText('Code changed (aaaaaaa → bbbbbbb) on the same engine.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'New (1)' }));
    expect(screen.getByText('Outbound HTTP calls without a timeout')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Changed (1)' }));
    expect(screen.getByText('Installed packages with known vulnerabilities')).toBeInTheDocument();
    expect(screen.getByText(/critical → high/)).toBeInTheDocument();
    expect(screen.getByText(/10 → 4 \(-6\)/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Earlier one'), { target: { value: 'r1' } });
    expect(await screen.findByText('Item-by-item opportunity diff is not recorded for this earlier run.')).toBeInTheDocument();
  });
});
